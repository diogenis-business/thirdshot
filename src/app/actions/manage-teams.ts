"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";

function isRedirectError(error: unknown) {
  const digest = (error as { digest?: string } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { AppError, assertCanManageLeague, assertCanManageTournament } from "@/lib/rbac";
import { fail, ok, type ActionState } from "@/lib/action-state";
import { refundRuleAt } from "@/lib/pricing";
import {
  cancelledEntryMessage,
  paymentOutcomeNote,
  planTeamRemoval,
  promoteNextLeagueWaitlist,
  promoteNextTournamentWaitlist,
  removeTeamFromDrawOrSchedule,
  settleCancelledEntryPayment,
  teamRemovalBlockedMessage,
} from "@/lib/registration-admin";
import type { CurrentUser } from "@/lib/auth";
import { disciplineLabel, disciplineRating, ratingDisciplineForLeague, ratingRangeError, ratingSubject, teamAverageRating } from "@/lib/ratings";
import { checkDuprBasicPlayers, checkDuprPremiumPlayers } from "@/lib/dupr-server";
import { SUB_ROLE, rosterPlayers } from "@/lib/roster";

async function loadTeam(teamId: string, user: CurrentUser) {
  const team = await prisma.team.findUnique({
    where: { id: teamId },
    include: {
      tournamentDivision: { include: { tournament: { include: { priceTiers: true } } } },
      leagueDivision: { include: { league: { include: { priceTiers: true } } } },
      club: { select: { id: true, name: true, slug: true } },
      tournamentReg: { include: { payment: true } },
      leagueReg: { include: { payment: true } },
      members: {
        include: {
          club: { select: { id: true, name: true, slug: true } },
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              username: true,
              email: true,
              profile: { select: { duprDoubles: true, duprSingles: true } },
              duprConnection: { select: { doublesRating: true, singlesRating: true } },
            },
          },
        },
      },
    },
  });
  if (!team) throw new AppError("Team not found.");
  if (team.tournamentDivision) {
    await assertCanManageTournament(user, team.tournamentDivision.tournament);
  } else if (team.leagueDivision) {
    await assertCanManageLeague(user, team.leagueDivision.league);
  } else {
    throw new AppError("This team is not attached to a tournament or league division.");
  }
  return team;
}

function teamLockedMessage(team: Awaited<ReturnType<typeof loadTeam>>, verb: string) {
  return team.leagueDivision
    ? `This team already has scheduled or played matches. Reset the league schedule before ${verb}.`
    : `This team is already in a draw. Reset the draw before ${verb}.`;
}

function backPath(team: Awaited<ReturnType<typeof loadTeam>>) {
  if (team.tournamentDivision) return `/manage/tournaments/${team.tournamentDivision.tournamentId}/teams`;
  return `/manage/leagues/${team.leagueDivision!.leagueId}/teams`;
}

async function teamHasLiveMatches(teamId: string) {
  return prisma.match.count({
    where: {
      status: { not: "CANCELLED" },
      OR: [{ teamAId: teamId }, { teamBId: teamId }, { winnerTeamId: teamId }],
    },
  });
}

export async function updateTeamAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const teamId = String(formData.get("teamId") || "");
  const name = String(formData.get("name") || "").trim().slice(0, 60) || null;
  const seedRaw = String(formData.get("seed") || "").trim();
  const seed = seedRaw ? Number(seedRaw) : null;
  let status = ["ACTIVE", "WAITLISTED", "WITHDRAWN", "DISQUALIFIED"].includes(String(formData.get("status"))) ? String(formData.get("status")) : "ACTIVE";
  if (seed !== null && (!Number.isInteger(seed) || seed < 1 || seed > 256)) return fail("Seed must be a whole number between 1 and 256, or blank.");
  try {
    const team = await loadTeam(teamId, user);
    // Waitlist status changes only through registration confirmation or promotion, never from this form.
    if (team.status === "WAITLISTED" || status === "WAITLISTED") status = team.status;
    // A pending inter-club application changes only through approve or decline.
    if (team.status === "APPLIED" || status === "APPLIED") status = team.status;
    const releasing = status !== team.status && status !== "ACTIVE";
    const withRefund = formData.get("refund") === "on";
    const kind = team.tournamentDivision ? "tournament" : "league";
    const divisionId = (team.tournamentDivisionId || team.leagueDivisionId)!;
    let removalMode: "none" | "rebuild" | "cancel" = "none";
    if (releasing) {
      const plan = await planTeamRemoval(kind, divisionId, teamId);
      if (!plan.ok) return fail(teamRemovalBlockedMessage(plan.reason, "It cannot be withdrawn or disqualified."));
      removalMode = plan.mode;
    }

    // A withdrawn or disqualified team releases its spot: cancel the linked entry with the same
    // payment and notification rules as cancelling from the registrations page.
    const reg = team.tournamentDivision ? team.tournamentReg : team.leagueReg;
    const entryReleased = releasing && !!reg && !["CANCELLED", "WAITLISTED"].includes(reg.status);
    const refundPercent = refundRuleAt(
      team.tournamentDivision ? team.tournamentDivision.tournament.priceTiers : team.leagueDivision!.league.priceTiers,
      new Date(),
    ).percent;
    const outcome = entryReleased && reg ? await settleCancelledEntryPayment(reg.payment, withRefund, refundPercent) : null;
    const teamWord = status === "DISQUALIFIED" ? "disqualified" : "withdrawn";
    const paymentNote = paymentOutcomeNote(outcome);
    const ops: Prisma.PrismaPromise<unknown>[] = [
      prisma.team.update({ where: { id: teamId }, data: { name: name || null, seed, status } }),
    ];
    if (entryReleased && reg) {
      if (team.tournamentDivision) {
        ops.push(
          prisma.tournamentRegistration.update({ where: { teamId }, data: { status: "CANCELLED" } }),
          prisma.notification.create({
            data: {
              userId: reg.userId, type: "REGISTRATION", title: "Entry cancelled",
              body: `${team.tournamentDivision.tournament.name} · ${team.tournamentDivision.name}: your team was ${teamWord}, so your entry was cancelled${paymentNote}.`,
              link: "/my-tournaments",
            },
          }),
        );
      } else if (team.leagueDivision) {
        ops.push(
          prisma.leagueRegistration.update({ where: { teamId }, data: { status: "CANCELLED" } }),
          prisma.notification.create({
            data: {
              userId: reg.userId, type: "REGISTRATION", title: "League entry cancelled",
              body: `${team.leagueDivision.league.name} · ${team.leagueDivision.name}: your team was ${teamWord}, so your entry was cancelled${paymentNote}.`,
              link: "/my-leagues",
            },
          }),
        );
      }
    }
    await prisma.$transaction(ops);

    const scheduleNote = releasing ? await removeTeamFromDrawOrSchedule(kind, divisionId, teamId, removalMode) : "";

    let promotedId: string | null = null;
    if (entryReleased) {
      try {
        promotedId = team.tournamentDivisionId
          ? await promoteNextTournamentWaitlist(team.tournamentDivisionId)
          : await promoteNextLeagueWaitlist(team.leagueDivisionId!);
      } catch (error) {
        console.error("updateTeamAction promote", error);
      }
    }
    revalidatePath("/", "layout");
    if (!releasing) return ok("Team saved.");
    let message = status === "DISQUALIFIED" ? "Team disqualified." : "Team withdrawn.";
    if (entryReleased) message += ` ${cancelledEntryMessage("Entry", outcome)}`;
    if (promotedId) message += kind === "tournament" ? " The first waitlisted team was offered the spot." : " The next waitlisted team was offered the spot.";
    return ok(`${message}${scheduleNote}`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("updateTeamAction", error);
    return fail("Could not save the team.");
  }
}

export async function addTeamMemberAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const teamId = String(formData.get("teamId") || "");
  const query = String(formData.get("member") || "").trim().toLowerCase().replace(/^@/, "");
  const requestedRole = ["CAPTAIN", "PARTNER", "PLAYER"].includes(String(formData.get("role"))) ? String(formData.get("role")) : "PLAYER";
  if (!query) return fail("Enter the player's username or email.");
  try {
    const team = await loadTeam(teamId, user);
    const division = team.tournamentDivision || team.leagueDivision;
    if (!division) throw new AppError("Team division not found.");
    const players = rosterPlayers(team.members);
    if (players.length >= division.teamSize) {
      return fail(`This team is already full (${division.teamSize} player${division.teamSize === 1 ? "" : "s"}). Remove a player first.`);
    }
    const player = await prisma.user.findFirst({
      where: { isActive: true, OR: [{ username: query }, { email: query }] },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        username: true,
        profile: { select: { duprDoubles: true, duprSingles: true } },
        duprConnection: { select: { doublesRating: true, singlesRating: true } },
      },
    });
    if (!player) return fail("No active player account matches that username or email. Ask them to sign up first.");
    if (team.members.some((m) => m.userId === player.id)) return fail("That player is already on this team.");

    const duplicate = await prisma.teamMember.findFirst({
      where: {
        userId: player.id,
        role: { not: SUB_ROLE },
        team: team.tournamentDivisionId
          ? { tournamentDivisionId: team.tournamentDivisionId, status: { not: "WITHDRAWN" } }
          : { leagueDivisionId: team.leagueDivisionId!, status: { not: "WITHDRAWN" } },
      },
      include: { team: { select: { name: true } } },
    });
    if (duplicate) {
      return fail(`That player is already on another team in this division${duplicate.team.name ? ` (${duplicate.team.name})` : ""}. A player can only play for one team per division.`);
    }

    const legacyReg = team.tournamentDivisionId
      ? await prisma.tournamentRegistration.findUnique({ where: { divisionId_userId: { divisionId: team.tournamentDivisionId, userId: player.id } } })
      : await prisma.leagueRegistration.findUnique({ where: { divisionId_userId: { divisionId: team.leagueDivisionId!, userId: player.id } } });
    if (legacyReg) return fail("That player already has their own entry in this division.");

    // DUPR+ members only: the added player needs PREMIUM_L1 (stale checks refresh first).
    const premiumOnly = team.tournamentDivision?.tournament.duprPremiumOnly ?? team.leagueDivision?.league.duprPremiumOnly ?? false;
    if (premiumOnly) {
      const gate = await checkDuprPremiumPlayers([{ userId: player.id, name: `${player.firstName} ${player.lastName}`.trim() }]);
      if (!gate.ok) return fail(gate.message);
    }

    // Events that send results to DUPR: the added player needs BASIC_L1 (checked when DUPR is on).
    const sendsToDupr = team.tournamentDivision?.tournament.duprSubmit ?? team.leagueDivision?.league.duprSubmit ?? false;
    if (sendsToDupr) {
      const gate = await checkDuprBasicPlayers([{ userId: player.id, name: `${player.firstName} ${player.lastName}`.trim() }]);
      if (!gate.ok) return fail(gate.message);
    }

    // League divisions with a team rating range: every added player needs a rating and
    // the full roster average must fit the range when this player completes the roster.
    if (team.leagueDivision && (team.leagueDivision.ratingMin != null || team.leagueDivision.ratingMax != null)) {
      const category = ratingDisciplineForLeague(team.leagueDivision.league.format);
      const disc = disciplineLabel(category);
      const playerRating = disciplineRating({ dupr: player.duprConnection, profile: player.profile }, category);
      if (playerRating == null) {
        return fail(`${player.firstName} ${player.lastName} has no connected DUPR ${disc} rating. Ask them to connect their DUPR account, or choose another player.`);
      }
      if (players.length + 1 >= division.teamSize) {
        const ratings = players.map((m) => disciplineRating({ dupr: m.user.duprConnection, profile: m.user.profile }, category));
        const missing = players.find((m, i) => ratings[i] == null);
        if (missing) {
          return fail(`${missing.user.firstName} ${missing.user.lastName} has no connected DUPR ${disc} rating. Ask them to connect their DUPR account before completing this roster.`);
        }
        const average = teamAverageRating([...(ratings as number[]), playerRating]);
        const rangeError = average == null ? null : ratingRangeError(average, team.leagueDivision.ratingMin, team.leagueDivision.ratingMax, ratingSubject(division.teamSize));
        if (rangeError) return fail(`${rangeError} This roster cannot be completed with ${player.firstName} ${player.lastName}.`);
      }
    }

    const role = players.length === 0 ? "CAPTAIN" : requestedRole === "CAPTAIN" ? "CAPTAIN" : requestedRole;
    await prisma.teamMember.create({ data: { teamId, userId: player.id, role } });

    if (!team.captainId || role === "CAPTAIN") {
      await prisma.team.update({ where: { id: teamId }, data: { captainId: player.id } });
    }
    if (players.length + 1 >= division.teamSize) {
      if (team.tournamentDivisionId) {
        await prisma.tournamentRegistration.updateMany({
          where: { teamId, notes: { in: ["Looking for a partner", "Roster to be completed", "Added by organizer"] } },
          data: { notes: null },
        });
      } else {
        await prisma.leagueRegistration.updateMany({
          where: { teamId, notes: { in: ["Roster to be completed", "Added by organizer"] } },
          data: { notes: null },
        });
      }
    }
    await prisma.notification.create({
      data: {
        userId: player.id,
        type: "CLUB",
        title: "You were added to a team",
        body: team.tournamentDivision
          ? `You joined ${team.name || "a team"} in ${team.tournamentDivision.tournament.name} · ${team.tournamentDivision.name}.`
          : `You joined ${team.name || "a team"} in ${team.leagueDivision!.league.name} · ${team.leagueDivision!.name}.`,
        link: team.tournamentDivision ? "/my-tournaments" : "/my-leagues",
      },
    });
    revalidatePath("/", "layout");
    const message = `${player.firstName} ${player.lastName} added to the team.`;
    // When the roster becomes full the add form unmounts, so return to the teams page
    // with the message in the link to keep the notice on screen (same as Start match).
    if (players.length + 1 >= division.teamSize) {
      redirect(`${backPath(team)}?notice=${encodeURIComponent(message)}`);
    }
    return ok(message);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) return fail(error.message);
    console.error("addTeamMemberAction", error);
    return fail("Could not add that player to the team.");
  }
}

/**
 * Inter-club leagues: add a substitute to a team. The substitute can come from any club (even
 * another team in the same division), does not count toward team size, and is left out of the
 * team average rating. Their club is saved for display.
 */
export async function addTeamSubstituteAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const teamId = String(formData.get("teamId") || "");
  const query = String(formData.get("member") || "").trim().toLowerCase().replace(/^@/, "");
  const clubIdInput = String(formData.get("clubId") || "");
  if (!query) return fail("Enter the substitute's username or email.");
  try {
    const team = await loadTeam(teamId, user);
    if (!team.leagueDivision || team.leagueDivision.league.format !== "INTER_CLUB") {
      return fail("Substitutes can only be added to teams in an inter-club league.");
    }
    if (!["ACTIVE", "WAITLISTED", "APPLIED"].includes(team.status)) {
      return fail("Substitutes cannot be added to a withdrawn or disqualified team.");
    }
    const player = await prisma.user.findFirst({
      where: { isActive: true, OR: [{ username: query }, { email: query }] },
      select: { id: true, firstName: true, lastName: true, username: true },
    });
    if (!player) return fail("No active player account matches that username or email. Ask them to sign up first.");
    if (team.members.some((m) => m.userId === player.id)) return fail("That player is already on this team.");
    // DUPR+ members only: a substitute also plays in the event, so they need PREMIUM_L1.
    if (team.leagueDivision.league.duprPremiumOnly) {
      const gate = await checkDuprPremiumPlayers([{ userId: player.id, name: `${player.firstName} ${player.lastName}`.trim() }]);
      if (!gate.ok) return fail(gate.message);
    }
    // Events that send results to DUPR: a substitute also plays in the event, so they need BASIC_L1.
    if (team.leagueDivision.league.duprSubmit) {
      const gate = await checkDuprBasicPlayers([{ userId: player.id, name: `${player.firstName} ${player.lastName}`.trim() }]);
      if (!gate.ok) return fail(gate.message);
    }
    let club: { id: string; name: string } | null = null;
    if (clubIdInput) {
      club = await prisma.club.findUnique({ where: { id: clubIdInput }, select: { id: true, name: true } });
      if (!club) return fail("Choose a valid club for the substitute, or leave it blank.");
    }
    await prisma.teamMember.create({ data: { teamId, userId: player.id, role: SUB_ROLE, clubId: club?.id ?? null } });
    await prisma.notification.create({
      data: {
        userId: player.id, type: "CLUB", title: "You were added as a substitute",
        body: `You were added as a substitute for ${team.name || "a team"} in ${team.leagueDivision.league.name} · ${team.leagueDivision.name}${club ? ` (from ${club.name})` : ""}.`,
        link: "/my-leagues",
      },
    });
    revalidatePath("/", "layout");
    return ok(`${player.firstName} ${player.lastName} added as a substitute${club ? ` from ${club.name}` : ""}. Substitutes do not count toward team size or the team rating.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("addTeamSubstituteAction", error);
    return fail("Could not add that substitute.");
  }
}

export async function removeTeamMemberAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const teamId = String(formData.get("teamId") || "");
  const memberId = String(formData.get("memberId") || "");
  try {
    const team = await loadTeam(teamId, user);
    const member = team.members.find((m) => m.id === memberId);
    if (!member) return fail("That player is not on this team.");
    // A substitute is not part of the roster, so removing one never changes the captain or roster notes.
    if (member.role === SUB_ROLE) {
      await prisma.teamMember.delete({ where: { id: memberId } });
      await prisma.notification.create({
        data: {
          userId: member.userId, type: "CLUB", title: "Removed as a substitute",
          body: `You were removed as a substitute for ${team.name || "a team"}${team.leagueDivision ? ` in ${team.leagueDivision.league.name}` : ""}.`,
          link: "/my-leagues",
        },
      });
      revalidatePath("/", "layout");
      return ok("Substitute removed from the team.");
    }
    const players = rosterPlayers(team.members);
    if (players.length <= 1) return fail("A team must keep at least one player. Withdraw the whole team instead.");
    if (await teamHasLiveMatches(teamId)) return fail(teamLockedMessage(team, "changing its roster"));

    await prisma.teamMember.delete({ where: { id: memberId } });
    if (team.captainId === member.userId) {
      const next = players.find((m) => m.id !== memberId);
      if (next) {
        await prisma.team.update({ where: { id: teamId }, data: { captainId: next.userId } });
        await prisma.teamMember.update({ where: { id: next.id }, data: { role: "CAPTAIN" } });
      }
    }
    const division = team.tournamentDivision || team.leagueDivision;
    if (division && players.length - 1 < division.teamSize) {
      const note = team.tournamentDivision ? "Looking for a partner" : "Roster to be completed";
      if (team.tournamentDivision) await prisma.tournamentRegistration.updateMany({ where: { teamId }, data: { notes: note } });
      else await prisma.leagueRegistration.updateMany({ where: { teamId }, data: { notes: note } });
    }
    await prisma.notification.create({
      data: {
        userId: member.userId,
        type: "CLUB",
        title: "Removed from a team",
        body: `You were removed from ${team.name || "a team"}${team.tournamentDivision ? ` in ${team.tournamentDivision.tournament.name}` : team.leagueDivision ? ` in ${team.leagueDivision.league.name}` : ""}.`,
        link: team.tournamentDivision ? "/my-tournaments" : "/my-leagues",
      },
    });
    revalidatePath("/", "layout");
    return ok("Player removed from the team.");
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("removeTeamMemberAction", error);
    return fail("Could not remove that player.");
  }
}

export async function redirectTargetForTeam(teamId: string) {
  const team = await prisma.team.findUnique({
    where: { id: teamId },
    include: { tournamentDivision: true, leagueDivision: true },
  });
  if (!team) return "/manage";
  if (team.tournamentDivision) return backPath({ tournamentDivision: { tournamentId: team.tournamentDivision.tournamentId } } as never);
  return "/manage/leagues";
}
