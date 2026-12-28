"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { AppError, assertCanManageTournament } from "@/lib/rbac";
import { fail, type ActionState } from "@/lib/action-state";
import { consoleMatchInclude, loadTournamentConsole, toConsoleMatch, type ConsoleMatchRow } from "@/lib/match-console-data";
import {
  assignProblem,
  autoAssignReport,
  busyPlayers,
  courtCallReport,
  liveMatchOnCourt,
  matchLabel,
  queueEntries,
  type ConsoleMatch,
} from "@/lib/match-console";
import { autoAssignTournament, notifyCourtCall } from "@/lib/court-calls";
import { newTvKey } from "@/lib/tv";

function bust() {
  revalidatePath("/", "layout");
}

function isRedirectError(error: unknown) {
  const digest = (error as { digest?: string } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}

/** Back to the console with a short notice that stays on the page (also after a refresh). */
function consoleNotice(tournamentId: string, notice: string): never {
  redirect(`/manage/tournaments/${tournamentId}/console?notice=${encodeURIComponent(notice)}`);
}

function consoleError(tournamentId: string, error: string): never {
  redirect(`/manage/tournaments/${tournamentId}/console?error=${encodeURIComponent(error)}`);
}

/** Request origin for email links (APP_URL still wins when it is set). */
async function requestOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  if (!host) return "";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * Match-day console: send a scheduled match from the queue to an open court and start its
 * timer. Blocked when the court has a live match, a player is still playing, or a team is
 * not set yet. Both teams get a court call (in-app notice plus email when set up).
 */
export async function assignMatchToCourtAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const matchId = String(formData.get("matchId") || "");
  const courtId = String(formData.get("courtId") || "");
  if (!courtId) return fail("Choose an open court.");
  try {
    const row = await prisma.match.findUnique({
      where: { id: matchId },
      include: {
        ...consoleMatchInclude,
        division: { select: { name: true, sortOrder: true } },
        tournament: { select: { id: true, clubId: true, status: true, name: true } },
      },
    });
    if (!row) return fail("Match not found.");
    if (!row.tournament) return fail("This match is not in a tournament.");
    await assertCanManageTournament(user, { clubId: row.tournament.clubId });

    const court = await prisma.court.findUnique({
      where: { id: courtId },
      select: { id: true, name: true, status: true, clubId: true },
    });
    if (!court || court.clubId !== row.tournament.clubId) return fail("Choose a court that belongs to this club.");

    const liveRows = await prisma.match.findMany({
      where: { tournamentId: row.tournament.id, status: "IN_PROGRESS" },
      include: consoleMatchInclude,
    });
    const toConsole = (r: ConsoleMatchRow): ConsoleMatch => toConsoleMatch(r, undefined);
    const match = toConsoleMatch(row, row.division ? { name: row.division.name, sortOrder: row.division.sortOrder } : undefined);
    const live = liveRows.map(toConsole);
    const problem = assignProblem({
      match,
      court,
      courtBusy: liveMatchOnCourt(live, court.id),
      busy: busyPlayers(live, [court]),
    });
    if (problem) return fail(problem);

    await prisma.match.update({
      where: { id: matchId },
      data: { status: "IN_PROGRESS", courtId: court.id, startedAt: new Date() },
    });
    await prisma.tournament.updateMany({
      where: { id: row.tournament.id, status: { in: ["PUBLISHED", "REGISTRATION_CLOSED"] } },
      data: { status: "IN_PROGRESS" },
    });
    bust();
    const outcome = await notifyCourtCall({
      match,
      courtName: court.name,
      eventName: row.tournament.name,
      origin: await requestOrigin(),
    });
    let notice = `${matchLabel(match)} sent to ${court.name}. The court timer started.`;
    notice += outcome.failed ? " Player notices could not be sent." : courtCallReport(outcome);
    consoleNotice(row.tournament.id, notice);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) return fail(error.message);
    console.error("assignMatchToCourtAction", error);
    return fail("Could not send the match to the court.");
  }
}

/** Match-day console: take a live match off its court and put it back in the queue. */
export async function returnMatchToQueueAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const matchId = String(formData.get("matchId") || "");
  try {
    const row = await prisma.match.findUnique({
      where: { id: matchId },
      include: { ...consoleMatchInclude, tournament: { select: { id: true, clubId: true } } },
    });
    if (!row) return fail("Match not found.");
    if (!row.tournament) return fail("This match is not in a tournament.");
    await assertCanManageTournament(user, { clubId: row.tournament.clubId });
    if (row.status !== "IN_PROGRESS") return fail("Only a live match can go back to the queue.");
    const label = matchLabel(toConsoleMatch(row, undefined));
    const courtName = row.court?.name;
    await prisma.match.update({
      where: { id: matchId },
      data: { status: "SCHEDULED", courtId: null, startedAt: null },
    });
    bust();
    consoleNotice(row.tournament.id, `${label} is back in the queue.${courtName ? ` ${courtName} is open.` : ""}`);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) return fail(error.message);
    console.error("returnMatchToQueueAction", error);
    return fail("Could not return the match to the queue.");
  }
}

/** Turn auto-assign on (and fill open courts at once) or pause it. */
export async function setAutoAssignAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const tournamentId = String(formData.get("tournamentId") || "");
  const enabled = String(formData.get("enabled") || "") === "1";
  try {
    const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { id: true, clubId: true } });
    if (!tournament) return fail("Tournament not found.");
    await assertCanManageTournament(user, { clubId: tournament.clubId });
    await prisma.tournament.update({ where: { id: tournamentId }, data: { autoAssign: enabled } });
    bust();
    if (!enabled) {
      consoleNotice(tournamentId, "Auto-assign is paused. Open courts stay open until you send matches yourself.");
    }
    const run = await autoAssignTournament(tournamentId, { origin: await requestOrigin() });
    if (!run) return fail("Could not run auto-assign.");
    consoleNotice(tournamentId, autoAssignReport("Auto-assign is on.", run));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) return fail(error.message);
    console.error("setAutoAssignAction", error);
    return fail("Could not change auto-assign.");
  }
}

/** Run auto-assign now (only while the switch is on), for example after freeing a court. */
export async function runAutoAssignAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const tournamentId = String(formData.get("tournamentId") || "");
  try {
    const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { id: true, clubId: true, autoAssign: true } });
    if (!tournament) return fail("Tournament not found.");
    await assertCanManageTournament(user, { clubId: tournament.clubId });
    if (!tournament.autoAssign) return fail("Turn on auto-assign first.");
    const run = await autoAssignTournament(tournamentId, { origin: await requestOrigin() });
    if (!run) return fail("Auto-assign is off.");
    bust();
    consoleNotice(tournamentId, autoAssignReport("Auto-assign:", run));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) return fail(error.message);
    console.error("runAutoAssignAction", error);
    return fail("Could not run auto-assign.");
  }
}

/**
 * TV display: turn the keyed public court board on, make a new link, or turn it off.
 * mode = "on" | "rotate" | "off".
 */
export async function setTvDisplayAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const tournamentId = String(formData.get("tournamentId") || "");
  const mode = String(formData.get("mode") || "");
  try {
    const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { id: true, clubId: true } });
    if (!tournament) return fail("Tournament not found.");
    await assertCanManageTournament(user, { clubId: tournament.clubId });
    if (mode === "off") {
      await prisma.tournament.update({ where: { id: tournamentId }, data: { tvKey: null } });
      bust();
      consoleNotice(tournamentId, "TV display is off. The old TV address no longer works.");
    }
    if (mode !== "on" && mode !== "rotate") return fail("Choose on, new link or off.");
    const key = newTvKey();
    await prisma.tournament.update({ where: { id: tournamentId }, data: { tvKey: key } });
    bust();
    const origin = await requestOrigin();
    const lead = mode === "rotate" ? "New TV link made. The old link no longer works." : "TV display is on.";
    consoleNotice(tournamentId, `${lead} Open this address on the TV: ${origin}/live/${key}`);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) return fail(error.message);
    console.error("setTvDisplayAction", error);
    return fail("Could not change the TV display.");
  }
}

/**
 * Move one match up or down in the queue. Saves the whole queue order (1, 2, 3...) so the
 * organiser's order is kept for manual sends and for auto-assign. Used as a plain form action.
 */
export async function moveQueueMatchAction(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  const matchId = String(formData.get("matchId") || "");
  const direction = String(formData.get("direction") || "");
  if (!user) redirect("/login");
  const row = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true, tournament: { select: { id: true, clubId: true } } },
  });
  if (!row?.tournament) redirect(`/manage?error=${encodeURIComponent("Match not found.")}`);
  const tournamentId = row.tournament.id;
  try {
    await assertCanManageTournament(user, { clubId: row.tournament.clubId });
    if (direction !== "up" && direction !== "down") return consoleError(tournamentId, "Choose up or down to move a match.");
    const data = await loadTournamentConsole(tournamentId);
    if (!data) return consoleError(tournamentId, "Tournament not found.");
    const queue = queueEntries(data.matches, data.courts);
    const index = queue.findIndex((q) => q.match.id === matchId);
    if (index === -1) return consoleError(tournamentId, "This match is not in the queue.");
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= queue.length) {
      return consoleNotice(tournamentId, `Already at the ${direction === "up" ? "top" : "bottom"} of the queue.`);
    }
    const order = queue.map((q) => q.match);
    const [moved] = order.splice(index, 1);
    order.splice(target, 0, moved!);
    await prisma.$transaction(order.map((m, i) => prisma.match.update({ where: { id: m.id }, data: { queueOrder: i + 1 } })));
    bust();
    consoleNotice(tournamentId, `Moved ${matchLabel(moved!)} ${direction} in the queue.`);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error("moveQueueMatchAction", error);
    consoleError(tournamentId, error instanceof AppError ? error.message : "Could not change the queue order.");
  }
}
