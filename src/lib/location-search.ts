import type { Prisma } from "@prisma/client";
import { US_STATES } from "@/lib/constants";

type StateRow = readonly [string, string];
const STATE_NAME_TO_CODE = new Map<string, string>(
  (US_STATES as readonly StateRow[]).map(([code, name]) => [name.toLowerCase(), code]),
);

/** The two-letter code when the text is a full US state name, else null. */
export function stateCodeForName(text: string): string | null {
  return STATE_NAME_TO_CODE.get(text.trim().replace(/\s+/g, " ").toLowerCase()) ?? null;
}

/**
 * Split a typed location into search terms. Commas and spaces separate terms,
 * so "Denver, CO" and "Denver CO" give the same two terms. A full state name
 * such as "Colorado" or "New York" becomes its two-letter code.
 */
export function locationTerms(input: string): string[] {
  const seen = new Set<string>();
  for (const part of input.split(",")) {
    const clean = part.trim().replace(/\s+/g, " ");
    if (!clean) continue;
    const stateCode = stateCodeForName(clean);
    if (stateCode) {
      seen.add(stateCode);
      continue;
    }
    for (const word of clean.split(" ")) seen.add(word);
  }
  return [...seen];
}

/**
 * One typed term. A 1-2 letter term is a state code, and a full state name becomes its code.
 * Both must match the state exactly. Any other term matches part of the city, state, venue or club name.
 */
function tournamentTerm(term: string): Prisma.TournamentWhereInput {
  const stateCode = term.length <= 2 ? term : stateCodeForName(term);
  if (stateCode) return { state: { equals: stateCode, mode: "insensitive" } };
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
  const stateCode = term.length <= 2 ? term : stateCodeForName(term);
  if (stateCode) return { state: { equals: stateCode, mode: "insensitive" } };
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

type LocationResult = { total: number };

/**
 * Run the location search. No terms: no location filter. Otherwise try every term first (strict).
 * If strict finds nothing and there is more than one term, try any term (forgiving), so extra
 * words like "Denver, CO, USA" still find the event.
 */
async function runWithLocationFallback<T, R extends LocationResult>(
  terms: string[],
  all: (terms: string[]) => T,
  any: (terms: string[]) => T,
  run: (clause: T | null) => Promise<R>,
): Promise<R> {
  if (terms.length === 0) return run(null);
  const strict = await run(all(terms));
  if (strict.total > 0 || terms.length === 1) return strict;
  return run(any(terms));
}

/** Find tournaments by typed location terms, with the strict-then-forgiving fallback. */
export function findTournamentsByLocation<R extends LocationResult>(
  terms: string[],
  run: (clause: Prisma.TournamentWhereInput | null) => Promise<R>,
): Promise<R> {
  return runWithLocationFallback(terms, tournamentLocationAll, tournamentLocationAny, run);
}

/** Find leagues by typed location terms, with the strict-then-forgiving fallback. */
export function findLeaguesByLocation<R extends LocationResult>(
  terms: string[],
  run: (clause: Prisma.LeagueWhereInput | null) => Promise<R>,
): Promise<R> {
  return runWithLocationFallback(terms, leagueLocationAll, leagueLocationAny, run);
}
