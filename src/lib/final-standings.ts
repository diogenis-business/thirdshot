import { roundTitle } from "./format";
import { computeStandings, type StandingMatch } from "./standings";

type PoolTeam = {
  id: string;
  name: string | null;
  seed?: number | null;
  members?: Array<{ user?: { firstName?: string | null; lastName?: string | null } | null }> | null;
};

export type FinalStandingsPool = {
  name: string;
  teams: PoolTeam[];
  matches: StandingMatch[];
};

export type FinalStandingsPlayoffMatch = {
  bracketType: string;
  round: number;
  status: string;
  teamAId: string | null;
  teamBId: string | null;
  winnerTeamId: string | null;
};

export type FinalStandingRow = {
  rank: number;
  teamId: string;
  teamName: string;
  pool: string;
  poolRank: number;
  wins: number;
  losses: number;
  diff: number;
  pointsFor: number;
  pointsAgainst: number;
  seed: number | null;
  /** How far the team went: "Champion", "Runner-up", "Third place", "Fourth place", a round name, "Still playing" or "Did not advance". */
  playoff: string;
};

function poolLabel(name: string) {
  return name.replace(/^pool\s+/i, "").trim() || name;
}

/**
 * Combined standings for a pool-play division: every team, its pool, its
 * round-robin record and how far it went in the playoff. Teams are ordered by
 * playoff finish, then by round-robin record. Works while the playoff is still
 * in progress: teams still in it show "Still playing".
 */
export function computeFinalStandings(
  pools: FinalStandingsPool[],
  playoffMatches: FinalStandingsPlayoffMatch[],
): FinalStandingRow[] {
  const rows = new Map<string, FinalStandingRow>();
  for (const pool of pools) {
    const standings = computeStandings(pool.teams, pool.matches);
    standings.forEach((standing, i) => {
      if (rows.has(standing.teamId)) return;
      rows.set(standing.teamId, {
        rank: 0,
        teamId: standing.teamId,
        teamName: standing.teamName,
        pool: poolLabel(pool.name),
        poolRank: i + 1,
        wins: standing.wins,
        losses: standing.losses,
        diff: standing.diff,
        pointsFor: standing.pointsFor,
        pointsAgainst: standing.pointsAgainst,
        seed: pool.teams.find((t) => t.id === standing.teamId)?.seed ?? null,
        playoff: "Did not advance",
      });
    });
  }

  // Playoff matches with both teams set. Cancelled matches and byes are left out.
  const played = playoffMatches.filter((m) => m.status !== "CANCELLED" && m.teamAId && m.teamBId);
  const winners = played.filter((m) => m.bracketType === "WINNERS");
  const totalRounds = Math.max(0, ...winners.map((m) => m.round));
  const finalRound = totalRounds;
  const progress = new Map<string, number>();
  const set = (teamId: string | null, value: number, label: string) => {
    if (!teamId) return;
    const row = rows.get(teamId);
    if (!row) return;
    const best = progress.get(teamId);
    if (best == null || value > best) {
      progress.set(teamId, value);
      row.playoff = label;
    }
  };

  // Still playing: a playoff match with both teams that has no result yet.
  for (const m of played) {
    if (m.status === "COMPLETED" && m.winnerTeamId) continue;
    // Bronze-match teams can only finish third or fourth: keep them below the finalists.
    const value = m.bracketType === "BRONZE" ? finalRound + 0.2 : m.round + 0.9;
    set(m.teamAId, value, "Still playing");
    set(m.teamBId, value, "Still playing");
  }

  // Final result, then the bronze match.
  const final = winners.find((m) => m.round === finalRound && m.status === "COMPLETED" && m.winnerTeamId);
  if (final && final.winnerTeamId) {
    const loserId = final.winnerTeamId === final.teamAId ? final.teamBId : final.teamAId;
    set(final.winnerTeamId, finalRound + 1, "Champion");
    set(loserId, finalRound + 0.8, "Runner-up");
  }
  const bronze = played.find((m) => m.bracketType === "BRONZE");
  if (bronze && bronze.status === "COMPLETED" && bronze.winnerTeamId) {
    const loserId = bronze.winnerTeamId === bronze.teamAId ? bronze.teamBId : bronze.teamAId;
    set(bronze.winnerTeamId, finalRound + 0.6, "Third place");
    set(loserId, finalRound + 0.4, "Fourth place");
  }

  // Eliminated in a winners round before the final: the round name is how far they went.
  for (const m of winners) {
    if (m.status !== "COMPLETED" || !m.winnerTeamId || m.round >= finalRound) continue;
    const loserId = m.winnerTeamId === m.teamAId ? m.teamBId : m.teamAId;
    set(loserId, m.round, roundTitle("WINNERS", m.round, finalRound));
  }

  const list = [...rows.values()];
  list.sort((a, b) => {
    const pa = progress.get(a.teamId) ?? 0;
    const pb = progress.get(b.teamId) ?? 0;
    if (pb !== pa) return pb - pa;
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.diff !== a.diff) return b.diff - a.diff;
    if (b.pointsFor !== a.pointsFor) return b.pointsFor - a.pointsFor;
    if (a.poolRank !== b.poolRank) return a.poolRank - b.poolRank;
    if (a.seed != null && b.seed != null && a.seed !== b.seed) return a.seed - b.seed;
    return a.teamName.localeCompare(b.teamName);
  });
  list.forEach((row, i) => {
    row.rank = i + 1;
  });
  return list;
}
