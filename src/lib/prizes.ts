// Prize list helpers shared by the organizer editor, the save action and the public page.

/** Finishing places shown in the prize editor. */
export const PRIZE_PLACES = [1, 2, 3] as const;

/** "1st", "2nd", "3rd", "4th", ... */
export function placeLabel(place: number): string {
  const mod100 = place % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${place}th`;
  switch (place % 10) {
    case 1:
      return `${place}st`;
    case 2:
      return `${place}nd`;
    case 3:
      return `${place}rd`;
    default:
      return `${place}th`;
  }
}

/** Form field name for one prize: prize_<divisionId>_<place>. */
export function prizeFieldName(divisionId: string, place: number): string {
  return `prize_${divisionId}_${place}`;
}

export type PrizeRow = { id: string; divisionId: string; place: number; description: string };

/** Group prize rows under each division, in division order, sorted by place. */
export function groupPrizesByDivision<T extends { id: string; name: string }>(
  divisions: T[],
  prizes: PrizeRow[],
): Array<{ division: T; prizes: PrizeRow[] }> {
  return divisions
    .map((division) => ({
      division,
      prizes: prizes.filter((p) => p.divisionId === division.id).sort((a, b) => a.place - b.place),
    }))
    .filter((group) => group.prizes.length > 0);
}
