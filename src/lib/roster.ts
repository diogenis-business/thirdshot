/** Team roster helpers. Substitutes (role "SUB") do not count toward team size or the team rating. */

export const SUB_ROLE = "SUB";

export function isRosterPlayer(member: { role: string }) {
  return member.role !== SUB_ROLE;
}

export function rosterPlayers<T extends { role: string }>(members: T[]): T[] {
  return members.filter(isRosterPlayer);
}

export function substituteMembers<T extends { role: string }>(members: T[]): T[] {
  return members.filter((m) => m.role === SUB_ROLE);
}
