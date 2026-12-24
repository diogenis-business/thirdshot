import Stripe from "stripe";
import { prisma } from "./db";
import { addMonths } from "./format";
import { CLUB_PLANS, type PlanKey } from "./constants";

export type PaymentMode = "demo" | "stripe";

export function paymentMode(): PaymentMode {
  return process.env.PAYMENT_MODE === "stripe" &&
    process.env.STRIPE_SECRET_KEY &&
    process.env.STRIPE_WEBHOOK_SECRET
    ? "stripe"
    : "demo";
}

export function makeReference(prefix = "TS") {
  const stamp = Date.now().toString(36).toUpperCase().slice(-6);
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${stamp}${rand}`;
}

/**
 * Mark a payment paid and perform its business fulfilment exactly once.
 * Safe to call from the demo checkout action or the Stripe webhook.
 */
export async function fulfillPayment(
  paymentId: string,
  opts: { provider: "DEMO" | "STRIPE" | "MANUAL"; method: "CARD" | "DEMO" | "MANUAL"; providerPaymentId?: string | null },
) {
  return prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({
      where: { id: paymentId },
      include: {
        tournamentRegistration: { include: { tournament: true, division: true } },
        leagueRegistration: { include: { league: true, division: true } },
        clubEventRegistration: { include: { event: true } },
        subscription: { include: { club: true } },
      },
    });
    if (!payment) throw new Error("Payment not found.");
    if (payment.status === "PAID") return payment;
    if (payment.status === "REFUNDED" || payment.status === "CANCELLED" || payment.status === "FAILED") {
      throw new Error("This payment can no longer be completed.");
    }

    const now = new Date();
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: "PAID",
        provider: opts.provider,
        method: opts.method,
        providerPaymentId: opts.providerPaymentId || payment.providerPaymentId,
        paidAt: now,
      },
    });

    const notifications: Array<{ userId: string; type: string; title: string; body: string; link?: string }> = [];

    if (payment.tournamentRegistration) {
      const reg = payment.tournamentRegistration;
      if (reg.status === "PENDING_PAYMENT") {
        await tx.tournamentRegistration.update({ where: { id: reg.id }, data: { status: "CONFIRMED" } });
        await tx.team.update({ where: { id: reg.teamId }, data: { status: "ACTIVE" } });
        notifications.push({
          userId: payment.userId,
          type: "REGISTRATION",
          title: "You're in!",
          body: `Your place in ${reg.tournament.name} · ${reg.division.name} is confirmed.`,
          link: "/my-tournaments",
        });
      }
    }

    if (payment.leagueRegistration) {
      const reg = payment.leagueRegistration;
      if (reg.status === "PENDING_PAYMENT") {
        await tx.leagueRegistration.update({ where: { id: reg.id }, data: { status: "CONFIRMED" } });
        await tx.team.update({ where: { id: reg.teamId }, data: { status: "ACTIVE" } });
        notifications.push({
          userId: payment.userId,
          type: "REGISTRATION",
          title: "League spot confirmed",
          body: `You're registered for ${reg.league.name} · ${reg.division.name}.`,
          link: "/my-leagues",
        });
      }
    }

    if (payment.clubEventRegistration) {
      const reg = payment.clubEventRegistration;
      if (reg.status === "PENDING_PAYMENT" || reg.status === "PENDING") {
        await tx.clubEventRegistration.update({ where: { id: reg.id }, data: { status: "CONFIRMED" } });
      }
      notifications.push({
        userId: payment.userId,
        type: "EVENT",
        title: "Event spot confirmed",
        body: `Your spot at ${reg.event.title} is confirmed.`,
        link: `/events/${reg.event.id}`,
      });
    }

    if (payment.subscription) {
      const sub = payment.subscription;
      let targetPlan = sub.plan;
      let targetInterval = sub.billingInterval;
      try {
        const meta = payment.metadata ? (JSON.parse(payment.metadata) as { plan?: string; billingInterval?: string }) : null;
        if (meta?.plan && meta.plan in CLUB_PLANS) targetPlan = meta.plan;
        if (meta?.billingInterval === "MONTHLY" || meta?.billingInterval === "YEARLY") targetInterval = meta.billingInterval;
      } catch {
        // Metadata is optional; fall back to the subscription's current values.
      }
      const plan = CLUB_PLANS[targetPlan as PlanKey] ?? CLUB_PLANS.STARTER;
      await tx.subscription.update({
        where: { id: sub.id },
        data: {
          plan: targetPlan,
          billingInterval: targetInterval,
          status: "ACTIVE",
          amountCents: payment.amountCents,
          currentPeriodEnd: addMonths(now, targetInterval === "YEARLY" ? 12 : 1),
        },
      });
      notifications.push({
        userId: payment.userId,
        type: "BILLING",
        title: `${plan.name} is active`,
        body: `${sub.club.name} is now on the ${plan.name} plan.`,
        link: "/manage/club/settings",
      });
    }

    if (notifications.length > 0) {
      await tx.notification.createMany({
        data: notifications.map((n) => ({
          userId: n.userId,
          type: n.type,
          title: n.title,
          body: n.body,
          link: n.link,
        })),
      });
    }

    return tx.payment.findUniqueOrThrow({ where: { id: payment.id } });
  });
}

/** Create a Stripe Checkout Session. Requires PAYMENT_MODE=stripe and keys. */
export async function createStripeCheckout(paymentId: string): Promise<string> {
  if (paymentMode() !== "stripe") throw new Error("Stripe checkout is not configured.");
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { user: { select: { email: true } } },
  });
  if (!payment) throw new Error("Payment not found.");
  if (payment.status !== "PENDING") throw new Error("This payment is not pending.");
  if (payment.amountCents <= 0) throw new Error("Nothing to pay.");

  const appUrl = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY as string);
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer_email: payment.user.email,
    // Stripe emails an official receipt to this address when the card payment succeeds.
    payment_intent_data: { receipt_email: payment.user.email },
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: payment.amountCents,
          product_data: { name: payment.description },
        },
      },
    ],
    metadata: { paymentId: payment.id },
    success_url: `${appUrl}/checkout/success?payment=${payment.id}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${appUrl}/checkout/${payment.id}?cancelled=1`,
  });

  await prisma.payment.update({
    where: { id: payment.id },
    data: { provider: "STRIPE", providerSessionId: session.id },
  });

  if (!session.url) throw new Error("Stripe did not return a checkout URL.");
  return session.url;
}

/** On the Stripe return page, verify the completed session in case the webhook is delayed. */
export async function syncStripeCheckoutSession(paymentId: string, sessionId: string): Promise<void> {
  if (paymentMode() !== "stripe") return;
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment || payment.status !== "PENDING" || payment.providerSessionId !== sessionId) return;
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY as string);
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (session.payment_status === "paid") {
    const paymentIntent = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id ?? null;
    await fulfillPayment(paymentId, { provider: "STRIPE", method: "CARD", providerPaymentId: paymentIntent });
  }
}

/** Refund a paid payment (demo mode updates the record; Stripe mode calls the API). */
/**
 * Refund a paid payment. With no amount, the full amount paid is refunded.
 * A smaller amount is a part refund. Returns the amount refunded in cents.
 */
export async function refundPayment(paymentId: string, refundCents?: number, refundPercent?: number | null): Promise<number> {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment) throw new Error("Payment not found.");
  if (payment.status !== "PAID") throw new Error("Only paid payments can be refunded.");
  const amount = refundCents == null ? payment.amountCents : Math.min(payment.amountCents, Math.max(0, Math.round(refundCents)));
  if (amount <= 0) throw new Error("The refund amount must be more than zero.");
  const isFull = amount >= payment.amountCents;

  if (payment.provider === "STRIPE" && payment.providerPaymentId) {
    if (paymentMode() !== "stripe") throw new Error("Stripe is not configured for refunds.");
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY as string);
    await stripe.refunds.create({ payment_intent: payment.providerPaymentId, ...(isFull ? {} : { amount }) });
  }

  await prisma.payment.update({
    where: { id: payment.id },
    data: { status: "REFUNDED", refundedCents: amount, refundPercent: refundPercent ?? null },
  });
  return amount;
}

export async function createPendingPayment(input: {
  userId: string;
  purpose: "TOURNAMENT_REGISTRATION" | "LEAGUE_REGISTRATION" | "CLUB_EVENT" | "SUBSCRIPTION";
  description: string;
  amountCents: number;
  subtotalCents?: number;
  discountCents?: number;
  discountCode?: string | null;
  discountCodeId?: string | null;
  processingFeeCents?: number;
  passFees?: boolean;
  policyText?: string | null;
  policyAcceptedAt?: Date | null;
  refundPolicyText?: string | null;
  tournamentRegistrationId?: string;
  leagueRegistrationId?: string;
  clubEventRegistrationId?: string;
  subscriptionId?: string;
  metadata?: string;
}) {
  return prisma.payment.create({
    data: {
      reference: makeReference(input.purpose.startsWith("TOURNAMENT") ? "TRN" : input.purpose.startsWith("LEAGUE") ? "LGE" : input.purpose === "CLUB_EVENT" ? "EVT" : "SUB"),
      userId: input.userId,
      purpose: input.purpose,
      description: input.description,
      amountCents: input.amountCents,
      subtotalCents: input.subtotalCents,
      discountCents: input.discountCents ?? 0,
      discountCode: input.discountCode ?? null,
      discountCodeId: input.discountCodeId ?? null,
      processingFeeCents: input.processingFeeCents ?? 0,
      passFees: input.passFees ?? false,
      policyText: input.policyText ?? null,
      policyAcceptedAt: input.policyAcceptedAt ?? null,
      refundPolicyText: input.refundPolicyText ?? null,
      status: "PENDING",
      provider: "DEMO",
      tournamentRegistrationId: input.tournamentRegistrationId,
      leagueRegistrationId: input.leagueRegistrationId,
      clubEventRegistrationId: input.clubEventRegistrationId,
      subscriptionId: input.subscriptionId,
      metadata: input.metadata,
    },
  });
}
