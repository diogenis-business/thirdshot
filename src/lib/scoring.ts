export type GameScore = { teamAScore: number; teamBScore: number };

export type ScoringRules = {
  bestOf: number;
  gamesTo: number;
  winBy: number;
  pointsCap?: number | null;
};

export type ScoreValidation =
  | { ok: true; winner: "A" | "B"; aWins: number; bWins: number; games: GameScore[] }
  | { ok: false; error: string };

/** A single game is valid when the winner reached the target by the required margin. */
export function isValidGame(
  score: GameScore,
  rules: Pick<ScoringRules, "gamesTo" | "winBy" | "pointsCap">,
): { valid: boolean; winner?: "A" | "B"; reason?: string } {
  const { teamAScore: a, teamBScore: b } = score;
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) {
    return { valid: false, reason: "Scores must be whole numbers of zero or more." };
  }
  if (a === b) return { valid: false, reason: "A game cannot end in a tie." };
  const high = Math.max(a, b);
  const low = Math.min(a, b);
  const cap = rules.pointsCap && rules.pointsCap > 0 ? rules.pointsCap : null;
  const reachedCap = cap !== null && high === cap;
  const target = rules.gamesTo;
  const needed = reachedCap ? Math.max(1, rules.winBy - 1) : rules.winBy;

  if (high < target) {
    return { valid: false, reason: `The winning score must reach ${target}${cap ? ` (or the cap of ${cap})` : ""}.` };
  }
  if (cap !== null && high > cap) {
    return { valid: false, reason: `Scores cannot go above the ${cap}-point cap.` };
  }
  if (high - low < needed) {
    return {
      valid: false,
      reason: reachedCap
        ? "At the cap, a one-point margin wins the game."
        : `The winner must lead by at least ${rules.winBy}.`,
    };
  }
  return { valid: true, winner: a > b ? "A" : "B" };
}

/** Validate a full match result (single game or best-of series). */
export function validateMatchScores(rules: ScoringRules, rawGames: Array<Partial<GameScore>>): ScoreValidation {
  const bestOf = rules.bestOf === 3 || rules.bestOf === 5 ? rules.bestOf : 1;
  const neededWins = Math.ceil(bestOf / 2);
  const games: GameScore[] = [];
  let aWins = 0;
  let bWins = 0;

  for (let i = 0; i < rawGames.length; i++) {
    const g = rawGames[i];
    if (g.teamAScore === undefined || g.teamBScore === undefined) {
      return { ok: false, error: `Enter both scores for game ${i + 1}.` };
    }
    const check = isValidGame({ teamAScore: g.teamAScore, teamBScore: g.teamBScore }, rules);
    if (!check.valid) return { ok: false, error: `Game ${i + 1}: ${check.reason}` };
    if (aWins >= neededWins || bWins >= neededWins) {
      return { ok: false, error: "The series was already decided. Remove extra game scores." };
    }
    games.push({ teamAScore: g.teamAScore, teamBScore: g.teamBScore });
    if (check.winner === "A") aWins += 1;
    else bWins += 1;
  }

  if (games.length === 0) return { ok: false, error: "Enter at least one game score." };
  if (games.length > bestOf) return { ok: false, error: `This match is best of ${bestOf}.` };
  if (games.length < neededWins) {
    return { ok: false, error: `A best-of-${bestOf} match needs at least ${neededWins} game${neededWins > 1 ? "s" : ""}.` };
  }
  if (aWins < neededWins && bWins < neededWins) {
    return { ok: false, error: `The match is not decided yet. Someone needs ${neededWins} game wins.` };
  }
  return { ok: true, winner: aWins > bWins ? "A" : "B", aWins, bWins, games };
}

export function gamesSummary(games: Array<{ teamAScore: number; teamBScore: number }>) {
  return games.map((g) => `${g.teamAScore}–${g.teamBScore}`).join(", ");
}
