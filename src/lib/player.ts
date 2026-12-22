import type { Prisma } from "@prisma/client";

export const playerMatchInclude = {
  games: { orderBy: { gameNumber: "asc" } },
  teamA: { include: { members: { include: { user: { select: { firstName: true, lastName: true, username: true } } } } } },
  teamB: { include: { members: { include: { user: { select: { firstName: true, lastName: true, username: true } } } } } },
  tournament: { select: { name: true, slug: true, status: true } },
  league: { select: { name: true, slug: true, status: true } },
  division: { select: { name: true } },
  leagueDivision: { select: { name: true } },
  bracket: { select: { name: true } },
  court: { select: { name: true } },
  session: { select: { name: true, startTime: true } },
} as const;

export type PlayerMatch = Prisma.MatchGetPayload<{ include: typeof playerMatchInclude }>;

export function playerMatchWhere(userId: string): Prisma.MatchWhereInput {
  return {
    OR: [
      { teamA: { is: { members: { some: { userId } } } } },
      { teamB: { is: { members: { some: { userId } } } } },
    ],
  };
}

export function matchPerspective(match: PlayerMatch, userId: string) {
  const inA = match.teamA?.members.some((m) => m.userId === userId) ?? false;
  const myTeam = inA ? match.teamA : match.teamB;
  const oppTeam = inA ? match.teamB : match.teamA;
  const won = match.status === "COMPLETED" && !!myTeam && match.winnerTeamId === myTeam.id;
  const aWins = match.games.filter((g) => g.teamAScore > g.teamBScore).length;
  const bWins = match.games.filter((g) => g.teamBScore > g.teamAScore).length;
  const myGamesWon = won ? (inA ? aWins : bWins) : won ? 0 : (inA ? aWins : bWins);
  const oppGamesWon = won ? (inA ? bWins : aWins) : (inA ? bWins : aWins);
  return { inA, myTeam, oppTeam, won, myGamesWon, oppGamesWon };
}

export function eventLink(match: { tournament?: { slug: string } | null; league?: { slug: string } | null }) {
  if (match.tournament) return `/tournaments/${match.tournament.slug}/brackets`;
  if (match.league) return `/leagues/${match.league.slug}?tab=schedule`;
  return "/my-matches";
}
