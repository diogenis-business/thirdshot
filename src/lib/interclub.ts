// Shared wording for full inter-club divisions. Used on the register page and the public league page.
// Keep this file free of server imports so the register form (a client component) can use it.

export type FullDivisionInput = {
  /** Division name. Used by the short warning. */
  divisionName?: string;
  registeredCount: number;
  maxTeams: number;
  /** Players per team. 1 means a singles division, so the count is in players, not teams. */
  teamSize?: number;
  /** Applications waiting for commissioner review (status APPLIED). */
  appliedCount: number;
};

const countUnit = (teamSize?: number) => (teamSize === 1 ? "players" : "teams");

/** True when a division has no open spots left. */
export function isDivisionFull(registeredCount: number, maxTeams: number) {
  return registeredCount >= maxTeams;
}

/** "No applications are waiting for review." / "1 application is waiting for review." / "N applications are waiting for review." */
export function waitingApplicationsText(count: number) {
  if (count === 0) return "No applications are waiting for review.";
  if (count === 1) return "1 application is waiting for review.";
  return `${count} applications are waiting for review.`;
}

/** Long note: the register page and the public division list. */
export function fullDivisionNote({ registeredCount, maxTeams, teamSize, appliedCount }: FullDivisionInput) {
  return {
    headline: `This division is full (${registeredCount} / ${maxTeams} ${countUnit(teamSize)}).`,
    body: `You can still apply. ${waitingApplicationsText(appliedCount)} The commissioner can approve a team only when a spot opens. Approval is not guaranteed.`,
  };
}

/** Short warning: the league page banner and registration box, shown on every tab. */
export function fullDivisionWarning({ divisionName, registeredCount, maxTeams, teamSize, appliedCount }: FullDivisionInput) {
  return {
    headline: `${divisionName || "This division"} is full (${registeredCount} / ${maxTeams} ${countUnit(teamSize)}).`,
    body: `${waitingApplicationsText(appliedCount)} You can still apply. Approval is not guaranteed.`,
  };
}
