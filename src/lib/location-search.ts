import type { Prisma } from "@prisma/client";

/**
 * Split a typed location into search terms. Commas and spaces separate terms,
 * so "Denver, CO" and "Denver CO" give the same two terms.
 */
export function locationTerms(input: string): string[] {
  const seen = new Set<string>();
  for (const raw of input.split(/[\s,]+/)) {
    if (raw) seen.add(raw);
  }
  return [...seen];
}

/**
 * One typed term. A term of 1-2 letters is a state code and must match the state exactly.
 * A longer term matches part of the city, state, venue or club name.
 */
function tournamentTerm(term: string): Prisma.TournamentWhereInput {
  if (term.length <= 2) return { state: { equals: term, mode: "insensitive" } };
  return {
    OR: [
      { city: { contains: term, mode: "insensitive" } },
      { state: { contains: term, mode: "insensitive" } },
      { venueName: { contains: term, mode: "insensitive" } },
      { club: { name: { contains: term, mode: "insensitive" } } },
    ],
  };
}

function leagueTerm(term: string): Prisma.LeagueWhereInput {
  if (term.length <= 2) return { state: { equals: term, mode: "insensitive" } };
  return {
    OR: [
      { city: { contains: term, mode: "insensitive" } },
      { state: { contains: term, mode: "insensitive" } },
      { venueName: { contains: term, mode: "insensitive" } },
      { club: { name: { contains: term, mode: "insensitive" } } },
    ],
  };
}

/** Every typed term must match (strict). */
export function tournamentLocationAll(terms: string[]): Prisma.TournamentWhereInput {
  return { AND: terms.map(tournamentTerm) };
}

/** Any typed term may match (forgiving). Used when strict finds nothing. */
export function tournamentLocationAny(terms: string[]): Prisma.TournamentWhereInput {
  return { OR: terms.map(tournamentTerm) };
}

/** Every typed term must match (strict). */
export function leagueLocationAll(terms: string[]): Prisma.LeagueWhereInput {
  return { AND: terms.map(leagueTerm) };
}

/** Any typed term may match (forgiving). Used when strict finds nothing. */
export function leagueLocationAny(terms: string[]): Prisma.LeagueWhereInput {
  return { OR: terms.map(leagueTerm) };
}
