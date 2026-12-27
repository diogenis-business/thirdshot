import { teamDisplayName } from "./team-utils";

export type StandingMatch = {
  id: string;
  status: string;
  teamAId: string | null;
  teamBId: string | null;
  winnerTeamId: string | null;
  bracketType?: string;
  games: Array<{ teamAScore: number; teamBScore: number }>;
};

export type StandingRow = {
  rank: number;
  teamId: string;
  teamName: string;
  played: number;
  wins: number;
  losses: number;
  pointsFor: number;
  pointsAgainst: number;
  diff: number;
  gamesWon: number;
  gamesLost: number;
  winPct: number;
  form: Array<"W" | "L">;
};

type TeamLike = {
  id: string;
  name: string | null;
  seed?: number | null;
  members?: Array<{ user?: { firstName?: string | null; lastName?: string | null } | null }> | null;
};

/** Compute standings from completed matches. Works for pools, divisions and leagues. */
export function computeStandings(
  teams: TeamLike[],
  matches: StandingMatch[],
  opts: { headToHead?: boolean; gamesFirst?: boolean } = {},
): StandingRow[] {
  const rows = new Map<string, StandingRow>();
  for (const team of teams) {
    rows.set(team.id, {
      rank: 0,
      teamId: team.id,
      teamName: teamDisplayName(team),
      played: 0,
      wins: 0,
      losses: 0,
      pointsFor: 0,
      pointsAgainst: 0,
      diff: 0,
      gamesWon: 0,
      gamesLost: 0,
      winPct: 0,
      form: [],
    });
  }

  const completed = matches
    .filter((m) => m.status === "COMPLETED" && m.teamAId && m.teamBId && m.winnerTeamId)
    .sort((a, b) => (a.id > b.id ? 1 : -1));

  for (const m of completed) {
    const a = rows.get(m.teamAId!);
    const b = rows.get(m.teamBId!);
    if (!a || !b) continue;
    const aWon = m.winnerTeamId === m.teamAId;
    const bWon = m.winnerTeamId === m.teamBId;
    if (!aWon && !bWon) continue;
    a.played += 1;
    b.played += 1;
    if (aWon) {
      a.wins += 1;
      b.losses += 1;
    } else {
      b.wins += 1;
      a.losses += 1;
    }
    for (const g of m.games) {
      a.pointsFor += g.teamAScore;
      a.pointsAgainst += g.teamBScore;
      b.pointsFor += g.teamBScore;
      b.pointsAgainst += g.teamAScore;
      if (g.teamAScore > g.teamBScore) {
        a.gamesWon += 1;
        b.gamesLost += 1;
      } else if (g.teamBScore > g.teamAScore) {
        b.gamesWon += 1;
        a.gamesLost += 1;
      }
    }
    a.form.push(aWon ? "W" : "L");
    b.form.push(bWon ? "W" : "L");
  }

  const list = [...rows.values()].map((row) => ({
    ...row,
    diff: row.pointsFor - row.pointsAgainst,
    winPct: row.played ? row.wins / row.played : 0,
    form: row.form.slice(-5),
  }));

  list.sort((a, b) => {
    if (b.wins !== a.wins) return b.wins - a.wins;
    const h2h = opts.headToHead ? headToHead(a.teamId, b.teamId, completed) : 0;
    if (h2h !== 0) return h2h;
    // Team ties: after match wins and head-to-head, games won decides before point differential.
    if (opts.gamesFirst && b.gamesWon !== a.gamesWon) return b.gamesWon - a.gamesWon;
    if (b.diff !== a.diff) return b.diff - a.diff;
    if (b.pointsFor !== a.pointsFor) return b.pointsFor - a.pointsFor;
    const seedA = teams.find((t) => t.id === a.teamId)?.seed;
    const seedB = teams.find((t) => t.id === b.teamId)?.seed;
    if (seedA != null && seedB != null && seedA !== seedB) return seedA - seedB;
    return a.teamName.localeCompare(b.teamName);
  });

  list.forEach((row, i) => {
    row.rank = i + 1;
  });
  return list;
}

function headToHead(teamAId: string, teamBId: string, matches: StandingMatch[]) {
  const direct = matches.filter(
    (m) =>
      (m.teamAId === teamAId && m.teamBId === teamBId) ||
      (m.teamAId === teamBId && m.teamBId === teamAId),
  );
  if (direct.length === 0) return 0;
  const aWins = direct.filter((m) => m.winnerTeamId === teamAId).length;
  const bWins = direct.filter((m) => m.winnerTeamId === teamBId).length;
  if (aWins !== bWins) return bWins - aWins;
  return 0;
}

type TeamRef = { id: string; name: string | null; members?: TeamLike["members"] };

export type EliminationResult = {
  champion: TeamRef | null;
  runnerUp: TeamRef | null;
  /** Winner of the bronze (third-place) match, when one was played. */
  bronze: TeamRef | null;
  semifinalists: TeamRef[];
  finalMatchId: string | null;
};

type BracketMatch = {
  id: string;
  bracketType: string;
  round: number;
  status: string;
  winnerTeamId: string | null;
  teamAId: string | null;
  teamBId: string | null;
  nextMatchId?: string | null;
  teamA?: TeamRef | null;
  teamB?: TeamRef | null;
};

/** Derive champion, runner-up and semifinalists from an elimination bracket. */
export function computeEliminationResult(matches: BracketMatch[]): EliminationResult {
  const bronzeMatch = matches.find((m) => m.bracketType === "BRONZE" && m.status === "COMPLETED" && m.winnerTeamId);
  const bronze = bronzeMatch
    ? (bronzeMatch.winnerTeamId === bronzeMatch.teamAId ? bronzeMatch.teamA : bronzeMatch.teamB) ?? null
    : null;
  const elim = matches.filter((m) =>
    ["WINNERS", "LOSERS", "GRAND_FINAL", "GRAND_FINAL_RESET", "PLAYOFF"].includes(m.bracketType),
  );
  const resets = elim.filter((m) => m.bracketType === "GRAND_FINAL_RESET");
  const gf = elim.find((m) => m.bracketType === "GRAND_FINAL");
  let finalMatch: BracketMatch | null | undefined;

  if (resets.length > 0) {
    finalMatch = resets[resets.length - 1];
    // First grand final was won by the losers-side team, so the reset decides it.
    if (finalMatch.status !== "COMPLETED") finalMatch = null;
  } else if (gf) {
    if (gf.status === "COMPLETED") {
      // If the losers-side team (teamB) won, a reset must exist before crowning a champion.
      if (gf.winnerTeamId && gf.winnerTeamId === gf.teamBId && gf.teamAId !== gf.teamBId) {
        return { champion: null, runnerUp: null, bronze, semifinalists: [], finalMatchId: gf.id };
      }
      finalMatch = gf;
    } else {
      finalMatch = null;
    }
  } else {
    const main = elim.filter((m) => m.bracketType === "WINNERS" || m.bracketType === "PLAYOFF");
    if (main.length === 0) return { champion: null, runnerUp: null, bronze, semifinalists: [], finalMatchId: null };
    const maxRound = Math.max(...main.map((m) => m.round));
    finalMatch = main.find((m) => m.round === maxRound);
    if (finalMatch && finalMatch.status !== "COMPLETED") finalMatch = null;
  }

  if (!finalMatch || !finalMatch.winnerTeamId) {
    return { champion: null, runnerUp: null, bronze, semifinalists: [], finalMatchId: finalMatch?.id || null };
  }

  const winnerIsA = finalMatch.winnerTeamId === finalMatch.teamAId;
  const champion = winnerIsA ? finalMatch.teamA : finalMatch.teamB;
  const runnerUp = winnerIsA ? finalMatch.teamB : finalMatch.teamA;
  const loserId = winnerIsA ? finalMatch.teamBId : finalMatch.teamAId;

  // Semifinal losers: completed matches immediately feeding the final.
  const feeders = elim.filter((m) => m.nextMatchId === finalMatch.id && m.status === "COMPLETED");
  const semifinalists: TeamRef[] = [];
  if (feeders.length > 0) {
    for (const f of feeders) {
      const loserIdF = f.winnerTeamId === f.teamAId ? f.teamBId : f.teamAId;
      const loser = loserIdF === f.teamAId ? f.teamA : f.teamB;
      if (loser && !semifinalists.some((s) => s.id === loser.id)) semifinalists.push(loser);
    }
  } else {
    // Single-elimination final has no forward pointer from its semifinal in some
    // manually created draws, so fall back to previous-round losers.
    const bracketType = finalMatch.bracketType;
    const prevRound = finalMatch.round - 1;
    const semis = elim.filter(
      (m) => m.bracketType === bracketType && m.round === prevRound && m.status === "COMPLETED",
    );
    for (const f of semis) {
      const loserIdF = f.winnerTeamId === f.teamAId ? f.teamBId : f.teamAId;
      const loser = loserIdF === f.teamAId ? f.teamA : f.teamB;
      if (loser && !semifinalists.some((s) => s.id === loser.id)) semifinalists.push(loser);
    }
  }

  // Guard against including the runner-up twice.
  const filteredSemis = semifinalists.filter((s) => s.id !== champion?.id && s.id !== runnerUp?.id && s.id !== loserId);
  return {
    champion: champion || null,
    runnerUp: runnerUp || null,
    bronze,
    semifinalists: filteredSemis,
    finalMatchId: finalMatch.id,
  };
}
