/**
 * Pure draw-plan builders. A plan is persisted by src/lib/draws.ts.
 * Team indexes refer to positions in the ordered eligible-team list.
 */

export type Slot = "A" | "B";

export type PlannedNode = {
  key: string;
  bracketType: string;
  round: number;
  matchNumber: number;
  poolName?: string;
  teamAIndex?: number | null;
  teamBIndex?: number | null;
  next?: { key: string; slot: Slot };
  loserNext?: { key: string; slot: Slot };
};

export type PlannedBracket = {
  key: string;
  name: string;
  format: string;
  stage: "MAIN" | "POOL" | "PLAYOFF";
  poolName?: string;
  size?: number;
  sortOrder: number;
  nodes: PlannedNode[];
};

export function nextPowerOfTwo(n: number) {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/** Standard bracket seed order: 1v8, 4v5, 2v7, 3v6 for an 8-team draw. */
export function seedOrder(size: number): number[] {
  let order = [1, 2];
  while (order.length < size) {
    const next = order.length * 2;
    order = order.flatMap((seed) => [seed, next + 1 - seed]);
  }
  return order;
}

function teamFromSeeds(seeds: Array<number | null | undefined>, seedNumber: number): number | null {
  const value = seeds[seedNumber - 1];
  return value === undefined || value === null ? null : value;
}

/**
 * Single elimination. `seeds` lists global team indexes in seed order
 * (#1 first). Missing seeds become byes.
 */
export function buildSingleEliminationPlan(
  seeds: Array<number | null>,
  opts: { format?: string; stage?: "MAIN" | "PLAYOFF"; name?: string; sortOrder?: number } = {},
): PlannedBracket {
  const size = Math.max(2, nextPowerOfTwo(Math.max(2, seeds.length)));
  const rounds = Math.log2(size);
  const order = seedOrder(size);
  const nodes: PlannedNode[] = [];
  const format = opts.format || "SINGLE_ELIMINATION";
  const prefix = opts.stage === "PLAYOFF" ? "p" : "w";

  for (let round = 1; round <= rounds; round++) {
    const count = size / 2 ** round;
    for (let i = 0; i < count; i++) {
      const node: PlannedNode = {
        key: `${prefix}-r${round}-m${i}`,
        bracketType: "WINNERS",
        round,
        matchNumber: i + 1,
      };
      if (round === 1) {
        node.teamAIndex = teamFromSeeds(seeds, order[i * 2]);
        node.teamBIndex = teamFromSeeds(seeds, order[i * 2 + 1]);
      }
      if (round < rounds) {
        node.next = { key: `${prefix}-r${round + 1}-m${Math.floor(i / 2)}`, slot: i % 2 === 0 ? "A" : "B" };
      }
      nodes.push(node);
    }
  }

  return {
    key: opts.stage === "PLAYOFF" ? "playoff" : "main",
    name: opts.name || "Main bracket",
    format,
    stage: opts.stage || "MAIN",
    size,
    sortOrder: opts.sortOrder ?? 0,
    nodes,
  };
}

/**
 * Double elimination with winners bracket, losers bracket and grand final.
 * A bracket reset match is created at completion time if the losers-side
 * finalist wins the first grand final.
 */
export function buildDoubleEliminationPlan(seeds: Array<number | null>): PlannedBracket {
  const size = Math.max(4, nextPowerOfTwo(Math.max(4, seeds.length)));
  const k = Math.log2(size);
  const order = seedOrder(size);
  const nodes = new Map<string, PlannedNode>();

  const add = (node: PlannedNode) => {
    nodes.set(node.key, node);
    return node;
  };
  const setNext = (fromKey: string, toKey: string, slot: Slot) => {
    const node = nodes.get(fromKey);
    if (node) node.next = { key: toKey, slot };
  };
  const setLoserNext = (fromKey: string, toKey: string, slot: Slot) => {
    const node = nodes.get(fromKey);
    if (node) node.loserNext = { key: toKey, slot };
  };

  // Winners bracket.
  for (let round = 1; round <= k; round++) {
    const count = size / 2 ** round;
    for (let i = 0; i < count; i++) {
      const key = `w-r${round}-m${i}`;
      const node: PlannedNode = { key, bracketType: "WINNERS", round, matchNumber: i + 1 };
      if (round === 1) {
        node.teamAIndex = teamFromSeeds(seeds, order[i * 2]);
        node.teamBIndex = teamFromSeeds(seeds, order[i * 2 + 1]);
      }
      add(node);
      if (round < k) {
        setNext(key, `w-r${round + 1}-m${Math.floor(i / 2)}`, i % 2 === 0 ? "A" : "B");
      } else {
        setNext(key, "gf", "A");
      }
      if (round === 1) {
        setLoserNext(key, `l-r1-m${Math.floor(i / 2)}`, i % 2 === 0 ? "A" : "B");
      } else {
        setLoserNext(key, `l-r${2 * (round - 1)}-m${i}`, "B");
      }
    }
  }

  // Losers bracket.
  for (let round = 1; round <= 2 * k - 2; round++) {
    let count: number;
    if (round === 1) count = size / 4;
    else if (round % 2 === 0) count = size / 2 ** (round / 2 + 1);
    else count = size / 2 ** ((round + 3) / 2);

    for (let i = 0; i < count; i++) {
      const key = `l-r${round}-m${i}`;
      add({ key, bracketType: "LOSERS", round, matchNumber: i + 1 });

      // Incoming winners.
      if (round === 1) {
        // WB round 1 losers were wired above into slots A and B.
      } else if (round % 2 === 0) {
        setNext(`l-r${round - 1}-m${i}`, key, "A");
        // WB loser is wired from the winners bracket above into slot B.
      } else {
        setNext(`l-r${round - 1}-m${i * 2}`, key, "A");
        setNext(`l-r${round - 1}-m${i * 2 + 1}`, key, "B");
      }

      // Outgoing winner.
      if (round === 2 * k - 2) {
        setNext(key, "gf", "B");
      } else if (round % 2 === 0) {
        setNext(key, `l-r${round + 1}-m${Math.floor(i / 2)}`, i % 2 === 0 ? "A" : "B");
      } else {
        setNext(key, `l-r${round + 1}-m${i}`, "A");
      }
    }
  }

  add({ key: "gf", bracketType: "GRAND_FINAL", round: k + 1, matchNumber: 1 });

  return {
    key: "main",
    name: "Double-elimination bracket",
    format: "DOUBLE_ELIMINATION",
    stage: "MAIN",
    size,
    sortOrder: 0,
    nodes: [...nodes.values()],
  };
}

/** Circle-method round robin. */
export function buildRoundRobinNodes(
  teamIndexes: number[],
  opts: { bracketType?: string; poolName?: string; roundOffset?: number; keyPrefix?: string } = {},
): PlannedNode[] {
  if (teamIndexes.length < 2) return [];
  const ring: Array<number | null> = [...teamIndexes];
  if (ring.length % 2 === 1) ring.push(null);
  const n = ring.length;
  const rounds = n - 1;
  const nodes: PlannedNode[] = [];
  const bracketType = opts.bracketType || "ROUND_ROBIN";
  const prefix = opts.keyPrefix || "rr";
  const offset = opts.roundOffset || 0;
  let rotation = [...ring];

  for (let r = 0; r < rounds; r++) {
    let matchNumber = 1;
    for (let i = 0; i < n / 2; i++) {
      const a = rotation[i];
      const b = rotation[n - 1 - i];
      if (a === null || b === null) continue;
      // Alternate sides so no team is always listed first.
      const flip = r % 2 === 1;
      nodes.push({
        key: `${prefix}-r${r + 1 + offset}-m${i}`,
        bracketType,
        round: r + 1 + offset,
        matchNumber: matchNumber++,
        poolName: opts.poolName,
        teamAIndex: flip ? b : a,
        teamBIndex: flip ? a : b,
      });
    }
    // Keep the first team fixed and rotate the rest right.
    rotation = [rotation[0], rotation[n - 1], ...rotation.slice(1, n - 1)];
  }
  return nodes;
}

export function buildRoundRobinPlan(teamIndexes: number[]): PlannedBracket {
  return {
    key: "round-robin",
    name: "Round-robin table",
    format: "ROUND_ROBIN",
    stage: "MAIN",
    sortOrder: 0,
    nodes: buildRoundRobinNodes(teamIndexes, { keyPrefix: "rr" }),
  };
}

/** Snake-distribute teams into pools by seed. */
export function splitIntoPools(teamCount: number, poolCount: number): number[][] {
  const pools: number[][] = Array.from({ length: poolCount }, () => []);
  const indexes = Array.from({ length: teamCount }, (_, i) => i);
  indexes.forEach((teamIndex, i) => {
    const band = Math.floor(i / poolCount);
    const pos = i % poolCount;
    const pool = band % 2 === 0 ? pos : poolCount - 1 - pos;
    pools[pool].push(teamIndex);
  });
  return pools;
}

/**
 * League finals. `seeds` lists team indexes in final table order (#1 first).
 * Top 2: one final. Top 4: semifinals (1v4, 2v3), final, and an optional bronze match.
 */
export function buildLeaguePlayoffPlan(
  seeds: Array<number | null>,
  opts: { bronze?: boolean; name?: string; sortOrder?: number } = {},
): PlannedBracket {
  const nodes: PlannedNode[] = [];
  const finalKey = "lp-final";
  const bronze = !!opts.bronze && seeds.length >= 4;
  if (seeds.length >= 4) {
    nodes.push(
      {
        key: "lp-sf1",
        bracketType: "PLAYOFF",
        round: 1,
        matchNumber: 1,
        teamAIndex: seeds[0],
        teamBIndex: seeds[3],
        next: { key: finalKey, slot: "A" },
        ...(bronze ? { loserNext: { key: "lp-bronze", slot: "A" as const } } : {}),
      },
      {
        key: "lp-sf2",
        bracketType: "PLAYOFF",
        round: 1,
        matchNumber: 2,
        teamAIndex: seeds[1],
        teamBIndex: seeds[2],
        next: { key: finalKey, slot: "B" },
        ...(bronze ? { loserNext: { key: "lp-bronze", slot: "B" as const } } : {}),
      },
      { key: finalKey, bracketType: "PLAYOFF", round: 2, matchNumber: 1 },
    );
    if (bronze) {
      nodes.push({ key: "lp-bronze", bracketType: "BRONZE", round: 2, matchNumber: 2 });
    }
  } else {
    nodes.push({ key: finalKey, bracketType: "PLAYOFF", round: 1, matchNumber: 1, teamAIndex: seeds[0], teamBIndex: seeds[1] });
  }
  return {
    key: "league-playoffs",
    name: opts.name || "Playoffs",
    format: "PLAYOFF",
    stage: "PLAYOFF",
    size: seeds.length >= 4 ? 4 : 2,
    sortOrder: opts.sortOrder ?? 100,
    nodes,
  };
}

/**
 * Seed order for a pool-play playoff. `pools` lists each pool's teams in
 * standings order (winner first). One pool sends its top four; two to four
 * pools send the top two from each. The order keeps poolmates from meeting in
 * the first round of the bracket (1 vs 16, 8 vs 9, ... for a 16-team draw).
 */
export function poolPlayoffSeeds(pools: string[][]): string[] {
  if (pools.length === 1) return pools[0].slice(0, 4);
  if (pools.length < 2 || pools.length > 4) throw new Error("Playoff generation supports one to four pools.");
  const winners = pools.map((pool) => pool[0]);
  const runnersUp = pools.map((pool) => pool[1]);
  // Three pools: rotate the runners-up so C1 does not meet C2 in the first round.
  const orderedRunnersUp = pools.length === 3 ? [runnersUp[1], runnersUp[2], runnersUp[0]] : runnersUp;
  return [...winners, ...orderedRunnersUp];
}

export function buildPoolPlayPlans(teamCount: number, poolCount: number): PlannedBracket[] {
  const count = Math.max(1, Math.min(poolCount, Math.floor(teamCount / 2)));
  const pools = splitIntoPools(teamCount, count);
  const letters = "ABCDEFGH";
  return pools.map((indexes, i) => {
    const poolName = `Pool ${letters[i] || i + 1}`;
    return {
      key: `pool-${i + 1}`,
      name: poolName,
      format: "POOL_PLAY",
      stage: "POOL" as const,
      poolName,
      sortOrder: i,
      nodes: buildRoundRobinNodes(indexes, {
        bracketType: "POOL",
        poolName,
        keyPrefix: `p${i + 1}`,
      }).map((node, idx) => ({ ...node, key: `pool${i + 1}-${idx}` })),
    };
  });
}
