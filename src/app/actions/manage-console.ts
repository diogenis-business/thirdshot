"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { AppError, assertCanManageTournament } from "@/lib/rbac";
import { fail, type ActionState } from "@/lib/action-state";
import {
  consoleMatchInclude,
  toConsoleMatch,
  type ConsoleMatchRow,
} from "@/lib/match-console-data";
import { assignProblem, busyPlayers, liveMatchOnCourt, matchLabel, type ConsoleMatch } from "@/lib/match-console";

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

/**
 * Match-day console: send a scheduled match from the queue to an open court and start its
 * timer. Blocked when the court has a live match, a player is still playing, or a team is
 * not set yet.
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
      include: { ...consoleMatchInclude, tournament: { select: { id: true, clubId: true, status: true } } },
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
    const match = toConsole(row);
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
    consoleNotice(row.tournament.id, `${matchLabel(match)} sent to ${court.name}. The court timer started.`);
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
