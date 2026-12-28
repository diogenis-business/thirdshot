import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { fullName } from "./format";
import { rosterPlayers } from "./roster";
import { teamDisplayName } from "./team-utils";
import type { ConsoleCourt, ConsoleMatch, ConsoleTeam } from "./match-console";

/** Shared select for console matches: both teams with their rosters, and the court name. */
export const consoleMatchInclude = {
  court: { select: { name: true } },
  teamA: { include: { members: { select: { role: true, user: { select: { id: true, firstName: true, lastName: true } } } } } },
  teamB: { include: { members: { select: { role: true, user: { select: { id: true, firstName: true, lastName: true } } } } } },
} satisfies Prisma.MatchInclude;

export type ConsoleMatchRow = Prisma.MatchGetPayload<{ include: typeof consoleMatchInclude }>;

export function toConsoleTeam(team: ConsoleMatchRow["teamA"]): ConsoleTeam | null {
  if (!team) return null;
  return {
    id: team.id,
    name: teamDisplayName({ name: team.name, members: team.members }),
    players: rosterPlayers(team.members).map((m) => ({ id: m.user.id, name: fullName(m.user) })),
  };
}

export function toConsoleMatch(row: ConsoleMatchRow, division: { name: string; sortOrder: number } | undefined): ConsoleMatch {
  return {
    id: row.id,
    divisionId: row.divisionId ?? "",
    divisionName: division?.name ?? "Division",
    divisionSort: division?.sortOrder ?? 0,
    poolName: row.poolName,
    roundName: row.roundName,
    round: row.round,
    matchNumber: row.matchNumber,
    status: row.status,
    courtId: row.courtId,
    scheduledAt: row.scheduledAt,
    startedAt: row.startedAt,
    queueOrder: row.queueOrder,
    teamA: toConsoleTeam(row.teamA),
    teamB: toConsoleTeam(row.teamB),
  };
}

export type TournamentConsole = {
  tournament: {
    id: string;
    name: string;
    status: string;
    clubId: string;
    autoAssign: boolean;
    /** TV display key, or null when the TV display is off. */
    tvKey: string | null;
    divisions: Array<{ id: string; name: string; sortOrder: number }>;
  };
  courts: ConsoleCourt[];
  matches: ConsoleMatch[];
};

/**
 * Everything the match-day console needs for one tournament: its divisions, the club's
 * courts (all of them; the page shows the active ones) and its matches, without cancelled
 * slots in the queue view.
 */
export async function loadTournamentConsole(tournamentId: string): Promise<TournamentConsole | null> {
  const tournament = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    select: {
      id: true,
      name: true,
      status: true,
      clubId: true,
      autoAssign: true,
      tvKey: true,
      divisions: { orderBy: { sortOrder: "asc" }, select: { id: true, name: true, sortOrder: true } },
    },
  });
  if (!tournament) return null;
  const [courts, rows] = await Promise.all([
    prisma.court.findMany({ where: { clubId: tournament.clubId }, orderBy: { name: "asc" }, select: { id: true, name: true, status: true } }),
    prisma.match.findMany({
      where: { tournamentId, status: { not: "CANCELLED" } },
      orderBy: [{ round: "asc" }, { matchNumber: "asc" }],
      include: consoleMatchInclude,
    }),
  ]);
  const divisionById = new Map(tournament.divisions.map((d) => [d.id, d]));
  return {
    tournament,
    courts,
    matches: rows.map((r) => toConsoleMatch(r, r.divisionId ? divisionById.get(r.divisionId) : undefined)),
  };
}

/**
 * TV display load: find the tournament by its TV key and return the same console data.
 * Returns null when the key is unknown or the TV display is off.
 */
export async function loadTournamentConsoleByTvKey(key: string): Promise<TournamentConsole | null> {
  if (!key || key.length > 100) return null;
  const row = await prisma.tournament.findUnique({ where: { tvKey: key }, select: { id: true } });
  if (!row) return null;
  return loadTournamentConsole(row.id);
}
