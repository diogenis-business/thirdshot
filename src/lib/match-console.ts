// Match-day console pure rules: the match queue across pools, open courts, the court timer,
// court-call notices and the checks before a match goes on court. No database imports
// here, so tests stay fast.

import { validEmail } from "./prep-sim";

export type ConsolePlayer = { id: string; name: string };

export type ConsoleTeam = { id: string; name: string; players: ConsolePlayer[] };

export type ConsoleCourt = { id: string; name: string; status: string };

export type ConsoleMatch = {
  id: string;
  divisionId: string;
  divisionName: string;
  divisionSort: number;
  poolName: string | null;
  roundName: string | null;
  round: number;
  matchNumber: number;
  status: string;
  courtId: string | null;
  scheduledAt: Date | null;
  startedAt: Date | null;
  /** Organiser queue position (1 is next), or null for the default order. */
  queueOrder: number | null;
  teamA: ConsoleTeam | null;
  teamB: ConsoleTeam | null;
};

/** A player who is on court right now, and where. */
export type BusyPlayer = { playerName: string; matchId: string; matchLabel: string; courtName: string };

export type QueueEntry = { match: ConsoleMatch; waitingOn: BusyPlayer[] };

export function matchLabel(match: ConsoleMatch): string {
  return `${match.teamA?.name ?? "TBD"} vs ${match.teamB?.name ?? "TBD"}`;
}

/** Pool and round label without repeats: "Pool A · Semifinal", or "Round 2" when neither is set. */
export function matchStage(match: ConsoleMatch): string {
  const parts = [...new Set([match.poolName, match.roundName].filter((x): x is string => !!x && x.trim().length > 0))];
  return parts.join(" · ") || `Round ${match.round}`;
}

/** Players in live matches, with the court and match they are playing. */
export function busyPlayers(matches: ConsoleMatch[], courts: ConsoleCourt[]): Map<string, BusyPlayer> {
  const courtNames = new Map(courts.map((c) => [c.id, c.name]));
  const busy = new Map<string, BusyPlayer>();
  for (const m of matches) {
    if (m.status !== "IN_PROGRESS") continue;
    const courtName = (m.courtId && courtNames.get(m.courtId)) || "a court without a number";
    for (const team of [m.teamA, m.teamB]) {
      for (const p of team?.players ?? []) {
        if (!busy.has(p.id)) {
          busy.set(p.id, { playerName: p.name, matchId: m.id, matchLabel: matchLabel(m), courtName });
        }
      }
    }
  }
  return busy;
}

/** The live match on a court, if any. */
export function liveMatchOnCourt(matches: ConsoleMatch[], courtId: string): ConsoleMatch | null {
  return matches.find((m) => m.status === "IN_PROGRESS" && m.courtId === courtId) ?? null;
}

/** Active courts with no live match. */
export function openCourts(courts: ConsoleCourt[], matches: ConsoleMatch[]): ConsoleCourt[] {
  return courts.filter((c) => c.status === "ACTIVE" && !liveMatchOnCourt(matches, c.id));
}

/**
 * The match queue: every scheduled match with both teams set, from every division and pool.
 * Ready matches come first; a match is "waiting on players" when one of its players is in a
 * live match. Then by scheduled time (no time last), division order, round and match number.
 */
export function queueEntries(matches: ConsoleMatch[], courts: ConsoleCourt[]): QueueEntry[] {
  const busy = busyPlayers(matches, courts);
  const entries: QueueEntry[] = [];
  for (const match of matches) {
    if (match.status !== "SCHEDULED" || !match.teamA || !match.teamB) continue;
    const waitingOn: BusyPlayer[] = [];
    const seen = new Set<string>();
    for (const p of [...match.teamA.players, ...match.teamB.players]) {
      const b = busy.get(p.id);
      if (b && b.matchId !== match.id && !seen.has(p.id)) {
        seen.add(p.id);
        waitingOn.push(b);
      }
    }
    entries.push({ match, waitingOn });
  }
  const time = (m: ConsoleMatch) => m.scheduledAt?.getTime() ?? Number.POSITIVE_INFINITY;
  const order = (m: ConsoleMatch) => m.queueOrder ?? Number.POSITIVE_INFINITY;
  return entries.sort(
    (a, b) =>
      order(a.match) - order(b.match) ||
      Number(a.waitingOn.length > 0) - Number(b.waitingOn.length > 0) ||
      time(a.match) - time(b.match) ||
      a.match.divisionSort - b.match.divisionSort ||
      a.match.round - b.match.round ||
      a.match.matchNumber - b.match.matchNumber ||
      a.match.id.localeCompare(b.match.id),
  );
}

/**
 * Why a match cannot go on a court now, or null when it can. Checks the match state,
 * the court, a live match already on that court, and players still playing elsewhere.
 */
export function assignProblem(input: {
  match: ConsoleMatch;
  court: ConsoleCourt;
  courtBusy: ConsoleMatch | null;
  busy: Map<string, BusyPlayer>;
}): string | null {
  const { match, court, courtBusy, busy } = input;
  if (match.status === "IN_PROGRESS") {
    return match.courtId === court.id ? "This match is already live on this court." : "This match is already live on another court.";
  }
  if (match.status !== "SCHEDULED") return "Only a scheduled match can be sent to a court.";
  if (!match.teamA || !match.teamB) return "This match is still waiting for both teams.";
  if (court.status !== "ACTIVE") return `${court.name} is not active. Choose an active court.`;
  if (courtBusy) {
    return `${court.name} already has a live match (${matchLabel(courtBusy)}). Finish it or return it to the queue first.`;
  }
  for (const team of [match.teamA, match.teamB]) {
    for (const p of team.players) {
      const b = busy.get(p.id);
      if (b && b.matchId !== match.id) {
        return `${p.name} is still playing on ${b.courtName} (${b.matchLabel}). Send this match when that one ends.`;
      }
    }
  }
  return null;
}

/**
 * Auto-assign plan: fill the open courts, in court name order, with the first queue
 * matches whose players are all free. A player picked for one court is busy for the rest
 * of the run, so no player lands on two courts. Stops at the first court with no fit.
 */
export function autoAssignPlan(input: {
  courts: ConsoleCourt[];
  openCourts: ConsoleCourt[];
  queue: QueueEntry[];
  live: ConsoleMatch[];
}): Array<{ match: ConsoleMatch; court: ConsoleCourt }> {
  const busy = new Set(busyPlayers(input.live, input.courts).keys());
  const pending = [...input.queue];
  const out: Array<{ match: ConsoleMatch; court: ConsoleCourt }> = [];
  for (const court of input.openCourts) {
    if (court.status !== "ACTIVE") continue;
    const index = pending.findIndex((entry) => {
      const m = entry.match;
      if (m.status !== "SCHEDULED" || !m.teamA || !m.teamB) return false;
      return [...m.teamA.players, ...m.teamB.players].every((p) => !busy.has(p.id));
    });
    if (index === -1) break;
    const [entry] = pending.splice(index, 1);
    if (!entry) break;
    for (const p of [...(entry.match.teamA?.players ?? []), ...(entry.match.teamB?.players ?? [])]) busy.add(p.id);
    out.push({ match: entry.match, court });
  }
  return out;
}

export type CourtCallCounts = {
  players: number;
  emailSent: number;
  emailFailed: number;
  emailSkipped: number;
  /** True when RESEND_API_KEY is not set. */
  emailOff: boolean;
};

/** The court-call part of a console banner: players notified and email counts. */
export function courtCallReport(c: CourtCallCounts): string {
  let text = ` ${c.players} player${c.players === 1 ? "" : "s"} notified.`;
  if (c.emailOff) {
    text += " Email not sent: RESEND_API_KEY is not set.";
    if (c.emailSkipped > 0) text += ` ${c.emailSkipped} skipped (no email address).`;
  } else {
    text += ` Email: ${c.emailSent} sent, ${c.emailFailed} failed, ${c.emailSkipped} skipped (no email address).`;
  }
  return text;
}

/** The next few queue matches shown on the TV board, in queue order. */
export function nextUp(queue: QueueEntry[], limit = 5): QueueEntry[] {
  return queue.slice(0, Math.max(0, limit));
}

/**
 * Console banner text for an auto-assign run: what went to which court, plus the
 * court-call summary. With no assignments it says why nothing went out.
 */
export function autoAssignReport(
  lead: string,
  run: { assigned: Array<{ label: string; courtName: string }>; calls: CourtCallCounts; noticeFailed?: boolean },
): string {
  if (run.assigned.length === 0) {
    return `${lead} No open court has a ready match right now. The next match goes out when a court frees.`;
  }
  const list = run.assigned.map((a) => `${a.courtName}: ${a.label}`).join("; ");
  const head = `${lead} ${run.assigned.length} match${run.assigned.length === 1 ? "" : "es"} sent: ${list}.`;
  return head + (run.noticeFailed ? " Player notices could not be sent." : courtCallReport(run.calls));
}

/** "12m", or "1h 05m" for an hour or more. */
export function fmtElapsed(minutes: number): string {
  const m = Math.max(0, Math.floor(minutes));
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

/** Whole minutes since a match went live, or null when it has no start time. */
export function elapsedMinutes(startedAt: Date | null, now: Date): number | null {
  if (!startedAt) return null;
  const ms = now.getTime() - startedAt.getTime();
  return Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 60000)) : null;
}

/* ------------------------------- Court calls -------------------------------- */

export type CourtCallNotice = { userId: string; type: string; title: string; body: string; link: string };

export type CourtCallEmail = { userId: string; to: string; subject: string; text: string };

/**
 * Court call when a match goes on court: one in-app notice and one email copy for every
 * roster player on both teams. A player without a valid email address still gets the
 * in-app notice and is counted as skipped.
 */
export function courtCallMessages(input: {
  match: ConsoleMatch;
  courtName: string;
  eventName: string;
  /** Public app URL without a trailing slash, for the link in the email. */
  appUrl: string;
  /** Email address by user id. Missing, blank or bad text counts as no email. */
  emails: Record<string, string | null | undefined>;
}): { notices: CourtCallNotice[]; emails: CourtCallEmail[]; skipped: number } {
  const { match, courtName, eventName } = input;
  const base = input.appUrl.trim().replace(/\/+$/, "");
  const title = `You're on ${courtName} now`;
  const teams = matchLabel(match);
  const where = matchStage(match);
  const body = `${eventName} · ${match.divisionName} · ${where} · Match #${match.matchNumber}: ${teams}. Head to ${courtName} for your match.`;
  const link = "/my-matches";
  const notices: CourtCallNotice[] = [];
  const emails: CourtCallEmail[] = [];
  let skipped = 0;
  const seen = new Set<string>();
  for (const team of [match.teamA, match.teamB]) {
    for (const p of team?.players ?? []) {
      if (!p.id || seen.has(p.id)) continue;
      seen.add(p.id);
      notices.push({ userId: p.id, type: "MATCH", title, body, link });
      const to = validEmail(input.emails[p.id]);
      if (!to) {
        skipped++;
        continue;
      }
      emails.push({
        userId: p.id,
        to,
        subject: `${eventName}: go to ${courtName} now`,
        text: `${title}\n\n${body}\n\nSee your matches: ${base}${link}`,
      });
    }
  }
  return { notices, emails, skipped };
}
