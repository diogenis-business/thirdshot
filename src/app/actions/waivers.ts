"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { AppError } from "@/lib/rbac";
import { fail, type ActionState } from "@/lib/action-state";
import {
  activeWaiverForClub,
  isMinorUser,
  isWaiverEventType,
  readAcceptance,
  recordSignature,
  resolveWaiverEvent,
} from "@/lib/waivers";

function isRedirectError(error: unknown) {
  const digest = (error as { digest?: string } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}

export async function signWaiverAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in to sign the waiver. Your session may have expired.");
  const eventType = String(formData.get("eventType") || "");
  const eventId = String(formData.get("eventId") || "");
  const nextRaw = String(formData.get("next") || "");
  const next = nextRaw.startsWith("/") && !nextRaw.startsWith("//") ? nextRaw : "";
  if (!isWaiverEventType(eventType) || !eventId) return fail("Waiver request not found.");

  let fallback = "/dashboard?notice=waiver";
  try {
    const event = await resolveWaiverEvent(eventType, eventId);
    if (!event) throw new AppError("That event no longer exists.");
    fallback =
      eventType === "TOURNAMENT"
        ? "/my-tournaments?notice=waiver"
        : eventType === "LEAGUE"
          ? "/my-leagues?notice=waiver"
          : `/events/${eventId}?notice=waiver`;
    if (!event.required) throw new AppError("This event does not ask for a waiver.");
    const waiver = await activeWaiverForClub(event.clubId);
    if (!waiver) throw new AppError("This club does not have an active waiver.");
    const acceptance = readAcceptance(formData, await isMinorUser(user.id));
    await recordSignature({ waiver, userId: user.id, eventType, eventId, acceptance });
    revalidatePath("/my-tournaments");
    revalidatePath("/my-leagues");
    revalidatePath(event.href);
    redirect(next || fallback);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) return fail(error.message);
    console.error("signWaiverAction", error);
    return fail("We could not save your waiver. Please try again.");
  }
}
