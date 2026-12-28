/** Pure age helper (no database imports), shared by waivers and the prep wizard. */

/** Age in whole years on the given day, or null when no birth date is stored. */
export function ageOn(birthDate: Date | null | undefined, on: Date = new Date()): number | null {
  if (!birthDate) return null;
  let age = on.getFullYear() - birthDate.getFullYear();
  const month = on.getMonth() - birthDate.getMonth();
  if (month < 0 || (month === 0 && on.getDate() < birthDate.getDate())) age -= 1;
  return age;
}
