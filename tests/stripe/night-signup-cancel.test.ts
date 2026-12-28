import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("stripe", async () => {
  const mod = await import("../helpers/fakeStripe");
  return { default: mod.FakeStripe };
});

vi.mock("@/lib/db", async () => {
  const mod = await import("../helpers/fakeDb");
  return { prisma: mod.fakePrisma };
});

vi.mock("@/lib/auth", () => ({
  getCurrentUser: vi.fn(async () => ({ id: "admin_1", role: "PLATFORM_ADMIN", firstName: "Dana", lastName: "Organizer", username: "dana" })),
}));

vi.mock("@/lib/rbac", () => {
  class AppError extends Error {
    constructor(message: string) {
      super(message);
      this.name = "AppError";
    }
  }
  return {
    AppError,
    assertCanManageTournament: vi.fn(async () => {}),
    assertCanManageLeague: vi.fn(async () => {}),
  };
});

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { cancelLeagueNightSignupAction, refundCancelledLeagueNightSignupAction } from "@/app/actions/manage-registrations";
import { cancelPendingPaymentAndRelease, releaseAbandonedStripeCheckout } from "@/lib/registration-admin";
import { AppError, assertCanManageLeague } from "@/lib/rbac";
import { emptyActionState } from "@/lib/action-state";
import { fakeStripe } from "../helpers/fakeStripe";
import { resetDb, seedRow, tableRow, tableRows, type Row } from "../helpers/fakeDb";
import { USER, paymentAfter, seedPayment, seedUser } from "../helpers/fixtures";

const DAY_MS = 24 * 60 * 60 * 1000;
const SIGNUP_ID = "ns_1";
const LEAGUE = { id: "lge_1", name: "Summit Wednesday Night League", slug: "summit-wednesday-league" };
const DIVISION = { id: "ldiv_1", name: "Open Doubles", leagueId: LEAGUE.id };

/** Noon UTC on the day that is `days` days from today, so tests hold on any run date. */
function dayFromNow(days: number): Date {
  const d = new Date(Date.now() + days * DAY_MS);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12, 0, 0));
}

type PickSpec = { days: number; startTime?: string | null; name?: string };

type PaymentSpec = {
  id: string;
  createdAt?: Date;
  status?: string;
  provider?: string;
  method?: string | null;
  amountCents?: number;
  refundPercent?: number | null;
  refundedCents?: number;
  refundAttempt?: number;
  providerSessionId?: string | null;
};

/** One payment row linked to the night sign-up. Card payments get a Stripe charge at the fake. */
function makePayment(spec: PaymentSpec): Row {
  const status = spec.status ?? "PAID";
  const provider = spec.provider ?? (status === "PENDING" ? "DEMO" : "STRIPE");
  const amountCents = spec.amountCents ?? 4000;
  const paid = status === "PAID" || status === "REFUNDED";
  const row = seedPayment({
    id: spec.id,
    reference: `LGE-${spec.id.toUpperCase()}`,
    purpose: "LEAGUE_NIGHT_SIGNUP",
    leagueNightSignupId: SIGNUP_ID,
    description: `${LEAGUE.name} · ${DIVISION.name}`,
    amountCents,
    subtotalCents: amountCents,
    status,
    provider,
    method: spec.method ?? (provider === "STRIPE" && paid ? "CARD" : provider === "DEMO" && paid ? "DEMO" : null),
    providerPaymentId: provider === "STRIPE" ? `pi_${spec.id}` : null,
    providerSessionId: spec.providerSessionId ?? null,
    refundedCents: spec.refundedCents ?? (status === "REFUNDED" ? amountCents : 0),
    refundPercent: spec.refundPercent ?? null,
    refundAttempt: spec.refundAttempt ?? 0,
    paidAt: paid ? new Date("2026-12-20T15:00:00Z") : null,
    createdAt: spec.createdAt ?? new Date("2026-12-20T10:00:00Z"),
  });
  if (row.provider === "STRIPE" && row.providerPaymentId) fakeStripe.addCharge(row.providerPaymentId, amountCents);
  return row;
}

/**
 * A night sign-up with its picks and linked payments. `payments` is given newest first, as the
 * action's query returns them (orderBy createdAt desc, take 1): the first one is the current payment.
 */
function seedSignup(opts: { status?: string; picks?: PickSpec[]; payments?: PaymentSpec[] } = {}) {
  const picks = (opts.picks ?? [{ days: 14 }, { days: 21 }]).map((p, i) => ({
    id: `pick_${i + 1}`,
    signupId: SIGNUP_ID,
    sessionId: `sess_${i + 1}`,
    session: {
      id: `sess_${i + 1}`,
      name: p.name ?? `Week ${i + 1}`,
      date: dayFromNow(p.days),
      startTime: p.startTime === undefined ? "18:30" : p.startTime,
      sessionNumber: i + 1,
    },
  }));
  const payments = (opts.payments ?? [{ id: "pay_1" }]).map(makePayment);
  seedRow("leagueNightSignup", {
    id: SIGNUP_ID,
    userId: USER.id,
    leagueId: LEAGUE.id,
    divisionId: DIVISION.id,
    status: opts.status ?? "CONFIRMED",
    createdAt: new Date("2026-12-20T10:00:00Z"),
    league: LEAGUE,
    division: DIVISION,
    user: { id: USER.id, firstName: USER.firstName, lastName: USER.lastName, email: USER.email, username: "alexrivera" },
    picks,
    payments,
  });
  return { picks, payments };
}

function signupAfter() {
  return tableRow("leagueNightSignup", SIGNUP_ID)!;
}

/**
 * Refresh the payments linked to the sign-up from the payment table, newest first, as Prisma's
 * include (orderBy createdAt desc, take 1) returns them on each read. The in-memory stand-in
 * stores the nested rows once at seed time, so a test calls this after an action changes a payment.
 */
function syncLinkedPayments() {
  const linked = tableRows("payment")
    .filter((p) => p.leagueNightSignupId === SIGNUP_ID)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  signupAfter().payments = linked.map((p) => ({ ...p }));
}

/** The cancel form the registrations page sends: the signup id, and the refund box only when ticked. */
function cancelForm(opts: { signupId?: string; refund: boolean }) {
  const data = new FormData();
  data.set("signupId", opts.signupId ?? SIGNUP_ID);
  if (opts.refund) data.set("refund", "on");
  return data;
}

function refundForm(signupId = SIGNUP_ID) {
  const data = new FormData();
  data.set("signupId", signupId);
  return data;
}

async function runCancel(opts: { refund: boolean; signupId?: string }) {
  const res = await cancelLeagueNightSignupAction(emptyActionState, cancelForm(opts));
  if (!res) throw new Error("Action returned no state.");
  return res;
}

async function runRefund(signupId = SIGNUP_ID) {
  const res = await refundCancelledLeagueNightSignupAction(emptyActionState, refundForm(signupId));
  if (!res) throw new Error("Action returned no state.");
  return res;
}

beforeEach(() => {
  resetDb();
  fakeStripe.reset();
  seedUser();
  vi.mocked(assertCanManageLeague).mockReset();
  vi.mocked(assertCanManageLeague).mockResolvedValue(undefined);
  process.env.PAYMENT_MODE = "stripe";
  process.env.STRIPE_SECRET_KEY = "sk_test_fake";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
});

describe("cancelLeagueNightSignupAction: refund choice", () => {
  it("refunds in full through Stripe when the refund box is ticked before the first night, using the earliest pick", async () => {
    // Picks are given out of order: the earliest night (14 days) decides the refund rule and amount.
    seedSignup({ picks: [{ days: 21 }, { days: 14 }] });

    const res = await runCancel({ refund: true });

    expect(res.ok).toBe(true);
    expect(res.message).toBe("Night sign-up cancelled and refunded.");
    const calls = fakeStripe.callsOf("refunds.create");
    expect(calls).toHaveLength(1);
    expect(calls[0].params).toEqual({ payment_intent: "pi_pay_1", reason: "requested_by_customer" });
    expect(calls[0].idempotencyKey).toBe("refund-pay_1-4000-0");
    expect(fakeStripe.refundsFor("pi_pay_1").map((r) => r.amount)).toEqual([4000]);

    const payment = paymentAfter("pay_1");
    expect(payment.status).toBe("REFUNDED");
    expect(payment.refundedCents).toBe(4000);
    expect(payment.refundPercent).toBe(100);
    expect(signupAfter().status).toBe("CANCELLED");

    const notices = tableRows("notification");
    expect(notices).toHaveLength(1);
    expect(notices[0].title).toBe("Night sign-ups cancelled");
    expect(notices[0].body).toBe(
      "Summit Wednesday Night League · Open Doubles: your 2 single nights were cancelled and your payment was refunded.",
    );
    expect(notices[0].link).toBe("/my-leagues");
  });

  it("keeps the payment when the refund box is unticked, with no Stripe refund", async () => {
    seedSignup();

    const res = await runCancel({ refund: false });

    expect(res.ok).toBe(true);
    expect(res.message).toBe("Night sign-up cancelled. Payment was kept (not refunded).");
    expect(fakeStripe.calls).toHaveLength(0);
    const payment = paymentAfter("pay_1");
    expect(payment.status).toBe("PAID");
    expect(payment.refundedCents).toBe(0);
    expect(payment.refundPercent).toBeNull();
    expect(signupAfter().status).toBe("CANCELLED");

    const notices = tableRows("notification");
    expect(notices).toHaveLength(1);
    expect(notices[0].body).toBe(
      "Summit Wednesday Night League · Open Doubles: your 2 single nights were cancelled. Contact the club about your payment.",
    );
  });

  it("keeps the payment when the first picked night has already started, even with the box ticked", async () => {
    seedSignup({ picks: [{ days: -1 }, { days: 7 }] });

    const res = await runCancel({ refund: true });

    expect(res.ok).toBe(true);
    expect(res.message).toBe("Night sign-up cancelled. Payment was kept (not refunded).");
    expect(fakeStripe.calls).toHaveLength(0);
    const payment = paymentAfter("pay_1");
    expect(payment.status).toBe("PAID");
    expect(payment.refundedCents).toBe(0);
    expect(payment.refundPercent).toBeNull();
    expect(signupAfter().status).toBe("CANCELLED");
    expect(tableRows("notification")).toHaveLength(1);
  });

  it("cancels an unpaid checkout instead of refunding it", async () => {
    seedSignup({ payments: [{ id: "pay_1", status: "PENDING" }] });

    const res = await runCancel({ refund: true });

    expect(res.ok).toBe(true);
    expect(res.message).toBe("Night sign-up cancelled and unpaid checkout cancelled.");
    expect(fakeStripe.calls).toHaveLength(0);
    const payment = paymentAfter("pay_1");
    expect(payment.status).toBe("CANCELLED");
    expect(payment.paidAt).toBeNull();
    expect(signupAfter().status).toBe("CANCELLED");
    const notices = tableRows("notification");
    expect(notices).toHaveLength(1);
    expect(notices[0].body).toBe("Summit Wednesday Night League · Open Doubles: your 2 single nights were cancelled.");
  });

  it("cancels a sign-up that has no payment at all", async () => {
    seedSignup({ payments: [] });

    const res = await runCancel({ refund: true });

    expect(res.ok).toBe(true);
    expect(res.message).toBe("Night sign-up cancelled.");
    expect(fakeStripe.calls).toHaveLength(0);
    expect(signupAfter().status).toBe("CANCELLED");
  });

  it("does nothing when the refund fails: the sign-up stays confirmed and the payment stays paid for a retry", async () => {
    seedSignup();
    fakeStripe.nextRefundError = new Error("Insufficient funds");

    const res = await runCancel({ refund: true });

    expect(res.ok).toBe(false);
    expect(res.message).toBe("Could not cancel that night sign-up.");
    expect(fakeStripe.refundsFor("pi_pay_1")).toHaveLength(0);
    const payment = paymentAfter("pay_1");
    expect(payment.status).toBe("PAID");
    expect(payment.refundedCents).toBe(0);
    expect(payment.refundAttempt).toBe(1);
    expect(signupAfter().status).toBe("CONFIRMED");
    expect(tableRows("notification")).toHaveLength(0);
  });

  it("does not cancel a sign-up that is already cancelled", async () => {
    seedSignup({ status: "CANCELLED" });

    const res = await runCancel({ refund: true });

    expect(res.ok).toBe(false);
    expect(res.message).toBe("This sign-up is already cancelled.");
    expect(fakeStripe.calls).toHaveLength(0);
    expect(paymentAfter("pay_1").status).toBe("PAID");
  });

  it("rejects an unknown sign-up", async () => {
    const res = await runCancel({ refund: true, signupId: "ns_missing" });
    expect(res.ok).toBe(false);
    expect(res.message).toBe("Sign-up not found.");
  });

  it("does not cancel a sign-up for a league the user cannot manage", async () => {
    seedSignup();
    vi.mocked(assertCanManageLeague).mockRejectedValueOnce(new AppError("Only league organizers can do that."));

    const res = await runCancel({ refund: true });

    expect(res.ok).toBe(false);
    expect(res.message).toBe("Only league organizers can do that.");
    expect(fakeStripe.calls).toHaveLength(0);
    expect(signupAfter().status).toBe("CONFIRMED");
    expect(paymentAfter("pay_1").status).toBe("PAID");
  });
});

describe("refundCancelledLeagueNightSignupAction: refund choice", () => {
  it("refunds a kept payment after the sign-up was cancelled with the box unticked, and only once", async () => {
    seedSignup();

    const cancelled = await runCancel({ refund: false });
    expect(cancelled.message).toBe("Night sign-up cancelled. Payment was kept (not refunded).");
    expect(paymentAfter("pay_1").status).toBe("PAID");

    const res = await runRefund();

    expect(res.ok).toBe(true);
    expect(res.message).toBe("Refund complete. $40 went back to the payer.");
    const calls = fakeStripe.callsOf("refunds.create");
    expect(calls).toHaveLength(1);
    expect(calls[0].params).toEqual({ payment_intent: "pi_pay_1", reason: "requested_by_customer" });
    expect(calls[0].idempotencyKey).toBe("refund-pay_1-4000-0");
    const payment = paymentAfter("pay_1");
    expect(payment.status).toBe("REFUNDED");
    expect(payment.refundedCents).toBe(4000);
    expect(payment.refundPercent).toBe(100);
    expect(signupAfter().status).toBe("CANCELLED");

    const notices = tableRows("notification");
    expect(notices).toHaveLength(2);
    expect(notices[1].title).toBe("Refund sent");
    expect(notices[1].body).toBe(
      "Summit Wednesday Night League · Open Doubles: your payment of $40 for 2 single nights was refunded in full.",
    );
    expect(notices[1].link).toBe("/my-leagues");

    syncLinkedPayments();
    const again = await runRefund();
    expect(again.ok).toBe(false);
    expect(again.message).toBe("This payment is not waiting for a refund.");
    expect(fakeStripe.callsOf("refunds.create")).toHaveLength(1);
  });

  it("uses the refund percent stored when the refund failed, even after the first night has started", async () => {
    // The current rule now gives 0%, but the cancel attempt chose 100% and its refund failed.
    seedSignup({ status: "CANCELLED", picks: [{ days: -1 }, { days: -8 }], payments: [{ id: "pay_1", refundPercent: 100 }] });

    const res = await runRefund();

    expect(res.ok).toBe(true);
    expect(res.message).toBe("Refund complete. $40 went back to the payer.");
    const payment = paymentAfter("pay_1");
    expect(payment.status).toBe("REFUNDED");
    expect(payment.refundedCents).toBe(4000);
    expect(payment.refundPercent).toBe(100);
    expect(fakeStripe.callsOf("refunds.create")).toHaveLength(1);
  });

  it("gives no refund when the first night has started and the payment was kept without a stored refund", async () => {
    seedSignup({ status: "CANCELLED", picks: [{ days: -1 }], payments: [{ id: "pay_1", refundPercent: null }] });

    const res = await runRefund();

    expect(res.ok).toBe(false);
    expect(res.message).toBe("No refund is due: the first night has started, so the payment is kept.");
    expect(fakeStripe.calls).toHaveLength(0);
    const payment = paymentAfter("pay_1");
    expect(payment.status).toBe("PAID");
    expect(payment.refundedCents).toBe(0);
  });

  it("retries a failed refund with a new Stripe idempotency key", async () => {
    seedSignup({ status: "CANCELLED", payments: [{ id: "pay_1", refundPercent: 100 }] });
    fakeStripe.nextRefundError = new Error("Insufficient funds");

    const failed = await runRefund();
    expect(failed.ok).toBe(false);
    expect(failed.message).toBe("Could not refund that payment. Check the Stripe connection and try again.");
    expect(paymentAfter("pay_1").status).toBe("PAID");
    expect(paymentAfter("pay_1").refundAttempt).toBe(1);
    expect(tableRows("notification")).toHaveLength(0);

    const retried = await runRefund();
    expect(retried.ok).toBe(true);
    expect(retried.message).toBe("Refund complete. $40 went back to the payer.");
    expect(fakeStripe.callsOf("refunds.create").map((c) => c.idempotencyKey)).toEqual([
      "refund-pay_1-4000-0",
      "refund-pay_1-4000-1",
    ]);
    expect(fakeStripe.refundsFor("pi_pay_1")).toHaveLength(1);
    expect(paymentAfter("pay_1").status).toBe("REFUNDED");
    expect(paymentAfter("pay_1").refundedCents).toBe(4000);
    expect(tableRows("notification")).toHaveLength(1);
  });

  it("refunds a kept demo payment without calling Stripe", async () => {
    seedSignup({ status: "CANCELLED", payments: [{ id: "pay_1", provider: "DEMO", refundPercent: 100 }] });

    const res = await runRefund();

    expect(res.ok).toBe(true);
    expect(res.message).toBe("Refund complete. $40 went back to the payer.");
    expect(fakeStripe.calls).toHaveLength(0);
    expect(paymentAfter("pay_1").status).toBe("REFUNDED");
    expect(paymentAfter("pay_1").refundedCents).toBe(4000);
  });

  it("does not refund a sign-up that is not cancelled", async () => {
    seedSignup();

    const res = await runRefund();

    expect(res.ok).toBe(false);
    expect(res.message).toBe("This sign-up is not cancelled. Cancel it to refund its payment.");
    expect(fakeStripe.calls).toHaveLength(0);
    expect(paymentAfter("pay_1").status).toBe("PAID");
  });

  it("does not refund a payment that is already refunded", async () => {
    seedSignup({ status: "CANCELLED", payments: [{ id: "pay_1", status: "REFUNDED", refundPercent: 100 }] });

    const res = await runRefund();

    expect(res.ok).toBe(false);
    expect(res.message).toBe("This payment is not waiting for a refund.");
    expect(fakeStripe.calls).toHaveLength(0);
  });

  it("says so when the sign-up has no payment", async () => {
    seedSignup({ status: "CANCELLED", payments: [] });

    const res = await runRefund();

    expect(res.ok).toBe(false);
    expect(res.message).toBe("This sign-up has no payment to refund.");
  });

  it("rejects an unknown sign-up", async () => {
    const res = await runRefund("ns_missing");
    expect(res.ok).toBe(false);
    expect(res.message).toBe("Sign-up not found.");
  });
});

describe("night sign-ups: payment history", () => {
  // A player who signed up, cancelled with a refund, and signed up again has two payments:
  // the newest one is current, the older refunded one stays as a receipt record.
  const history: PaymentSpec[] = [
    { id: "pay_new", status: "PAID", createdAt: new Date("2026-12-27T10:00:00Z") },
    { id: "pay_old", status: "REFUNDED", refundedCents: 4000, refundPercent: 100, createdAt: new Date("2026-12-10T10:00:00Z") },
  ];

  it("refunds the newest payment on cancel and leaves the older refunded payment as it was", async () => {
    seedSignup({ payments: history });

    const res = await runCancel({ refund: true });

    expect(res.ok).toBe(true);
    expect(res.message).toBe("Night sign-up cancelled and refunded.");
    const fresh = paymentAfter("pay_new");
    expect(fresh.status).toBe("REFUNDED");
    expect(fresh.refundedCents).toBe(4000);
    expect(fresh.refundPercent).toBe(100);
    const old = paymentAfter("pay_old");
    expect(old.status).toBe("REFUNDED");
    expect(old.refundedCents).toBe(4000);
    expect(old.refundPercent).toBe(100);
    expect(old.leagueNightSignupId).toBe(SIGNUP_ID);
    expect(fresh.leagueNightSignupId).toBe(SIGNUP_ID);
    // Only the current payment's charge was refunded at Stripe; the older charge is not touched.
    expect(fakeStripe.refundsFor("pi_pay_new").map((r) => r.amount)).toEqual([4000]);
    expect(fakeStripe.refundsFor("pi_pay_old")).toHaveLength(0);
    expect(fakeStripe.callsOf("refunds.create")).toHaveLength(1);
  });

  it("keeps the newest payment on cancel without a refund and does not touch the older payment", async () => {
    seedSignup({ payments: history });

    const res = await runCancel({ refund: false });

    expect(res.ok).toBe(true);
    expect(res.message).toBe("Night sign-up cancelled. Payment was kept (not refunded).");
    expect(fakeStripe.calls).toHaveLength(0);
    const fresh = paymentAfter("pay_new");
    expect(fresh.status).toBe("PAID");
    expect(fresh.refundedCents).toBe(0);
    expect(fresh.refundPercent).toBeNull();
    const old = paymentAfter("pay_old");
    expect(old.status).toBe("REFUNDED");
    expect(old.refundedCents).toBe(4000);
  });

  it("refunds only the newest payment from the refund button after a kept-payment cancel", async () => {
    seedSignup({ status: "CANCELLED", payments: history });

    const res = await runRefund();

    expect(res.ok).toBe(true);
    expect(res.message).toBe("Refund complete. $40 went back to the payer.");
    expect(paymentAfter("pay_new").status).toBe("REFUNDED");
    expect(paymentAfter("pay_new").refundedCents).toBe(4000);
    expect(paymentAfter("pay_old").status).toBe("REFUNDED");
    expect(paymentAfter("pay_old").refundedCents).toBe(4000);
    expect(fakeStripe.refundsFor("pi_pay_new")).toHaveLength(1);
    expect(fakeStripe.refundsFor("pi_pay_old")).toHaveLength(0);
    expect(fakeStripe.callsOf("refunds.create")).toHaveLength(1);
  });

  it("cancels a new unpaid checkout on cancel and leaves the older refunded payment as it was", async () => {
    seedSignup({
      payments: [
        { id: "pay_new", status: "PENDING", provider: "DEMO", createdAt: new Date("2026-12-27T10:00:00Z") },
        { id: "pay_old", status: "REFUNDED", refundedCents: 4000, refundPercent: 100, createdAt: new Date("2026-12-10T10:00:00Z") },
      ],
    });

    const res = await runCancel({ refund: true });

    expect(res.ok).toBe(true);
    expect(res.message).toBe("Night sign-up cancelled and unpaid checkout cancelled.");
    expect(fakeStripe.calls).toHaveLength(0);
    expect(paymentAfter("pay_new").status).toBe("CANCELLED");
    expect(paymentAfter("pay_old").status).toBe("REFUNDED");
    expect(paymentAfter("pay_old").refundedCents).toBe(4000);
  });
});

describe("night sign-ups: cancelling an old payment", () => {
  // A player who signed up again has an old payment (from a past attempt) and a newer paid one.
  function seedSignupWithOldPayment(oldSpec: Partial<PaymentSpec> = {}) {
    return seedSignup({
      payments: [
        { id: "pay_new", status: "PAID", createdAt: new Date("2026-12-27T10:00:00Z") },
        { createdAt: new Date("2026-12-10T10:00:00Z"), ...oldSpec, id: "pay_old" },
      ],
    });
  }

  it("cancels the old payment but not a sign-up whose newest payment is a different, paid one", async () => {
    seedSignupWithOldPayment({ status: "PENDING" });

    const outcome = await cancelPendingPaymentAndRelease(paymentAfter("pay_old"));

    expect(outcome).toEqual({ cancelled: true, released: false, promoted: false });
    expect(paymentAfter("pay_old").status).toBe("CANCELLED");
    expect(paymentAfter("pay_new").status).toBe("PAID");
    expect(signupAfter().status).toBe("CONFIRMED");
    expect(fakeStripe.calls).toHaveLength(0);
  });

  it("does not cancel the sign-up when the old payment's Stripe checkout expires", async () => {
    seedSignupWithOldPayment({ status: "PENDING", provider: "STRIPE", providerSessionId: "cs_old" });

    const released = await releaseAbandonedStripeCheckout({ id: "cs_old", metadata: { paymentId: "pay_old" } });

    expect(released).toBe(true);
    expect(paymentAfter("pay_old").status).toBe("CANCELLED");
    expect(paymentAfter("pay_new").status).toBe("PAID");
    expect(signupAfter().status).toBe("CONFIRMED");
  });

  it("cancels a pending sign-up when the cancelled payment is its newest payment", async () => {
    seedSignup({ status: "PENDING_PAYMENT", payments: [{ id: "pay_1", status: "PENDING" }] });

    const outcome = await cancelPendingPaymentAndRelease(paymentAfter("pay_1"));

    expect(outcome).toEqual({ cancelled: true, released: false, promoted: false });
    expect(paymentAfter("pay_1").status).toBe("CANCELLED");
    expect(signupAfter().status).toBe("CANCELLED");
    expect(fakeStripe.calls).toHaveLength(0);
  });
});
