"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { closeStripeCheckout, createStripeCheckout, fulfillPayment, isCancelledEntryPayment, paymentMode } from "@/lib/payments";
import { cancelPendingPaymentAndRelease, closeCancelledEntryCheckout } from "@/lib/registration-admin";
import { fail, type ActionState } from "@/lib/action-state";

function isNextRedirect(error: unknown) {
  const digest = (error as { digest?: string } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}

async function loadOwnedPayment(paymentId: string) {
  const user = await getCurrentUser();
  if (!user) throw new Error("Please sign in again.");
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: {
      tournamentRegistration: { select: { status: true } },
      leagueRegistration: { select: { status: true } },
      leagueNightSignup: { select: { status: true } },
      clubEventRegistration: { select: { status: true } },
    },
  });
  if (!payment) throw new Error("Payment not found.");
  if (payment.userId !== user.id && user.role !== "PLATFORM_ADMIN") throw new Error("You do not have access to this payment.");
  return payment;
}

export async function payDemoAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const paymentId = String(formData.get("paymentId") || "");
  try {
    const payment = await loadOwnedPayment(paymentId);
    if (payment.status === "PAID") redirect(`/checkout/success?payment=${payment.id}`);
    if (payment.status !== "PENDING") return fail("This payment is no longer pending. Return to your dashboard to review it.");
    if (isCancelledEntryPayment(payment)) {
      // The entry was cancelled after this checkout opened. Close it the same way a cancel does.
      const outcome = await closeCancelledEntryCheckout(payment);
      if (outcome.paid) redirect(`/checkout/success?payment=${payment.id}`);
      revalidatePath("/", "layout");
      return fail("This entry was cancelled. The checkout was closed and no payment was taken.");
    }
    if (paymentMode() === "stripe") return fail("Stripe checkout is enabled for this deployment. Use the Stripe button instead.");
    await fulfillPayment(payment.id, { provider: "DEMO", method: "DEMO" });
  } catch (error) {
    const digest = (error as { digest?: string } | null)?.digest;
    if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT")) throw error;
    return fail(error instanceof Error ? error.message : "Payment could not be completed.");
  }
  revalidatePath("/dashboard");
  revalidatePath("/my-tournaments");
  revalidatePath("/my-leagues");
  redirect(`/checkout/success?payment=${paymentId}`);
}

export async function startStripeAction(formData: FormData) {
  const paymentId = String(formData.get("paymentId") || "");
  let target = `/checkout/${paymentId}?error=${encodeURIComponent("Stripe could not start a checkout session.")}`;
  try {
    const payment = await loadOwnedPayment(paymentId);
    if (payment.status === "PENDING" && isCancelledEntryPayment(payment)) {
      // The entry was cancelled after this checkout opened. Close it the same way a cancel does.
      const outcome = await closeCancelledEntryCheckout(payment);
      if (outcome.paid) {
        target = `/checkout/success?payment=${payment.id}`;
      } else {
        revalidatePath("/", "layout");
        target = `/dashboard?notice=${encodeURIComponent("This entry was cancelled. The checkout was closed and no payment was taken.")}`;
      }
    } else {
      // Return links use APP_URL when set, otherwise the origin this request came from.
      const store = await headers();
      const host = store.get("x-forwarded-host") || store.get("host");
      const proto = store.get("x-forwarded-proto") || (host && /^(localhost|127\.0\.0\.1)/.test(host) ? "http" : "https");
      const origin = host ? `${proto}://${host}` : null;
      target = await createStripeCheckout(paymentId, origin);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Stripe could not start a checkout session.";
    target = `/checkout/${paymentId}?error=${encodeURIComponent(message)}`;
  }
  redirect(target);
}

export async function cancelPendingPaymentAction(formData: FormData) {
  const paymentId = String(formData.get("paymentId") || "");
  let target = "/dashboard?error=Could%20not%20cancel%20that%20checkout.";
  try {
    const payment = await loadOwnedPayment(paymentId);
    if (payment.status === "PAID") {
      target = `/checkout/success?payment=${payment.id}`;
    } else if (payment.status !== "PENDING") {
      target = `/dashboard?notice=${encodeURIComponent("Checkout cancelled.")}`;
    } else {
      // Close an open Stripe Checkout page first. If the card was just paid, keep the payment.
      const closed = await closeStripeCheckout(payment);
      if (closed === "paid") {
        target = `/checkout/success?payment=${payment.id}`;
      } else {
        const outcome = await cancelPendingPaymentAndRelease(payment);
        if (!outcome.cancelled) {
          const fresh = await prisma.payment.findUnique({ where: { id: payment.id }, select: { status: true } });
          target = fresh?.status === "PAID" ? `/checkout/success?payment=${payment.id}` : `/dashboard?notice=${encodeURIComponent("Checkout cancelled.")}`;
        } else {
          const notice = !outcome.released
            ? "Checkout cancelled."
            : outcome.promoted
              ? "Checkout cancelled. Your unpaid spot was released, and the next team on the waitlist was offered the spot."
              : "Checkout cancelled. Your unpaid spot was released.";
          revalidatePath("/", "layout");
          target = `/dashboard?notice=${encodeURIComponent(notice)}`;
        }
      }
    }
  } catch (error) {
    if (isNextRedirect(error)) throw error;
    console.error("cancelPendingPaymentAction", error);
  }
  redirect(target);
}
