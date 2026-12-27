import { describe, expect, it } from "vitest";
import { buildDoubleEliminationPlan, buildSingleEliminationPlan, playoffSeedMap, poolPlayoffSeeds } from "@/lib/bracket-plans";

function pool(letter: string, size = 4) {
  return Array.from({ length: size }, (_, i) => `${letter}${i + 1}`);
}

/** First-round pairs of the bracket made from `seeds`, in match order. Null means a bye. */
function firstRound(seeds: string[]) {
  const plan = buildSingleEliminationPlan(seeds.map((_, i) => i));
  return plan.nodes
    .filter((node) => node.round === 1)
    .sort((a, b) => a.matchNumber - b.matchNumber)
    .map((node) => [node.teamAIndex != null ? seeds[node.teamAIndex] : null, node.teamBIndex != null ? seeds[node.teamBIndex] : null]);
}

describe("poolPlayoffSeeds", () => {
  it("one pool sends its top four, seeded 1v4 and 2v3", () => {
    const seeds = poolPlayoffSeeds([pool("A", 5)]);
    expect(seeds).toEqual(["A1", "A2", "A3", "A4"]);
    expect(firstRound(seeds)).toEqual([
      ["A1", "A4"],
      ["A2", "A3"],
    ]);
  });

  it("two pools send the top two: A1 vs B2 and B1 vs A2", () => {
    const seeds = poolPlayoffSeeds([pool("A"), pool("B")], 2);
    expect(firstRound(seeds)).toEqual([
      ["A1", "B2"],
      ["B1", "A2"],
    ]);
  });

  it("three pools send the top two: two byes and no poolmates in the first round", () => {
    const seeds = poolPlayoffSeeds([pool("A"), pool("B"), pool("C")], 2);
    expect(seeds).toHaveLength(6);
    expect(firstRound(seeds)).toEqual([
      ["A1", null],
      ["B2", "C2"],
      ["B1", null],
      ["C1", "A2"],
    ]);
  });

  it("four pools send the top two: every first-round pair is cross-pool", () => {
    const seeds = poolPlayoffSeeds([pool("A"), pool("B"), pool("C"), pool("D")], 2);
    expect(firstRound(seeds)).toEqual([
      ["A1", "D2"],
      ["D1", "A2"],
      ["B1", "C2"],
      ["C1", "B2"],
    ]);
  });

  it("four pools send the top four: 16 teams, no byes, no poolmates in the first round", () => {
    const pools = [pool("A"), pool("B"), pool("C"), pool("D")];
    const seeds = poolPlayoffSeeds(pools, 4);
    expect(seeds).toHaveLength(16);
    expect([...seeds].sort()).toEqual(pools.flat().sort());
    const pairs = firstRound(seeds);
    expect(pairs).toHaveLength(8);
    for (const [a, b] of pairs) {
      expect(a).not.toBeNull();
      expect(b).not.toBeNull();
      expect(a![0]).not.toBe(b![0]);
    }
  });

  it("three pools send the top four: 12 teams, four byes, no poolmates in the first round", () => {
    const pools = [pool("A"), pool("B"), pool("C")];
    const seeds = poolPlayoffSeeds(pools, 4);
    expect(seeds).toHaveLength(12);
    expect([...seeds].sort()).toEqual(pools.flat().sort());
    const pairs = firstRound(seeds);
    expect(pairs).toHaveLength(8);
    expect(pairs.filter(([a, b]) => a == null || b == null)).toHaveLength(4);
    for (const [a, b] of pairs) if (a && b) expect(a[0]).not.toBe(b[0]);
  });

  it("refuses top 4 when a pool has fewer than four teams", () => {
    const small = [pool("A", 3), pool("B", 3), pool("C", 3), pool("D", 3)];
    expect(() => poolPlayoffSeeds(small, 4)).toThrow(/at least 4 teams/);
  });
});

describe("bronze match", () => {
  it("feeds the third-place match from the two semifinal losers", () => {
    const seeds = poolPlayoffSeeds([pool("A"), pool("B"), pool("C"), pool("D")], 2);
    const plan = buildSingleEliminationPlan(
      seeds.map((_, i) => i),
      { stage: "PLAYOFF", bronze: true },
    );
    // 8 teams: quarterfinals (round 1), semifinals (round 2), final and bronze (round 3).
    const bronze = plan.nodes.filter((node) => node.bracketType === "BRONZE");
    expect(bronze).toHaveLength(1);
    expect(bronze[0]).toMatchObject({ round: 3, matchNumber: 2 });
    const semis = plan.nodes.filter((node) => node.round === 2);
    expect(semis).toHaveLength(2);
    expect(semis.map((node) => node.loserNext)).toEqual([
      { key: bronze[0].key, slot: "A" },
      { key: bronze[0].key, slot: "B" },
    ]);
    expect(bronze[0].next).toBeUndefined();
  });

  it("is left out when there are no semifinals", () => {
    const plan = buildSingleEliminationPlan([0, 1], { stage: "PLAYOFF", bronze: true });
    expect(plan.nodes.some((node) => node.bracketType === "BRONZE")).toBe(false);
  });

  it("works in a main draw and is left out with fewer than four teams", () => {
    const four = buildSingleEliminationPlan([0, 1, 2, 3], { bronze: true });
    expect(four.nodes.filter((node) => node.bracketType === "BRONZE")).toHaveLength(1);
    expect(four.nodes.filter((node) => node.round === 1).map((node) => node.loserNext?.slot)).toEqual(["A", "B"]);
    // Three teams: one semifinal is a bye, so there is no third-place match.
    const three = buildSingleEliminationPlan([0, 1, 2], { bronze: true });
    expect(three.nodes.some((node) => node.bracketType === "BRONZE")).toBe(false);
  });

  it("in double elimination, takes the last two teams out of the losers bracket", () => {
    // 8 teams: winners rounds 1-3, losers rounds 1-4 (round 4 is the losers final), grand final, bronze.
    const plan = buildDoubleEliminationPlan([0, 1, 2, 3, 4, 5, 6, 7], { bronze: true });
    const bronze = plan.nodes.filter((node) => node.bracketType === "BRONZE");
    expect(bronze).toHaveLength(1);
    expect(bronze[0]).toMatchObject({ key: "bronze", round: 4, matchNumber: 2 });
    expect(bronze[0].next).toBeUndefined();
    const beforeFinal = plan.nodes.find((node) => node.key === "l-r3-m0");
    const losersFinal = plan.nodes.find((node) => node.key === "l-r4-m0");
    expect(beforeFinal?.loserNext).toEqual({ key: "bronze", slot: "A" });
    expect(losersFinal?.loserNext).toEqual({ key: "bronze", slot: "B" });
    // The losers final still sends its winner to the grand final.
    expect(losersFinal?.next).toEqual({ key: "gf", slot: "B" });
  });

  it("in double elimination, is left out without the option and with fewer than four teams", () => {
    const plain = buildDoubleEliminationPlan([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(plain.nodes.some((node) => node.bracketType === "BRONZE")).toBe(false);
    expect(plain.nodes.some((node) => node.loserNext?.key === "bronze")).toBe(false);
    const four = buildDoubleEliminationPlan([0, 1, 2, 3], { bronze: true });
    const bronze = four.nodes.find((node) => node.bracketType === "BRONZE");
    expect(bronze).toMatchObject({ round: 3, matchNumber: 2 });
    expect(four.nodes.find((node) => node.key === "l-r1-m0")?.loserNext).toEqual({ key: "bronze", slot: "A" });
    expect(four.nodes.find((node) => node.key === "l-r2-m0")?.loserNext).toEqual({ key: "bronze", slot: "B" });
    const three = buildDoubleEliminationPlan([0, 1, 2, null], { bronze: true });
    expect(three.nodes.some((node) => node.bracketType === "BRONZE")).toBe(false);
  });
});

/** Seed label for each team, taken from the round 1 slots as the bracket page does. */
function seedLabels(seeds: string[]) {
  const plan = buildSingleEliminationPlan(
    seeds.map((_, i) => i),
    { stage: "PLAYOFF" },
  );
  return playoffSeedMap(
    plan.nodes
      .filter((node) => node.round === 1)
      .map((node) => ({
        matchNumber: node.matchNumber,
        teamAId: node.teamAIndex != null ? seeds[node.teamAIndex] : null,
        teamBId: node.teamBIndex != null ? seeds[node.teamBIndex] : null,
      })),
  );
}

describe("playoffSeedMap", () => {
  it("labels a 16-team pool playoff 1 to 16 in pool standings order", () => {
    const pools = [pool("A", 5), pool("B", 5), pool("C", 5), pool("D", 5)];
    const seeds = poolPlayoffSeeds(pools, 4);
    expect(seeds).toHaveLength(16);
    const labels = seedLabels(seeds);
    expect(labels.size).toBe(16);
    seeds.forEach((team, i) => expect(labels.get(team)).toBe(i + 1));
  });

  it("keeps seeds 1 to 12 when 12 teams have byes", () => {
    const seeds = poolPlayoffSeeds([pool("A"), pool("B"), pool("C")], 4);
    expect(seeds).toHaveLength(12);
    const labels = seedLabels(seeds);
    expect(labels.size).toBe(12);
    seeds.forEach((team, i) => expect(labels.get(team)).toBe(i + 1));
  });
});
