type TeamLike = {
  name?: string | null;
  members?: Array<{ user?: { firstName?: string | null; lastName?: string | null } | null }> | null;
} | null | undefined;

/** Short team label: explicit name, otherwise surnames joined by a slash. */
export function teamDisplayName(team: TeamLike): string {
  if (!team) return "TBD";
  if (team.name && team.name.trim()) return team.name.trim();
  const names = (team.members || [])
    .map((m) => m.user?.lastName || m.user?.firstName || "")
    .filter(Boolean);
  if (names.length === 0) return "TBD";
  if (names.length === 1) return names[0];
  return `${names[0]} / ${names[names.length - 1]}`;
}

/** Full team label: full names of every member. */
export function teamRosterName(team: TeamLike): string {
  if (!team) return "TBD";
  const names = (team.members || [])
    .map((m) => `${m.user?.firstName || ""} ${m.user?.lastName || ""}`.trim())
    .filter(Boolean);
  return names.join(" / ") || teamDisplayName(team);
}
