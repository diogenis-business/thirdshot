import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("stripe", async () => {
  const mod = await import("../helpers/fakeStripe");
  return { default: mod.FakeStripe };
});

vi.mock("@/lib/db", async () => {
  const mod = await import("../helpers/fakeDb");
  return { prisma: mod.fakePrisma };
});

import { POST } from "@/app/api/webhooks/stripe/route";
import { fakeStripe } from "../helpers/fakeStripe";
import { resetDb, seedRow, tableRow, tableRows } from "../helpers/fakeDb";
import { seedPaidCardPayment, seedPayment, seedTournamentEntry, seedUser } from "../helpers/fixtures";

let eventSeq = 0;

function stripeEvent(type: string, object: Record<string, any>) {
  return { id: `evt_${++eventSeq}`, object: "event", type, data: { object } };
}

function sessionPayload(overrides: Record<string, any> = {}) {
  return {
    id: "cs_test_1",
    object: "checkout.session",
    status: "complete",
    payment_status: "paid",
    payment_intent: "pi_test_1",
    amount_total: 5500,
    currency: "usd",
    metadata: { paymentId: "pay_1" },
    ...overrides,
  };
}

async function postEvent(body: unknown, signature: string | null = "valid-signature") {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (signature != null) headers["stripe-signature"] = signature;
  const request = new Request("http://localhost/api/webhooks/stripe", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const response = await POST(request);
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  resetDb();
  fakeStripe.reset();
  seedUser();
  process.env.PAYMENT_MODE = "stripe";
  process.env.STRIPE_SECRET_KEY = "sk_test_fake";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
});

describe("Stripe webhook: signature and setup", () => {
  it("rejects a request without a signature", async () => {
    seedPayment({ provider: "STRIPE", providerSessionId: "cs_test_1" });
    const res = await postEvent(stripeEvent("checkout.session.completed", sessionPayload()), null);
    expect(res.status).toBe(400);
    expect(tableRow("payment", "pay_1")!.status).toBe("PENDING");
  });

  it("rejects a request with a bad signature", async () => {
    seedPayment({ provider: "STRIPE", providerSessionId: "cs_test_1" });
    const res = await postEvent(stripeEvent("checkout.session.completed", sessionPayload()), "bad-signature");
    expect(res.status).toBe(400);
    expect(tableRow("payment", "pay_1")!.status).toBe("PENDING");
  });

  it("returns 400 when Stripe mode is not configured", async () => {
    delete process.env.PAYMENT_MODE;
    const res = await postEvent(stripeEvent("checkout.session.completed", sessionPayload()));
    expect(res.status).toBe(400);
  });

  it("returns 200 for event types it does not handle", async () => {
    seedPayment({ provider: "STRIPE", providerSessionId: "cs_test_1" });
    const res = await postEvent(stripeEvent("customer.created", { id: "cus_test_1" }));
    expect(res.status).toBe(200);
    expect(tableRow("payment", "pay_1")!.status).toBe("PENDING");
  });

  it("returns 500 so Stripe retries when handling fails", async () => {
    seedPaidCardPayment();
    fakeStripe.nextListError = new Error("Stripe is down");
    const res = await postEvent(
      stripeEvent("charge.refunded", { id: "ch_test_1", payment_intent: "pi_test_1", amount: 5500, amount_refunded: 5500, refunded: true }),
    );
    expect(res.status).toBe(500);
    expect(res.body.error).toBeTruthy();
  });
});

describe("Stripe webhook: paid checkouts", () => {
  it("confirms a pending entry when checkout.session.completed is paid", async () => {
    const { reg } = seedTournamentEntry({ payment: { provider: "STRIPE", providerSessionId: "cs_test_1" } });
    const res = await postEvent(stripeEvent("checkout.session.completed", sessionPayload()));
    expect(res.status).toBe(200);

    const payment = tableRow("payment", "pay_1")!;
    expect(payment.status).toBe("PAID");
    expect(payment.provider).toBe("STRIPE");
    expect(payment.method).toBe("CARD");
    expect(payment.providerPaymentId).toBe("pi_test_1");
    expect(payment.paidAt).toBeInstanceOf(Date);
    expect(tableRow("tournamentRegistration", reg.id)!.status).toBe("CONFIRMED");
    expect(tableRow("team", "team_1")!.status).toBe("ACTIVE");
    const notices = tableRows("notification");
    expect(notices).toHaveLength(1);
    expect(notices[0].title).toBe("You're in!");
    expect(fakeStripe.callsOf("refunds.create")).toHaveLength(0);
  });

  it("ignores a repeated delivery of the same paid session", async () => {
    seedTournamentEntry({ payment: { provider: "STRIPE", providerSessionId: "cs_test_1" } });
    const payload = stripeEvent("checkout.session.completed", sessionPayload());
    await postEvent(payload);
    await postEvent(payload);
    expect(tableRows("notification")).toHaveLength(1);
    expect(tableRow("payment", "pay_1")!.status).toBe("PAID");
    expect(fakeStripe.callsOf("refunds.create")).toHaveLength(0);
  });

  it("does not confirm a session that is not paid yet", async () => {
    seedTournamentEntry({ payment: { provider: "STRIPE", providerSessionId: "cs_test_1" } });
    const res = await postEvent(
      stripeEvent("checkout.session.completed", sessionPayload({ payment_status: "unpaid", payment_intent: null })),
    );
    expect(res.status).toBe(200);
    expect(tableRow("payment", "pay_1")!.status).toBe("PENDING");
    expect(tableRows("notification")).toHaveLength(0);
  });

  it("confirms when a delayed payment succeeds later", async () => {
    const { reg } = seedTournamentEntry({ payment: { provider: "STRIPE", providerSessionId: "cs_test_1" } });
    await postEvent(stripeEvent("checkout.session.async_payment_succeeded", sessionPayload()));
    expect(tableRow("payment", "pay_1")!.status).toBe("PAID");
    expect(tableRow("tournamentRegistration", reg.id)!.status).toBe("CONFIRMED");
  });

  it("does not confirm when the session amount is less than the payment total", async () => {
    seedTournamentEntry({ payment: { provider: "STRIPE", providerSessionId: "cs_test_1" } });
    await postEvent(stripeEvent("checkout.session.completed", sessionPayload({ amount_total: 5000 })));
    expect(tableRow("payment", "pay_1")!.status).toBe("PENDING");
    expect(tableRows("notification")).toHaveLength(0);
    expect(fakeStripe.callsOf("refunds.create")).toHaveLength(0);
  });
});

describe("Stripe webhook: abandoned checkouts", () => {
  it("cancels a pending entry when the checkout session expires", async () => {
    const { reg } = seedTournamentEntry({ payment: { provider: "STRIPE", providerSessionId: "cs_test_1" } });
    const res = await postEvent(
      stripeEvent("checkout.session.expired", { id: "cs_test_1", status: "expired", payment_status: "unpaid", metadata: { paymentId: "pay_1" } }),
    );
    expect(res.status).toBe(200);
    expect(tableRow("payment", "pay_1")!.status).toBe("CANCELLED");
    expect(tableRow("tournamentRegistration", reg.id)!.status).toBe("CANCELLED");
    expect(tableRow("team", "team_1")!.status).toBe("WITHDRAWN");
  });

  it("cancels a pending entry when a delayed payment fails", async () => {
    seedTournamentEntry({ payment: { provider: "STRIPE", providerSessionId: "cs_test_1" } });
    await postEvent(
      stripeEvent("checkout.session.async_payment_failed", {
        id: "cs_test_1",
        status: "complete",
        payment_status: "unpaid",
        metadata: { paymentId: "pay_1" },
      }),
    );
    expect(tableRow("payment", "pay_1")!.status).toBe("CANCELLED");
  });

  it("does not cancel a payment that is already paid", async () => {
    seedPaidCardPayment({ providerSessionId: "cs_test_1" });
    await postEvent(
      stripeEvent("checkout.session.expired", { id: "cs_test_1", metadata: { paymentId: "pay_1" } }),
    );
    expect(tableRow("payment", "pay_1")!.status).toBe("PAID");
  });

  it("ignores an expired session that was replaced by a newer one", async () => {
    seedTournamentEntry({ payment: { provider: "STRIPE", providerSessionId: "cs_test_2" } });
    await postEvent(
      stripeEvent("checkout.session.expired", { id: "cs_test_1", metadata: { paymentId: "pay_1" } }),
    );
    expect(tableRow("payment", "pay_1")!.status).toBe("PENDING");
    expect(tableRow("tournamentRegistration", "reg_1")!.status).toBe("PENDING_PAYMENT");
  });

  it("ignores an expired event for an unknown payment", async () => {
    const res = await postEvent(stripeEvent("checkout.session.expired", { id: "cs_test_9", metadata: { paymentId: "pay_missing" } }));
    expect(res.status).toBe(200);
    expect(tableRows("payment")).toHaveLength(0);
  });
});

describe("Stripe webhook: night sign-up checkouts", () => {
  /**
   * A night sign-up with its linked Stripe payments, given newest first as Prisma's include returns
   * them (orderBy createdAt desc, take 1): the first payment is the current one.
   */
  function seedNightSignup(status: string, payments: Array<{ id: string; status: string; sessionId?: string }>) {
    const league = { id: "lge_1", name: "Summit Wednesday Night League", slug: "summit-wednesday-league" };
    const division = { id: "ldiv_1", name: "Open Doubles", leagueId: league.id };
    const rows = payments.map((p, i) =>
      seedPayment({
        id: p.id,
        purpose: "LEAGUE_NIGHT_SIGNUP",
        leagueNightSignupId: "ns_1",
        description: `${league.name} · ${division.name}`,
        amountCents: 4000,
        subtotalCents: 4000,
        status: p.status,
        provider: "STRIPE",
        method: p.status === "PAID" ? "CARD" : null,
        providerPaymentId: p.status === "PAID" ? `pi_${p.id}` : null,
        providerSessionId: p.sessionId ?? null,
        paidAt: p.status === "PAID" ? new Date("2026-12-20T15:00:00Z") : null,
        // Newest first, so the first one in the list has the latest time.
        createdAt: new Date(Date.UTC(2026, 11, 27 - i * 10, 10, 0, 0)),
      }),
    );
    seedRow("leagueNightSignup", {
      id: "ns_1",
      userId: "user_1",
      leagueId: league.id,
      divisionId: division.id,
      status,
      league,
      division,
      user: { id: "user_1", firstName: "Alex", lastName: "Rivera", email: "payer@example.com" },
      picks: [],
      payments: rows,
    });
  }

  it("releases an old payment when its checkout expires without cancelling the paid sign-up", async () => {
    // The player signed up again after an earlier checkout: the old session expires later.
    seedNightSignup("CONFIRMED", [
      { id: "pay_new", status: "PAID" },
      { id: "pay_old", status: "PENDING", sessionId: "cs_old" },
    ]);

    const res = await postEvent(
      stripeEvent("checkout.session.expired", {
        id: "cs_old",
        status: "expired",
        payment_status: "unpaid",
        metadata: { paymentId: "pay_old" },
      }),
    );

    expect(res.status).toBe(200);
    expect(tableRow("payment", "pay_old")!.status).toBe("CANCELLED");
    expect(tableRow("payment", "pay_new")!.status).toBe("PAID");
    expect(tableRow("payment", "pay_new")!.paidAt).toBeInstanceOf(Date);
    expect(tableRow("leagueNightSignup", "ns_1")!.status).toBe("CONFIRMED");
    expect(tableRows("notification")).toHaveLength(0);
  });

  it("cancels a pending night sign-up when its current checkout session expires", async () => {
    seedNightSignup("PENDING_PAYMENT", [{ id: "pay_1", status: "PENDING", sessionId: "cs_test_1" }]);

    const res = await postEvent(
      stripeEvent("checkout.session.expired", {
        id: "cs_test_1",
        status: "expired",
        payment_status: "unpaid",
        metadata: { paymentId: "pay_1" },
      }),
    );

    expect(res.status).toBe(200);
    expect(tableRow("payment", "pay_1")!.status).toBe("CANCELLED");
    expect(tableRow("leagueNightSignup", "ns_1")!.status).toBe("CANCELLED");
  });
});

describe("Stripe webhook: refunds", () => {
  it("marks a payment refunded from a full refund made in the Stripe dashboard", async () => {
    seedPaidCardPayment();
    fakeStripe.addRefund("pi_test_1", 5500);
    const res = await postEvent(
      stripeEvent("charge.refunded", { id: "ch_test_1", payment_intent: "pi_test_1", amount: 5500, amount_refunded: 5500, refunded: true }),
    );
    expect(res.status).toBe(200);
    const payment = tableRow("payment", "pay_1")!;
    expect(payment.status).toBe("REFUNDED");
    expect(payment.refundedCents).toBe(5500);
  });

  it("marks a part refund from the Stripe dashboard", async () => {
    seedPaidCardPayment();
    fakeStripe.addRefund("pi_test_1", 2000);
    await postEvent(
      stripeEvent("charge.refunded", { id: "ch_test_1", payment_intent: "pi_test_1", amount: 5500, amount_refunded: 2000, refunded: false }),
    );
    const payment = tableRow("payment", "pay_1")!;
    expect(payment.status).toBe("REFUNDED");
    expect(payment.refundedCents).toBe(2000);
  });

  it("puts the payment back to paid when a refund fails and keeps the refund percent for a retry", async () => {
    seedPaidCardPayment({ status: "REFUNDED", refundedCents: 5500, refundPercent: 100 });
    fakeStripe.addRefund("pi_test_1", 5500, "failed");
    const res = await postEvent(
      stripeEvent("refund.failed", { id: "re_test_1", object: "refund", payment_intent: "pi_test_1", amount: 5500, status: "failed" }),
    );
    expect(res.status).toBe(200);
    const payment = tableRow("payment", "pay_1")!;
    expect(payment.status).toBe("PAID");
    expect(payment.refundedCents).toBe(0);
    expect(payment.refundPercent).toBe(100);
  });

  it("handles a refund.updated event that reports a failure", async () => {
    seedPaidCardPayment({ status: "REFUNDED", refundedCents: 2000, refundPercent: 40 });
    fakeStripe.addRefund("pi_test_1", 2000, "failed");
    await postEvent(
      stripeEvent("refund.updated", { id: "re_test_1", object: "refund", payment_intent: "pi_test_1", amount: 2000, status: "failed" }),
    );
    const payment = tableRow("payment", "pay_1")!;
    expect(payment.status).toBe("PAID");
    expect(payment.refundedCents).toBe(0);
    expect(payment.refundPercent).toBe(40);
  });

  it("keeps a stored tier percent when our own refund is confirmed by charge.refunded", async () => {
    seedPaidCardPayment({ status: "REFUNDED", refundedCents: 3200, refundPercent: 40 });
    fakeStripe.addRefund("pi_test_1", 3200);
    await postEvent(
      stripeEvent("charge.refunded", { id: "ch_test_1", payment_intent: "pi_test_1", amount: 5500, amount_refunded: 3200, refunded: false }),
    );
    const payment = tableRow("payment", "pay_1")!;
    expect(payment.status).toBe("REFUNDED");
    expect(payment.refundedCents).toBe(3200);
    expect(payment.refundPercent).toBe(40);
  });

  it("ignores refund events for a charge that is not on record", async () => {
    seedPaidCardPayment();
    const res = await postEvent(
      stripeEvent("charge.refunded", { id: "ch_other", payment_intent: "pi_other", amount: 1000, amount_refunded: 1000, refunded: true }),
    );
    expect(res.status).toBe(200);
    expect(tableRow("payment", "pay_1")!.status).toBe("PAID");
  });
});
