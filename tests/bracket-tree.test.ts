import { describe, expect, it } from "vitest";
import { buildKnockoutTree, type KnockoutNode } from "@/lib/bracket-tree";
import { buildDoubleEliminationPlan, buildSingleEliminationPlan, type PlannedNode } from "@/lib/bracket-plans";

type Lite = { id: string; round: number; matchNumber: number; bracketType: string };

function lite(node: PlannedNode): Lite {
  return { id: node.key, round: node.round, matchNumber: node.matchNumber, bracketType: node.bracketType };
}

/** Winners matches that show on the page: byes (a round 1 slot without a team) are left out. */
function shownWinners(seeds: Array<number | null>, opts: { stage?: "MAIN" | "PLAYOFF" } = {}): Lite[] {
  return buildSingleEliminationPlan(seeds, opts)
    .nodes.filter((node) => node.bracketType === "WINNERS")
    .filter((node) => node.round > 1 || (node.teamAIndex != null && node.teamBIndex != null))
    .map(lite);
}

function count(node: KnockoutNode<Lite>): number {
  return 1 + node.feeders.reduce((sum, feeder) => sum + count(feeder), 0);
}

function shape(node: KnockoutNode<Lite>): unknown {
  return [node.match.round, node.match.matchNumber, node.feeders.map(shape)];
}

describe("buildKnockoutTree", () => {
  it("pairs an 8-team bracket: final fed by the two semifinals, each fed by two quarterfinals", () => {
    const roots = buildKnockoutTree(shownWinners([0, 1, 2, 3, 4, 5, 6, 7]));
    expect(roots).toHaveLength(1);
    expect(shape(roots[0])).toEqual([
      3,
      1,
      [
        [2, 1, [[1, 1, []], [1, 2, []]]],
        [2, 2, [[1, 3, []], [1, 4, []]]],
      ],
    ]);
    expect(count(roots[0])).toBe(7);
  });

  it("leaves out byes, so a card with one feeder gets one child", () => {
    // Six teams in an eight-slot draw: round 1 matches 1 and 3 are byes.
    const roots = buildKnockoutTree(shownWinners([0, 1, 2, 3, 4, 5]));
    expect(shape(roots[0])).toEqual([
      3,
      1,
      [
        [2, 1, [[1, 2, []]]],
        [2, 2, [[1, 4, []]]],
      ],
    ]);
  });

  it("keeps a lone match as a leaf and turns a 4-team bracket into a two-card tree", () => {
    expect(shape(buildKnockoutTree(shownWinners([0, 1]))[0])).toEqual([1, 1, []]);
    expect(shape(buildKnockoutTree(shownWinners([0, 1, 2]))[0])).toEqual([2, 1, [[1, 2, []]]]);
    expect(shape(buildKnockoutTree(shownWinners([0, 1, 2, 3]))[0])).toEqual([
      2,
      1,
      [
        [1, 1, []],
        [1, 2, []],
      ],
    ]);
  });

  it("leaves the bronze match out of a pool playoff tree", () => {
    const playoff = shownWinners([0, 1, 2, 3, 4, 5, 6, 7], { stage: "PLAYOFF" });
    const withBronze = buildSingleEliminationPlan([0, 1, 2, 3, 4, 5, 6, 7], { stage: "PLAYOFF", bronze: true });
    expect(withBronze.nodes.some((node) => node.bracketType === "BRONZE")).toBe(true);
    const roots = buildKnockoutTree(playoff);
    expect(roots).toHaveLength(1);
    expect((shape(roots[0]) as [number, number, unknown[]]).slice(0, 2)).toEqual([3, 1]);
    expect(count(roots[0])).toBe(7);
  });

  it("builds the winners side of a double-elimination bracket and stops at the winners final", () => {
    const plan = buildDoubleEliminationPlan([0, 1, 2, 3, 4, 5, 6, 7]);
    const winners = plan.nodes.filter((node) => node.bracketType === "WINNERS").map(lite);
    const roots = buildKnockoutTree(winners);
    expect(roots).toHaveLength(1);
    expect(shape(roots[0])).toEqual([
      3,
      1,
      [
        [2, 1, [[1, 1, []], [1, 2, []]]],
        [2, 2, [[1, 3, []], [1, 4, []]]],
      ],
    ]);
  });
});
