import { describe, expect, it } from "vitest";
import { computeEliminationResult } from "@/lib/standings";

type Ref = { id: string; name: string | null };

function match(
  id: string,
  bracketType: string,
  round: number,
  a: Ref,
  b: Ref,
  winner: Ref | null,
  extra: { status?: string; nextMatchId?: string } = {},
) {
  return {
    id,
    bracketType,
    round,
    status: extra.status ?? (winner ? "COMPLETED" : "SCHEDULED"),
    teamAId: a.id,
    teamBId: b.id,
    winnerTeamId: winner?.id ?? null,
    nextMatchId: extra.nextMatchId,
    teamA: a,
    teamB: b,
  };
}

const a: Ref = { id: "a", name: "Alpha" };
const b: Ref = { id: "b", name: "Bravo" };
const c: Ref = { id: "c", name: "Charlie" };
const d: Ref = { id: "d", name: "Delta" };

const semis = [
  match("s1", "WINNERS", 1, a, b, a, { nextMatchId: "f" }),
  match("s2", "WINNERS", 1, c, d, c, { nextMatchId: "f" }),
];
const final = match("f", "WINNERS", 2, a, c, a);

describe("computeEliminationResult bronze", () => {
  it("returns the bronze-match winner with the champion and runner-up", () => {
    // The losers' side team (Delta) wins the bronze match.
    const result = computeEliminationResult([...semis, final, match("br", "BRONZE", 2, b, d, d)]);
    expect(result.champion?.id).toBe("a");
    expect(result.runnerUp?.id).toBe("c");
    expect(result.bronze?.id).toBe("d");
  });

  it("has no bronze winner until the bronze match is complete", () => {
    const result = computeEliminationResult([...semis, final, match("br", "BRONZE", 2, b, d, null)]);
    expect(result.champion?.id).toBe("a");
    expect(result.runnerUp?.id).toBe("c");
    expect(result.bronze).toBeNull();
  });

  it("keeps the bronze winner when the final is not complete yet", () => {
    const result = computeEliminationResult([
      ...semis,
      match("f", "WINNERS", 2, a, c, null),
      match("br", "BRONZE", 2, b, d, b),
    ]);
    expect(result.champion).toBeNull();
    expect(result.bronze?.id).toBe("b");
  });
});
