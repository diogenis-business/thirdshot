"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { createPendingPayment } from "@/lib/payments";
import { claimDiscountCode, quoteForEvent, releaseDiscountCode } from "@/lib/pricing-server";
import type { RegistrationQuote } from "@/lib/pricing";
import { nightSignupQuote } from "@/lib/night-signup";
import { rulesAcceptanceText } from "@/lib/policies";
import { refundPolicySnapshotText } from "@/lib/refunds";
import { AppError } from "@/lib/rbac";
import { fail, type ActionState } from "@/lib/action-state";
import type { CurrentUser } from "@/lib/auth";
import { disciplineLabel, disciplineRating, ratingDisciplineForLeague, ratingRangeError, ratingSubject, type RatingDiscipline } from "@/lib/ratings";
import { checkDuprBasicPlayers, checkDuprPremiumPlayers } from "@/lib/dupr-server";
import {
  activeWaiverForClub,
  hasSigned,
  isMinorUser,
  readAcceptance,
  recordSignature,
  waiverSignHref,
  type Acceptance,
  type WaiverEventType,
  type WaiverInfo,
} from "@/lib/waivers";

async function waiverCheck(opts: {
  required: boolean;
  clubId: string;
  eventType: WaiverEventType;
  eventId: string;
  user: CurrentUser;
  formData: FormData;
}): Promise<{ waiver: WaiverInfo | null; acceptance: Acceptance | null }> {
  if (!opts.required) return { waiver: null, acceptance: null };
  const waiver = await activeWaiverForClub(opts.clubId);
  if (!waiver) return { waiver: null, acceptance: null };
  const signed = await hasSigned({ waiverId: waiver.id, version: waiver.version, userId: opts.user.id, eventType: opts.eventType, eventId: opts.eventId });
  if (signed) return { waiver, acceptance: null };
  const minor = await isMinorUser(opts.user.id);
  return { waiver, acceptance: readAcceptance(opts.formData, minor) };
}

async function saveWaiverForEntry(opts: {
  waiver: WaiverInfo | null;
  acceptance: Acceptance | null;
  user: CurrentUser;
  eventType: WaiverEventType;
  eventId: string;
  eventName: string;
  divisionName: string;
  partnerIds: string[];
}) {
  if (!opts.waiver || !opts.acceptance) return;
  await recordSignature({ waiver: opts.waiver, userId: opts.user.id, eventType: opts.eventType, eventId: opts.eventId, acceptance: opts.acceptance });
  for (const partnerId of opts.partnerIds) {
    const signed = await hasSigned({ waiverId: opts.waiver.id, version: opts.waiver.version, userId: partnerId, eventType: opts.eventType, eventId: opts.eventId });
    if (signed) continue;
    await prisma.notification.create({
      data: {
        userId: partnerId,
        type: "WAIVER",
        title: "Sign your waiver",
        body: `${opts.user.firstName} ${opts.user.lastName} entered you in ${opts.eventName} · ${opts.divisionName}. Sign the waiver to complete your entry.`,
        link: waiverSignHref(opts.eventType, opts.eventId, "/my-tournaments"),
      },
    });
  }
}

type PartnerMode = "partner" | "solo";

function isRedirect(error: unknown) {
  const digest = (error as { digest?: string } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}

async function findPartner(query: string, primaryUserId: string) {
  const value = query.trim().toLowerCase().replace(/^@/, "");
  if (!value) throw new AppError("Enter your partner's username or email, or choose “Match me with a partner”.");
  const partner = await prisma.user.findFirst({
    where: {
      isActive: true,
      OR: [{ username: value }, { email: value }],
    },
    include: { profile: true, duprConnection: { select: { doublesRating: true, singlesRating: true } } },
  });
  if (!partner) throw new AppError("We could not find a player with that username or email. Ask them to create a free account first.");
  if (partner.id === primaryUserId) throw new AppError("You cannot list yourself as your own partner.");
  return partner;
}

async function assertFreeOfDivision(
  userId: string,
  divisionId: string,
  opts: { tournament: boolean; label: string },
) {
  if (opts.tournament) {
    const existing = await prisma.tournamentRegistration.findUnique({
      where: { divisionId_userId: { divisionId, userId } },
    });
    if (existing) throw new AppError(`You already have an entry in ${opts.label}. Check My tournaments to view it.`);
    const onTeam = await prisma.teamMember.findFirst({
      where: { userId, team: { tournamentDivisionId: divisionId } },
    });
    if (onTeam) throw new AppError(`That player is already part of a team in ${opts.label}.`);
  } else {
    const existing = await prisma.leagueRegistration.findUnique({
      where: { divisionId_userId: { divisionId, userId } },
    });
    if (existing) throw new AppError(`You already have an entry in ${opts.label}. Check My leagues to view it.`);
    const onTeam = await prisma.teamMember.findFirst({
      where: { userId, team: { leagueDivisionId: divisionId } },
    });
    if (onTeam) throw new AppError(`That player is already part of a team in ${opts.label}.`);
  }
}

export async function registerTournamentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in to register. Your session may have expired.");

  const tournamentId = String(formData.get("tournamentId") || "");
  const divisionId = String(formData.get("divisionId") || "");
  const partnerMode: PartnerMode = formData.get("partnerMode") === "solo" ? "solo" : "partner";
  const partnerQuery = String(formData.get("partnerQuery") || "");
  const teamName = String(formData.get("teamName") || "").trim().slice(0, 60) || null;
  const agree = formData.get("agree") === "on";
  const discountCodeText = String(formData.get("discountCode") || "");
  let claimedCodeId: string | null = null;

  try {
    if (!agree) throw new AppError("Please agree to the event rules and refund policy before registering.");
    const tournament = await prisma.tournament.findUnique({
      where: { id: tournamentId },
      include: {
        divisions: { where: { id: divisionId } },
        priceTiers: { orderBy: { endsAt: "asc" } },
        _count: { select: { divisions: true } },
      },
    });
    if (!tournament) throw new AppError("Tournament not found.");
    const division = tournament.divisions[0];
    if (!division) throw new AppError("Choose a division to enter.");
    if (tournament.status !== "PUBLISHED") throw new AppError("Registration is not open for this tournament.");
    const now = new Date();
    if (tournament.regOpensAt && now < tournament.regOpensAt) throw new AppError("Registration has not opened yet.");
    if (tournament.regClosesAt && now > tournament.regClosesAt) throw new AppError("Registration has closed for this tournament.");
    if (division.status !== "OPEN") throw new AppError("This division is closed to new entries.");

    const { waiver, acceptance } = await waiverCheck({
      required: tournament.waiverRequired,
      clubId: tournament.clubId,
      eventType: "TOURNAMENT",
      eventId: tournamentId,
      user,
      formData,
    });

    const teamSize = division.teamSize;
    const existing = await prisma.tournamentRegistration.findUnique({
      where: { divisionId_userId: { divisionId, userId: user.id } },
    });
    if (existing) throw new AppError("You already have an entry in this division. Check My tournaments to view it.");

    let partner: Awaited<ReturnType<typeof findPartner>> | null = null;
    if (teamSize > 1 && partnerMode === "partner") {
      partner = await findPartner(partnerQuery, user.id);
      await assertFreeOfDivision(partner.id, divisionId, { tournament: true, label: division.name });
    }

    // DUPR+ members only: every player entering must hold PREMIUM_L1 (stale checks refresh first).
    if (tournament.duprPremiumOnly) {
      const gate = await checkDuprPremiumPlayers([
        { userId: user.id, name: `${user.firstName} ${user.lastName}`.trim() },
        ...(partner ? [{ userId: partner.id, name: `${partner.firstName} ${partner.lastName}`.trim() }] : []),
      ]);
      if (!gate.ok) throw new AppError(gate.message);
    }

    // Events that send results to DUPR: every player entering needs BASIC_L1 (checked when DUPR is on).
    if (tournament.duprSubmit) {
      const gate = await checkDuprBasicPlayers([
        { userId: user.id, name: `${user.firstName} ${user.lastName}`.trim() },
        ...(partner ? [{ userId: partner.id, name: `${partner.firstName} ${partner.lastName}`.trim() }] : []),
      ]);
      if (!gate.ok) throw new AppError(gate.message);
    }

    // Skill / rating eligibility check for the division's discipline, from connected DUPR ratings.
    if (division.skillMin != null || division.skillMax != null) {
      const category: RatingDiscipline = division.category === "SINGLES" ? "SINGLES" : "DOUBLES";
      const disc = disciplineLabel(category);
      const primaryRating = disciplineRating({ dupr: user.duprConnection, profile: user.profile }, category);
      const partnerRating = partner ? disciplineRating({ dupr: partner.duprConnection, profile: partner.profile }, category) : null;
      const teamRating =
        teamSize > 1 && partner ? (primaryRating != null && partnerRating != null ? (primaryRating + partnerRating) / 2 : null) : primaryRating;
      if (teamRating == null) {
        throw new AppError(
          teamSize > 1 && partner
            ? `Both players need a connected DUPR account with a ${disc} rating before entering a skill-bounded division.`
            : `Connect your DUPR account with a ${disc} rating before entering a skill-bounded division.`,
        );
      }
      if (division.skillMin != null && teamRating < division.skillMin - 0.0001) {
        throw new AppError(`Team average rating ${teamRating.toFixed(2)} is below the minimum of ${division.skillMin.toFixed(2)} for this division.`);
      }
      if (division.skillMax != null && teamRating > division.skillMax + 0.0001) {
        throw new AppError(`Team average rating ${teamRating.toFixed(2)} is above the ${division.skillMax.toFixed(2)} limit for this division. Choose another division or partner.`);
      }
    }

    const activeCount = await prisma.tournamentRegistration.count({
      where: { divisionId, status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } },
    });
    const full = activeCount >= division.maxTeams;
    // Waitlisted entries pay nothing today, so only price a real entry.
    let quote: RegistrationQuote | null = null;
    if (!full) {
      const priced = await quoteForEvent({
        kind: "tournament",
        eventId: tournamentId,
        divisionFeeCents: division.entryFeeCents,
        codeText: discountCodeText,
      });
      if (priced.codeProblem) throw new AppError(priced.codeProblem);
      quote = priced.quote;
    }
    const members: Array<{ userId: string; role: string }> = [{ userId: user.id, role: "CAPTAIN" }];
    if (partner) members.push({ userId: partner.id, role: "PARTNER" });
    const needsPartner = teamSize > 1 && !partner;

    const team = await prisma.team.create({
      data: {
        name: teamName,
        captainId: user.id,
        status: full ? "WAITLISTED" : "ACTIVE",
        tournamentDivisionId: divisionId,
        members: { create: members },
      },
    });

    const saveWaiver = () =>
      saveWaiverForEntry({
        waiver,
        acceptance,
        user,
        eventType: "TOURNAMENT",
        eventId: tournamentId,
        eventName: tournament.name,
        divisionName: division.name,
        partnerIds: partner ? [partner.id] : [],
      });

    if (full) {
      await prisma.tournamentRegistration.create({
        data: {
          tournamentId, divisionId, userId: user.id, teamId: team.id,
          status: "WAITLISTED", notes: needsPartner ? "Looking for a partner" : null,
        },
      });
      await saveWaiver();
      await prisma.notification.create({
        data: {
          userId: user.id, type: "REGISTRATION", title: "You're on the waitlist",
          body: `${tournament.name} · ${division.name} is full. We'll notify you if a spot opens.`,
          link: "/my-tournaments",
        },
      });
      revalidatePath("/my-tournaments");
      revalidatePath(`/tournaments/${tournament.slug}`);
      revalidatePath(`/tournaments/${tournament.slug}/players`);
      redirect("/my-tournaments?notice=waitlisted");
    }

    if (!quote) throw new AppError("We could not price this entry. Please try again.");
    if (quote.discountCodeId) {
      const claimed = await claimDiscountCode(quote.discountCodeId);
      if (!claimed) throw new AppError("That discount code has been used up. Remove it and try again.");
      claimedCodeId = quote.discountCodeId;
    }
    const status = quote.totalCents > 0 ? "PENDING_PAYMENT" : "CONFIRMED";
    const registration = await prisma.tournamentRegistration.create({
      data: {
        tournamentId, divisionId, userId: user.id, teamId: team.id, status,
        notes: needsPartner ? "Looking for a partner" : null,
      },
    });
    await saveWaiver();

    if (quote.totalCents > 0) {
      const payment = await createPendingPayment({
        userId: user.id,
        purpose: "TOURNAMENT_REGISTRATION",
        description: `${tournament.name} · ${division.name}`,
        amountCents: quote.totalCents,
        subtotalCents: quote.subtotalCents,
        discountCents: quote.discountCents,
        discountCode: quote.discountCode,
        discountCodeId: quote.discountCodeId,
        processingFeeCents: quote.processingFeeCents,
        passFees: quote.passFees,
        policyText: rulesAcceptanceText("tournament", tournament.name),
        policyAcceptedAt: new Date(),
        refundPolicyText: refundPolicySnapshotText(tournament.priceTiers),
        tournamentRegistrationId: registration.id,
      });
      redirect(`/checkout/${payment.id}`);
    }

    await prisma.notification.create({
      data: {
        userId: user.id, type: "REGISTRATION", title: "You're in!",
        body: `Your place in ${tournament.name} · ${division.name} is confirmed.`,
        link: "/my-tournaments",
      },
    });
    revalidatePath("/my-tournaments");
    revalidatePath(`/tournaments/${tournament.slug}`);
    revalidatePath(`/tournaments/${tournament.slug}/players`);
    redirect("/my-tournaments?notice=registered");
  } catch (error) {
    if (isRedirect(error)) throw error;
    if (claimedCodeId) await releaseDiscountCode(claimedCodeId).catch(() => null);
    if (error instanceof AppError) return fail(error.message);
    console.error("registerTournamentAction", error);
    return fail("We could not complete your registration. Please try again.");
  }
}

export async function registerLeagueAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in to register. Your session may have expired.");

  const leagueId = String(formData.get("leagueId") || "");
  const divisionId = String(formData.get("divisionId") || "");
  const partnerMode: PartnerMode = formData.get("partnerMode") === "solo" ? "solo" : "partner";
  const partnerQuery = String(formData.get("partnerQuery") || "");
  const teamName = String(formData.get("teamName") || "").trim().slice(0, 60) || null;
  const clubIdInput = String(formData.get("clubId") || "");
  const agree = formData.get("agree") === "on";
  const discountCodeText = String(formData.get("discountCode") || "");
  let claimedCodeId: string | null = null;

  try {
    if (!agree) throw new AppError("Please agree to the league rules and refund policy before registering.");
    if (!teamName) throw new AppError("Give your team a name so the standings can show it.");
    const league = await prisma.league.findUnique({
      where: { id: leagueId },
      include: { divisions: { where: { id: divisionId } }, priceTiers: { orderBy: { endsAt: "asc" } } },
    });
    if (!league) throw new AppError("League not found.");
    const division = league.divisions[0];
    if (!division) throw new AppError("Choose a division to enter.");
    if (league.status !== "PUBLISHED") throw new AppError("Registration is not open for this league.");
    const now = new Date();
    if (league.regClosesAt && now > league.regClosesAt) throw new AppError("Registration has closed for this league.");

    const existing = await prisma.leagueRegistration.findUnique({
      where: { divisionId_userId: { divisionId, userId: user.id } },
    });
    if (existing) throw new AppError("You already have an entry in this division. Check My leagues to view it.");

    const { waiver, acceptance } = await waiverCheck({
      required: league.waiverRequired,
      clubId: league.clubId,
      eventType: "LEAGUE",
      eventId: leagueId,
      user,
      formData,
    });

    const teamSize = division.teamSize;
    let partner: Awaited<ReturnType<typeof findPartner>> | null = null;
    if (teamSize === 2 && partnerMode === "partner") {
      partner = await findPartner(partnerQuery, user.id);
      await assertFreeOfDivision(partner.id, divisionId, { tournament: false, label: division.name });
    }
    if (teamSize > 2) {
      // Larger league rosters are completed by the organizer from the teams page.
      await assertFreeOfDivision(user.id, divisionId, { tournament: false, label: division.name });
    }

    // DUPR+ members only: every player entering must hold PREMIUM_L1 (stale checks refresh first).
    if (league.duprPremiumOnly) {
      const gate = await checkDuprPremiumPlayers([
        { userId: user.id, name: `${user.firstName} ${user.lastName}`.trim() },
        ...(partner ? [{ userId: partner.id, name: `${partner.firstName} ${partner.lastName}`.trim() }] : []),
      ]);
      if (!gate.ok) throw new AppError(gate.message);
    }

    // Events that send results to DUPR: every player entering needs BASIC_L1 (checked when DUPR is on).
    if (league.duprSubmit) {
      const gate = await checkDuprBasicPlayers([
        { userId: user.id, name: `${user.firstName} ${user.lastName}`.trim() },
        ...(partner ? [{ userId: partner.id, name: `${partner.firstName} ${partner.lastName}`.trim() }] : []),
      ]);
      if (!gate.ok) throw new AppError(gate.message);
    }

    // Rating range for the division: checked now for a solo entry or a team with a partner;
    // solo teams and larger rosters are checked when the organizer completes the roster.
    if (division.ratingMin != null || division.ratingMax != null) {
      const category = ratingDisciplineForLeague(league.format);
      const disc = disciplineLabel(category);
      const primaryRating = disciplineRating({ dupr: user.duprConnection, profile: user.profile }, category);
      const partnerRating = partner ? disciplineRating({ dupr: partner.duprConnection, profile: partner.profile }, category) : null;
      const checkedNow = teamSize === 1 || (teamSize === 2 && !!partner);
      if (!checkedNow) {
        if (primaryRating == null) {
          throw new AppError(`Connect your DUPR account with a ${disc} rating before entering a division with a team rating range.`);
        }
      } else if (teamSize === 1) {
        if (primaryRating == null) {
          throw new AppError(`Connect your DUPR account with a ${disc} rating before entering a division with a team rating range.`);
        }
        const rangeError = ratingRangeError(primaryRating, division.ratingMin, division.ratingMax, ratingSubject(division.teamSize));
        if (rangeError) throw new AppError(`${rangeError} Choose another division.`);
      } else {
        if (primaryRating == null || partnerRating == null) {
          throw new AppError(`Both players need a connected DUPR account with a ${disc} rating before entering a division with a team rating range.`);
        }
        const rangeError = ratingRangeError((primaryRating + partnerRating) / 2, division.ratingMin, division.ratingMax);
        if (rangeError) throw new AppError(`${rangeError} Choose another division or partner.`);
      }
    }

    // Inter-club leagues: teams apply on behalf of a club. The commissioner approves or declines
    // each application; no payment is due until it is approved.
    if (league.format === "INTER_CLUB") {
      if (!clubIdInput) throw new AppError("Choose the club your team represents.");
      const club = await prisma.club.findUnique({ where: { id: clubIdInput }, select: { id: true, name: true } });
      if (!club) throw new AppError("Choose the club your team represents.");
      const membership = await prisma.clubMembership.findFirst({ where: { clubId: club.id, userId: user.id, status: "ACTIVE" }, select: { id: true } });
      if (!membership) throw new AppError("You can only apply for a club you belong to. Choose your own club, or join that club first.");
      const members: Array<{ userId: string; role: string }> = [{ userId: user.id, role: "CAPTAIN" }];
      if (partner) members.push({ userId: partner.id, role: "PARTNER" });
      const needsRoster = teamSize > 1 && !partner;
      const team = await prisma.team.create({
        data: { name: teamName, captainId: user.id, status: "APPLIED", leagueDivisionId: divisionId, clubId: club.id, members: { create: members } },
      });
      await prisma.leagueRegistration.create({
        data: { leagueId, divisionId, userId: user.id, teamId: team.id, status: "APPLIED", notes: needsRoster ? "Roster to be completed" : null },
      });
      await saveWaiverForEntry({
        waiver, acceptance, user, eventType: "LEAGUE", eventId: leagueId, eventName: league.name, divisionName: division.name,
        partnerIds: partner ? [partner.id] : [],
      });
      await prisma.notification.create({
        data: {
          userId: user.id, type: "REGISTRATION", title: "Application received",
          body: `Your team application for ${league.name} · ${division.name} was sent to the commissioner for review.`,
          link: "/my-leagues",
        },
      });
      if (league.commissionerId && league.commissionerId !== user.id) {
        await prisma.notification.create({
          data: {
            userId: league.commissionerId, type: "REGISTRATION", title: "New team application",
            body: `${teamName} (${club.name}) applied to ${league.name} · ${division.name}. Review it in Manage → Registrations.`,
            link: `/manage/leagues/${league.id}/registrations`,
          },
        });
      }
      revalidatePath("/my-leagues");
      revalidatePath(`/leagues/${league.slug}`);
      redirect("/my-leagues?notice=applied");
    }

    const activeCount = await prisma.leagueRegistration.count({
      where: { divisionId, status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } },
    });
    const full = activeCount >= division.maxTeams;
    let quote: RegistrationQuote | null = null;
    if (!full) {
      const priced = await quoteForEvent({ kind: "league", eventId: leagueId, codeText: discountCodeText });
      if (priced.codeProblem) throw new AppError(priced.codeProblem);
      quote = priced.quote;
    }
    const members: Array<{ userId: string; role: string }> = [{ userId: user.id, role: "CAPTAIN" }];
    if (partner) members.push({ userId: partner.id, role: "PARTNER" });
    const needsRoster = teamSize > 1 && !partner;

    const team = await prisma.team.create({
      data: {
        name: teamName,
        captainId: user.id,
        status: full ? "WAITLISTED" : "ACTIVE",
        leagueDivisionId: divisionId,
        members: { create: members },
      },
    });

    const saveWaiver = () =>
      saveWaiverForEntry({
        waiver,
        acceptance,
        user,
        eventType: "LEAGUE",
        eventId: leagueId,
        eventName: league.name,
        divisionName: division.name,
        partnerIds: partner ? [partner.id] : [],
      });

    if (full) {
      await prisma.leagueRegistration.create({
        data: {
          leagueId, divisionId, userId: user.id, teamId: team.id, status: "WAITLISTED",
          notes: needsRoster ? "Roster to be completed" : null,
        },
      });
      await saveWaiver();
      await prisma.notification.create({
        data: {
          userId: user.id, type: "REGISTRATION", title: "You're on the league waitlist",
          body: `${league.name} · ${division.name} is full. We'll notify you if a team spot opens.`,
          link: "/my-leagues",
        },
      });
      revalidatePath("/my-leagues");
      revalidatePath(`/leagues/${league.slug}`);
      redirect("/my-leagues?notice=waitlisted");
    }

    if (!quote) throw new AppError("We could not price this entry. Please try again.");
    if (quote.discountCodeId) {
      const claimed = await claimDiscountCode(quote.discountCodeId);
      if (!claimed) throw new AppError("That discount code has been used up. Remove it and try again.");
      claimedCodeId = quote.discountCodeId;
    }
    const status = quote.totalCents > 0 ? "PENDING_PAYMENT" : "CONFIRMED";
    const registration = await prisma.leagueRegistration.create({
      data: {
        leagueId, divisionId, userId: user.id, teamId: team.id, status,
        notes: needsRoster ? "Roster to be completed" : null,
      },
    });
    await saveWaiver();

    if (quote.totalCents > 0) {
      const payment = await createPendingPayment({
        userId: user.id,
        purpose: "LEAGUE_REGISTRATION",
        description: `${league.name} · ${division.name}`,
        amountCents: quote.totalCents,
        subtotalCents: quote.subtotalCents,
        discountCents: quote.discountCents,
        discountCode: quote.discountCode,
        discountCodeId: quote.discountCodeId,
        processingFeeCents: quote.processingFeeCents,
        passFees: quote.passFees,
        policyText: rulesAcceptanceText("league", league.name),
        policyAcceptedAt: new Date(),
        refundPolicyText: refundPolicySnapshotText(league.priceTiers),
        leagueRegistrationId: registration.id,
      });
      redirect(`/checkout/${payment.id}`);
    }

    await prisma.notification.create({
      data: {
        userId: user.id, type: "REGISTRATION", title: "League spot confirmed",
        body: `You're registered for ${league.name} · ${division.name}.`,
        link: "/my-leagues",
      },
    });
    revalidatePath("/my-leagues");
    revalidatePath(`/leagues/${league.slug}`);
    redirect("/my-leagues?notice=registered");
  } catch (error) {
    if (isRedirect(error)) throw error;
    if (claimedCodeId) await releaseDiscountCode(claimedCodeId).catch(() => null);
    if (error instanceof AppError) return fail(error.message);
    console.error("registerLeagueAction", error);
    return fail("We could not complete your league registration. Please try again.");
  }
}

/**
 * Single-night sign-up for a league season: the player picks one or more nights and pays the
 * drop-in fee for each night. One sign-up per player and division.
 */
export async function registerLeagueNightsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in to register. Your session may have expired.");

  const leagueId = String(formData.get("leagueId") || "");
  const divisionId = String(formData.get("divisionId") || "");
  const sessionIds = [...new Set(formData.getAll("sessionIds").map((v) => String(v)).filter(Boolean))];
  const agree = formData.get("agree") === "on";

  try {
    if (!agree) throw new AppError("Please agree to the league rules and refund policy before registering.");
    const league = await prisma.league.findUnique({
      where: { id: leagueId },
      include: {
        divisions: { where: { id: divisionId } },
        sessions: { orderBy: { sessionNumber: "asc" } },
      },
    });
    if (!league) throw new AppError("League not found.");
    const division = league.divisions[0];
    if (!division) throw new AppError("Choose a division to enter.");
    if (league.status !== "PUBLISHED") throw new AppError("Registration is not open for this league.");
    if (!league.nightSignupEnabled) throw new AppError("Single-night sign-ups are not open for this league.");
    const now = new Date();
    if (league.regClosesAt && now > league.regClosesAt) throw new AppError("Registration has closed for this league.");

    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const openIds = new Set(
      league.sessions.filter((s) => s.status !== "CANCELLED" && s.date >= todayStart).map((s) => s.id),
    );
    const chosen = league.sessions.filter((s) => sessionIds.includes(s.id) && openIds.has(s.id));
    if (chosen.length === 0) throw new AppError("Pick at least one league night.");
    if (chosen.length !== sessionIds.length) throw new AppError("One of those nights is not open for sign-up. Refresh the page and pick again.");

    // DUPR+ members only: single-night players also need PREMIUM_L1.
    if (league.duprPremiumOnly) {
      const gate = await checkDuprPremiumPlayers([{ userId: user.id, name: `${user.firstName} ${user.lastName}`.trim() }]);
      if (!gate.ok) throw new AppError(gate.message);
    }

    // Events that send results to DUPR: single-night players also need BASIC_L1 (checked when DUPR is on).
    if (league.duprSubmit) {
      const gate = await checkDuprBasicPlayers([{ userId: user.id, name: `${user.firstName} ${user.lastName}`.trim() }]);
      if (!gate.ok) throw new AppError(gate.message);
    }

    // A whole-season entry already covers every night in this division.
    const seasonEntry = await prisma.leagueRegistration.findUnique({
      where: { divisionId_userId: { divisionId, userId: user.id } },
    });
    if (seasonEntry && !["CANCELLED", "DECLINED"].includes(seasonEntry.status)) {
      throw new AppError("You already have a whole-season entry in this division. Check My leagues to view it.");
    }
    const existingSignup = await prisma.leagueNightSignup.findUnique({
      where: { divisionId_userId: { divisionId, userId: user.id } },
      include: { payments: { where: { status: "PENDING" }, select: { id: true }, take: 1 } },
    });
    // Block a new sign-up only for a confirmed one or one with an open checkout. A cancelled one,
    // or one left without a pending payment, can be replaced with a new pick.
    const hasOpenCheckout = existingSignup?.status === "PENDING_PAYMENT" && existingSignup.payments.length > 0;
    if (existingSignup && (existingSignup.status === "CONFIRMED" || hasOpenCheckout)) {
      throw new AppError("You already have single-night sign-ups in this division. Check My leagues to view them.");
    }

    // Rating range for the division. A single-night player signs up as an individual:
    // - In any division with a rating range, they need a connected official DUPR rating.
    // - In a singles division (team size 1) the range applies to their own rating, so the
    //   range check is the same as for a whole-season singles entry.
    // - In a team division the range applies to a team's full-roster average. A single-night
    //   player has no roster, so the range is not checked on one player.
    if (division.ratingMin != null || division.ratingMax != null) {
      const category = ratingDisciplineForLeague(league.format);
      const disc = disciplineLabel(category);
      const primaryRating = disciplineRating({ dupr: user.duprConnection, profile: user.profile }, category);
      if (primaryRating == null) {
        throw new AppError(`Connect your DUPR account with a ${disc} rating before signing up for single nights in a division with a rating range.`);
      }
      if (division.teamSize === 1) {
        const rangeError = ratingRangeError(primaryRating, division.ratingMin, division.ratingMax, ratingSubject(division.teamSize));
        if (rangeError) throw new AppError(`${rangeError} Choose another division.`);
      }
    }

    const { waiver, acceptance } = await waiverCheck({
      required: league.waiverRequired,
      clubId: league.clubId,
      eventType: "LEAGUE",
      eventId: leagueId,
      user,
      formData,
    });

    const quote = nightSignupQuote({ dropInFeeCents: league.dropInFeeCents, nightCount: chosen.length, passFees: league.passFees });
    const status = quote.totalCents > 0 ? "PENDING_PAYMENT" : "CONFIRMED";
    const pickData = { create: chosen.map((s) => ({ sessionId: s.id })) };
    const data = { leagueId, divisionId, userId: user.id, status, totalCents: quote.totalCents };
    // A cancelled sign-up can be replaced with a new pick.
    const signup = existingSignup
      ? await prisma.leagueNightSignup.update({
          where: { id: existingSignup.id },
          data: { ...data, picks: { deleteMany: {}, ...pickData } },
        })
      : await prisma.leagueNightSignup.create({ data: { ...data, picks: pickData } });

    await saveWaiverForEntry({
      waiver,
      acceptance,
      user,
      eventType: "LEAGUE",
      eventId: leagueId,
      eventName: league.name,
      divisionName: division.name,
      partnerIds: [],
    });

    const nightWord = chosen.length === 1 ? "night" : "nights";
    if (quote.totalCents > 0) {
      const payment = await createPendingPayment({
        userId: user.id,
        purpose: "LEAGUE_NIGHT",
        description: `${league.name} · ${division.name} · ${chosen.length} single ${nightWord}`,
        amountCents: quote.totalCents,
        subtotalCents: quote.entryCents,
        discountCents: 0,
        discountCode: null,
        discountCodeId: null,
        processingFeeCents: quote.processingFeeCents,
        passFees: league.passFees,
        policyText: rulesAcceptanceText("league", league.name),
        policyAcceptedAt: new Date(),
        refundPolicyText: "Single nights: full refund if you cancel before the first night you picked starts.",
        leagueNightSignupId: signup.id,
      });
      redirect(`/checkout/${payment.id}`);
    }

    await prisma.notification.create({
      data: {
        userId: user.id, type: "REGISTRATION", title: "Night sign-ups confirmed",
        body: `You're signed up for ${chosen.length} single ${nightWord} in ${league.name} · ${division.name}.`,
        link: "/my-leagues",
      },
    });
    revalidatePath("/my-leagues");
    revalidatePath(`/leagues/${league.slug}`);
    redirect("/my-leagues?notice=nights");
  } catch (error) {
    if (isRedirect(error)) throw error;
    if (error instanceof AppError) return fail(error.message);
    console.error("registerLeagueNightsAction", error);
    return fail("We could not complete your night sign-up. Please try again.");
  }
}

/**
 * Price preview for the register form. The form sends the code text and division;
 * prices, tiers and code limits always come from the database.
 */
export async function quoteRegistrationAction(
  kind: "tournament" | "league",
  eventId: string,
  divisionId: string,
  codeText: string,
): Promise<{ ok: boolean; message?: string; quote: RegistrationQuote | null }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "Please sign in again.", quote: null };
  try {
    if (kind === "tournament") {
      const division = await prisma.division.findUnique({
        where: { id: divisionId },
        select: { id: true, tournamentId: true, entryFeeCents: true },
      });
      if (!division || division.tournamentId !== eventId) return { ok: false, message: "Choose a division to enter.", quote: null };
      const { quote, codeProblem } = await quoteForEvent({
        kind: "tournament",
        eventId,
        divisionFeeCents: division.entryFeeCents,
        codeText,
      });
      if (codeProblem) return { ok: false, message: codeProblem, quote };
      return { ok: true, quote };
    }
    const division = await prisma.leagueDivision.findUnique({
      where: { id: divisionId },
      select: { id: true, leagueId: true },
    });
    if (!division || division.leagueId !== eventId) return { ok: false, message: "Choose a division to enter.", quote: null };
    const { quote, codeProblem } = await quoteForEvent({ kind: "league", eventId, codeText });
    if (codeProblem) return { ok: false, message: codeProblem, quote };
    return { ok: true, quote };
  } catch (error) {
    console.error("quoteRegistrationAction", error);
    return { ok: false, message: "Could not check that code. Please try again.", quote: null };
  }
}
