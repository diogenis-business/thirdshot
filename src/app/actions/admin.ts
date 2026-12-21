"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { fail, ok, type ActionState } from "@/lib/action-state";

function isRedirectError(error: unknown) {
  const digest = (error as { digest?: string } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}

function bust() {
  revalidatePath("/", "layout");
}

export async function setUserAccessAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const admin = await getCurrentUser();
  if (!admin || admin.role !== "PLATFORM_ADMIN") return fail("Platform admin access is required.");
  const userId = String(formData.get("userId") || "");
  const role = ["USER", "PLATFORM_ADMIN"].includes(String(formData.get("role"))) ? String(formData.get("role")) : null;
  const isActive = formData.get("isActive") === "on";
  if (!role) return fail("Choose a valid role.");
  if (userId === admin.id && (role !== "PLATFORM_ADMIN" || !isActive)) {
    return fail("You cannot remove your own platform admin access or deactivate your own account.");
  }
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, firstName: true, role: true, isActive: true } });
  if (!target) return fail("User not found.");
  await prisma.user.update({ where: { id: userId }, data: { role, isActive } });
  if (!isActive) await prisma.session.deleteMany({ where: { userId } });
  if (target.role !== role || target.isActive !== isActive) {
    await prisma.notification.create({
      data: {
        userId,
        type: "SYSTEM",
        title: isActive ? "Account access updated" : "Account deactivated",
        body: isActive ? `Your account role is now ${role === "PLATFORM_ADMIN" ? "platform admin" : "player"}.` : "Your account has been deactivated by a platform admin. Contact support for help.",
        link: "/dashboard",
      },
    });
  }
  bust();
  return ok(`${target.firstName}'s access saved${isActive ? "" : " (signed out everywhere)"}.`);
}

export async function setClubPublishedAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const admin = await getCurrentUser();
  if (!admin || admin.role !== "PLATFORM_ADMIN") return fail("Platform admin access is required.");
  const clubId = String(formData.get("clubId") || "");
  const isPublished = formData.get("isPublished") === "on";
  const club = await prisma.club.findUnique({ where: { id: clubId } });
  if (!club) return fail("Club not found.");
  await prisma.club.update({ where: { id: clubId }, data: { isPublished } });
  bust();
  return ok(`${club.name} is now ${isPublished ? "published" : "hidden from the public directory"}.`);
}

export async function setTournamentFeaturedAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const admin = await getCurrentUser();
  if (!admin || admin.role !== "PLATFORM_ADMIN") return fail("Platform admin access is required.");
  const tournamentId = String(formData.get("tournamentId") || "");
  const isFeatured = formData.get("isFeatured") === "on";
  const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId } });
  if (!tournament) return fail("Tournament not found.");
  await prisma.tournament.update({ where: { id: tournamentId }, data: { isFeatured } });
  bust();
  return ok(`${tournament.name} is ${isFeatured ? "featured on the home page" : "no longer featured"}.`);
}

export async function setLeagueFeaturedAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const admin = await getCurrentUser();
  if (!admin || admin.role !== "PLATFORM_ADMIN") return fail("Platform admin access is required.");
  const leagueId = String(formData.get("leagueId") || "");
  const isFeatured = formData.get("isFeatured") === "on";
  const league = await prisma.league.findUnique({ where: { id: leagueId } });
  if (!league) return fail("League not found.");
  await prisma.league.update({ where: { id: leagueId }, data: { isFeatured } });
  bust();
  return ok(`${league.name} is ${isFeatured ? "featured on the home page" : "no longer featured"}.`);
}

export async function setSubscriptionStatusAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const admin = await getCurrentUser();
  if (!admin || admin.role !== "PLATFORM_ADMIN") return fail("Platform admin access is required.");
  const subscriptionId = String(formData.get("subscriptionId") || "");
  const status = ["ACTIVE", "PAST_DUE", "CANCELLED"].includes(String(formData.get("status"))) ? String(formData.get("status")) : null;
  if (!status) return fail("Choose a valid subscription status.");
  const sub = await prisma.subscription.findUnique({ where: { id: subscriptionId }, include: { club: { select: { name: true } } } });
  if (!sub) return fail("Subscription not found.");
  await prisma.subscription.update({ where: { id: subscriptionId }, data: { status } });
  bust();
  return ok(`${sub.club.name} subscription marked ${status.replace("_", " ").toLowerCase()}.`);
}

export async function updateMessageStatusAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const admin = await getCurrentUser();
  if (!admin || admin.role !== "PLATFORM_ADMIN") return fail("Platform admin access is required.");
  const messageId = String(formData.get("messageId") || "");
  const status = ["NEW", "READ", "CLOSED"].includes(String(formData.get("status"))) ? String(formData.get("status")) : null;
  if (!status) return fail("Choose a valid message status.");
  const message = await prisma.contactMessage.findUnique({ where: { id: messageId } });
  if (!message) return fail("Message not found.");
  await prisma.contactMessage.update({ where: { id: messageId }, data: { status } });
  revalidatePath("/admin/messages");
  revalidatePath("/admin");
  return ok(`Message marked ${status.toLowerCase()}.`);
}

export async function deleteContactMessageAction(formData: FormData) {
  const admin = await getCurrentUser();
  if (!admin || admin.role !== "PLATFORM_ADMIN") redirect("/login?next=%2Fadmin");
  const messageId = String(formData.get("messageId") || "");
  try {
    await prisma.contactMessage.deleteMany({ where: { id: messageId } });
    revalidatePath("/admin/messages");
    revalidatePath("/admin");
    redirect("/admin/messages?notice=" + encodeURIComponent("Message deleted."));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    console.error("deleteContactMessageAction", error);
    redirect("/admin/messages?error=" + encodeURIComponent("Could not delete the message."));
  }
}
