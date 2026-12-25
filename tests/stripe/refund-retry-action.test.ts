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
  getCurrentUser: vi.fn(async () => ({ id: "admin_1", role: "PLATFORM_ADMIN", firstName: "Ada", lastName: "Admin", username: "admin" })),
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

import { refundCancelledLeagueRegAction, refundCancelledTournamentRegAction } from "@/app/actions/manage-registrations";
import { emptyActionState } from "@/lib/action-state";
import { fakeStripe } from "../helpers/fakeStripe";
import { resetDb, tableRow, tableRows, seedRow, type Row } from "../helpers/fakeDb";
import { USER, paymentAfter, seedPaidCardPayment, seedUser } from "../helpers/fixtures";

const FUTURE = new Date("2027-01-01T00:00:00Z");

function tier(refundPercent: number, label = "Regular"): Row {
  return { id: "tier_1", label, amountCents: 5500, endsAt: FUTURE, refundPercent };
}

function seedCancelledTournament(opts: { percent?: number | null; tiers?: Row[]; status?: string; payment?: Row } = {}) {
  const tiers = opts.tiers ?? [tier(100)];
  const tournament = { id: "trn_1", name: "Spring Open", slug: "spring-open", priceTiers: tiers };
  const division = { id: "div_1", name: "Mixed doubles", tournamentId: "trn_1" };
  const payment = seedPaidCardPayment({ refundPercent: opts.percent ?? null, ...opts.payment });
  seedRow("team", { id: "team_1", name: "Ace Pair", status: "WITHDRAWN", captainId: USER.id });
  seedRow("tournamentRegistration", {
    id: "reg_1",
    tournamentId: "trn_1",
    divisionId: "div_1",
    userId: USER.id,
    teamId: "team_1",
    status: opts.status ?? "CANCELLED",
    notes: null,
    tournament,
    division,
    payment,
  });
  return { payment };
}

function seedCancelledLeague(opts: { percent?: number | null; tiers?: Row[]; status?: string; payment?: Row } = {}) {
  const tiers = opts.tiers ?? [tier(100)];
  const league = { id: "lge_1", name: "Wednesday League", slug: "wednesday-league", priceTiers: tiers };
  const division = { id: "ldiv_1", name: "Open", leagueId: "lge_1" };
  const payment = seedPaidCardPayment({ refundPercent: opts.percent ?? null, ...opts.payment });
  seedRow("team", { id: "team_1", name: "Riverside Rallies", status: "WITHDRAWN", captainId: USER.id });
  seedRow("leagueRegistration", {
    id: "lreg_1",
    leagueId: "lge_1",
    divisionId: "ldiv_1",
    userId: USER.id,
    teamId: "team_1",
    status: opts.status ?? "CANCELLED",
    notes: null,
    league,
    division,
    payment,
  });
  return { payment };
}

function form(regId: string) {
  const data = new FormData();
  data.set("regId", regId);
  return data;
}

async function runTournament(regId: string) {
  const res = await refundCancelledTournamentRegAction(emptyActionState, form(regId));
  if (!res) throw new Error("Action returned no state.");
  return res;
}

async function runLeague(regId: string) {
  const res = await refundCancelledLeagueRegAction(emptyActionState, form(regId));
  if (!res) throw new Error("Action returned no state.");
  return res;
}

beforeEach(() => {
  resetDb();
  fakeStripe.reset();
  seedUser();
  process.env.PAYMENT_MODE = "stripe";
  process.env.STRIPE_SECRET_KEY = "sk_test_fake";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
});

describe("refundCancelledTournamentRegAction", () => {
  it("retries a failed refund with the percent chosen when the entry was cancelled", async () => {
    // The current tier rule is 100%, but the refund that failed was 40%.
    seedCancelledTournament({ percent: 40, tiers: [tier(100)] });
    const res = await runTournament("reg_1");

    expect(res.ok).toBe(true);
    expect(res.message).toBe("Part refund complete. $22 (40% of $55) went back to the payer.");
    const calls = fakeStripe.callsOf("refunds.create");
    expect(calls).toHaveLength(1);
    expect(calls[0].params).toEqual({ payment_intent: "pi_test_1", reason: "requested_by_customer", amount: 2200 });
    expect(calls[0].idempotencyKey).toBe("refund-pay_1-2200-0");

    const payment = paymentAfter();
    expect(payment.status).toBe("REFUNDED");
    expect(payment.refundedCents).toBe(2200);
    expect(payment.refundPercent).toBe(40);

    const notices = tableRows("notification");
    expect(notices).toHaveLength(1);
    expect(notices[0].title).toBe("Refund sent");
    expect(notices[0].body).toContain("$22 of $55 was refunded to you");
    expect(notices[0].link).toBe("/my-tournaments");
  });

  it("succeeds on the retry after an earlier failed refund", async () => {
    seedCancelledTournament({ percent: 100 });
    fakeStripe.nextRefundError = new Error("Insufficient funds");

    const failed = await runTournament("reg_1");
    expect(failed.ok).toBe(false);
    expect(failed.message).toMatch(/Could not refund that payment/);
    expect(paymentAfter().status).toBe("PAID");
    expect(paymentAfter().refundAttempt).toBe(1);
    expect(tableRows("notification")).toHaveLength(0);

    const retried = await runTournament("reg_1");
    expect(retried.ok).toBe(true);
    expect(retried.message).toBe("Refund complete. $55 went back to the payer.");
    const calls = fakeStripe.callsOf("refunds.create");
    expect(calls).toHaveLength(2);
    expect(calls[0].idempotencyKey).toBe("refund-pay_1-5500-0");
    expect(calls[1].idempotencyKey).toBe("refund-pay_1-5500-1");
    expect(fakeStripe.refundsFor("pi_test_1")).toHaveLength(1);

    const payment = paymentAfter();
    expect(payment.status).toBe("REFUNDED");
    expect(payment.refundedCents).toBe(5500);
    const notices = tableRows("notification");
    expect(notices).toHaveLength(1);
    expect(notices[0].body).toContain("your payment of $55 was refunded in full");
  });

  it("uses the current tier rule when no refund percent was stored", async () => {
    seedCancelledTournament({ percent: null, tiers: [tier(50, "Early bird")] });
    const res = await runTournament("reg_1");

    expect(res.ok).toBe(true);
    expect(res.message).toBe("Part refund complete. $27.50 (50% of $55) went back to the payer.");
    const calls = fakeStripe.callsOf("refunds.create");
    expect(calls[0].params!.amount).toBe(2750);
    const payment = paymentAfter();
    expect(payment.status).toBe("REFUNDED");
    expect(payment.refundedCents).toBe(2750);
    expect(payment.refundPercent).toBe(50);
  });

  it("refunds a kept demo payment on a cancelled entry without calling Stripe", async () => {
    seedCancelledTournament({ payment: { provider: "DEMO", method: "DEMO", providerPaymentId: null } });
    const res = await runTournament("reg_1");

    expect(res.ok).toBe(true);
    expect(fakeStripe.calls).toHaveLength(0);
    expect(paymentAfter().status).toBe("REFUNDED");
    expect(paymentAfter().refundedCents).toBe(5500);
  });

  it("does nothing when the tier rule gives 0 percent back", async () => {
    seedCancelledTournament({ percent: null, tiers: [tier(0, "Late")] });
    const res = await runTournament("reg_1");

    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/No refund is due/);
    expect(fakeStripe.calls).toHaveLength(0);
    expect(paymentAfter().status).toBe("PAID");
    expect(tableRows("notification")).toHaveLength(0);
  });

  it("does not refund an entry that is not cancelled", async () => {
    seedCancelledTournament({ status: "CONFIRMED" });
    const res = await runTournament("reg_1");

    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/not cancelled/);
    expect(fakeStripe.calls).toHaveLength(0);
    expect(paymentAfter().status).toBe("PAID");
  });

  it("does not refund a payment that is already refunded", async () => {
    seedCancelledTournament({ payment: { status: "REFUNDED", refundedCents: 5500 } });
    const res = await runTournament("reg_1");

    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/not waiting for a refund/);
    expect(fakeStripe.calls).toHaveLength(0);
  });

  it("rejects an unknown registration", async () => {
    const res = await runTournament("reg_missing");
    expect(res.ok).toBe(false);
    expect(res.message).toBe("Registration not found.");
  });
});

describe("refundCancelledLeagueRegAction", () => {
  it("retries a failed refund on a cancelled league entry", async () => {
    seedCancelledLeague({ percent: 60, tiers: [tier(100)] });
    const res = await runLeague("lreg_1");

    expect(res.ok).toBe(true);
    expect(res.message).toBe("Part refund complete. $33 (60% of $55) went back to the payer.");
    const calls = fakeStripe.callsOf("refunds.create");
    expect(calls).toHaveLength(1);
    expect(calls[0].params!.amount).toBe(3300);

    const payment = tableRow("payment", "pay_1")!;
    expect(payment.status).toBe("REFUNDED");
    expect(payment.refundedCents).toBe(3300);
    expect(payment.refundPercent).toBe(60);
    const notices = tableRows("notification");
    expect(notices).toHaveLength(1);
    expect(notices[0].link).toBe("/my-leagues");
  });

  it("does not refund a league entry that is not cancelled", async () => {
    seedCancelledLeague({ status: "CONFIRMED" });
    const res = await runLeague("lreg_1");
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/not cancelled/);
    expect(fakeStripe.calls).toHaveLength(0);
  });
});
