import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { validateMatchScores, type GameScore, type ScoringRules } from "./scoring";
import { teamDisplayName } from "./team-utils";
import { autoAssignTournament } from "./court-calls";
import { autoSendMatchToDupr } from "./dupr-server";

type MatchWithContext = Prisma.MatchGetPayload<{
  include: {
    division: true;
    league: true;
    teamA: { include: { members: { include: { user: true } } } };
    teamB: { include: { members: { include: { user: true } } } };
    tournament: true;
  };
}>;

const contextInclude = {
  division: true,
  league: true,
  tournament: true,
  teamA: { include: { members: { include: { user: true } } } },
  teamB: { include: { members: { include: { user: true } } } },
} satisfies Prisma.MatchInclude;

export function rulesForMatch(match: {
  bestOf: number;
  division?: { gamesTo: number; winBy: number; pointsCap: number | null } | null;
  league?: { gamesTo: number; winBy: number; pointsCap: number | null } | null;
}): ScoringRules {
  const source = match.division || match.league;
  return {
    bestOf: match.bestOf || 1,
    gamesTo: source?.gamesTo ?? 11,
    winBy: source?.winBy ?? 2,
    pointsCap: source?.pointsCap ?? null,
  };
}

async function advanceSlot(
  tx: Prisma.TransactionClient,
  targetId: string | null | undefined,
  slot: string | null,
  teamId: string | null,
) {
  if (!targetId || !teamId || (slot !== "A" && slot !== "B")) return;
  await tx.match.update({
    where: { id: targetId },
    data: slot === "A" ? { teamAId: teamId } : { teamBId: teamId },
  });
}

/**
 * Validate and save a result, advance the winner/loser, create a bracket reset
 * when needed, update tournament/league state, and propagate byes.
 */
export async function completeMatch(
  matchId: string,
  rawGames: Array<Partial<GameScore>>,
  opts: { notify?: boolean; enteredBy?: { userId: string; source: "PLAYER" | "STAFF" } } = {},
): Promise<{ winnerTeamId: string; winnerName: string }> {
  const match = (await prisma.match.findUnique({
    where: { id: matchId },
    include: contextInclude,
  })) as MatchWithContext | null;
  if (!match) throw new Error("Match not found.");
  if (!match.teamAId || !match.teamBId) throw new Error("Both teams must be assigned before a score can be entered.");
  if (match.teamAId === match.teamBId) throw new Error("A team cannot play itself.");

  const eventStatus = match.tournament?.status ?? match.league?.status;
  if (!["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS"].includes(eventStatus || "")) {
    throw new Error("This event is not open for scoring.");
  }

  const rules = rulesForMatch(match);
  const result = validateMatchScores(rules, rawGames);
  if (!result.ok) throw new Error(result.error);

  const teamAId = match.teamAId;
  const teamBId = match.teamBId;
  const winnerTeamId = result.winner === "A" ? teamAId : teamBId;
  const loserTeamId = result.winner === "A" ? teamBId : teamAId;

  await prisma.$transaction(async (tx) => {
    await tx.matchGame.deleteMany({ where: { matchId } });
    await tx.matchGame.createMany({
      data: result.games.map((g, i) => ({
        matchId,
        gameNumber: i + 1,
        teamAScore: g.teamAScore,
        teamBScore: g.teamBScore,
      })),
    });
    await tx.match.update({
      where: { id: matchId },
      data: {
        status: "COMPLETED",
        winnerTeamId,
        completedAt: new Date(),
        scoreSource: opts.enteredBy?.source ?? null,
        scoreEnteredById: opts.enteredBy?.userId ?? null,
      },
    });

    await advanceSlot(tx, match.nextMatchId, match.nextMatchSlot, winnerTeamId);
    await advanceSlot(tx, match.loserNextMatchId, match.loserNextMatchSlot, loserTeamId);

    // True double elimination: if the losers-side finalist wins the first grand
    // final, a winner-take-all reset match is created.
    if (
      match.bracketType === "GRAND_FINAL" &&
      winnerTeamId === match.teamBId &&
      match.teamAId !== match.teamBId &&
      match.divisionId
    ) {
      const existingReset = await tx.match.findFirst({
        where: { bracketId: match.bracketId, bracketType: "GRAND_FINAL_RESET" },
      });
      if (!existingReset) {
        await tx.match.create({
          data: {
            tournamentId: match.tournamentId,
            divisionId: match.divisionId,
            bracketId: match.bracketId,
            bracketType: "GRAND_FINAL_RESET",
            round: match.round + 1,
            matchNumber: 2,
            bestOf: match.bestOf,
            teamAId: match.teamAId,
            teamBId: match.teamBId,
            status: "SCHEDULED",
          },
        });
      }
    }

    if (match.tournamentId) {
      await tx.tournament.updateMany({
        where: { id: match.tournamentId, status: { in: ["PUBLISHED", "REGISTRATION_CLOSED"] } },
        data: { status: "IN_PROGRESS" },
      });
    }
    if (match.leagueId) {
      await tx.league.updateMany({
        where: { id: match.leagueId, status: { in: ["PUBLISHED", "REGISTRATION_CLOSED"] } },
        data: { status: "IN_PROGRESS" },
      });
    }
  });

  if (match.divisionId) await propagateTournamentDivision(match.divisionId);

  const winnerName = teamDisplayName(result.winner === "A" ? match.teamA : match.teamB);
  if (opts.notify) {
    const userLinks = match.tournament
      ? `/tournaments/${match.tournament.slug}/brackets`
      : match.league
        ? `/leagues/${match.league.slug}?tab=schedule`
        : "/my-matches";
    const title = match.tournament?.name ?? match.league?.name ?? "Match result";
    const recipients = [
      ...(match.teamA?.members || []),
      ...(match.teamB?.members || []),
    ].map((m) => m.userId);
    await prisma.notification.createMany({
      data: [...new Set(recipients)].map((userId) => ({
        userId,
        type: "MATCH_RESULT",
        title: `${winnerName} wins`,
        body: `${title} · ${result.games.map((g) => `${g.teamAScore}–${g.teamBScore}`).join(", ")}`,
        link: userLinks,
      })),
    });
  }

  // Match-day console: when auto-assign is on for this tournament, fill the court that just freed.
  if (match.tournamentId) {
    const auto = await prisma.tournament.findUnique({ where: { id: match.tournamentId }, select: { autoAssign: true } });
    if (auto?.autoAssign) {
      try {
        await autoAssignTournament(match.tournamentId);
      } catch (error) {
        console.error("autoAssignTournament after result", error);
      }
    }
  }

  // DUPR: send or update the result when DUPR is on and the event is switched on.
  // A DUPR problem is saved on the submission and never blocks the local result.
  await autoSendMatchToDupr(matchId);

  return { winnerTeamId, winnerName };
}

/** Keep a league session in step with its matches: live when one starts, complete when all finish. */
export async function syncLeagueSessionStatus(sessionId: string | null | undefined, reopen = false) {
  if (!sessionId) return;
  if (reopen) {
    await prisma.leagueSession.updateMany({ where: { id: sessionId, status: "COMPLETED" }, data: { status: "IN_PROGRESS" } });
    return;
  }
  const matches = await prisma.match.findMany({ where: { leagueSessionId: sessionId }, select: { status: true } });
  if (matches.length === 0) return;
  const active = matches.filter((m) => m.status !== "CANCELLED");
  if (active.length > 0 && active.every((m) => m.status === "COMPLETED")) {
    await prisma.leagueSession.update({ where: { id: sessionId }, data: { status: "COMPLETED" } }).catch(() => null);
  } else if (active.some((m) => m.status === "IN_PROGRESS")) {
    await prisma.leagueSession.updateMany({ where: { id: sessionId, status: "SCHEDULED" }, data: { status: "IN_PROGRESS" } });
  }
}

/** Mark a scheduled match as in progress (does not accept scores yet). Starts the court timer. */
export async function startMatch(matchId: string) {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) throw new Error("Match not found.");
  if (match.status !== "SCHEDULED") throw new Error("Only scheduled matches can be started.");
  if (!match.teamAId || !match.teamBId) throw new Error("Both teams must be assigned before starting.");
  await prisma.match.update({ where: { id: matchId }, data: { status: "IN_PROGRESS", startedAt: match.startedAt ?? new Date() } });
  return match;
}

/**
 * Reopen a completed match for correction. Blocked when a downstream match has
 * already started or finished, so bracket integrity is never silently broken.
 */
export async function reopenMatch(matchId: string): Promise<void> {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    include: { tournament: true, league: true, tieGames: { select: { id: true } } },
  });
  if (!match) throw new Error("Match not found.");
  if (match.status !== "COMPLETED") throw new Error("Only completed matches can be reopened.");
  if (match.tournament?.status === "COMPLETED" || match.league?.status === "COMPLETED") {
    throw new Error("Reopen the event from its results page before editing a match.");
  }
  if (match.bracketType === "GRAND_FINAL") {
    const reset = await prisma.match.findFirst({
      where: { bracketId: match.bracketId, bracketType: "GRAND_FINAL_RESET" },
    });
    if (reset) throw new Error("This grand final already has a reset match. Reopen the reset match first.");
  }

  const downstreamIds = [match.nextMatchId, match.loserNextMatchId].filter(Boolean) as string[];
  if (downstreamIds.length > 0) {
    const started = await prisma.match.count({
      where: { id: { in: downstreamIds }, status: { not: "SCHEDULED" } },
    });
    if (started > 0) throw new Error("A later match has already started. Reopen matches in reverse order.");
  }

  await prisma.$transaction(async (tx) => {
    const data: Prisma.MatchUncheckedUpdateInput = {
      status: "SCHEDULED",
      winnerTeamId: null,
      completedAt: null,
    };
    if (match.nextMatchId) {
      data.nextMatchId = match.nextMatchId;
    }
    await tx.match.update({
      where: { id: matchId },
      data: { status: "SCHEDULED", winnerTeamId: null, completedAt: null, startedAt: null, scoreSource: null, scoreEnteredById: null },
    });
    await tx.matchGame.deleteMany({ where: { matchId } });
    // Team ties keep their lineups but clear the game scores so the tie can be scored again.
    if (match.tieGames.length > 0) {
      await tx.tieGame.updateMany({ where: { matchId }, data: { teamAScore: null, teamBScore: null, status: "SCHEDULED" } });
    }

    if (match.nextMatchId) {
      const target = await tx.match.findUnique({ where: { id: match.nextMatchId } });
      if (target) {
        await tx.match.update({
          where: { id: target.id },
          data: match.nextMatchSlot === "A" ? { teamAId: null } : { teamBId: null },
        });
      }
    }
    if (match.loserNextMatchId) {
      const target = await tx.match.findUnique({ where: { id: match.loserNextMatchId } });
      if (target) {
        await tx.match.update({
          where: { id: target.id },
          data: match.loserNextMatchSlot === "A" ? { teamAId: null } : { teamBId: null },
        });
      }
    }
    if (match.divisionId) {
      await tx.division.update({ where: { id: match.divisionId }, data: { status: "OPEN" } }).catch(() => null);
    }
  });

  if (match.divisionId) await propagateTournamentDivision(match.divisionId);
}

/**
 * Auto-complete byes and cancel empty bracket slots. Runs after every draw
 * generation and every completion/reopen.
 */
export async function propagateTournamentDivision(divisionId: string): Promise<void> {
  for (let pass = 0; pass < 100; pass++) {
    const matches = await prisma.match.findMany({
      where: { divisionId, bracketId: { not: null } },
      orderBy: [{ round: "asc" }, { matchNumber: "asc" }],
    });
    let changed = false;

    for (const m of matches) {
      if (m.status !== "SCHEDULED") continue;
      if (!["WINNERS", "LOSERS", "PLAYOFF"].includes(m.bracketType)) continue;

      // A slot is fed by the winner of another match (nextMatch) or by its loser
      // (loserNext, used by the losers bracket). Both count as feeders.
      const feeders = (slot: "A" | "B") => [
        ...matches.filter((x) => x.nextMatchId === m.id && x.nextMatchSlot === slot),
        ...matches.filter((x) => x.loserNextMatchId === m.id && x.loserNextMatchSlot === slot),
      ];
      const isSettled = (f: { status: string }) => f.status === "COMPLETED" || f.status === "CANCELLED";
      const resolvedA = m.teamAId != null || feeders("A").every(isSettled);
      const resolvedB = m.teamBId != null || feeders("B").every(isSettled);
      if (!resolvedA || !resolvedB) continue;
      if (m.teamAId && m.teamBId) continue;

      if (!m.teamAId && !m.teamBId) {
        await prisma.match.update({ where: { id: m.id }, data: { status: "CANCELLED" } });
        m.status = "CANCELLED";
        changed = true;
        continue;
      }

      const winnerTeamId = m.teamAId || m.teamBId;
      await prisma.match.update({
        where: { id: m.id },
        data: { status: "COMPLETED", winnerTeamId, completedAt: new Date() },
      });
      m.status = "COMPLETED";
      m.winnerTeamId = winnerTeamId;

      if (m.nextMatchId && winnerTeamId) {
        await prisma.match.update({
          where: { id: m.nextMatchId },
          data: m.nextMatchSlot === "A" ? { teamAId: winnerTeamId } : { teamBId: winnerTeamId },
        });
        const target = matches.find((x) => x.id === m.nextMatchId);
        if (target) {
          if (m.nextMatchSlot === "A") target.teamAId = winnerTeamId;
          else target.teamBId = winnerTeamId;
        }
      }
      changed = true;
    }

    if (!changed) break;
  }

  await syncDivisionCompletion(divisionId);
}

async function syncDivisionCompletion(divisionId: string) {
  const division = await prisma.division.findUnique({
    where: { id: divisionId },
    include: { brackets: { select: { stage: true } } },
  });
  if (!division) return;
  if (division.format === "POOL_PLAY" && !division.brackets.some((b) => b.stage === "PLAYOFF")) {
    return;
  }
  const matches = await prisma.match.findMany({
    where: { divisionId, bracketId: { not: null } },
    select: { status: true, bracketType: true },
  });
  if (matches.length === 0) return;
  const active = matches.filter((m) => m.status !== "CANCELLED");
  const allDone = active.length > 0 && active.every((m) => m.status === "COMPLETED");
  const target = allDone ? "COMPLETED" : division.status === "COMPLETED" ? "OPEN" : division.status;
  if (target !== division.status) {
    await prisma.division.update({ where: { id: divisionId }, data: { status: target } });
  }
}
