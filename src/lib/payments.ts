import Stripe from "stripe";
import { prisma } from "./db";
import { addMonths, money } from "./format";
import { CLUB_PLANS, type PlanKey } from "./constants";

export type PaymentMode = "demo" | "stripe";

export function paymentMode(): PaymentMode {
  return process.env.PAYMENT_MODE === "stripe" &&
    process.env.STRIPE_SECRET_KEY &&
    process.env.STRIPE_WEBHOOK_SECRET
    ? "stripe"
    : "demo";
}

/** True when a payment belongs to a tournament, league or club event entry that was cancelled. */
export function isCancelledEntryPayment(payment: {
  tournamentRegistration?: { status: string } | null;
  leagueRegistration?: { status: string } | null;
  leagueNightSignup?: { status: string } | null;
  clubEventRegistration?: { status: string } | null;
}): boolean {
  return (
    payment.tournamentRegistration?.status === "CANCELLED" ||
    payment.leagueRegistration?.status === "CANCELLED" ||
    payment.leagueNightSignup?.status === "CANCELLED" ||
    payment.clubEventRegistration?.status === "CANCELLED"
  );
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
        leagueNightSignup: { include: { league: true, division: true } },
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
    // Claim the payment with a conditional update so two webhook deliveries cannot both confirm it.
    const claimed = await tx.payment.updateMany({
      where: { id: payment.id, status: "PENDING" },
      data: {
        status: "PAID",
        provider: opts.provider,
        method: opts.method,
        providerPaymentId: opts.providerPaymentId || payment.providerPaymentId,
        paidAt: now,
      },
    });
    if (claimed.count === 0) {
      const current = await tx.payment.findUniqueOrThrow({ where: { id: payment.id } });
      if (current.status === "PAID") return current;
      throw new Error("This payment can no longer be completed.");
    }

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

    if (payment.leagueNightSignup) {
      const signup = payment.leagueNightSignup;
      if (signup.status === "PENDING_PAYMENT") {
        await tx.leagueNightSignup.update({ where: { id: signup.id }, data: { status: "CONFIRMED" } });
        notifications.push({
          userId: payment.userId,
          type: "REGISTRATION",
          title: "Night sign-ups confirmed",
          body: `You're signed up for single nights in ${signup.league.name} · ${signup.division.name}.`,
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

function stripeClient() {
  return new Stripe(process.env.STRIPE_SECRET_KEY as string);
}

function paymentIntentIdOf(value: string | Stripe.PaymentIntent | null | undefined): string | null {
  return typeof value === "string" ? value : value?.id ?? null;
}

function isLocalUrl(url: string) {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(url);
}

/** Public URL for Stripe return links. Prefer APP_URL; fall back to the request origin. */
function resolveAppUrl(origin?: string | null): string {
  const configured = (process.env.APP_URL || "").trim().replace(/\/$/, "");
  if (configured && !(origin && isLocalUrl(configured) && !isLocalUrl(origin))) return configured;
  return (origin || configured || "http://localhost:3000").replace(/\/$/, "");
}

/** Refund a Stripe charge in full. Throws so the webhook can be retried by Stripe. */
async function refundStripeCharge(paymentIntent: string, idempotencyKey: string): Promise<void> {
  await stripeClient().refunds.create({ payment_intent: paymentIntent, reason: "duplicate" }, { idempotencyKey });
}

/** Create a notice once, so a repeated webhook delivery does not add the same notice again. */
async function notifyOnce(data: { userId: string; type: string; title: string; body: string; link?: string }): Promise<void> {
  const existing = await prisma.notification.findFirst({ where: { userId: data.userId, title: data.title, body: data.body } });
  if (!existing) await prisma.notification.create({ data });
}

/**
 * Record a paid Stripe Checkout Session on its payment. Safe to call more than once, from the
 * webhook or the success page. When the payment can no longer be confirmed (cancelled, paid another
 * way, or a second card charge for the same payment), the card charge is refunded automatically.
 */
export async function handlePaidStripeSession(session: Stripe.Checkout.Session): Promise<void> {
  const paymentId = session.metadata?.paymentId;
  const paymentIntent = paymentIntentIdOf(session.payment_intent);
  if (!paymentId || !paymentIntent) {
    console.error("Stripe session is missing its payment reference or payment intent", session.id);
    return;
  }
  if (session.payment_status !== "paid") return;

  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment) {
    console.error("Stripe paid a session for an unknown payment record; refunding it", session.id, paymentId);
    await refundStripeCharge(paymentIntent, `auto-refund-${paymentIntent}`);
    return;
  }
  if (session.amount_total != null && session.amount_total < payment.amountCents) {
    console.error("Stripe session amount is less than the payment total", session.id, paymentId, session.amount_total, payment.amountCents);
    return;
  }

  if (payment.status === "PENDING") {
    await fulfillPayment(payment.id, { provider: "STRIPE", method: "CARD", providerPaymentId: paymentIntent });
    return;
  }
  // The same charge is already recorded on this payment: a repeated event, or a refunded charge.
  if (payment.provider === "STRIPE" && payment.providerPaymentId === paymentIntent) return;

  // The payment is already settled another way: paid offline or demo, or paid with a different card
  // charge, or the checkout was cancelled and its spot released. Send this card charge back.
  const chargeCents = session.amount_total ?? payment.amountCents;
  await refundStripeCharge(paymentIntent, `auto-refund-${paymentIntent}`);
  if (payment.status === "CANCELLED" || payment.status === "FAILED") {
    await prisma.payment.update({
      where: { id: payment.id },
      data: {
        status: "REFUNDED",
        provider: "STRIPE",
        method: "CARD",
        providerPaymentId: paymentIntent,
        refundedCents: Math.min(payment.amountCents, chargeCents),
        refundPercent: null,
      },
    });
    await notifyOnce({
      userId: payment.userId,
      type: "BILLING",
      title: "Card payment refunded",
      body: `Your card payment of ${money(chargeCents)} for ${payment.description} came in after the checkout was closed. It was refunded in full.`,
      link: `/receipts/${payment.id}`,
    });
    return;
  }
  await notifyOnce({
    userId: payment.userId,
    type: "BILLING",
    title: "Duplicate card payment refunded",
    body: `A second card payment of ${money(chargeCents)} for ${payment.description} was refunded automatically. Your entry is unchanged.`,
    link: `/receipts/${payment.id}`,
  });
}

/**
 * Create a Stripe Checkout Session (or reuse the open one) for a pending payment.
 * Requires PAYMENT_MODE=stripe, the Stripe keys and a database payment with status PENDING.
 * `origin` is the request origin, used for return links when APP_URL is missing or points to localhost.
 */
export async function createStripeCheckout(paymentId: string, origin?: string | null): Promise<string> {
  if (paymentMode() !== "stripe") throw new Error("Stripe checkout is not configured.");
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: {
      user: { select: { email: true } },
      tournamentRegistration: { select: { status: true } },
      leagueRegistration: { select: { status: true } },
      clubEventRegistration: { select: { status: true } },
    },
  });
  if (!payment) throw new Error("Payment not found.");
  if (payment.status !== "PENDING") throw new Error("This payment is not pending.");
  if (isCancelledEntryPayment(payment)) throw new Error("This entry was cancelled. This payment can no longer be completed.");
  if (payment.amountCents <= 0) throw new Error("Nothing to pay.");

  const appUrl = resolveAppUrl(origin);
  const stripe = stripeClient();

  // Keep one open Checkout Session per payment, so a second click or tab cannot charge the card twice.
  if (payment.provider === "STRIPE" && payment.providerSessionId) {
    const existing = await stripe.checkout.sessions.retrieve(payment.providerSessionId).catch(() => null);
    if (
      existing &&
      existing.status === "open" &&
      existing.url &&
      existing.currency === "usd" &&
      (existing.amount_total == null || existing.amount_total === payment.amountCents)
    ) {
      return existing.url;
    }
    if (existing && existing.status === "complete") {
      if (existing.payment_status === "paid") {
        await handlePaidStripeSession(existing);
        return `${appUrl}/checkout/success?payment=${payment.id}`;
      }
      throw new Error("Your card payment is still processing. Wait a moment and refresh this page.");
    }
  }

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer_email: payment.user.email,
    // Stripe emails an official receipt to this address when the card payment succeeds (live mode).
    payment_intent_data: { receipt_email: payment.user.email, metadata: { paymentId: payment.id } },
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
  const payment = await prisma.payment.findUnique({ where: { id: paymentId }, select: { id: true } });
  if (!payment) return;
  const session = await stripeClient().checkout.sessions.retrieve(sessionId);
  // Only a session created for this payment may change it.
  if (session.metadata?.paymentId !== paymentId) return;
  if (session.status === "complete") await handlePaidStripeSession(session);
}

export type CloseStripeCheckoutResult = "paid" | "closed" | "none";

/**
 * Close the Stripe Checkout page of a pending payment before the payment is cancelled or recorded as
 * paid offline, so the card cannot be charged after the entry is closed.
 * Returns "paid" when Stripe shows the checkout was already completed and paid (the payment record is
 * updated first), "closed" when no open checkout is left, and "none" when there is no Stripe checkout.
 */
export async function closeStripeCheckout(payment: {
  id: string;
  status: string;
  provider: string;
  providerSessionId: string | null;
}): Promise<CloseStripeCheckoutResult> {
  if (paymentMode() !== "stripe" || payment.provider !== "STRIPE" || !payment.providerSessionId) return "none";
  try {
    const stripe = stripeClient();
    let session = await stripe.checkout.sessions.retrieve(payment.providerSessionId);
    if (session.status === "open") {
      try {
        session = await stripe.checkout.sessions.expire(session.id);
      } catch (error) {
        // The session may have completed a moment ago; read its current state.
        session = await stripe.checkout.sessions.retrieve(payment.providerSessionId);
      }
    }
    if (session.status === "open") {
      console.error("Stripe checkout session is still open after an expire request", session.id);
      return "none";
    }
    if (session.status === "complete" && session.payment_status === "paid") {
      await handlePaidStripeSession(session);
      return "paid";
    }
    return "closed";
  } catch (error) {
    // Do not block a cancel when Stripe is unreachable. A late card charge is refunded by the webhook.
    console.error("closeStripeCheckout", error);
    return "none";
  }
}

/** Find the Stripe PaymentIntent for a payment, filling it in from the Checkout Session when missing. */
async function resolveStripePaymentIntent(
  payment: { id: string; providerPaymentId: string | null; providerSessionId: string | null },
  stripe: Stripe,
): Promise<string> {
  if (payment.providerPaymentId) return payment.providerPaymentId;
  if (payment.providerSessionId) {
    const session = await stripe.checkout.sessions.retrieve(payment.providerSessionId);
    const paymentIntent = paymentIntentIdOf(session.payment_intent);
    if (paymentIntent) {
      await prisma.payment.update({ where: { id: payment.id }, data: { providerPaymentId: paymentIntent } });
      return paymentIntent;
    }
  }
  throw new Error("This card payment has no Stripe charge reference, so it cannot be refunded automatically. Refund it in the Stripe dashboard.");
}

/**
 * Refund a paid payment. With no amount, the full amount paid is refunded.
 * A smaller amount is a part refund. Returns the total amount refunded in cents.
 * In Stripe mode the refund goes through the Stripe API first. Refunds already made on the same
 * charge are counted, so a retry after a failed save cannot refund the card twice.
 */
export async function refundPayment(paymentId: string, refundCents?: number, refundPercent?: number | null): Promise<number> {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment) throw new Error("Payment not found.");
  if (payment.status !== "PAID") throw new Error("Only paid payments can be refunded.");
  const amount = refundCents == null ? payment.amountCents : Math.min(payment.amountCents, Math.max(0, Math.round(refundCents)));
  if (amount <= 0) throw new Error("The refund amount must be more than zero.");
  const isFull = amount >= payment.amountCents;

  let recordCents = amount;
  if (payment.provider === "STRIPE") {
    if (paymentMode() !== "stripe") throw new Error("Stripe is not configured for refunds.");
    const stripe = stripeClient();
    const paymentIntent = await resolveStripePaymentIntent(payment, stripe);

    // Refunds already made on this charge (succeeded or still pending).
    const existing = await stripe.refunds.list({ payment_intent: paymentIntent, limit: 100 });
    const already = existing.data
      .filter((r) => r.status === "succeeded" || r.status === "pending")
      .reduce((sum, r) => sum + r.amount, 0);
    const remainingOnCharge = Math.max(0, payment.amountCents - already);
    const stillToRefund = Math.max(0, amount - already);
    if (stillToRefund > 0 && remainingOnCharge > 0) {
      const refundAmount = isFull ? remainingOnCharge : Math.min(stillToRefund, remainingOnCharge);
      // The attempt number is part of the key. Stripe saves the response for a key, error responses
      // included, and replays it for 24 hours; a retry after a failed refund must use a new key.
      // Calls that run at the same time see the same attempt number and share one key, so only one
      // refund is made. A failed attempt bumps the number for the next try.
      const idempotencyKey = `refund-${payment.id}-${amount}-${payment.refundAttempt}`;
      try {
        await stripe.refunds.create(
          {
            payment_intent: paymentIntent,
            reason: "requested_by_customer",
            ...(refundAmount >= remainingOnCharge ? {} : { amount: refundAmount }),
          },
          { idempotencyKey },
        );
      } catch (error) {
        await prisma.payment.update({ where: { id: payment.id }, data: { refundAttempt: { increment: 1 } } }).catch(() => null);
        throw error;
      }
    }
    recordCents = Math.min(payment.amountCents, Math.max(amount, already));
  }

  await prisma.payment.update({
    where: { id: payment.id },
    data: { status: "REFUNDED", refundedCents: recordCents, refundPercent: refundPercent ?? null },
  });
  return recordCents;
}

/**
 * Bring a payment record in line with the refunds Stripe holds for its charge. Used by the webhook
 * (charge.refunded, refund.failed, refund.updated): a partial refund made in the Stripe dashboard
 * shows as a part refund, and a failed refund puts the payment back to paid. The refund percent is
 * kept on a failed refund, so the registrations page can retry the same refund.
 */
export async function syncStripeRefundState(paymentIntentId: string): Promise<void> {
  if (paymentMode() !== "stripe") return;
  const payment = await prisma.payment.findFirst({ where: { providerPaymentId: paymentIntentId } });
  if (!payment || payment.provider !== "STRIPE") return;
  const refunds = await stripeClient().refunds.list({ payment_intent: paymentIntentId, limit: 100 });
  const refunded = Math.min(
    payment.amountCents,
    refunds.data.filter((r) => r.status === "succeeded" || r.status === "pending").reduce((sum, r) => sum + r.amount, 0),
  );
  if (refunded <= 0) {
    if (payment.status === "REFUNDED") {
      // Keep refundPercent: it records the refund share to retry when the refund failed.
      await prisma.payment.update({ where: { id: payment.id }, data: { status: "PAID", refundedCents: 0 } });
    }
    return;
  }
  if (payment.status !== "REFUNDED" || payment.refundedCents !== refunded) {
    await prisma.payment.update({ where: { id: payment.id }, data: { status: "REFUNDED", refundedCents: refunded } });
  }
}

export async function createPendingPayment(input: {
  userId: string;
  purpose: "TOURNAMENT_REGISTRATION" | "LEAGUE_REGISTRATION" | "LEAGUE_NIGHT" | "CLUB_EVENT" | "SUBSCRIPTION";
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
  leagueNightSignupId?: string;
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
      leagueNightSignupId: input.leagueNightSignupId,
      clubEventRegistrationId: input.clubEventRegistrationId,
      subscriptionId: input.subscriptionId,
      metadata: input.metadata,
    },
  });
}
