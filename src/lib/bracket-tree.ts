/**
 * Tree layout helper for knockout brackets (winners bracket and pool playoff).
 * The draw plans feed match `m` of round `r` into match `ceil(m / 2)` of round
 * `r + 1`, so the pairing is read from the round and match number alone.
 */

export type KnockoutNode<T> = {
  match: T;
  /** Feeder matches, top card first. Empty for a first-round card. */
  feeders: KnockoutNode<T>[];
};

export type KnockoutMatch = { round: number; matchNumber: number; id: string };

function keyOf(match: { round: number; matchNumber: number }) {
  return `${match.round}:${match.matchNumber}`;
}

/**
 * Build the tree for the visible matches of one knockout bracket. Pass only
 * matches that should show on the page; a bye left out of the list is skipped,
 * so a card fed by one visible match gets one child, and a card with no
 * visible feeders is a leaf. Returns one root per final (normally one), in
 * round and match order.
 */
export function buildKnockoutTree<T extends KnockoutMatch>(matches: T[]): KnockoutNode<T>[] {
  const byKey = new Map<string, T>();
  for (const match of matches) byKey.set(keyOf(match), match);

  const feedersByKey = new Map<string, T[]>();
  const hasParent = new Set<string>();
  for (const match of matches) {
    const parent = byKey.get(keyOf({ round: match.round + 1, matchNumber: Math.ceil(match.matchNumber / 2) }));
    if (!parent) continue;
    const parentKey = keyOf(parent);
    feedersByKey.set(parentKey, [...(feedersByKey.get(parentKey) ?? []), match]);
    hasParent.add(keyOf(match));
  }

  const build = (match: T): KnockoutNode<T> => ({
    match,
    feeders: (feedersByKey.get(keyOf(match)) ?? [])
      .slice()
      .sort((a, b) => a.matchNumber - b.matchNumber)
      .map(build),
  });

  return matches
    .filter((match) => !hasParent.has(keyOf(match)))
    .sort((a, b) => a.round - b.round || a.matchNumber - b.matchNumber)
    .map(build);
}
