/** Team rating helpers for league divisions with a rating range. */

export const RATING_LIMITS = { min: 1.5, max: 8 } as const;

export type RatingDiscipline = "DOUBLES" | "SINGLES";

export type RatingProfile = { duprDoubles?: number | null; duprSingles?: number | null } | null | undefined;

/** Fixed-team leagues use the doubles rating; singles leagues use the singles rating. */
export function ratingDisciplineForLeague(leagueFormat: string): RatingDiscipline {
  return leagueFormat === "SINGLES" ? "SINGLES" : "DOUBLES";
}

/** The player's rating for the discipline. Falls back to the other rating when the main one is missing. */
export function disciplineRating(profile: RatingProfile, discipline: RatingDiscipline): number | null {
  if (!profile) return null;
  if (discipline === "SINGLES") return profile.duprSingles ?? profile.duprDoubles ?? null;
  return profile.duprDoubles ?? profile.duprSingles ?? null;
}

export function disciplineLabel(discipline: RatingDiscipline) {
  return discipline === "SINGLES" ? "singles" : "doubles";
}

export function hasRatingRange(division: { ratingMin: number | null; ratingMax: number | null }) {
  return division.ratingMin != null || division.ratingMax != null;
}

export function ratingRangeLabel(min: number | null, max: number | null): string | null {
  if (min == null && max == null) return null;
  if (min != null && max != null) return `Team rating ${min.toFixed(2)}–${max.toFixed(2)}`;
  if (min != null) return `Team rating ${min.toFixed(2)}+`;
  return `Team rating up to ${(max as number).toFixed(2)}`;
}

/** Average of the full roster, or null when a player has no rating yet. */
export function teamAverageRating(ratings: Array<number | null>): number | null {
  if (ratings.length === 0 || ratings.some((r) => r == null)) return null;
  return ratings.reduce<number>((sum, r) => sum + (r as number), 0) / ratings.length;
}

/** Message when a team average falls outside the division range, or null when it fits. */
export function ratingRangeError(average: number, min: number | null, max: number | null): string | null {
  if (min != null && average < min - 0.0001) {
    return `Team average rating ${average.toFixed(2)} is below the minimum of ${min.toFixed(2)} for this division.`;
  }
  if (max != null && average > max + 0.0001) {
    return `Team average rating ${average.toFixed(2)} is above the maximum of ${max.toFixed(2)} for this division.`;
  }
  return null;
}
