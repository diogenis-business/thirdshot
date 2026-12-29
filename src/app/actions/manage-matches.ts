"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { completeMatch, reopenMatch, startMatch, syncLeagueSessionStatus } from "@/lib/matches";
import { notifyCourtCall } from "@/lib/court-calls";
import { toConsoleMatch } from "@/lib/match-console-data";
import { courtCallReport } from "@/lib/match-console";
import { isTieDivision, saveTieResult, tieGameTemplates, type TieGameInput } from "@/lib/team-ties";
import { parseScoreGames } from "@/lib/score-input";
import { AppError, assertCanManageLeague, assertCanManageTournament } from "@/lib/rbac";
import { fail, ok, type ActionState } from "@/lib/action-state";
import type { CurrentUser } from "@/lib/auth";

function isRedirectError(error: unknown) {
  const digest = (error as { digest?: string } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}

function bust() {
  revalidatePath("/", "layout");
}

/** Request origin for email links (APP_URL still wins when it is set). */
async function requestOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  if (!host) return "";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}

async function loadMatchForUser(matchId: string, user: CurrentUser) {
  const match = await prisma.match.findUnique({ where: { id: matchId }, include: { tournament: true, league: true } });
  if (!match) throw new AppError("Match not found.");
  if (match.tournament) await assertCanManageTournament(user, match.tournament);
  else if (match.league) await assertCanManageLeague(user, match.league);
  else throw new AppError("This match is not linked to a tournament or league.");
  return match;
}

async function resolveCourtId(courtIdRaw: string, clubId: string): Promise<string | null> {
  if (!courtIdRaw) return null;
  const court = await prisma.court.findUnique({ where: { id: courtIdRaw } });
  if (!court || court.clubId !== clubId) throw new AppError("Choose a court that belongs to this club.");
  if (court.status !== "ACTIVE") throw new AppError(`${court.name} is marked ${court.status.toLowerCase()}. Pick an active court or update the court first.`);
  return court.id;
}

function parseOptionalDateTime(raw: string): Date | null {
  if (!raw) return null;
  const d = new Date(raw.length === 16 ? `${raw}:00.000Z` : raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function saveMatchScheduleAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const matchId = String(formData.get("matchId") || "");
  const courtIdRaw = String(formData.get("courtId") || "");
  const scheduledRaw = String(formData.get("scheduledAt") || "");
  const sessionIdRaw = String(formData.get("sessionId") || "");
  try {
    const match = await loadMatchForUser(matchId, user);
    const clubId = match.tournament?.clubId ?? match.league?.clubId ?? "";
    if (match.status === "COMPLETED" || match.status === "CANCELLED") return fail("Completed or cancelled matches cannot be rescheduled.");
    const courtId = await resolveCourtId(courtIdRaw, clubId);
    const scheduledAt = parseOptionalDateTime(scheduledRaw);
    if (scheduledRaw && !scheduledAt) return fail("Enter a valid date and time, or leave it blank.");
    let sessionId: string | null | undefined = undefined;
    if (match.leagueId) {
      if (sessionIdRaw) {
        const session = await prisma.leagueSession.findUnique({ where: { id: sessionIdRaw } });
        if (!session || session.leagueId !== match.leagueId) return fail("Choose a session from this league.");
        sessionId = session.id;
        if (!scheduledRaw && session.date) {
          await prisma.match.update({ where: { id: matchId }, data: { courtId, scheduledAt: session.date, leagueSessionId: sessionId } });
          bust();
          return ok("Court and session saved. Time defaults to the session date.");
        }
      } else if (sessionIdRaw === "") {
        sessionId = null;
      }
    }
    await prisma.match.update({
      where: { id: matchId },
      data: {
        courtId,
        scheduledAt,
        ...(sessionId !== undefined ? { leagueSessionId: sessionId } : {}),
      },
    });
    bust();
    return ok("Match schedule saved.");
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("saveMatchScheduleAction", error);
    return fail("Could not save the match schedule.");
  }
}

export async function startMatchAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const matchId = String(formData.get("matchId") || "");
  try {
    const match = await loadMatchForUser(matchId, user);
    await startMatch(matchId);
    if (match.tournamentId) {
      await prisma.tournament.updateMany({
        where: { id: match.tournamentId, status: { in: ["PUBLISHED", "REGISTRATION_CLOSED"] } },
        data: { status: "IN_PROGRESS" },
      });
    }
    if (match.leagueId) {
      await prisma.league.updateMany({
        where: { id: match.leagueId, status: { in: ["PUBLISHED", "REGISTRATION_CLOSED"] } },
        data: { status: "IN_PROGRESS" },
      });
    }
    if (match.leagueSessionId) {
      await prisma.leagueSession.updateMany({ where: { id: match.leagueSessionId, status: "SCHEDULED" }, data: { status: "IN_PROGRESS" } });
    }
    bust();
    let notice = "Match marked in progress. Enter scores when the games finish.";
    // A match that already has a court sends the same court call as the console: an in-app
    // notice for every roster player on both teams, plus an email copy when Resend is set up.
    if (match.courtId) {
      const row = await prisma.match.findUnique({
        where: { id: matchId },
        include: {
          court: { select: { name: true } },
          teamA: { include: { members: { select: { role: true, user: { select: { id: true, firstName: true, lastName: true } } } } } },
          teamB: { include: { members: { select: { role: true, user: { select: { id: true, firstName: true, lastName: true } } } } } },
          division: { select: { name: true, sortOrder: true } },
          leagueDivision: { select: { name: true, sortOrder: true } },
        },
      });
      if (row?.court) {
        const division = row.division ?? row.leagueDivision ?? undefined;
        const eventName = match.tournament?.name ?? match.league?.name ?? "your event";
        const outcome = await notifyCourtCall({
          match: toConsoleMatch(row, division),
          courtName: row.court.name,
          eventName,
          origin: await requestOrigin(),
        });
        notice = `Match marked in progress on ${row.court.name}. Enter scores when the games finish.`;
        notice += outcome.failed ? " Player notices could not be sent." : courtCallReport(outcome);
      }
    }
    // Return to the match page with the notice in the link so the message stays on screen
    // after the Start match form is replaced by the live match view.
    redirect(`/manage/matches/${matchId}?notice=${encodeURIComponent(notice)}`);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) return fail(error.message);
    console.error("startMatchAction", error);
    return fail(error instanceof Error ? error.message : "Could not start the match.");
  }
}

export async function submitScoreAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const matchId = String(formData.get("matchId") || "");
  try {
    const match = await loadMatchForUser(matchId, user);
    if (!match.teamAId || !match.teamBId) return fail("Both teams must be assigned before entering a score.");
    if (match.status === "CANCELLED") return fail("This match is cancelled.");
    const bestOf = match.bestOf === 3 || match.bestOf === 5 ? match.bestOf : 1;
    const parsed = parseScoreGames(formData, bestOf);
    if (!parsed.ok) return fail(parsed.error);
    const result = await completeMatch(matchId, parsed.games, {
      notify: true,
      enteredBy: { userId: user.id, source: "STAFF" },
    });
    await syncLeagueSessionStatus(match.leagueSessionId);
    bust();
    return ok(`${result.winnerName} wins. Result saved, advancement applied and players notified.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("submitScoreAction", error);
    return fail(error instanceof Error ? error.message : "Could not save the score.");
  }
}

export async function saveTieResultAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const matchId = String(formData.get("matchId") || "");
  try {
    const match = await loadMatchForUser(matchId, user);
    if (!match.leagueDivisionId) return fail("This match is not a league division match.");
    const division = await prisma.leagueDivision.findUnique({ where: { id: match.leagueDivisionId } });
    if (!division || !isTieDivision(division)) return fail("This match is not a team tie.");
    const templates = tieGameTemplates(division);
    const inputs: TieGameInput[] = [];
    for (const t of templates) {
      const n = t.gameNumber;
      const readScore = (key: string): { ok: true; value: number | null } | { ok: false; error: string } => {
        const raw = String(formData.get(key) ?? "").trim();
        if (!raw) return { ok: true, value: null };
        const value = Number(raw);
        if (!Number.isInteger(value) || value < 0) return { ok: false, error: `${t.label}: enter whole numbers of zero or more.` };
        return { ok: true, value };
      };
      const a = readScore(`g${n}_A`);
      if (!a.ok) return fail(a.error);
      const b = readScore(`g${n}_B`);
      if (!b.ok) return fail(b.error);
      inputs.push({
        gameNumber: n,
        teamAScore: a.value,
        teamBScore: b.value,
        teamAPlayer1Id: String(formData.get(`g${n}_a1`) || "") || null,
        teamAPlayer2Id: String(formData.get(`g${n}_a2`) || "") || null,
        teamBPlayer1Id: String(formData.get(`g${n}_b1`) || "") || null,
        teamBPlayer2Id: String(formData.get(`g${n}_b2`) || "") || null,
      });
    }
    const result = await saveTieResult(matchId, inputs, { enteredBy: { userId: user.id, source: "STAFF" } });
    await syncLeagueSessionStatus(match.leagueSessionId);
    bust();
    if (!result.completed) return ok("Lineups saved. The tie is still open. Enter scores when the games finish.");
    return ok(`${result.winnerName} wins the tie ${result.aWins}–${result.bWins}${result.decidedByDreamBreaker ? " after the DreamBreaker" : ""}. Result saved and advancement applied.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("saveTieResultAction", error);
    return fail(error instanceof Error ? error.message : "Could not save the tie.");
  }
}

export async function reopenMatchAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const matchId = String(formData.get("matchId") || "");
  try {
    const match = await loadMatchForUser(matchId, user);
    await reopenMatch(matchId);
    await syncLeagueSessionStatus(match.leagueSessionId, true);
    bust();
    return ok("Match reopened. The result and downstream bracket slots were cleared.");
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("reopenMatchAction", error);
    return fail(error instanceof Error ? error.message : "Could not reopen the match.");
  }
}

export async function deleteScheduledMatchAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const matchId = String(formData.get("matchId") || "");
  const nextRaw = String(formData.get("next") || "/manage");
  const next = nextRaw.startsWith("/manage") ? nextRaw.split("?")[0] : "/manage";
  try {
    const match = await loadMatchForUser(matchId, user);
    if (match.bracketId) redirect(`${next}?error=` + encodeURIComponent("Bracket matches are removed by resetting the draw, not one by one."));
    if (match.status !== "SCHEDULED" || match.winnerTeamId) redirect(`${next}?error=` + encodeURIComponent("Only unplayed scheduled matches can be deleted."));
    await prisma.match.delete({ where: { id: matchId } });
    bust();
    redirect(`${next}?notice=` + encodeURIComponent("Scheduled match deleted."));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) redirect(`${next}?error=` + encodeURIComponent(error.message));
    console.error("deleteScheduledMatchAction", error);
    redirect(`${next}?error=` + encodeURIComponent("Could not delete the match."));
  }
}

export async function createTournamentMatchAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const tournamentId = String(formData.get("tournamentId") || "");
  const divisionId = String(formData.get("divisionId") || "");
  const teamAId = String(formData.get("teamAId") || "");
  const teamBId = String(formData.get("teamBId") || "");
  const round = Number(formData.get("round") || 1);
  const roundName = String(formData.get("roundName") || "").trim().slice(0, 60) || "Manual match";
  const scheduledAt = parseOptionalDateTime(String(formData.get("scheduledAt") || ""));
  const courtIdRaw = String(formData.get("courtId") || "");
  const bestOf = Number(formData.get("bestOf") || 1);
  try {
    const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId } });
    if (!tournament) return fail("Tournament not found.");
    await assertCanManageTournament(user, tournament);
    const division = await prisma.division.findUnique({ where: { id: divisionId }, include: { teams: true } });
    if (!division || division.tournamentId !== tournamentId) return fail("Choose a division from this tournament.");
    if (!teamAId || !teamBId) return fail("Choose both teams for the match.");
    if (teamAId === teamBId) return fail("A team cannot play itself.");
    const ids = new Set(division.teams.filter((t) => t.status === "ACTIVE").map((t) => t.id));
    if (!ids.has(teamAId) || !ids.has(teamBId)) return fail("Both teams must be active teams in this division.");
    if (!Number.isInteger(round) || round < 1 || round > 99) return fail("Round must be a whole number between 1 and 99.");
    if (![1, 3, 5].includes(bestOf)) return fail("Best-of must be 1, 3 or 5.");
    if (String(formData.get("scheduledAt") || "") && !scheduledAt) return fail("Enter a valid scheduled date and time, or leave it blank.");
    const courtId = await resolveCourtId(courtIdRaw, tournament.clubId);
    const agg = await prisma.match.aggregate({ where: { divisionId }, _max: { matchNumber: true } });
    const created = await prisma.match.create({
      data: {
        tournamentId, divisionId, bracketType: "ROUND_ROBIN", round, matchNumber: (agg._max.matchNumber ?? 0) + 1,
        roundName, poolName: "Manual schedule", bestOf, courtId, scheduledAt, status: "SCHEDULED", teamAId, teamBId,
      },
    });
    if (["PUBLISHED", "REGISTRATION_CLOSED"].includes(tournament.status)) {
      await prisma.tournament.update({ where: { id: tournamentId }, data: { status: "IN_PROGRESS" } });
    }
    bust();
    return ok(`Manual match #${created.matchNumber} created.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("createTournamentMatchAction", error);
    return fail("Could not create the manual match.");
  }
}

export async function createLeagueMatchAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const leagueId = String(formData.get("leagueId") || "");
  const divisionId = String(formData.get("divisionId") || "");
  const teamAId = String(formData.get("teamAId") || "");
  const teamBId = String(formData.get("teamBId") || "");
  const sessionIdRaw = String(formData.get("sessionId") || "");
  const scheduledRaw = String(formData.get("scheduledAt") || "");
  const scheduledAt = parseOptionalDateTime(scheduledRaw);
  const courtIdRaw = String(formData.get("courtId") || "");
  const bestOf = Number(formData.get("bestOf") || 1);
  try {
    const league = await prisma.league.findUnique({ where: { id: leagueId } });
    if (!league) return fail("League not found.");
    await assertCanManageLeague(user, league);
    const division = await prisma.leagueDivision.findUnique({ where: { id: divisionId }, include: { teams: true } });
    if (!division || division.leagueId !== leagueId) return fail("Choose a division from this league.");
    if (!teamAId || !teamBId) return fail("Choose both teams for the match.");
    if (teamAId === teamBId) return fail("A team cannot play itself.");
    const ids = new Set(division.teams.filter((t) => t.status === "ACTIVE").map((t) => t.id));
    if (!ids.has(teamAId) || !ids.has(teamBId)) return fail("Both teams must be active teams in this division.");
    if (![1, 3, 5].includes(bestOf)) return fail("Best-of must be 1, 3 or 5.");
    if (scheduledRaw && !scheduledAt) return fail("Enter a valid scheduled date and time, or leave it blank.");
    let sessionId: string | null = null;
    let sessionDate: Date | null = null;
    let round = 1;
    if (sessionIdRaw) {
      const session = await prisma.leagueSession.findUnique({ where: { id: sessionIdRaw } });
      if (!session || session.leagueId !== leagueId) return fail("Choose a session from this league.");
      sessionId = session.id;
      sessionDate = session.date;
      round = session.sessionNumber || 1;
    } else {
      const agg = await prisma.match.aggregate({ where: { leagueId }, _max: { round: true, matchNumber: true } });
      round = (agg._max.round ?? 0) + 1;
    }
    const courtId = await resolveCourtId(courtIdRaw, league.clubId);
    const agg = await prisma.match.aggregate({ where: { leagueId }, _max: { matchNumber: true } });
    const created = await prisma.match.create({
      data: {
        leagueId, leagueDivisionId: divisionId, leagueSessionId: sessionId, bracketType: "ROUND_ROBIN", round,
        matchNumber: (agg._max.matchNumber ?? 0) + 1, roundName: "Manual match", bestOf, courtId,
        scheduledAt: scheduledAt ?? sessionDate, status: "SCHEDULED", teamAId, teamBId,
      },
    });
    if (["PUBLISHED", "REGISTRATION_CLOSED"].includes(league.status)) {
      await prisma.league.update({ where: { id: leagueId }, data: { status: "IN_PROGRESS" } });
    }
    bust();
    return ok(`Manual match #${created.matchNumber} created.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("createLeagueMatchAction", error);
    return fail("Could not create the manual match.");
  }
}
