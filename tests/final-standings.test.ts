import { describe, expect, it } from "vitest";
import { computeFinalStandings, type FinalStandingsPlayoffMatch, type FinalStandingsPool } from "@/lib/final-standings";
import { diffPct } from "@/lib/format";

function team(id: string, seed: number) {
  return { id, name: `Team ${id.toUpperCase()}`, seed, members: [] };
}

function poolMatch(id: string, a: string, b: string, winner: string) {
  const aWon = winner === a;
  return {
    id,
    status: "COMPLETED",
    teamAId: a,
    teamBId: b,
    winnerTeamId: winner,
    games: [{ teamAScore: aWon ? 11 : 7, teamBScore: aWon ? 7 : 11 }],
  };
}

function playoffMatch(round: number, bracketType: string, a: string | null, b: string | null, winner: string | null) {
  return {
    bracketType,
    round,
    status: winner ? "COMPLETED" : "SCHEDULED",
    teamAId: a,
    teamBId: b,
    winnerTeamId: winner,
  } satisfies FinalStandingsPlayoffMatch;
}

// Two pools of four. Pool A: a1 > a2 > a3 > a4. Pool B: b1 > b2 > b3 > b4.
const pools: FinalStandingsPool[] = [
  {
    name: "Pool A",
    teams: [team("a1", 1), team("a2", 4), team("a3", 5), team("a4", 8)],
    matches: [
      poolMatch("pa1", "a1", "a2", "a1"),
      poolMatch("pa2", "a1", "a3", "a1"),
      poolMatch("pa3", "a1", "a4", "a1"),
      poolMatch("pa4", "a2", "a3", "a2"),
      poolMatch("pa5", "a2", "a4", "a2"),
      poolMatch("pa6", "a3", "a4", "a3"),
    ],
  },
  {
    name: "Pool B",
    teams: [team("b1", 2), team("b2", 3), team("b3", 6), team("b4", 7)],
    matches: [
      poolMatch("pb1", "b1", "b2", "b1"),
      poolMatch("pb2", "b1", "b3", "b1"),
      poolMatch("pb3", "b1", "b4", "b1"),
      poolMatch("pb4", "b2", "b3", "b2"),
      poolMatch("pb5", "b2", "b4", "b2"),
      poolMatch("pb6", "b3", "b4", "b3"),
    ],
  },
];

// Top two from each pool: a1, b1, a2, b2. Quarterfinal-free bracket:
// semifinals a1 v b2 and b1 v a2, then the final and the bronze match.
const semifinals = [
  playoffMatch(1, "WINNERS", "a1", "b2", "a1"),
  playoffMatch(1, "WINNERS", "b1", "a2", "b1"),
];
const final = playoffMatch(2, "WINNERS", "a1", "b1", "b1");
const bronze = playoffMatch(2, "BRONZE", "b2", "a2", "a2");

describe("diffPct", () => {
  it("shows the point difference as a share of all points in the games", () => {
    expect(diffPct(44, 8)).toBe("+69.2%");
    expect(diffPct(36, 19)).toBe("+30.9%");
    expect(diffPct(23, 27)).toBe("-8.0%");
    expect(diffPct(11, 11)).toBe("0.0%");
    expect(diffPct(0, 0)).toBe("—");
  });
});

describe("computeFinalStandings", () => {
  it("orders every team by playoff finish, then by round-robin record", () => {
    const rows = computeFinalStandings(pools, [...semifinals, final, bronze]);
    expect(rows.map((r) => [r.rank, r.teamId, r.pool, r.wins, r.losses, r.playoff])).toEqual([
      [1, "b1", "B", 3, 0, "Champion"],
      [2, "a1", "A", 3, 0, "Runner-up"],
      [3, "a2", "A", 2, 1, "Third place"],
      [4, "b2", "B", 2, 1, "Fourth place"],
      // Did not advance: by round-robin record (1–2 before 0–3), then entry seed.
      [5, "a3", "A", 1, 2, "Did not advance"],
      [6, "b3", "B", 1, 2, "Did not advance"],
      [7, "b4", "B", 0, 3, "Did not advance"],
      [8, "a4", "A", 0, 3, "Did not advance"],
    ]);
  });

  it("shows round names for teams that lose before the final", () => {
    // 8-team bracket: quarterfinals, semifinals, final.
    const qf = [
      playoffMatch(1, "WINNERS", "a1", "a4", "a1"),
      playoffMatch(1, "WINNERS", "a2", "a3", "a2"),
      playoffMatch(1, "WINNERS", "b1", "b4", "b1"),
      playoffMatch(1, "WINNERS", "b2", "b3", "b2"),
    ];
    const sf = [
      playoffMatch(2, "WINNERS", "a1", "a2", "a1"),
      playoffMatch(2, "WINNERS", "b1", "b2", "b1"),
    ];
    const f = playoffMatch(3, "WINNERS", "a1", "b1", "b1");
    const rows = computeFinalStandings(pools, [...qf, ...sf, f]);
    const byTeam = Object.fromEntries(rows.map((r) => [r.teamId, r.playoff]));
    expect(byTeam).toMatchObject({
      b1: "Champion",
      a1: "Runner-up",
      a2: "Semifinals",
      b2: "Semifinals",
      a3: "Quarterfinals",
      a4: "Quarterfinals",
      b3: "Quarterfinals",
      b4: "Quarterfinals",
    });
    expect(rows.find((r) => r.teamId === "a1")).toMatchObject({ pool: "A", wins: 3, losses: 0, rank: 2 });
  });

  it("keeps bronze-match teams below the runner-up until the bronze match is played", () => {
    const rows = computeFinalStandings(pools, [
      ...semifinals,
      final,
      playoffMatch(2, "BRONZE", "b2", "a2", null),
    ]);
    expect(rows.slice(0, 4).map((r) => [r.teamId, r.playoff])).toEqual([
      ["b1", "Champion"],
      ["a1", "Runner-up"],
      ["b2", "Still playing"],
      ["a2", "Still playing"],
    ]);
  });

  it("marks teams still in the playoff as still playing", () => {
    // Semifinals are done; the final and the bronze match are scheduled but not played.
    const rows = computeFinalStandings(pools, [
      ...semifinals,
      playoffMatch(2, "WINNERS", "a1", "b1", null),
      playoffMatch(2, "BRONZE", "b2", "a2", null),
    ]);
    expect(rows.map((r) => [r.teamId, r.playoff])).toEqual([
      ["a1", "Still playing"],
      ["b1", "Still playing"],
      ["b2", "Still playing"],
      ["a2", "Still playing"],
      ["a3", "Did not advance"],
      ["b3", "Did not advance"],
      ["b4", "Did not advance"],
      ["a4", "Did not advance"],
    ]);
  });
});
