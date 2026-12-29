"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { assertCanManageLeague, assertCanManageTournament, AppError } from "@/lib/rbac";
import { duprErrorMessage } from "@/lib/dupr";
import {
  disconnectDuprAccount,
  registerDuprWebhookNow,
  removeMatchFromDupr,
  sendAllDuprMatches,
  sendMatchToDupr,
  subscribeAllConnectedPlayers,
  syncDuprAccount,
} from "@/lib/dupr-server";
import { fail, ok, type ActionState } from "@/lib/action-state";

/* --------------------------------- Player actions --------------------------------- */

export async function disconnectDuprAction(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  try {
    await disconnectDuprAccount(user.id);
    revalidatePath("/profile");
    revalidatePath(`/players/${user.username}`);
    return ok("DUPR account disconnected. Your results are no longer sent with your DUPR ID.");
  } catch (error) {
    console.error("disconnectDuprAction", duprErrorMessage(error));
    return fail("Could not disconnect your DUPR account. Try again.");
  }
}

export async function syncDuprAction(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  try {
    await syncDuprAccount(user.id);
    revalidatePath("/profile");
    revalidatePath(`/players/${user.username}`);
    return ok("DUPR rating and account status are up to date.");
  } catch (error) {
    return fail(duprErrorMessage(error));
  }
}

/* --------------------------------- Organizer actions --------------------------------- */

type MatchPermission = { kind: "TOURNAMENT" | "LEAGUE"; eventId: string };

async function loadManageableMatch(matchId: string, user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>): Promise<MatchPermission | null> {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: {
      tournament: { select: { id: true, clubId: true } },
      league: { select: { id: true, clubId: true } },
    },
  });
  if (!match) return null;
  if (match.tournament) {
    await assertCanManageTournament(user, { clubId: match.tournament.clubId });
    return { kind: "TOURNAMENT", eventId: match.tournament.id };
  }
  if (match.league) {
    await assertCanManageLeague(user, { clubId: match.league.clubId });
    return { kind: "LEAGUE", eventId: match.league.id };
  }
  return null;
}

function duprResultsPath(kind: string, eventId: string) {
  return `/manage/${kind === "LEAGUE" ? "leagues" : "tournaments"}/${eventId}/dupr`;
}

export async function sendDuprMatchAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const matchId = String(formData.get("matchId") || "");
  try {
    const where = await loadManageableMatch(matchId, user);
    if (!where) return fail("Match not found or not part of an event you manage.");
    const result = await sendMatchToDupr(matchId, { userId: user.id });
    revalidatePath(duprResultsPath(where.kind, where.eventId));
    revalidatePath(`/manage/matches/${matchId}`);
    return result.ok ? ok(result.message) : fail(result.message);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("sendDuprMatchAction", duprErrorMessage(error));
    return fail("Could not send this match to DUPR. Try again.");
  }
}

export async function removeDuprMatchAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const matchId = String(formData.get("matchId") || "");
  try {
    const where = await loadManageableMatch(matchId, user);
    if (!where) return fail("Match not found or not part of an event you manage.");
    const result = await removeMatchFromDupr(matchId);
    revalidatePath(duprResultsPath(where.kind, where.eventId));
    return result.ok ? ok(result.message) : fail(result.message);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("removeDuprMatchAction", duprErrorMessage(error));
    return fail("Could not remove this match from DUPR. Try again.");
  }
}

export async function sendAllDuprMatchesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const kind = String(formData.get("kind") || "");
  const eventId = String(formData.get("eventId") || "");
  if ((kind !== "TOURNAMENT" && kind !== "LEAGUE") || !eventId) return fail("Event not found.");
  try {
    if (kind === "TOURNAMENT") {
      const event = await prisma.tournament.findUnique({ where: { id: eventId }, select: { clubId: true } });
      if (!event) return fail("Event not found.");
      await assertCanManageTournament(user, { clubId: event.clubId });
    } else {
      const event = await prisma.league.findUnique({ where: { id: eventId }, select: { clubId: true } });
      if (!event) return fail("Event not found.");
      await assertCanManageLeague(user, { clubId: event.clubId });
    }
    const result = await sendAllDuprMatches(kind, eventId, { userId: user.id });
    revalidatePath(duprResultsPath(kind, eventId));
    return ok(`DUPR send finished: ${result.sent} sent, ${result.failed} failed, ${result.skipped} skipped.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("sendAllDuprMatchesAction", duprErrorMessage(error));
    return fail("Could not send the matches to DUPR. Try again.");
  }
}

/* --------------------------------- Platform admin actions --------------------------------- */

async function requireAdmin() {
  const user = await getCurrentUser();
  if (!user) return { user: null, error: "Please sign in again." };
  if (user.role !== "PLATFORM_ADMIN") return { user: null, error: "You do not have access to platform administration." };
  return { user, error: null };
}

export async function registerDuprWebhookAction(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  if (!admin.user) return fail(admin.error as string);
  try {
    const url = await registerDuprWebhookNow();
    revalidatePath("/admin/dupr");
    return ok(`DUPR webhook registered: ${url}`);
  } catch (error) {
    console.error("registerDuprWebhookAction", duprErrorMessage(error));
    return fail(duprErrorMessage(error));
  }
}

export async function subscribeDuprPlayersAction(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  if (!admin.user) return fail(admin.error as string);
  try {
    const result = await subscribeAllConnectedPlayers();
    revalidatePath("/admin/dupr");
    return ok(`Rating updates requested for ${result.subscribed} connected player${result.subscribed === 1 ? "" : "s"}${result.failed ? `, ${result.failed} failed` : ""}.`);
  } catch (error) {
    console.error("subscribeDuprPlayersAction", duprErrorMessage(error));
    return fail(duprErrorMessage(error));
  }
}
