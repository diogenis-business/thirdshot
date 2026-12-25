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

export type Coordinates = { lat: number; lng: number };

/** How far "Near me" reaches, in miles. */
export const NEAR_RADIUS_MILES = 50;

/** Read the `near=lat,lng` URL value. Returns null when it is missing or not valid. */
export function parseNear(raw: string | null | undefined): Coordinates | null {
  if (!raw) return null;
  const match = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(raw);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

/** Great-circle distance between two points, in miles. */
export function distanceMiles(a: Coordinates, b: Coordinates): number {
  const earthRadiusMiles = 3958.7613;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadiusMiles * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Short distance text for cards and lists, for example "4.2 mi". */
export function formatDistance(miles: number): string {
  if (miles < 0.1) return "Under 0.1 mi";
  if (miles < 10) return `${miles.toFixed(1)} mi`;
  return `${Math.round(miles)} mi`;
}

/**
 * Keep only the items within the radius of the origin, each with its distance in miles.
 * Items without coordinates are left out. Nearest items come first.
 */
export function nearbyPlaces<T>(
  items: T[],
  origin: Coordinates,
  coordsOf: (item: T) => { latitude?: number | null; longitude?: number | null } | null | undefined,
  radiusMiles = NEAR_RADIUS_MILES,
): Array<T & { distanceMiles: number }> {
  const found: Array<T & { distanceMiles: number }> = [];
  for (const item of items) {
    const coords = coordsOf(item);
    if (!coords || coords.latitude == null || coords.longitude == null) continue;
    const miles = distanceMiles(origin, { lat: coords.latitude, lng: coords.longitude });
    if (miles <= radiusMiles) found.push({ ...item, distanceMiles: miles });
  }
  return found.sort((a, b) => a.distanceMiles - b.distanceMiles);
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
