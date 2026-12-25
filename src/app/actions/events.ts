"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { closeStripeCheckout, createPendingPayment, refundPayment } from "@/lib/payments";
import { AppError } from "@/lib/rbac";
import { fail, type ActionState } from "@/lib/action-state";
import { activeWaiverForClub, hasSigned, isMinorUser, readAcceptance, recordSignature } from "@/lib/waivers";
import { FULL_REFUND_POLICY } from "@/lib/refunds";

export async function registerEventAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  const eventId = String(formData.get("eventId") || "");
  if (!user) return fail("Please sign in to register for this event.");
  const event = await prisma.clubEvent.findUnique({
    where: { id: eventId },
    include: { _count: { select: { registrations: { where: { status: { not: "CANCELLED" } } } } } },
  });
  if (!event || !event.published) return fail("This event is not available.");
  if (!event.registrationOpen) return fail("Registration is closed for this event.");
  if (event.endsAt < new Date()) return fail("This event has already ended.");
  if (event.capacity != null && event._count.registrations >= event.capacity) return fail("This event is full. Contact the club to join the waitlist.");

  const waiver = event.waiverRequired ? await activeWaiverForClub(event.clubId) : null;
  let acceptance: ReturnType<typeof readAcceptance> | null = null;
  if (waiver) {
    const signed = await hasSigned({ waiverId: waiver.id, version: waiver.version, userId: user.id, eventType: "CLUB_EVENT", eventId: eventId });
    if (!signed) {
      try {
        acceptance = readAcceptance(formData, await isMinorUser(user.id));
      } catch (error) {
        if (error instanceof AppError) return fail(error.message);
        throw error;
      }
    }
  }
  const saveWaiver = async () => {
    if (!waiver || !acceptance) return;
    await recordSignature({ waiver, userId: user.id, eventType: "CLUB_EVENT", eventId, acceptance });
  };

  const existing = await prisma.clubEventRegistration.findUnique({
    where: { eventId_userId: { eventId, userId: user.id } },
    include: { payment: true },
  });
  if (existing && existing.status !== "CANCELLED") return fail("You are already registered for this event.");
  if (existing && existing.status === "CANCELLED") {
    if (existing.payment && existing.payment.status === "PENDING") {
      const closed = await closeStripeCheckout(existing.payment);
      if (closed === "paid") {
        // The old checkout was paid at the last moment: send the money back before a new registration.
        await refundPayment(existing.payment.id);
      } else {
        await prisma.payment.delete({ where: { id: existing.payment.id } });
      }
    }
    await prisma.clubEventRegistration.delete({ where: { id: existing.id } });
  }

  if (event.feeCents <= 0) {
    await prisma.clubEventRegistration.create({ data: { eventId, userId: user.id, status: "CONFIRMED" } });
    await saveWaiver();
    await prisma.notification.create({
      data: { userId: user.id, type: "EVENT", title: "You're registered", body: `Your spot at ${event.title} is confirmed.`, link: `/events/${event.id}` },
    });
    revalidatePath(`/events/${event.id}`);
    redirect(`/events/${event.id}?notice=registered`);
  }

  const registration = await prisma.clubEventRegistration.create({
    data: { eventId, userId: user.id, status: "PENDING_PAYMENT" },
  });
  await saveWaiver();
  const payment = await createPendingPayment({
    userId: user.id,
    purpose: "CLUB_EVENT",
    description: `${event.title} — event entry`,
    amountCents: event.feeCents,
    subtotalCents: event.feeCents,
    discountCents: 0,
    processingFeeCents: 0,
    passFees: false,
    refundPolicyText: FULL_REFUND_POLICY,
    clubEventRegistrationId: registration.id,
  });
  redirect(`/checkout/${payment.id}`);
}

export async function cancelEventRegistrationAction(formData: FormData) {
  const user = await getCurrentUser();
  const eventId = String(formData.get("eventId") || "");
  if (!user) redirect(`/login?next=${encodeURIComponent(`/events/${eventId}`)}`);
  let target = `/events/${eventId}`;
  try {
    const reg = await prisma.clubEventRegistration.findUnique({
      where: { eventId_userId: { eventId, userId: user.id } },
      include: { payment: true, event: true },
    });
    if (!reg || reg.status === "CANCELLED") throw new AppError("You are not registered for this event.");
    let payment = reg.payment;
    if (payment?.status === "PENDING") {
      // Close an open Stripe Checkout page first. If the card was just paid, refund it below.
      const closed = await closeStripeCheckout(payment);
      if (closed === "paid") payment = await prisma.payment.findUnique({ where: { id: payment.id } });
    }
    if (payment?.status === "PAID") {
      await refundPayment(payment.id);
    } else if (payment?.status === "PENDING") {
      await prisma.payment.update({ where: { id: payment.id }, data: { status: "CANCELLED" } });
    }
    await prisma.clubEventRegistration.update({ where: { id: reg.id }, data: { status: "CANCELLED" } });
    await prisma.notification.create({
      data: { userId: user.id, type: "EVENT", title: "Event registration cancelled", body: `Your spot at ${reg.event.title} was cancelled.`, link: `/events/${eventId}` },
    });
    revalidatePath(`/events/${eventId}`);
    target = `/events/${eventId}?notice=cancelled`;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not cancel registration.";
    redirect(`/events/${eventId}?error=${encodeURIComponent(message)}`);
  }
  redirect(target);
}
