"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";

export async function markNotificationReadAction(formData: FormData) {
  const user = await getCurrentUser();
  const id = String(formData.get("id") || "");
  if (!user || !id) return;
  await prisma.notification.updateMany({
    where: { id, userId: user.id, isRead: false },
    data: { isRead: true, readAt: new Date() },
  });
  revalidatePath("/notifications");
  revalidatePath("/dashboard");
}

export async function openNotificationAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=%2Fnotifications");
  const id = String(formData.get("id") || "");
  const notification = id
    ? await prisma.notification.findFirst({
        where: { id, userId: user.id },
        select: { link: true, isRead: true },
      })
    : null;
  if (!notification) redirect("/notifications");
  if (!notification.isRead) {
    await prisma.notification.updateMany({
      where: { id, userId: user.id, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    revalidatePath("/notifications");
    revalidatePath("/dashboard");
  }
  const link = notification.link || "";
  redirect(link.startsWith("/") && !link.startsWith("//") ? link : "/notifications");
}

export async function markAllNotificationsReadAction() {
  const user = await getCurrentUser();
  if (!user) return;
  await prisma.notification.updateMany({
    where: { userId: user.id, isRead: false },
    data: { isRead: true, readAt: new Date() },
  });
  revalidatePath("/notifications");
  revalidatePath("/dashboard");
}
