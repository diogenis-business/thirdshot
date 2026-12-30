import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import {
  buildDoubleEliminationPlan,
  buildLeaguePlayoffPlan,
  buildPoolPlayPlans,
  poolPlayoffSeeds,
  buildRoundRobinNodes,
  buildRoundRobinPlan,
  buildSingleEliminationPlan,
  type PlannedBracket,
} from "./bracket-plans";
import { computeStandings } from "./standings";
import { addDays } from "./format";
import { propagateTournamentDivision } from "./matches";
import { isTieDivision } from "./team-ties";
import { rosterPlayers } from "./roster";
import { hasSentDuprMatches } from "./dupr-server";

type Tx = Prisma.TransactionClient;

export type EligibleTeam = {
  id: string;
  name: string | null;
  seed: number | null;
  members: Array<{ userId: string; user?: { firstName: string; lastName: string } | null }>;
};

export function orderTeams<T extends { id: string; seed?: number | null; name?: string | null }>(teams: T[]): T[] {
  return [...teams].sort((a, b) => {
    if (a.seed != null && b.seed != null && a.seed !== b.seed) return a.seed - b.seed;
    if (a.seed != null && b.seed == null) return -1;
    if (a.seed == null && b.seed != null) return 1;
    return (a.name || a.id).localeCompare(b.name || b.id);
  });
}

async function persistPlans(
  tx: Tx,
  division: { id: string; tournamentId: string; bestOf: number },
  teams: EligibleTeam[],
  plans: PlannedBracket[],
) {
  const teamIds = teams.map((t) => t.id);
  let matchesCreated = 0;

  for (const plan of plans) {
    const bracket = await tx.bracket.create({
      data: {
        tournamentId: division.tournamentId,
        divisionId: division.id,
        name: plan.name,
        format: plan.format,
        stage: plan.stage,
        poolName: plan.poolName ?? null,
        size: plan.size ?? null,
        sortOrder: plan.sortOrder,
      },
    });

    const idByKey = new Map<string, string>();
    for (const node of plan.nodes) {
      const match = await tx.match.create({
        data: {
          tournamentId: division.tournamentId,
          divisionId: division.id,
          bracketId: bracket.id,
          bracketType: node.bracketType,
          round: node.round,
          matchNumber: node.matchNumber,
          poolName: node.poolName ?? plan.poolName ?? null,
          bestOf: division.bestOf,
          teamAId: node.teamAIndex != null ? teamIds[node.teamAIndex] ?? null : null,
          teamBId: node.teamBIndex != null ? teamIds[node.teamBIndex] ?? null : null,
          status: "SCHEDULED",
        },
      });
      idByKey.set(node.key, match.id);
      matchesCreated += 1;
    }

    for (const node of plan.nodes) {
      const matchId = idByKey.get(node.key);
      if (!matchId) continue;
      const data: Prisma.MatchUncheckedUpdateInput = {};
      if (node.next) {
        const nextId = idByKey.get(node.next.key);
        if (!nextId) throw new Error(`Draw plan error: missing target ${node.next.key}`);
        data.nextMatchId = nextId;
        data.nextMatchSlot = node.next.slot;
      }
      if (node.loserNext) {
        const nextId = idByKey.get(node.loserNext.key);
        if (!nextId) throw new Error(`Draw plan error: missing loser target ${node.loserNext.key}`);
        data.loserNextMatchId = nextId;
        data.loserNextMatchSlot = node.loserNext.slot;
      }
      if (Object.keys(data).length > 0) {
        await tx.match.update({ where: { id: matchId }, data });
      }
    }
  }

  return matchesCreated;
}

/**
 * Generate a tournament division draw. Refuses to overwrite played matches.
 * With `bronze`, a single-elimination draw also gets a third-place match for
 * the two semifinal losers, and a double-elimination draw gets a third-place
 * match for the last two teams out of the losers bracket.
 */
export async function generateTournamentDraw(
  divisionId: string,
  opts: { poolCount?: number; reset?: boolean; bronze?: boolean } = {},
): Promise<{ matches: number; brackets: number }> {
  const division = await prisma.division.findUnique({
    where: { id: divisionId },
    include: {
      teams: {
        where: { status: "ACTIVE" },
        include: { members: { include: { user: { select: { firstName: true, lastName: true } } } } },
      },
      tournament: { select: { status: true } },
    },
  });
  if (!division) throw new Error("Division not found.");

  const eligible = orderTeams(division.teams.filter((t) => t.members.length >= division.teamSize));
  if (eligible.length < 2) {
    throw new Error(
      `At least two complete teams are needed (${division.teamSize} player${division.teamSize > 1 ? "s" : ""} per team). Add players or assign missing partners first.`,
    );
  }

  if (opts.reset && (await hasSentDuprMatches({ divisionId }))) {
    throw new Error("This draw has matches sent to DUPR. Remove them on the DUPR tab first, then reset the draw.");
  }
  const played = await prisma.match.count({
    where: { divisionId, status: { in: ["IN_PROGRESS", "COMPLETED"] } },
  });
  const existing = await prisma.match.count({ where: { divisionId } });
  if (played > 0) throw new Error("This draw already has played matches. Reset is blocked to protect results.");
  if (existing > 0 && !opts.reset) throw new Error("A draw already exists for this division.");
  if (existing > 0 && opts.reset) {
    await prisma.bracket.deleteMany({ where: { divisionId } });
    await prisma.match.deleteMany({ where: { divisionId } });
  }

  let plans: PlannedBracket[];
  switch (division.format) {
    case "SINGLE_ELIMINATION":
      plans = [buildSingleEliminationPlan(eligible.map((_, i) => i), { bronze: !!opts.bronze })];
      break;
    case "DOUBLE_ELIMINATION":
      plans = [buildDoubleEliminationPlan(eligible.map((_, i) => i), { bronze: !!opts.bronze })];
      break;
    case "ROUND_ROBIN":
      plans = [buildRoundRobinPlan(eligible.map((_, i) => i))];
      break;
    case "POOL_PLAY":
      plans = buildPoolPlayPlans(eligible.length, opts.poolCount ?? (eligible.length >= 6 ? 2 : 1));
      break;
    default:
      throw new Error("Choose a supported division format first.");
  }

  const matchesCreated = await prisma.$transaction(async (tx) => {
    const count = await persistPlans(tx, division, eligible, plans);
    await tx.tournament.update({
      where: { id: division.tournamentId },
      data: { updatedAt: new Date() },
    });
    return count;
  });

  await propagateTournamentDivision(divisionId);

  return { matches: matchesCreated, brackets: plans.length };
}

/**
 * Create the knockout playoff from completed pool play. One pool sends its top
 * four; two to four pools send the top 2 or top 4 from each pool (`advance`).
 * With `bronze`, a third-place match is added for the two semifinal losers.
 */
export async function generatePoolPlayoffs(divisionId: string, opts: { advance?: number; bronze?: boolean } = {}): Promise<{ matches: number }> {
  const division = await prisma.division.findUnique({
    where: { id: divisionId },
    include: {
      teams: {
        where: { status: "ACTIVE" },
        include: { members: { include: { user: { select: { firstName: true, lastName: true } } } } },
      },
      brackets: {
        where: { stage: "POOL" },
        orderBy: { sortOrder: "asc" },
        include: { matches: { include: { games: true } } },
      },
    },
  });
  if (!division) throw new Error("Division not found.");
  if (division.format !== "POOL_PLAY") throw new Error("Playoffs are only available for pool play divisions.");
  if (division.brackets.length === 0) throw new Error("Generate the pool draw first.");
  const existingPlayoff = await prisma.bracket.count({ where: { divisionId, stage: "PLAYOFF" } });
  if (existingPlayoff > 0) throw new Error("The playoff bracket already exists.");

  const eligible = orderTeams(division.teams.filter((t) => t.members.length >= division.teamSize));
  const eligibleIndex = new Map(eligible.map((t, i) => [t.id, i]));

  const poolMatches = division.brackets.flatMap((b) => b.matches);
  if (poolMatches.some((m) => m.status !== "COMPLETED" && m.status !== "CANCELLED")) {
    throw new Error("Complete all pool matches before generating the playoff.");
  }

  if (division.brackets.length > 4) throw new Error("Playoff generation supports one to four pools.");
  if (opts.advance !== undefined && opts.advance !== 2 && opts.advance !== 4) {
    throw new Error("Teams advancing from each pool must be 2 or 4.");
  }
  const advance: 2 | 4 = opts.advance === 4 ? 4 : 2;
  const rankedPools = division.brackets.map((pool) => {
    const poolTeams = eligible.filter((t) => pool.matches.some((m) => m.teamAId === t.id || m.teamBId === t.id));
    return computeStandings(poolTeams, pool.matches).map((row) => row.teamId);
  });
  if (rankedPools.length === 1 && rankedPools[0].length < 4) {
    throw new Error("A single pool needs at least four teams for playoffs. Add teams or use two pools.");
  }
  if (rankedPools.length > 1 && rankedPools.some((pool) => pool.length < advance)) {
    throw new Error(
      advance === 4
        ? "Top 4 needs at least four teams in every pool. Choose top 2, or add teams to the pools."
        : "Each pool needs at least two teams with completed results.",
    );
  }
  const seeds: Array<number | null> = poolPlayoffSeeds(rankedPools, advance).map((id) => eligibleIndex.get(id) ?? null);
  if (seeds.some((v) => v === null)) throw new Error("Could not place every advancing team in the playoff.");

  const plan = buildSingleEliminationPlan(seeds, {
    format: "POOL_PLAY",
    stage: "PLAYOFF",
    name: "Playoff bracket",
    sortOrder: 100,
    bronze: !!opts.bronze,
  });

  const matchesCreated = await prisma.$transaction(async (tx) => {
    return persistPlans(tx, division, eligible, [plan]);
  });
  await propagateTournamentDivision(divisionId);
  return { matches: matchesCreated };
}

/** Generate a round-robin league schedule across the league's sessions. */
export async function generateLeagueSchedule(
  leagueId: string,
  divisionId: string,
  opts: { reset?: boolean } = {},
): Promise<{ matches: number; createdSessions: number; rounds: number }> {
  const division = await prisma.leagueDivision.findUnique({
    where: { id: divisionId },
    include: {
      league: true,
      teams: {
        where: { status: "ACTIVE" },
        include: { members: { include: { user: { select: { firstName: true, lastName: true } } } } },
      },
    },
  });
  if (!division || division.leagueId !== leagueId) throw new Error("Division not found.");

  const eligible = orderTeams(division.teams.filter((t) => rosterPlayers(t.members).length >= division.teamSize));
  if (eligible.length < 2) throw new Error("Add at least two complete teams before generating a schedule.");

  if (opts.reset && (await hasSentDuprMatches({ leagueDivisionId: divisionId }))) {
    throw new Error("This schedule has matches sent to DUPR. Remove them on the DUPR tab first, then reset the schedule.");
  }
  const played = await prisma.match.count({
    where: { leagueDivisionId: divisionId, bracketId: null, status: { in: ["IN_PROGRESS", "COMPLETED"] } },
  });
  const existing = await prisma.match.count({ where: { leagueDivisionId: divisionId, bracketId: null } });
  if (played > 0) throw new Error("This schedule already has played matches. Reset is blocked to protect results.");
  if (existing > 0 && !opts.reset) throw new Error("A schedule already exists for this division.");
  if (opts.reset) {
    const playoffBracket = await prisma.bracket.count({ where: { leagueDivisionId: divisionId } });
    if (playoffBracket > 0) throw new Error("Playoff matches exist for this division. Reset the playoffs first.");
  }
  if (existing > 0 && opts.reset) await prisma.match.deleteMany({ where: { leagueDivisionId: divisionId, bracketId: null } });

  const nodes = buildRoundRobinNodes(eligible.map((_, i) => i), { keyPrefix: "league" });
  if (nodes.length === 0) throw new Error("Not enough teams to build a schedule.");
  const rounds = Math.max(...nodes.map((n) => n.round));

  let sessions = await prisma.leagueSession.findMany({
    where: { leagueId },
    orderBy: { sessionNumber: "asc" },
  });
  let createdSessions = 0;
  if (sessions.length === 0) {
    for (let i = 0; i < rounds; i++) {
      await prisma.leagueSession.create({
        data: {
          leagueId,
          name: `Week ${i + 1}`,
          sessionNumber: i + 1,
          date: addDays(division.league.startDate, i * 7),
          startTime: "18:30",
          endTime: "21:00",
          venue: division.league.venueName,
        },
      });
      createdSessions += 1;
    }
    sessions = await prisma.leagueSession.findMany({
      where: { leagueId },
      orderBy: { sessionNumber: "asc" },
    });
  }

  const teamIds = eligible.map((t) => t.id);
  await prisma.match.createMany({
    data: nodes.map((node) => {
      const session = sessions[(node.round - 1) % sessions.length];
      return {
        leagueId,
        leagueDivisionId: divisionId,
        leagueSessionId: session.id,
        bracketType: "ROUND_ROBIN",
        round: node.round,
        matchNumber: node.matchNumber,
        bestOf: division.league.bestOf,
        scheduledAt: session.date,
        status: "SCHEDULED",
        teamAId: node.teamAIndex != null ? teamIds[node.teamAIndex] ?? null : null,
        teamBId: node.teamBIndex != null ? teamIds[node.teamBIndex] ?? null : null,
      };
    }),
  });

  await prisma.league.update({ where: { id: leagueId }, data: { updatedAt: new Date() } });

  return { matches: nodes.length, createdSessions, rounds };
}

/**
 * Generate the league finals from the final round-robin table.
 * Top 2: one final. Top 4: semifinals, final and an optional bronze match.
 * Refuses to run until every round-robin match has a final score.
 */
export async function generateLeaguePlayoffs(
  leagueId: string,
  divisionId: string,
): Promise<{ matches: number; seeds: number; bronze: boolean }> {
  const division = await prisma.leagueDivision.findUnique({
    where: { id: divisionId },
    include: {
      league: true,
      teams: {
        where: { status: "ACTIVE" },
        orderBy: [{ seed: "asc" }, { name: "asc" }],
        include: { members: { include: { user: { select: { firstName: true, lastName: true } } } } },
      },
    },
  });
  if (!division || division.leagueId !== leagueId) throw new Error("Division not found.");
  const finalsTeams = division.finalsTeams;
  if (finalsTeams !== 2 && finalsTeams !== 4) throw new Error("Turn on a top 2 or top 4 final for this division first.");

  const unfinished = await prisma.match.count({
    where: { leagueDivisionId: divisionId, bracketType: "ROUND_ROBIN", status: { in: ["SCHEDULED", "IN_PROGRESS"] } },
  });
  const regularCount = await prisma.match.count({ where: { leagueDivisionId: divisionId, bracketType: "ROUND_ROBIN" } });
  if (regularCount === 0) throw new Error("Generate and play the round-robin schedule first.");
  if (unfinished > 0) throw new Error(`Finish the round robin first. ${unfinished} match${unfinished === 1 ? " is" : "es are"} still without a final score.`);
  const existing = await prisma.bracket.count({ where: { leagueDivisionId: divisionId, stage: "PLAYOFF" } });
  if (existing > 0) throw new Error("The playoff bracket already exists.");

  const eligible = orderTeams(division.teams.filter((t) => rosterPlayers(t.members).length >= division.teamSize));
  const regularMatches = await prisma.match.findMany({
    where: { leagueDivisionId: divisionId, bracketType: "ROUND_ROBIN" },
    include: { games: true },
  });
  const standings = computeStandings(eligible, regularMatches, { headToHead: true, gamesFirst: isTieDivision(division) });
  const top = standings.slice(0, finalsTeams);
  if (top.length < finalsTeams) {
    throw new Error(`At least ${finalsTeams} complete teams are needed for these finals. This division has ${top.length}.`);
  }
  const indexByTeam = new Map(eligible.map((team, i) => [team.id, i]));
  const seeds = top.map((row) => indexByTeam.get(row.teamId)).filter((v): v is number => v != null);
  if (seeds.length < finalsTeams) throw new Error("Could not seed the finals from the standings.");

  const bronze = finalsTeams === 4 && division.bronzeMatch;
  const plan = buildLeaguePlayoffPlan(seeds, { bronze, name: "Playoffs", sortOrder: 100 });
  const teamIds = eligible.map((t) => t.id);

  const matchesCreated = await prisma.$transaction(async (tx) => {
    const bracket = await tx.bracket.create({
      data: {
        leagueId,
        leagueDivisionId: divisionId,
        name: plan.name,
        format: plan.format,
        stage: plan.stage,
        size: plan.size ?? null,
        sortOrder: plan.sortOrder,
      },
    });
    const idByKey = new Map<string, string>();
    for (const node of plan.nodes) {
      const match = await tx.match.create({
        data: {
          leagueId,
          leagueDivisionId: divisionId,
          bracketId: bracket.id,
          bracketType: node.bracketType,
          round: node.round,
          matchNumber: node.matchNumber,
          roundName: node.bracketType === "BRONZE" ? "Bronze match" : finalsTeams === 4 && node.round === 1 ? "Semifinal" : "Final",
          bestOf: division.league.bestOf,
          status: "SCHEDULED",
          teamAId: node.teamAIndex != null ? teamIds[node.teamAIndex] ?? null : null,
          teamBId: node.teamBIndex != null ? teamIds[node.teamBIndex] ?? null : null,
        },
      });
      idByKey.set(node.key, match.id);
    }
    for (const node of plan.nodes) {
      const matchId = idByKey.get(node.key);
      if (!matchId) continue;
      const data: Prisma.MatchUncheckedUpdateInput = {};
      if (node.next) {
        const nextId = idByKey.get(node.next.key);
        if (!nextId) throw new Error(`Playoff plan error: missing target ${node.next.key}`);
        data.nextMatchId = nextId;
        data.nextMatchSlot = node.next.slot;
      }
      if (node.loserNext) {
        const nextId = idByKey.get(node.loserNext.key);
        if (!nextId) throw new Error(`Playoff plan error: missing loser target ${node.loserNext.key}`);
        data.loserNextMatchId = nextId;
        data.loserNextMatchSlot = node.loserNext.slot;
      }
      if (Object.keys(data).length > 0) await tx.match.update({ where: { id: matchId }, data });
    }
    await tx.league.update({ where: { id: leagueId }, data: { updatedAt: new Date() } });
    return plan.nodes.length;
  });

  return { matches: matchesCreated, seeds: finalsTeams, bronze };
}

/** Delete a league playoff bracket and its matches. Blocked once a playoff match has started or finished. */
export async function resetLeaguePlayoffs(leagueId: string, divisionId: string): Promise<{ removed: number }> {
  const bracket = await prisma.bracket.findFirst({
    where: { leagueId, leagueDivisionId: divisionId, stage: "PLAYOFF" },
    include: { matches: { select: { id: true, status: true } } },
  });
  if (!bracket) throw new Error("This division has no playoff bracket to reset.");
  if (await hasSentDuprMatches({ leagueDivisionId: divisionId })) {
    throw new Error("These finals have matches sent to DUPR. Remove them on the DUPR tab first, then reset the finals.");
  }
  const started = bracket.matches.filter((m) => m.status === "IN_PROGRESS" || m.status === "COMPLETED").length;
  if (started > 0) throw new Error("A playoff match has already started or finished. Reopen those results first, then reset the playoffs.");
  await prisma.bracket.delete({ where: { id: bracket.id } });
  await prisma.league.update({ where: { id: leagueId }, data: { updatedAt: new Date() } });
  return { removed: bracket.matches.length };
}
