import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("stripe", async () => {
  const mod = await import("../helpers/fakeStripe");
  return { default: mod.FakeStripe };
});

vi.mock("@/lib/db", async () => {
  const mod = await import("../helpers/fakeDb");
  return { prisma: mod.fakePrisma };
});

import { refundPayment, syncStripeRefundState } from "@/lib/payments";
import { fakeStripe } from "../helpers/fakeStripe";
import { resetDb } from "../helpers/fakeDb";
import { paymentAfter, seedPaidCardPayment, seedPayment, seedUser } from "../helpers/fixtures";

beforeEach(() => {
  resetDb();
  fakeStripe.reset();
  seedUser();
  process.env.PAYMENT_MODE = "stripe";
  process.env.STRIPE_SECRET_KEY = "sk_test_fake";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
});

describe("refundPayment: Stripe card payments", () => {
  it("refunds in full through Stripe and saves the record", async () => {
    seedPaidCardPayment();
    const done = await refundPayment("pay_1");

    expect(done).toBe(5500);
    const calls = fakeStripe.callsOf("refunds.create");
    expect(calls).toHaveLength(1);
    expect(calls[0].params).toEqual({ payment_intent: "pi_test_1", reason: "requested_by_customer" });
    expect(calls[0].idempotencyKey).toBe("refund-pay_1-5500-0");
    expect(fakeStripe.refundsFor("pi_test_1")).toHaveLength(1);
    expect(fakeStripe.refundsFor("pi_test_1")[0].amount).toBe(5500);

    const payment = paymentAfter();
    expect(payment.status).toBe("REFUNDED");
    expect(payment.refundedCents).toBe(5500);
    expect(payment.refundPercent).toBeNull();
  });

  it("refunds part of the payment under a tier rule", async () => {
    seedPaidCardPayment({ amountCents: 8000 });
    const done = await refundPayment("pay_1", 3200, 40);
    expect(done).toBe(3200);
    const calls = fakeStripe.callsOf("refunds.create");
    expect(calls).toHaveLength(1);
    expect(calls[0].params).toEqual({ payment_intent: "pi_test_1", reason: "requested_by_customer", amount: 3200 });
    expect(fakeStripe.refundsFor("pi_test_1")[0].amount).toBe(3200);

    const payment = paymentAfter();
    expect(payment.status).toBe("REFUNDED");
    expect(payment.refundedCents).toBe(3200);
    expect(payment.refundPercent).toBe(40);
  });

  it("refunds only the rest when part of the charge was already refunded", async () => {
    seedPaidCardPayment();
    fakeStripe.addRefund("pi_test_1", 2000);

    const done = await refundPayment("pay_1");
    expect(done).toBe(5500);
    const calls = fakeStripe.callsOf("refunds.create");
    expect(calls).toHaveLength(1);
    expect(calls[0].params).not.toHaveProperty("amount");
    expect(fakeStripe.refundsFor("pi_test_1").map((r) => r.amount)).toEqual([2000, 3500]);
    expect(paymentAfter().status).toBe("REFUNDED");
    expect(paymentAfter().refundedCents).toBe(5500);
  });

  it("does not refund again when the earlier refund reached Stripe but was not saved", async () => {
    seedPaidCardPayment();
    fakeStripe.addRefund("pi_test_1", 5500);

    const done = await refundPayment("pay_1");
    expect(done).toBe(5500);
    expect(fakeStripe.callsOf("refunds.create")).toHaveLength(0);
    expect(fakeStripe.refundsFor("pi_test_1")).toHaveLength(1);
    expect(paymentAfter().status).toBe("REFUNDED");
    expect(paymentAfter().refundedCents).toBe(5500);
  });

  it("lets a failed refund be retried at once with a new idempotency key", async () => {
    seedPaidCardPayment();
    fakeStripe.nextRefundError = new Error("Insufficient funds");

    await expect(refundPayment("pay_1")).rejects.toThrow("Insufficient funds");
    let payment = paymentAfter();
    expect(payment.status).toBe("PAID");
    expect(payment.refundedCents).toBe(0);
    expect(payment.refundAttempt).toBe(1);
    expect(fakeStripe.refundsFor("pi_test_1")).toHaveLength(0);

    // Stripe saved the error under the first key. The retry must not send that key again.
    const done = await refundPayment("pay_1");
    expect(done).toBe(5500);
    const calls = fakeStripe.callsOf("refunds.create");
    expect(calls).toHaveLength(2);
    expect(calls[0].idempotencyKey).toBe("refund-pay_1-5500-0");
    expect(calls[1].idempotencyKey).toBe("refund-pay_1-5500-1");
    expect(fakeStripe.refundsFor("pi_test_1")).toHaveLength(1);

    payment = paymentAfter();
    expect(payment.status).toBe("REFUNDED");
    expect(payment.refundedCents).toBe(5500);
  });

  it("moves to a new key after each failed attempt", async () => {
    seedPaidCardPayment();
    fakeStripe.nextRefundError = new Error("Insufficient funds");
    await expect(refundPayment("pay_1")).rejects.toThrow("Insufficient funds");
    fakeStripe.nextRefundError = new Error("Insufficient funds");
    await expect(refundPayment("pay_1")).rejects.toThrow("Insufficient funds");
    const done = await refundPayment("pay_1");

    expect(done).toBe(5500);
    expect(fakeStripe.callsOf("refunds.create").map((c) => c.idempotencyKey)).toEqual([
      "refund-pay_1-5500-0",
      "refund-pay_1-5500-1",
      "refund-pay_1-5500-2",
    ]);
    expect(paymentAfter().refundAttempt).toBe(2);
    expect(fakeStripe.refundsFor("pi_test_1")).toHaveLength(1);
    expect(paymentAfter().status).toBe("REFUNDED");
  });

  it("makes only one refund when two requests run at the same time", async () => {
    seedPaidCardPayment();
    const results = await Promise.allSettled([refundPayment("pay_1"), refundPayment("pay_1")]);

    expect(fakeStripe.refundsFor("pi_test_1")).toHaveLength(1);
    expect(fakeStripe.callsOf("refunds.create").every((c) => c.idempotencyKey === "refund-pay_1-5500-0")).toBe(true);
    expect(results.some((r) => r.status === "fulfilled")).toBe(true);
    expect(paymentAfter().status).toBe("REFUNDED");
    expect(paymentAfter().refundedCents).toBe(5500);
  });

  it("finds the Stripe charge from the Checkout Session when the record has no charge id", async () => {
    const session = fakeStripe.createSession({
      line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: 5500 } }],
      metadata: { paymentId: "pay_1" },
    });
    const pi = fakeStripe.paySession(session.id);
    seedPaidCardPayment({ providerPaymentId: null, providerSessionId: session.id });
    fakeStripe.charges.delete("pi_test_1");

    const done = await refundPayment("pay_1");
    expect(done).toBe(5500);
    expect(fakeStripe.refundsFor(pi)).toHaveLength(1);
    expect(paymentAfter().providerPaymentId).toBe(pi);
    expect(paymentAfter().status).toBe("REFUNDED");
  });

  it("fails clearly when a card payment has no Stripe charge to refund", async () => {
    seedPaidCardPayment({ providerPaymentId: null, providerSessionId: null });
    await expect(refundPayment("pay_1")).rejects.toThrow(/no Stripe charge reference/);
    expect(fakeStripe.callsOf("refunds.create")).toHaveLength(0);
    expect(paymentAfter().status).toBe("PAID");
  });

  it("refuses to refund a card payment while Stripe mode is off", async () => {
    seedPaidCardPayment();
    process.env.PAYMENT_MODE = "demo";
    await expect(refundPayment("pay_1")).rejects.toThrow(/Stripe is not configured for refunds/);
    expect(fakeStripe.calls).toHaveLength(0);
    expect(paymentAfter().status).toBe("PAID");
  });

  it("rejects a refund when Stripe rejects it, and keeps the payment paid", async () => {
    seedPaidCardPayment();
    fakeStripe.nextRefundError = new Error("Charge has already been refunded.");
    await expect(refundPayment("pay_1")).rejects.toThrow(/already been refunded/);
    expect(paymentAfter().status).toBe("PAID");
    expect(paymentAfter().refundedCents).toBe(0);
  });
});

describe("refundPayment: other payments and guards", () => {
  it("refunds a demo payment without calling Stripe", async () => {
    seedPayment({ status: "PAID", provider: "DEMO", method: "DEMO" });
    const done = await refundPayment("pay_1");
    expect(done).toBe(5500);
    expect(fakeStripe.calls).toHaveLength(0);
    expect(paymentAfter().status).toBe("REFUNDED");
    expect(paymentAfter().refundedCents).toBe(5500);
  });

  it("refuses to refund a payment that is not paid", async () => {
    seedPayment({ status: "PENDING" });
    await expect(refundPayment("pay_1")).rejects.toThrow(/Only paid payments/);
    expect(fakeStripe.calls).toHaveLength(0);
    expect(paymentAfter().status).toBe("PENDING");
  });

  it("refuses a zero refund", async () => {
    seedPaidCardPayment();
    await expect(refundPayment("pay_1", 0)).rejects.toThrow(/more than zero/);
    expect(fakeStripe.calls).toHaveLength(0);
    expect(paymentAfter().status).toBe("PAID");
  });

  it("rejects an unknown payment", async () => {
    await expect(refundPayment("pay_missing")).rejects.toThrow(/Payment not found/);
  });
});

describe("syncStripeRefundState", () => {
  it("marks a payment refunded from a full refund made in the Stripe dashboard", async () => {
    seedPaidCardPayment();
    fakeStripe.addRefund("pi_test_1", 5500);
    await syncStripeRefundState("pi_test_1");
    const payment = paymentAfter();
    expect(payment.status).toBe("REFUNDED");
    expect(payment.refundedCents).toBe(5500);
  });

  it("records a part refund made in the Stripe dashboard", async () => {
    seedPaidCardPayment();
    fakeStripe.addRefund("pi_test_1", 1500);
    await syncStripeRefundState("pi_test_1");
    const payment = paymentAfter();
    expect(payment.status).toBe("REFUNDED");
    expect(payment.refundedCents).toBe(1500);
  });

  it("keeps the stored tier percent when the refund matches the record", async () => {
    seedPaidCardPayment({ status: "REFUNDED", refundedCents: 3200, refundPercent: 40 });
    fakeStripe.addRefund("pi_test_1", 3200);
    await syncStripeRefundState("pi_test_1");
    const payment = paymentAfter();
    expect(payment.status).toBe("REFUNDED");
    expect(payment.refundedCents).toBe(3200);
    expect(payment.refundPercent).toBe(40);
  });

  it("puts a payment back to paid when no successful or pending refund is left, and keeps the percent", async () => {
    seedPaidCardPayment({ status: "REFUNDED", refundedCents: 5500, refundPercent: 100 });
    fakeStripe.addRefund("pi_test_1", 5500, "failed");
    await syncStripeRefundState("pi_test_1");
    const payment = paymentAfter();
    expect(payment.status).toBe("PAID");
    expect(payment.refundedCents).toBe(0);
    expect(payment.refundPercent).toBe(100);
  });

  it("counts a pending refund as refunded", async () => {
    seedPaidCardPayment();
    fakeStripe.addRefund("pi_test_1", 2000, "pending");
    await syncStripeRefundState("pi_test_1");
    expect(paymentAfter().status).toBe("REFUNDED");
    expect(paymentAfter().refundedCents).toBe(2000);
  });

  it("does nothing for a charge that is not on a card payment record", async () => {
    seedPaidCardPayment();
    await syncStripeRefundState("pi_other");
    expect(paymentAfter().status).toBe("PAID");
    expect(paymentAfter().refundedCents).toBe(0);
  });
});
