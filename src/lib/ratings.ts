/** Team rating helpers for league divisions with a rating range. */

export const RATING_LIMITS = { min: 1.5, max: 8 } as const;

export type RatingDiscipline = "DOUBLES" | "SINGLES";

/** Official DUPR ratings saved from a connected DUPR account. */
export type DuprRatings =
  | {
      doublesRating?: number | null;
      singlesRating?: number | null;
      doublesReliability?: number | null;
      singlesReliability?: number | null;
    }
  | null
  | undefined;

/** Club ratings typed on the profile. The demo site uses them when there is no DUPR connection. */
export type ClubRatings = { duprDoubles?: number | null; duprSingles?: number | null; duprReliability?: number | null } | null | undefined;

export type RatingSource = { dupr?: DuprRatings; profile?: ClubRatings } | null | undefined;

/** Fixed-team leagues use the doubles rating; singles leagues use the singles rating. */
export function ratingDisciplineForLeague(leagueFormat: string): RatingDiscipline {
  return leagueFormat === "SINGLES" ? "SINGLES" : "DOUBLES";
}

/** The demo site never calls DUPR, so its demo club ratings stand in for official ratings there. */
function demoFallbackAllowed() {
  return process.env.DEMO_DATA === "true";
}

/**
 * The player's official DUPR rating for the discipline, from their connected DUPR account.
 * Falls back to the other official rating when the main one is missing. On the demo site only
 * (DEMO_DATA=true), the demo club rating stands in when no official rating exists.
 */
export function disciplineRating(player: RatingSource, discipline: RatingDiscipline): number | null {
  if (!player) return null;
  const dupr = player.dupr;
  const official =
    discipline === "SINGLES"
      ? dupr?.singlesRating ?? dupr?.doublesRating ?? null
      : dupr?.doublesRating ?? dupr?.singlesRating ?? null;
  if (official != null) return official;
  if (!demoFallbackAllowed()) return null;
  const profile = player.profile;
  if (!profile) return null;
  return discipline === "SINGLES"
    ? profile.duprSingles ?? profile.duprDoubles ?? null
    : profile.duprDoubles ?? profile.duprSingles ?? null;
}

/** Reliability for the official DUPR rating used for the discipline, or null when there is none. */
export function disciplineReliability(player: RatingSource, discipline: RatingDiscipline): number | null {
  if (!player) return null;
  const dupr = player.dupr;
  if (dupr) {
    const main = discipline === "SINGLES" ? dupr.singlesReliability : dupr.doublesReliability;
    if (main != null) return main;
    const other = discipline === "SINGLES" ? dupr.doublesReliability : dupr.singlesReliability;
    if (other != null) return other;
  }
  if (!demoFallbackAllowed()) return null;
  return player.profile?.duprReliability ?? null;
}

export function disciplineLabel(discipline: RatingDiscipline) {
  return discipline === "SINGLES" ? "singles" : "doubles";
}

export function hasRatingRange(division: { ratingMin: number | null; ratingMax: number | null }) {
  return division.ratingMin != null || division.ratingMax != null;
}

/** "Player" for 1-player (singles) divisions, "Team" for everyone else. */
export function ratingSubject(teamSize: number) {
  return teamSize === 1 ? "Player" : "Team";
}

function ratingPhrase(noun: string) {
  return noun === "Player" ? "Player rating" : "Team average rating";
}

export function ratingRangeLabel(min: number | null, max: number | null, noun: string = "Team"): string | null {
  if (min == null && max == null) return null;
  const prefix = `${noun} rating`;
  if (min != null && max != null) return `${prefix} ${min.toFixed(2)}–${max.toFixed(2)}`;
  if (min != null) return `${prefix} ${min.toFixed(2)}+`;
  return `${prefix} up to ${(max as number).toFixed(2)}`;
}

/** Average of the full roster, or null when a player has no rating yet. */
export function teamAverageRating(ratings: Array<number | null>): number | null {
  if (ratings.length === 0 || ratings.some((r) => r == null)) return null;
  return ratings.reduce<number>((sum, r) => sum + (r as number), 0) / ratings.length;
}

/** Message when a team average falls outside the division range, or null when it fits. */
export function ratingRangeError(average: number, min: number | null, max: number | null, noun: string = "Team"): string | null {
  const phrase = ratingPhrase(noun);
  if (min != null && average < min - 0.0001) {
    return `${phrase} ${average.toFixed(2)} is below the minimum of ${min.toFixed(2)} for this division.`;
  }
  if (max != null && average > max + 0.0001) {
    return `${phrase} ${average.toFixed(2)} is above the maximum of ${max.toFixed(2)} for this division.`;
  }
  return null;
}
