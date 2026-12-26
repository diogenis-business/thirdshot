/** Shared helpers for league finals (round robin + playoffs). */

export const LEAGUE_FINALS_OPTIONS = [
  { value: 0, label: "Off — round robin only", hint: "No playoffs. The table decides the order." },
  { value: 2, label: "Top 2 — one final", hint: "1st plays 2nd in one final after the round robin." },
  { value: 4, label: "Top 4 — semifinals and final", hint: "1st plays 4th and 2nd plays 3rd. Winners meet in the final." },
] as const;

export type LeagueFinalsOption = (typeof LEAGUE_FINALS_OPTIONS)[number];

/** True for matches that belong to a league playoff bracket (semifinals, final, bronze match). */
export function isPlayoffMatch(match: { bracketType: string }) {
  return match.bracketType === "PLAYOFF" || match.bracketType === "BRONZE";
}

/** Name of a league playoff match for its division's finals setting. */
export function playoffMatchLabel(match: { bracketType: string; round: number }, finalsTeams: number) {
  if (match.bracketType === "BRONZE") return "Bronze match";
  if (finalsTeams === 4 && match.round === 1) return "Semifinal";
  return "Final";
}

/** Short text for a division's finals setting, for manage lists and public pages. */
export function finalsSettingLabel(finalsTeams: number, bronzeMatch: boolean) {
  if (finalsTeams === 4) return bronzeMatch ? "Top 4 finals + bronze match" : "Top 4 finals";
  if (finalsTeams === 2) return "Top 2 final";
  return "No finals";
}
