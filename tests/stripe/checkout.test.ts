import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("stripe", async () => {
  const mod = await import("../helpers/fakeStripe");
  return { default: mod.FakeStripe };
});

vi.mock("@/lib/db", async () => {
  const mod = await import("../helpers/fakeDb");
  return { prisma: mod.fakePrisma };
});

import {
  closeStripeCheckout,
  createStripeCheckout,
  handlePaidStripeSession,
  syncStripeCheckoutSession,
} from "@/lib/payments";
import { fakeStripe } from "../helpers/fakeStripe";
import { resetDb, tableRow, tableRows } from "../helpers/fakeDb";
import { paymentAfter, seedPaidCardPayment, seedPayment, seedTournamentEntry, seedUser } from "../helpers/fixtures";

/** Create a Checkout Session for a payment and mark it paid by card. */
function paidSessionFor(paymentId = "pay_1", amount = 5500, metadata: Record<string, string> = { paymentId }) {
  const created = fakeStripe.createSession({
    line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: amount } }],
    metadata,
  });
  const pi = fakeStripe.paySession(created.id);
  return { session: fakeStripe.retrieveSession(created.id) as any, sessionId: created.id, pi };
}

beforeEach(() => {
  resetDb();
  fakeStripe.reset();
  seedUser();
  process.env.PAYMENT_MODE = "stripe";
  process.env.STRIPE_SECRET_KEY = "sk_test_fake";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
  delete process.env.APP_URL;
});

describe("createStripeCheckout", () => {
  it("creates a Checkout Session with the payment amount, receipt email and payment reference", async () => {
    seedPayment();
    const url = await createStripeCheckout("pay_1", "https://thirdshot.test");
    expect(url).toBe("https://checkout.stripe.test/cs_test_1");
    const calls = fakeStripe.callsOf("checkout.sessions.create");
    expect(calls).toHaveLength(1);
    const params = calls[0].params!;
    expect(params.mode).toBe("payment");
    expect(params.customer_email).toBe("payer@example.com");
    expect(params.line_items[0].price_data.unit_amount).toBe(5500);
    expect(params.metadata).toEqual({ paymentId: "pay_1" });
    expect(params.payment_intent_data.receipt_email).toBe("payer@example.com");
    expect(params.payment_intent_data.metadata).toEqual({ paymentId: "pay_1" });
    expect(params.success_url).toBe("https://thirdshot.test/checkout/success?payment=pay_1&session_id={CHECKOUT_SESSION_ID}");
    expect(params.cancel_url).toBe("https://thirdshot.test/checkout/pay_1?cancelled=1");

    const payment = paymentAfter();
    expect(payment.provider).toBe("STRIPE");
    expect(payment.providerSessionId).toBe("cs_test_1");
  });

  it("reuses the open session on a second click instead of creating another one", async () => {
    seedPayment();
    const first = await createStripeCheckout("pay_1", "https://thirdshot.test");
    const second = await createStripeCheckout("pay_1", "https://thirdshot.test");
    expect(second).toBe(first);
    expect(fakeStripe.callsOf("checkout.sessions.create")).toHaveLength(1);
    expect(paymentAfter().providerSessionId).toBe("cs_test_1");
  });

  it("starts a new session after the previous one expired", async () => {
    seedPayment();
    await createStripeCheckout("pay_1", "https://thirdshot.test");
    fakeStripe.expireSession("cs_test_1");
    const second = await createStripeCheckout("pay_1", "https://thirdshot.test");
    expect(second).not.toBe("https://checkout.stripe.test/cs_test_1");
    expect(fakeStripe.callsOf("checkout.sessions.create")).toHaveLength(2);
    expect(paymentAfter().providerSessionId).toBe("cs_test_2");
  });

  it("uses APP_URL for return links when it is set", async () => {
    process.env.APP_URL = "https://thirdshot-app.vercel.app/";
    seedPayment();
    await createStripeCheckout("pay_1", "https://other.test");
    expect(fakeStripe.callsOf("checkout.sessions.create")[0].params!.success_url).toMatch(
      /^https:\/\/thirdshot-app\.vercel\.app\/checkout\/success\?payment=pay_1/,
    );
  });

  it("falls back to the request origin when APP_URL points to localhost", async () => {
    process.env.APP_URL = "http://localhost:3000";
    seedPayment();
    await createStripeCheckout("pay_1", "https://thirdshot.test");
    expect(fakeStripe.callsOf("checkout.sessions.create")[0].params!.success_url).toMatch(
      /^https:\/\/thirdshot\.test\/checkout\/success\?payment=pay_1/,
    );
  });

  it("completes the payment when the previous session was already paid", async () => {
    seedTournamentEntry({ payment: { provider: "STRIPE", providerSessionId: "cs_test_1" } });
    const created = fakeStripe.createSession({
      line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: 5500 } }],
      metadata: { paymentId: "pay_1" },
    });
    const pi = fakeStripe.paySession(created.id);
    const url = await createStripeCheckout("pay_1", "https://thirdshot.test");
    expect(url).toBe("https://thirdshot.test/checkout/success?payment=pay_1");
    expect(fakeStripe.callsOf("checkout.sessions.create")).toHaveLength(1);
    const payment = paymentAfter();
    expect(payment.status).toBe("PAID");
    expect(payment.providerPaymentId).toBe(pi);
    expect(tableRow("tournamentRegistration", "reg_1")!.status).toBe("CONFIRMED");
  });

  it("does not start another checkout while a delayed payment is still processing", async () => {
    seedPayment({ provider: "STRIPE", providerSessionId: "cs_test_1" });
    const session = fakeStripe.createSession({
      line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: 5500 } }],
      metadata: { paymentId: "pay_1" },
    });
    const stored = fakeStripe.sessions.get(session.id)!;
    stored.status = "complete";
    stored.payment_status = "unpaid";
    await expect(createStripeCheckout("pay_1", "https://thirdshot.test")).rejects.toThrow(/still processing/);
    expect(fakeStripe.callsOf("checkout.sessions.create")).toHaveLength(1);
    expect(paymentAfter().status).toBe("PENDING");
  });

  it("rejects a payment that is not pending", async () => {
    seedPayment({ status: "PAID" });
    await expect(createStripeCheckout("pay_1")).rejects.toThrow(/not pending/);
    expect(fakeStripe.callsOf("checkout.sessions.create")).toHaveLength(0);
  });
});

describe("closeStripeCheckout", () => {
  it("expires an open checkout and leaves the payment pending", async () => {
    seedTournamentEntry({ payment: { provider: "STRIPE", providerSessionId: "cs_test_1" } });
    fakeStripe.createSession({ line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: 5500 } }], metadata: { paymentId: "pay_1" } });
    const result = await closeStripeCheckout(paymentAfter());
    expect(result).toBe("closed");
    expect(fakeStripe.sessions.get("cs_test_1")!.status).toBe("expired");
    expect(paymentAfter().status).toBe("PENDING");
    expect(fakeStripe.callsOf("refunds.create")).toHaveLength(0);
  });

  it("returns paid and confirms the entry when the checkout was already paid", async () => {
    const { sessionId } = paidSessionFor("pay_1");
    seedTournamentEntry({ payment: { provider: "STRIPE", providerSessionId: sessionId } });
    const result = await closeStripeCheckout(paymentAfter());
    expect(result).toBe("paid");
    const payment = paymentAfter();
    expect(payment.status).toBe("PAID");
    expect(payment.method).toBe("CARD");
    expect(tableRow("tournamentRegistration", "reg_1")!.status).toBe("CONFIRMED");
  });

  it("returns none for a demo payment", async () => {
    seedPayment();
    const result = await closeStripeCheckout(paymentAfter());
    expect(result).toBe("none");
    expect(fakeStripe.calls).toHaveLength(0);
  });

  it("returns none when Stripe mode is off", async () => {
    process.env.PAYMENT_MODE = "demo";
    seedPayment({ provider: "STRIPE", providerSessionId: "cs_test_1" });
    fakeStripe.createSession({ line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: 5500 } }], metadata: { paymentId: "pay_1" } });
    const result = await closeStripeCheckout(paymentAfter());
    expect(result).toBe("none");
    expect(fakeStripe.sessions.get("cs_test_1")!.status).toBe("open");
  });

  it("does not throw when Stripe cannot be reached", async () => {
    seedPayment({ provider: "STRIPE", providerSessionId: "cs_test_1" });
    fakeStripe.nextRetrieveError = new Error("network error");
    const result = await closeStripeCheckout(paymentAfter());
    expect(result).toBe("none");
    expect(paymentAfter().status).toBe("PENDING");
  });

  it("returns none when Stripe refuses to expire the session", async () => {
    seedPayment({ provider: "STRIPE", providerSessionId: "cs_test_1" });
    fakeStripe.createSession({ line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: 5500 } }], metadata: { paymentId: "pay_1" } });
    fakeStripe.nextExpireError = new Error("session cannot be expired");
    const result = await closeStripeCheckout(paymentAfter());
    expect(result).toBe("none");
    expect(paymentAfter().status).toBe("PENDING");
  });
});

describe("handlePaidStripeSession: late and duplicate card charges", () => {
  it("refunds a charge that arrives after the checkout was cancelled", async () => {
    seedTournamentEntry({
      regStatus: "CANCELLED",
      teamStatus: "WITHDRAWN",
      payment: { status: "CANCELLED", provider: "STRIPE" },
    });
    const { session, pi } = paidSessionFor("pay_1");
    await handlePaidStripeSession(session);

    const calls = fakeStripe.callsOf("refunds.create");
    expect(calls).toHaveLength(1);
    expect(calls[0].params).toEqual({ payment_intent: pi, reason: "duplicate" });
    expect(fakeStripe.refundsFor(pi)).toHaveLength(1);
    expect(fakeStripe.refundsFor(pi)[0].amount).toBe(5500);

    const payment = paymentAfter();
    expect(payment.status).toBe("REFUNDED");
    expect(payment.refundedCents).toBe(5500);
    expect(payment.refundPercent).toBeNull();
    expect(payment.provider).toBe("STRIPE");
    expect(payment.method).toBe("CARD");
    expect(payment.providerPaymentId).toBe(pi);
    expect(tableRows("notification").map((n) => n.title)).toContain("Card payment refunded");
    expect(tableRow("tournamentRegistration", "reg_1")!.status).toBe("CANCELLED");
  });

  it("refunds a charge when the entry was already paid offline", async () => {
    seedPayment({ status: "PAID", provider: "MANUAL", method: "MANUAL", providerPaymentId: null });
    const { session, pi } = paidSessionFor("pay_1");
    await handlePaidStripeSession(session);

    expect(fakeStripe.refundsFor(pi)).toHaveLength(1);
    const payment = paymentAfter();
    expect(payment.status).toBe("PAID");
    expect(payment.method).toBe("MANUAL");
    expect(payment.refundedCents).toBe(0);
    expect(payment.providerPaymentId).toBeNull();
    expect(tableRows("notification")[0].title).toBe("Duplicate card payment refunded");
  });

  it("refunds the same late charge only once when the event is handled twice", async () => {
    seedPayment({ status: "PAID", provider: "MANUAL", method: "MANUAL", providerPaymentId: null });
    const { session, pi } = paidSessionFor("pay_1");
    await handlePaidStripeSession(session);
    await handlePaidStripeSession(session);

    expect(fakeStripe.callsOf("refunds.create")).toHaveLength(2);
    expect(fakeStripe.refundsFor(pi)).toHaveLength(1);
    expect(tableRows("notification")).toHaveLength(1);
  });

  it("does not refund the recorded charge again for a repeated event", async () => {
    const { session, pi } = paidSessionFor("pay_1");
    seedPaidCardPayment({ providerPaymentId: pi });
    await handlePaidStripeSession(session);
    await handlePaidStripeSession(session);

    expect(fakeStripe.callsOf("refunds.create")).toHaveLength(0);
    expect(paymentAfter().status).toBe("PAID");
    expect(tableRows("notification")).toHaveLength(0);
  });

  it("refunds a second card charge for a payment that is already paid with another charge", async () => {
    const first = paidSessionFor("pay_1", 5500);
    seedTournamentEntry({ payment: { provider: "STRIPE", providerSessionId: first.sessionId } });
    await handlePaidStripeSession(first.session);
    expect(paymentAfter().status).toBe("PAID");
    expect(paymentAfter().providerPaymentId).toBe(first.pi);

    const second = paidSessionFor("pay_1", 5500);
    await handlePaidStripeSession(second.session);

    expect(fakeStripe.refundsFor(first.pi)).toHaveLength(0);
    expect(fakeStripe.refundsFor(second.pi)).toHaveLength(1);
    const payment = paymentAfter();
    expect(payment.providerPaymentId).toBe(first.pi);
    expect(payment.status).toBe("PAID");
    expect(payment.refundedCents).toBe(0);
    expect(tableRows("notification").map((n) => n.title)).toContain("Duplicate card payment refunded");
  });

  it("refunds a charge when the checkout was marked failed", async () => {
    seedPayment({ status: "FAILED", provider: "STRIPE", providerSessionId: "cs_test_1" });
    const { session, pi } = paidSessionFor("pay_1");
    await handlePaidStripeSession(session);

    expect(fakeStripe.refundsFor(pi)).toHaveLength(1);
    const payment = paymentAfter();
    expect(payment.status).toBe("REFUNDED");
    expect(payment.refundedCents).toBe(5500);
    expect(tableRows("notification")[0].title).toBe("Card payment refunded");
  });

  it("refunds a charge for an unknown payment record", async () => {
    const created = fakeStripe.createSession({
      line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: 5500 } }],
      metadata: { paymentId: "pay_missing" },
    });
    const pi = fakeStripe.paySession(created.id);
    await handlePaidStripeSession(fakeStripe.retrieveSession(created.id) as any);

    expect(fakeStripe.refundsFor(pi)).toHaveLength(1);
    expect(tableRows("payment")).toHaveLength(0);
  });

  it("ignores a session without a payment reference or payment intent", async () => {
    seedPayment({ provider: "STRIPE", providerSessionId: "cs_test_1" });
    const noRef = paidSessionFor("pay_1", 5500, {});
    await handlePaidStripeSession(noRef.session);
    await handlePaidStripeSession({ ...noRef.session, metadata: { paymentId: "pay_1" }, payment_intent: null } as any);

    expect(paymentAfter().status).toBe("PENDING");
    expect(fakeStripe.callsOf("refunds.create")).toHaveLength(0);
  });

  it("does nothing when the session is not paid", async () => {
    seedPayment({ provider: "STRIPE", providerSessionId: "cs_test_1" });
    await handlePaidStripeSession({
      id: "cs_test_1",
      status: "complete",
      payment_status: "unpaid",
      payment_intent: null,
      amount_total: 5500,
      metadata: { paymentId: "pay_1" },
    } as any);
    expect(paymentAfter().status).toBe("PENDING");
    expect(tableRows("notification")).toHaveLength(0);
  });
});

describe("syncStripeCheckoutSession", () => {
  it("confirms a pending entry from a paid session on the return page", async () => {
    const { sessionId } = paidSessionFor("pay_1");
    seedTournamentEntry({ payment: { provider: "STRIPE", providerSessionId: sessionId } });
    await syncStripeCheckoutSession("pay_1", sessionId);
    expect(paymentAfter().status).toBe("PAID");
    expect(tableRow("tournamentRegistration", "reg_1")!.status).toBe("CONFIRMED");
  });

  it("ignores a session that belongs to another payment", async () => {
    seedPayment({ id: "pay_1", reference: "TRN-TEST-1", status: "PENDING", provider: "STRIPE" });
    seedPayment({ id: "pay_2", reference: "TRN-TEST-2", status: "PENDING", provider: "STRIPE" });
    const { sessionId } = paidSessionFor("pay_2");
    await syncStripeCheckoutSession("pay_1", sessionId);
    expect(tableRow("payment", "pay_1")!.status).toBe("PENDING");
    expect(tableRow("payment", "pay_2")!.status).toBe("PENDING");
    expect(fakeStripe.callsOf("refunds.create")).toHaveLength(0);
  });

  it("ignores a session that is still open", async () => {
    const created = fakeStripe.createSession({
      line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: 5500 } }],
      metadata: { paymentId: "pay_1" },
    });
    seedPayment({ provider: "STRIPE", providerSessionId: created.id });
    await syncStripeCheckoutSession("pay_1", created.id);
    expect(paymentAfter().status).toBe("PENDING");
  });
});
