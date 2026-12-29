import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("stripe", async () => {
  const mod = await import("./helpers/fakeStripe");
  return { default: mod.FakeStripe };
});

vi.mock("@/lib/db", async () => {
  const mod = await import("./helpers/fakeDb");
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

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { registerLeagueNightsAction } from "@/app/actions/registrations";
import { getCurrentUser } from "@/lib/auth";
import { emptyActionState } from "@/lib/action-state";
import { fakeStripe } from "./helpers/fakeStripe";
import { resetDb, seedRow, tableRow, tableRows, type Row } from "./helpers/fakeDb";
import { USER, seedPayment, seedUser } from "./helpers/fixtures";

const DAY_MS = 24 * 60 * 60 * 1000;
const LEAGUE_ID = "lge_1";
const DIVISION_ID = "ldiv_1";
const SIGNUP_ID = "ns_1";

/** A league with night sign-ups open, two upcoming nights and one cancelled night. */
function seedLeague() {
  const night = (days: number) => new Date(Date.now() + days * DAY_MS);
  const sessions = [
    { id: "sess_1", leagueId: LEAGUE_ID, name: "Week 1", sessionNumber: 1, date: night(2), startTime: "18:30", status: "SCHEDULED" },
    { id: "sess_2", leagueId: LEAGUE_ID, name: "Week 2", sessionNumber: 2, date: night(9), startTime: "18:30", status: "SCHEDULED" },
    { id: "sess_x", leagueId: LEAGUE_ID, name: "Week 3", sessionNumber: 3, date: night(16), startTime: "18:30", status: "CANCELLED" },
  ];
  const division = { id: DIVISION_ID, leagueId: LEAGUE_ID, name: "Open Doubles", maxTeams: 8 };
  seedRow("league", {
    id: LEAGUE_ID,
    name: "Summit Wednesday Night League",
    slug: "summit-wednesday-league",
    status: "PUBLISHED",
    nightSignupEnabled: true,
    dropInFeeCents: 2000,
    passFees: false,
    regClosesAt: null,
    waiverRequired: false,
    clubId: "club_1",
    divisions: [division],
    sessions,
  });
  return { sessions, division };
}

/**
 * An existing night sign-up for the player in this division. `pendingPayments` is what the
 * action's include returns: only the PENDING payments linked to the sign-up.
 */
function seedSignup(opts: { status: string; pendingPayments?: Row[] } = { status: "CONFIRMED" }) {
  seedRow("leagueNightSignup", {
    id: SIGNUP_ID,
    userId: USER.id,
    leagueId: LEAGUE_ID,
    divisionId: DIVISION_ID,
    status: opts.status,
    totalCents: 4000,
    createdAt: new Date("2026-12-10T10:00:00Z"),
    picks: [],
    payments: opts.pendingPayments ?? [],
  });
}

/** A payment row linked to the sign-up, as it sits in the payment table. */
function seedLinkedPayment(overrides: Row = {}) {
  return seedPayment({
    id: "pay_old",
    purpose: "LEAGUE_NIGHT",
    leagueNightSignupId: SIGNUP_ID,
    amountCents: 4000,
    subtotalCents: 4000,
    status: "REFUNDED",
    refundedCents: 4000,
    refundPercent: 100,
    ...overrides,
  });
}

/** The form the register page sends: the league, the division, the picked nights and the rules box. */
function signupForm(sessionIds: string[] = ["sess_1", "sess_2"]) {
  const data = new FormData();
  data.set("leagueId", LEAGUE_ID);
  data.set("divisionId", DIVISION_ID);
  for (const id of sessionIds) data.append("sessionIds", id);
  data.set("agree", "on");
  return data;
}

/** Run the action. A paid sign-up redirects to checkout, so success throws NEXT_REDIRECT. */
async function runSignup(sessionIds: string[] = ["sess_1", "sess_2"]) {
  redirectState.calls = [];
  try {
    const res = await registerLeagueNightsAction(emptyActionState, signupForm(sessionIds));
    return { result: res, redirect: null as string | null };
  } catch (error) {
    if ((error as { digest?: string }).digest?.startsWith("NEXT_REDIRECT")) {
      return { result: null, redirect: redirectState.calls[redirectState.calls.length - 1] };
    }
    throw error;
  }
}

function signupAfter() {
  return tableRow("leagueNightSignup", SIGNUP_ID)!;
}

/** Set the signed-in player with an official DUPR connection (ratings from DUPR). */
function playerWithDupr(doublesRating: number | null, singlesRating: number | null = null) {
  vi.mocked(getCurrentUser).mockResolvedValueOnce({
    id: USER.id, role: "PLAYER", firstName: "Alex", lastName: "Rivera", email: "payer@example.com",
    duprConnection: { doublesRating, singlesRating }, profile: null,
  } as never);
}

/** Change fields on the seeded division (for example its format, team size or rating range). */
function setDivision(overrides: Row) {
  Object.assign(tableRow("league", LEAGUE_ID)!.divisions[0], overrides);
}

beforeEach(() => {
  resetDb();
  fakeStripe.reset();
  seedUser();
  seedLeague();
  redirectState.calls = [];
});

describe("registerLeagueNightsAction: division rating range", () => {
  it("blocks a singles night sign-up when the player has no official DUPR rating", async () => {
    tableRow("league", LEAGUE_ID)!.format = "SINGLES";
    setDivision({ teamSize: 1, ratingMin: 3.5, ratingMax: 4 });
    // The default mock player has no DUPR connection and no profile rating.
    const { result, redirect } = await runSignup();

    expect(redirect).toBeNull();
    expect(result!.ok).toBe(false);
    expect(result!.message).toBe("Connect your DUPR account with a singles rating before signing up for single nights in a division with a rating range.");
    expect(tableRows("leagueNightSignup")).toHaveLength(0);
  });

  it("blocks a singles night sign-up when the player's official rating is outside the range", async () => {
    tableRow("league", LEAGUE_ID)!.format = "SINGLES";
    setDivision({ teamSize: 1, ratingMin: 3.5, ratingMax: 4 });
    playerWithDupr(null, 3.45);

    const { result, redirect } = await runSignup();

    expect(redirect).toBeNull();
    expect(result!.ok).toBe(false);
    expect(result!.message).toBe("Player rating 3.45 is below the minimum of 3.50 for this division. Choose another division.");
    expect(tableRows("leagueNightSignup")).toHaveLength(0);
  });

  it("allows a singles night sign-up when the player's official rating is inside the range", async () => {
    tableRow("league", LEAGUE_ID)!.format = "SINGLES";
    setDivision({ teamSize: 1, ratingMin: 3.5, ratingMax: 4 });
    playerWithDupr(null, 3.6);

    const { result, redirect } = await runSignup();

    expect(result).toBeNull();
    expect(redirect).toMatch(/^\/checkout\//);
    expect(tableRows("leagueNightSignup")).toHaveLength(1);
  });

  it("blocks a team-division night sign-up when the player has no official DUPR rating", async () => {
    setDivision({ teamSize: 2, ratingMin: 3.5, ratingMax: 4 });
    const { result, redirect } = await runSignup();

    expect(redirect).toBeNull();
    expect(result!.ok).toBe(false);
    expect(result!.message).toBe("Connect your DUPR account with a doubles rating before signing up for single nights in a division with a rating range.");
    expect(tableRows("leagueNightSignup")).toHaveLength(0);
  });

  it("does not check one player against the team average range in a team division", async () => {
    // A 3.39 player can be on a team averaging 3.50 or more, so the player's own rating is not
    // compared with the team range for a single-night sign-up.
    setDivision({ teamSize: 2, ratingMin: 3.5, ratingMax: 4 });
    playerWithDupr(3.39);

    const { result, redirect } = await runSignup();

    expect(result).toBeNull();
    expect(redirect).toMatch(/^\/checkout\//);
    expect(tableRows("leagueNightSignup")).toHaveLength(1);
  });
});

describe("registerLeagueNightsAction: sign up again after a cancel", () => {
  it("blocks a new pick while the player has a confirmed sign-up", async () => {
    seedSignup({ status: "CONFIRMED" });

    const { result, redirect } = await runSignup();

    expect(redirect).toBeNull();
    expect(result!.ok).toBe(false);
    expect(result!.message).toBe("You already have single-night sign-ups in this division. Check My leagues to view them.");
    expect(tableRows("payment")).toHaveLength(0);
    expect(tableRows("leagueNightSignup")).toHaveLength(1);
    expect(signupAfter().status).toBe("CONFIRMED");
  });

  it("blocks a new pick while an unpaid sign-up still has an open checkout", async () => {
    seedSignup({ status: "PENDING_PAYMENT", pendingPayments: [{ id: "pay_1", status: "PENDING" }] });
    seedLinkedPayment({ id: "pay_1", status: "PENDING", refundedCents: 0, refundPercent: null });

    const { result, redirect } = await runSignup();

    expect(redirect).toBeNull();
    expect(result!.ok).toBe(false);
    expect(result!.message).toBe("You already have single-night sign-ups in this division. Check My leagues to view them.");
    expect(tableRows("payment")).toHaveLength(1);
    expect(signupAfter().status).toBe("PENDING_PAYMENT");
  });

  it("allows a new pick after a cancel and reuses the cancelled sign-up", async () => {
    seedSignup({ status: "CANCELLED" });
    seedLinkedPayment({ id: "pay_old", status: "REFUNDED" });

    const { result, redirect } = await runSignup();

    expect(result).toBeNull();
    const payments = tableRows("payment");
    const fresh = payments.find((p) => p.id !== "pay_old")!;
    expect(fresh).toBeTruthy();
    expect(redirect).toBe(`/checkout/${fresh.id}`);
    expect(fresh.status).toBe("PENDING");
    expect(fresh.purpose).toBe("LEAGUE_NIGHT");
    expect(fresh.userId).toBe(USER.id);
    expect(fresh.amountCents).toBe(4000);
    expect(fresh.subtotalCents).toBe(4000);
    expect(fresh.processingFeeCents).toBe(0);
    expect(fresh.leagueNightSignupId).toBe(SIGNUP_ID);
    expect(fresh.description).toBe("Summit Wednesday Night League · Open Doubles · 2 single nights");

    // The cancelled sign-up is replaced, not duplicated, and its new picks are stored.
    expect(tableRows("leagueNightSignup")).toHaveLength(1);
    const signup = signupAfter();
    expect(signup.id).toBe(SIGNUP_ID);
    expect(signup.status).toBe("PENDING_PAYMENT");
    expect(signup.totalCents).toBe(4000);
    expect(signup.picks.create.map((p: Row) => p.sessionId)).toEqual(["sess_1", "sess_2"]);

    // The older refunded payment stays linked as a receipt record and is not changed.
    const old = tableRow("payment", "pay_old")!;
    expect(old.status).toBe("REFUNDED");
    expect(old.refundedCents).toBe(4000);
    expect(old.leagueNightSignupId).toBe(SIGNUP_ID);
  });

  it("allows a new pick when a pending sign-up has no open checkout left", async () => {
    // The earlier attempt was cancelled or refunded, so the sign-up was left waiting for payment
    // with no PENDING payment: it must not block the player.
    seedSignup({ status: "PENDING_PAYMENT", pendingPayments: [] });
    seedLinkedPayment({ id: "pay_old", status: "CANCELLED", refundedCents: 0, refundPercent: null });

    const { result, redirect } = await runSignup(["sess_1"]);

    expect(result).toBeNull();
    const fresh = tableRows("payment").find((p) => p.id !== "pay_old")!;
    expect(redirect).toBe(`/checkout/${fresh.id}`);
    expect(fresh.amountCents).toBe(2000);
    expect(fresh.description).toBe("Summit Wednesday Night League · Open Doubles · 1 single night");
    expect(tableRows("leagueNightSignup")).toHaveLength(1);
    expect(signupAfter().status).toBe("PENDING_PAYMENT");
    expect(signupAfter().totalCents).toBe(2000);
    expect(signupAfter().picks.create.map((p: Row) => p.sessionId)).toEqual(["sess_1"]);
    expect(tableRow("payment", "pay_old")!.status).toBe("CANCELLED");
  });

  it("creates a new sign-up when the player has none yet", async () => {
    const { result, redirect } = await runSignup();

    expect(result).toBeNull();
    const signups = tableRows("leagueNightSignup");
    expect(signups).toHaveLength(1);
    const signup = signups[0];
    expect(redirect).toBe(`/checkout/${tableRows("payment")[0].id}`);
    expect(signup.status).toBe("PENDING_PAYMENT");
    expect(signup.totalCents).toBe(4000);
    expect(signup.userId).toBe(USER.id);
    expect(signup.divisionId).toBe(DIVISION_ID);
    expect(signup.picks.create.map((p: Row) => p.sessionId)).toEqual(["sess_1", "sess_2"]);
    expect(tableRows("payment")[0].leagueNightSignupId).toBe(signup.id);
  });

  it("lets a whole-season entry block the night pick even after an earlier night cancel", async () => {
    // An unrelated guard, kept here to show the night guard is not the only block on a new pick.
    seedSignup({ status: "CANCELLED" });
    seedRow("leagueRegistration", { id: "lreg_1", leagueId: LEAGUE_ID, divisionId: DIVISION_ID, userId: USER.id, status: "CONFIRMED" });

    const { result, redirect } = await runSignup();

    expect(redirect).toBeNull();
    expect(result!.ok).toBe(false);
    expect(result!.message).toBe("You already have a whole-season entry in this division. Check My leagues to view it.");
    expect(tableRows("payment")).toHaveLength(0);
    expect(signupAfter().status).toBe("CANCELLED");
  });
});
