export type ScoreInputGame = { teamAScore: number; teamBScore: number };

/**
 * Read game scores from a submitted score form. Game rows left blank are skipped.
 * Form field order is the order shown to the person filling it in. Callers that
 * show a team on the left must map the games to team A / team B before saving.
 */
export function parseScoreGames(
  formData: FormData,
  bestOfRaw: number,
): { ok: true; games: ScoreInputGame[] } | { ok: false; error: string } {
  const bestOf = bestOfRaw === 3 || bestOfRaw === 5 ? bestOfRaw : 1;
  const games: ScoreInputGame[] = [];
  for (let i = 1; i <= bestOf; i++) {
    const rawA = String(formData.get(`game${i}A`) ?? "").trim();
    const rawB = String(formData.get(`game${i}B`) ?? "").trim();
    if (!rawA && !rawB) continue;
    if (!rawA || !rawB) return { ok: false, error: `Enter both team scores for game ${i}, or leave both blank.` };
    const a = Number(rawA);
    const b = Number(rawB);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) {
      return { ok: false, error: `Game ${i}: enter whole numbers of zero or more.` };
    }
    games.push({ teamAScore: a, teamBScore: b });
  }
  if (games.length === 0) return { ok: false, error: "Enter at least one game score." };
  return { ok: true, games };
}
