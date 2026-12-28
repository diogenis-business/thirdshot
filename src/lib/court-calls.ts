// Match-day console server helpers: court-call notices (in-app plus email) and the
// automatic court assign run. Shared by the console actions, the console page and
// match completion, so every way a match goes on court sends the same notice.

import { revalidatePath } from "next/cache";
import { prisma } from "./db";
import {
  autoAssignPlan,
  courtCallMessages,
  matchLabel,
  openCourts,
  queueEntries,
  type ConsoleMatch,
  type CourtCallCounts,
} from "./match-console";
import { loadTournamentConsole } from "./match-console-data";
import { deliverEmails, emailAppUrl, isEmailConfigured } from "./email";

export type CourtCallOutcome = CourtCallCounts & {
  /** True when the notice step itself failed. The match is on court either way. */
  failed: boolean;
};

/**
 * Notify every roster player on both teams that their match is on a court:
 * an in-app notice, plus an email copy when Resend is set up. Never throws.
 */
export async function notifyCourtCall(input: {
  match: ConsoleMatch;
  courtName: string;
  eventName: string;
  /** Request origin for email links; APP_URL wins when set. */
  origin?: string;
}): Promise<CourtCallOutcome> {
  const emailOff = !isEmailConfigured();
  try {
    const playerIds = [...new Set([input.match.teamA, input.match.teamB].flatMap((t) => (t?.players ?? []).map((p) => p.id)))].filter(Boolean);
    const emails = Object.fromEntries(
      (
        playerIds.length === 0
          ? []
          : await prisma.user.findMany({ where: { id: { in: playerIds } }, select: { id: true, email: true } })
      ).map((u) => [u.id, u.email]),
    );
    const { notices, emails: emailMessages, skipped } = courtCallMessages({
      match: input.match,
      courtName: input.courtName,
      eventName: input.eventName,
      appUrl: emailAppUrl(input.origin ?? ""),
      emails,
    });
    if (notices.length > 0) await prisma.notification.createMany({ data: notices });
    const counts = emailOff ? { sent: 0, failed: 0 } : await deliverEmails(emailMessages);
    return { players: notices.length, emailSent: counts.sent, emailFailed: counts.failed, emailSkipped: skipped, emailOff, failed: false };
  } catch (error) {
    console.error("notifyCourtCall", error);
    return { players: 0, emailSent: 0, emailFailed: 0, emailSkipped: 0, emailOff, failed: true };
  }
}

export type AutoAssignRun = {
  assigned: Array<{ matchId: string; label: string; courtName: string }>;
  calls: CourtCallCounts;
  /** True when at least one court-call notice step failed. */
  noticeFailed: boolean;
};

/**
 * Automatic court assign: when the tournament switch is on, send ready queue matches
 * (in the saved queue order) to open active courts until no court or no free match is
 * left. Each match gets the same court-call notice as a manual send. Returns null when
 * auto-assign is off.
 */
export async function autoAssignTournament(tournamentId: string, opts: { origin?: string } = {}): Promise<AutoAssignRun | null> {
  const data = await loadTournamentConsole(tournamentId);
  if (!data || !data.tournament.autoAssign) return null;
  const queue = queueEntries(data.matches, data.courts);
  const plan = autoAssignPlan({
    courts: data.courts,
    openCourts: openCourts(data.courts, data.matches),
    queue,
    live: data.matches,
  });
  const calls: CourtCallCounts = { players: 0, emailSent: 0, emailFailed: 0, emailSkipped: 0, emailOff: !isEmailConfigured() };
  const assigned: AutoAssignRun["assigned"] = [];
  let noticeFailed = false;
  for (const { match, court } of plan) {
    await prisma.match.update({
      where: { id: match.id },
      data: { status: "IN_PROGRESS", courtId: court.id, startedAt: new Date() },
    });
    const outcome = await notifyCourtCall({
      match,
      courtName: court.name,
      eventName: data.tournament.name,
      origin: opts.origin,
    });
    calls.players += outcome.players;
    calls.emailSent += outcome.emailSent;
    calls.emailFailed += outcome.emailFailed;
    calls.emailSkipped += outcome.emailSkipped;
    calls.emailOff = outcome.emailOff;
    if (outcome.failed) noticeFailed = true;
    assigned.push({ matchId: match.id, label: matchLabel(match), courtName: court.name });
  }
  if (assigned.length > 0) {
    await prisma.tournament.updateMany({
      where: { id: tournamentId, status: { in: ["PUBLISHED", "REGISTRATION_CLOSED"] } },
      data: { status: "IN_PROGRESS" },
    });
    // Not available when called outside a Next.js request (for example a script).
    try {
      revalidatePath("/", "layout");
    } catch {
      // The next page load reads fresh data anyway.
    }
  }
  return { assigned, calls, noticeFailed };
}
