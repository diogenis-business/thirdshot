"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { createStripeCheckout, fulfillPayment, paymentMode } from "@/lib/payments";
import { promoteNextLeagueWaitlist, promoteNextTournamentWaitlist } from "@/lib/registration-admin";
import { releaseDiscountCode } from "@/lib/pricing-server";
import { fail, type ActionState } from "@/lib/action-state";

async function loadOwnedPayment(paymentId: string) {
  const user = await getCurrentUser();
  if (!user) throw new Error("Please sign in again.");
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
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
    await loadOwnedPayment(paymentId);
    target = await createStripeCheckout(paymentId);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Stripe could not start a checkout session.";
    target = `/checkout/${paymentId}?error=${encodeURIComponent(message)}`;
  }
  redirect(target);
}

export async function cancelPendingPaymentAction(formData: FormData) {
  const paymentId = String(formData.get("paymentId") || "");
  let freedTournamentDivisionId: string | null = null;
  let freedLeagueDivisionId: string | null = null;
  let released = false;
  let codeToRelease: string | null = null;
  try {
    const payment = await loadOwnedPayment(paymentId);
    if (payment.status === "PENDING") {
      codeToRelease = payment.discountCodeId;
      await prisma.$transaction(async (tx) => {
        await tx.payment.update({ where: { id: payment.id }, data: { status: "CANCELLED" } });
        if (payment.tournamentRegistrationId) {
          const reg = await tx.tournamentRegistration.findUnique({ where: { id: payment.tournamentRegistrationId } });
          if (reg && reg.status === "PENDING_PAYMENT") {
            await tx.tournamentRegistration.update({ where: { id: reg.id }, data: { status: "CANCELLED" } });
            await tx.team.update({ where: { id: reg.teamId }, data: { status: "WITHDRAWN" } }).catch(() => null);
            freedTournamentDivisionId = reg.divisionId;
            released = true;
          }
        }
        if (payment.leagueRegistrationId) {
          const reg = await tx.leagueRegistration.findUnique({ where: { id: payment.leagueRegistrationId } });
          if (reg && reg.status === "PENDING_PAYMENT") {
            await tx.leagueRegistration.update({ where: { id: reg.id }, data: { status: "CANCELLED" } });
            await tx.team.update({ where: { id: reg.teamId }, data: { status: "WITHDRAWN" } }).catch(() => null);
            freedLeagueDivisionId = reg.divisionId;
            released = true;
          }
        }
        if (payment.clubEventRegistrationId) {
          const reg = await tx.clubEventRegistration.findUnique({ where: { id: payment.clubEventRegistrationId } });
          if (reg && reg.status === "PENDING_PAYMENT") {
            await tx.clubEventRegistration.update({ where: { id: reg.id }, data: { status: "CANCELLED" } });
          }
        }
      });
    }
  } catch (error) {
    console.error("cancelPendingPaymentAction", error);
    redirect("/dashboard?error=Could%20not%20cancel%20that%20checkout.");
  }

  // A cancelled checkout gives its discount code use back to the pool.
  if (codeToRelease) {
    try {
      await releaseDiscountCode(codeToRelease);
    } catch (error) {
      console.error("cancelPendingPaymentAction discount release", error);
    }
  }

  // The released spot goes to the first team on the waitlist for that division.
  let promoted = false;
  try {
    if (freedTournamentDivisionId) {
      promoted = (await promoteNextTournamentWaitlist(freedTournamentDivisionId)) !== null;
    } else if (freedLeagueDivisionId) {
      promoted = (await promoteNextLeagueWaitlist(freedLeagueDivisionId)) !== null;
    }
  } catch (error) {
    console.error("cancelPendingPaymentAction promote", error);
  }

  const notice = !released
    ? "Checkout cancelled."
    : promoted
      ? "Checkout cancelled. Your unpaid spot was released, and the next team on the waitlist was offered the spot."
      : "Checkout cancelled. Your unpaid spot was released.";
  revalidatePath("/", "layout");
  redirect(`/dashboard?notice=${encodeURIComponent(notice)}`);
}
