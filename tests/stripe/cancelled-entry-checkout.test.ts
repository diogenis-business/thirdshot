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
  getCurrentUser: vi.fn(async () => ({ id: "user_1", role: "PLAYER", firstName: "Alex", lastName: "Rivera", email: "payer@example.com" })),
}));

const redirectState = vi.hoisted(() => ({ calls: [] as string[] }));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    redirectState.calls.push(url);
    const error = new Error("NEXT_REDIRECT") as Error & { digest?: string };
    error.digest = `NEXT_REDIRECT;replace;${url};303;`;
    throw error;
  },
  notFound: () => {
    const error = new Error("NEXT_NOT_FOUND") as Error & { digest?: string };
    error.digest = "NEXT_NOT_FOUND";
    throw error;
  },
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "thirdshot.test", "x-forwarded-proto": "https" }),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { payDemoAction, startStripeAction } from "@/app/actions/checkout";
import { createStripeCheckout } from "@/lib/payments";
import { closeCancelledEntryCheckout } from "@/lib/registration-admin";
import { emptyActionState } from "@/lib/action-state";
import { fakeStripe } from "../helpers/fakeStripe";
import { resetDb, seedRow, tableRow, tableRows } from "../helpers/fakeDb";
import { USER, paymentAfter, seedPayment, seedTournamentEntry, seedUser } from "../helpers/fixtures";

/** A cancelled league entry with a pending payment and an open Stripe Checkout session. */
function seedCancelledLeagueEntry(opts: { payment?: Record<string, any> } = {}) {
  const league = { id: "lge_1", name: "Wednesday League", slug: "wednesday-league" };
  const division = { id: "ldiv_1", name: "Open", leagueId: league.id };
  const team = { id: "team_1", name: "Riverside Rallies", status: "WITHDRAWN", captainId: USER.id };
  const reg = {
    id: "lreg_1",
    leagueId: league.id,
    divisionId: division.id,
    userId: USER.id,
    teamId: team.id,
    status: "CANCELLED",
    notes: null,
  };
  seedRow("team", team);
  seedRow("leagueRegistration", { ...reg, league, division });
  const payment = seedPayment({
    purpose: "LEAGUE_REGISTRATION",
    leagueRegistrationId: reg.id,
    description: `${league.name} · ${division.name}`,
    leagueRegistration: { ...reg, league, division },
    ...opts.payment,
  });
  return { payment, reg };
}

/** A cancelled tournament entry with a pending payment on an open Stripe Checkout session. */
function seedCancelledTournamentWithOpenStripeCheckout(payment: Record<string, any> = {}) {
  const entry = seedTournamentEntry({
    regStatus: "CANCELLED",
    teamStatus: "WITHDRAWN",
    payment,
  });
  const created = fakeStripe.createSession({
    line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: 5500 } }],
    metadata: { paymentId: entry.payment.id },
  });
  tableRow("payment", entry.payment.id)!.provider = "STRIPE";
  tableRow("payment", entry.payment.id)!.providerSessionId = created.id;
  return { ...entry, sessionId: created.id };
}

function form(paymentId: string) {
  const data = new FormData();
  data.set("paymentId", paymentId);
  return data;
}

async function runStartStripe(paymentId: string) {
  redirectState.calls = [];
  await expect(startStripeAction(form(paymentId))).rejects.toThrow(/NEXT_REDIRECT/);
  return redirectState.calls[redirectState.calls.length - 1];
}

beforeEach(() => {
  resetDb();
  fakeStripe.reset();
  seedUser();
  process.env.PAYMENT_MODE = "stripe";
  process.env.STRIPE_SECRET_KEY = "sk_test_fake";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
  delete process.env.APP_URL;
  redirectState.calls = [];
});

describe("createStripeCheckout: cancelled entry guard", () => {
  it("refuses a pending payment on a cancelled tournament entry and creates no checkout", async () => {
    seedTournamentEntry({ regStatus: "CANCELLED", teamStatus: "WITHDRAWN" });
    await expect(createStripeCheckout("pay_1", "https://thirdshot.test")).rejects.toThrow(/entry was cancelled/i);
    expect(fakeStripe.callsOf("checkout.sessions.create")).toHaveLength(0);
    expect(paymentAfter().status).toBe("PENDING");
  });

  it("refuses a pending payment on a cancelled league entry", async () => {
    seedCancelledLeagueEntry();
    await expect(createStripeCheckout("pay_1", "https://thirdshot.test")).rejects.toThrow(/entry was cancelled/i);
    expect(fakeStripe.callsOf("checkout.sessions.create")).toHaveLength(0);
  });
});

describe("payDemoAction: cancelled entry guard", () => {
  it("closes the pending payment instead of taking it, and leaves the entry cancelled", async () => {
    process.env.PAYMENT_MODE = "demo";
    seedTournamentEntry({ regStatus: "CANCELLED", teamStatus: "WITHDRAWN" });
    fakeStripe.createSession({ line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: 5500 } }], metadata: { paymentId: "pay_1" } });

    const res = await payDemoAction(emptyActionState, form("pay_1"));
    if (!res) throw new Error("Action returned no state.");

    expect(res.ok).toBe(false);
    expect(res.message).toBe("This entry was cancelled. The checkout was closed and no payment was taken.");
    const payment = paymentAfter();
    expect(payment.status).toBe("CANCELLED");
    expect(payment.paidAt).toBeNull();
    expect(payment.method).toBeNull();
    expect(tableRow("tournamentRegistration", "reg_1")!.status).toBe("CANCELLED");
    expect(tableRow("team", "team_1")!.status).toBe("WITHDRAWN");
    expect(tableRows("notification")).toHaveLength(0);
    expect(redirectState.calls).toHaveLength(0);
  });

  it("still takes a demo payment for a pending entry that is not cancelled", async () => {
    process.env.PAYMENT_MODE = "demo";
    seedTournamentEntry();
    await expect(payDemoAction(emptyActionState, form("pay_1"))).rejects.toThrow(/NEXT_REDIRECT/);
    expect(redirectState.calls.at(-1)).toBe("/checkout/success?payment=pay_1");
    expect(paymentAfter().status).toBe("PAID");
    expect(tableRow("tournamentRegistration", "reg_1")!.status).toBe("CONFIRMED");
  });
});

describe("startStripeAction: cancelled entry guard", () => {
  it("expires the open Stripe checkout, cancels the payment and sends the payer to the dashboard", async () => {
    const { sessionId } = seedCancelledTournamentWithOpenStripeCheckout();

    const target = await runStartStripe("pay_1");

    expect(target).toMatch(/^\/dashboard\?notice=/);
    expect(decodeURIComponent(target!)).toContain("This entry was cancelled. The checkout was closed and no payment was taken.");
    expect(fakeStripe.sessions.get(sessionId)!.status).toBe("expired");
    // Only the seeded session was created; no new checkout was started.
    expect(fakeStripe.callsOf("checkout.sessions.create")).toHaveLength(1);
    expect(fakeStripe.sessions.size).toBe(1);
    const payment = paymentAfter();
    expect(payment.status).toBe("CANCELLED");
    expect(payment.paidAt).toBeNull();
    expect(tableRow("tournamentRegistration", "reg_1")!.status).toBe("CANCELLED");
  });

  it("keeps a card payment that was already paid and sends the payer to the success page", async () => {
    const { sessionId } = seedCancelledTournamentWithOpenStripeCheckout();
    fakeStripe.paySession(sessionId);

    const target = await runStartStripe("pay_1");

    expect(target).toBe("/checkout/success?payment=pay_1");
    expect(paymentAfter().status).toBe("PAID");
    // Only the seeded session was created; no new checkout was started.
    expect(fakeStripe.callsOf("checkout.sessions.create")).toHaveLength(1);
    expect(fakeStripe.sessions.size).toBe(1);
  });
});

describe("closeCancelledEntryCheckout", () => {
  it("cancels a pending demo payment on a cancelled league entry", async () => {
    seedCancelledLeagueEntry();
    const outcome = await closeCancelledEntryCheckout(paymentAfter());
    expect(outcome).toEqual({ paid: false, cancelled: true, promoted: false });
    expect(paymentAfter().status).toBe("CANCELLED");
    expect(tableRow("leagueRegistration", "lreg_1")!.status).toBe("CANCELLED");
  });

  it("returns cancelled false when the payment is no longer pending", async () => {
    seedCancelledLeagueEntry({ payment: { status: "PAID", method: "MANUAL", provider: "MANUAL" } });
    const outcome = await closeCancelledEntryCheckout(paymentAfter());
    expect(outcome).toEqual({ paid: false, cancelled: false, promoted: false });
    expect(paymentAfter().status).toBe("PAID");
  });
});
