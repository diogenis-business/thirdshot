/**
 * Fake Stripe API used by the Stripe tests. It stands in for the `stripe` package and keeps
 * Checkout Sessions, PaymentIntent charges, refunds and idempotency results in memory.
 * Like the real API, a refund request with an idempotency key that was used before returns the
 * saved result, error responses included, and a repeated refund counts against the charge once.
 */

export type FakeSession = {
  id: string;
  url: string;
  status: "open" | "complete" | "expired";
  payment_status: "paid" | "unpaid" | "no_payment_required";
  amount_total: number;
  currency: string;
  metadata: Record<string, string>;
  payment_intent: string | null;
};

export type FakeRefund = {
  id: string;
  payment_intent: string;
  amount: number;
  currency: string;
  status: "pending" | "succeeded" | "failed";
  reason: string | null;
};

type FakeCharge = { payment_intent: string; amount: number; amount_refunded: number };
type IdempotencyEntry = { ok: true; value: UnknownRecord } | { ok: false; error: Error };
type UnknownRecord = Record<string, any>;
type Call = { method: string; params?: UnknownRecord; idempotencyKey?: string };

function clone<T>(value: T): T {
  return structuredClone(value);
}

let seq = 0;

export const fakeStripe = {
  sessions: new Map<string, FakeSession>(),
  refunds: [] as FakeRefund[],
  charges: new Map<string, FakeCharge>(),
  idempotency: new Map<string, IdempotencyEntry>(),
  calls: [] as Call[],
  /** When set, the next refunds.create call fails with this error (and caches it under its key). */
  nextRefundError: null as Error | null,
  /** When set, the next refunds.list call fails with this error. */
  nextListError: null as Error | null,
  /** When set, the next checkout.sessions.retrieve call fails with this error. */
  nextRetrieveError: null as Error | null,
  /** When set, the next checkout.sessions.expire call fails with this error. */
  nextExpireError: null as Error | null,
  /** Status of the next refund that succeeds. */
  nextRefundStatus: "succeeded" as FakeRefund["status"],

  reset() {
    this.sessions.clear();
    this.refunds = [];
    this.charges.clear();
    this.idempotency.clear();
    this.calls = [];
    this.nextRefundError = null;
    this.nextListError = null;
    this.nextRetrieveError = null;
    this.nextExpireError = null;
    this.nextRefundStatus = "succeeded";
    seq = 0;
  },

  callsOf(method: string) {
    return this.calls.filter((c) => c.method === method);
  },

  refundsFor(paymentIntent: string) {
    return this.refunds.filter((r) => r.payment_intent === paymentIntent);
  },

  /** Test helper: add a paid charge for a PaymentIntent. */
  addCharge(paymentIntent: string, amount: number) {
    this.charges.set(paymentIntent, { payment_intent: paymentIntent, amount, amount_refunded: 0 });
  },

  // ----- checkout.sessions -----

  createSession(params: UnknownRecord): FakeSession {
    this.calls.push({ method: "checkout.sessions.create", params: clone(params) });
    const id = `cs_test_${++seq}`;
    const items: UnknownRecord[] = params.line_items ?? [];
    const amount = items.reduce((sum, li) => sum + (li.price_data?.unit_amount ?? 0) * (li.quantity ?? 1), 0);
    const session: FakeSession = {
      id,
      url: `https://checkout.stripe.test/${id}`,
      status: "open",
      payment_status: "unpaid",
      amount_total: amount,
      currency: items[0]?.price_data?.currency ?? "usd",
      metadata: { ...(params.metadata ?? {}) },
      payment_intent: null,
    };
    this.sessions.set(id, session);
    return clone(session);
  },

  retrieveSession(id: string): FakeSession {
    if (this.nextRetrieveError) {
      const error = this.nextRetrieveError;
      this.nextRetrieveError = null;
      throw error;
    }
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No such checkout.session: ${id}`);
    return clone(session);
  },

  expireSession(id: string): FakeSession {
    this.calls.push({ method: "checkout.sessions.expire", params: { id } });
    if (this.nextExpireError) {
      const error = this.nextExpireError;
      this.nextExpireError = null;
      throw error;
    }
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No such checkout.session: ${id}`);
    if (session.status !== "open") throw new Error(`Session ${id} cannot be expired because it is ${session.status}.`);
    session.status = "expired";
    return clone(session);
  },

  /** Test helper: mark a Checkout Session as paid by card and create its PaymentIntent charge. */
  paySession(id: string): string {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No such checkout.session: ${id}`);
    const paymentIntent = `pi_test_${++seq}`;
    session.status = "complete";
    session.payment_status = "paid";
    session.payment_intent = paymentIntent;
    this.charges.set(paymentIntent, { payment_intent: paymentIntent, amount: session.amount_total, amount_refunded: 0 });
    return paymentIntent;
  },

  // ----- refunds -----

  /** Test helper: add a refund that already exists at Stripe (for example, made in the dashboard). */
  addRefund(paymentIntent: string, amount: number, status: FakeRefund["status"] = "succeeded") {
    const refund: FakeRefund = { id: `re_test_${++seq}`, payment_intent: paymentIntent, amount, currency: "usd", status, reason: null };
    this.refunds.push(refund);
    const charge = this.charges.get(paymentIntent);
    if (charge) charge.amount_refunded += amount;
    return refund;
  },

  createRefund(params: UnknownRecord, options?: { idempotencyKey?: string }): UnknownRecord {
    const key = options?.idempotencyKey;
    this.calls.push({ method: "refunds.create", params: clone(params), idempotencyKey: key });
    if (key && this.idempotency.has(key)) {
      const cached = this.idempotency.get(key)!;
      if (cached.ok) return clone(cached.value);
      throw cached.error;
    }
    const fail = (error: Error) => {
      if (key) this.idempotency.set(key, { ok: false, error });
      return error;
    };
    if (this.nextRefundError) {
      const error = this.nextRefundError;
      this.nextRefundError = null;
      throw fail(error);
    }
    const charge = this.charges.get(params.payment_intent);
    if (!charge) throw fail(new Error(`No such payment_intent: ${params.payment_intent}`));
    const remaining = charge.amount - charge.amount_refunded;
    const amount = params.amount ?? remaining;
    if (amount <= 0 || amount > remaining) throw fail(new Error("Refund amount is more than the remaining charge."));
    const refund: FakeRefund = {
      id: `re_test_${++seq}`,
      payment_intent: params.payment_intent,
      amount,
      currency: "usd",
      status: this.nextRefundStatus,
      reason: params.reason ?? null,
    };
    this.refunds.push(refund);
    charge.amount_refunded += amount;
    if (key) this.idempotency.set(key, { ok: true, value: refund });
    return clone(refund);
  },

  listRefunds(params: UnknownRecord) {
    this.calls.push({ method: "refunds.list", params: clone(params) });
    if (this.nextListError) {
      const error = this.nextListError;
      this.nextListError = null;
      throw error;
    }
    const data = this.refunds.filter((r) => !params?.payment_intent || r.payment_intent === params.payment_intent).map(clone);
    return { object: "list", data };
  },
};

/** Stand-in for the `stripe` package default export. */
export class FakeStripe {
  constructor(public apiKey?: string) {}

  checkout = {
    sessions: {
      create: (params: UnknownRecord) => Promise.resolve().then(() => fakeStripe.createSession(params)),
      retrieve: (id: string) => Promise.resolve().then(() => fakeStripe.retrieveSession(id)),
      expire: (id: string) => Promise.resolve().then(() => fakeStripe.expireSession(id)),
    },
  };

  refunds = {
    create: (params: UnknownRecord, options?: { idempotencyKey?: string }) =>
      Promise.resolve().then(() => fakeStripe.createRefund(params, options)),
    list: (params: UnknownRecord) => Promise.resolve().then(() => fakeStripe.listRefunds(params)),
  };

  webhooks = {
    constructEvent: (payload: string, signature: string, secret: string) => {
      if (signature !== "valid-signature" || !secret || secret !== process.env.STRIPE_WEBHOOK_SECRET) {
        throw new Error("Invalid signature.");
      }
      return JSON.parse(payload);
    },
  };
}
