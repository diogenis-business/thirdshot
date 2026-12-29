import { describe, expect, it } from "vitest";
import {
  DASHBOARD_PERIODS,
  FEEDBACK_COMMENT_MAX,
  csvCell,
  feedbackProblem,
  feedbackSummary,
  financeCsv,
  financeMonths,
  marketingRow,
  marketingTotals,
  parsePeriod,
  periodStart,
  pushIdeas,
  refundCentsOf,
  summarizeFinance,
  utcDay,
  type FinanceCsvPayment,
  type FinancePaymentLike,
  type MarketingEventInput,
} from "@/lib/dashboards";
import { trackingDay, visitorKey } from "@/lib/tracking";

const NOW = new Date("2026-12-29T12:00:00.000Z");

function payment(overrides: Partial<FinancePaymentLike> = {}): FinancePaymentLike {
  return {
    purpose: "TOURNAMENT_REGISTRATION",
    status: "PAID",
    amountCents: 10_000,
    discountCents: 0,
    processingFeeCents: 0,
    refundedCents: 0,
    ...overrides,
  };
}

function event(overrides: Partial<MarketingEventInput> = {}): MarketingEventInput {
  return {
    kind: "TOURNAMENT",
    id: "t1",
    name: "Winter Open",
    slug: "winter-open",
    status: "PUBLISHED",
    startDate: new Date("2027-01-10T00:00:00.000Z"),
    regClosesAt: null,
    maxTeams: 16,
    registered: 6,
    waitlisted: 0,
    // Below the thresholds for the conversion and "share" ideas, so tests opt in to those.
    views: 10,
    signups: 1,
    ...overrides,
  };
}

describe("dashboard periods", () => {
  it("defaults to the last 30 days and accepts the known keys", () => {
    expect(parsePeriod(undefined)).toBe("30d");
    expect(parsePeriod("bogus")).toBe("30d");
    expect(parsePeriod("90d")).toBe("90d");
    expect(parsePeriod("year")).toBe("year");
    expect(parsePeriod("all")).toBe("all");
    expect(DASHBOARD_PERIODS.map((p) => p.key)).toEqual(["30d", "90d", "year", "all"]);
  });

  it("computes period starts in UTC", () => {
    expect(periodStart("all", NOW)).toBeNull();
    expect(periodStart("30d", NOW)?.toISOString()).toBe("2026-11-29T12:00:00.000Z");
    expect(periodStart("90d", NOW)?.toISOString()).toBe("2026-09-30T12:00:00.000Z");
    expect(periodStart("year", NOW)?.toISOString()).toBe("2026-01-01T00:00:00.000Z");
  });
});

describe("finance summary", () => {
  it("counts paid entries, ignores pending, and treats an old refund with no amount as a full refund", () => {
    const rows = [
      payment({ purpose: "TOURNAMENT_REGISTRATION", amountCents: 10_000, discountCents: 1_000, processingFeeCents: 320 }),
      payment({ purpose: "LEAGUE_NIGHT", status: "REFUNDED", amountCents: 5_000, refundedCents: 2_500 }),
      payment({ purpose: "CLUB_EVENT", status: "REFUNDED", amountCents: 4_000, refundedCents: 0 }),
      payment({ purpose: "TOURNAMENT_REGISTRATION", status: "PENDING", amountCents: 9_000 }),
    ];
    const summary = summarizeFinance(rows);
    expect(summary.count).toBe(3);
    expect(summary.collectedCents).toBe(19_000);
    expect(summary.refundedCents).toBe(6_500);
    expect(summary.netCents).toBe(12_500);
    // Fees and discounts only count on entries that were kept.
    expect(summary.feesCents).toBe(320);
    expect(summary.discountsCents).toBe(1_000);
    expect(summary.byPurpose.TOURNAMENT_REGISTRATION).toMatchObject({ count: 1, collectedCents: 10_000, netCents: 10_000 });
    expect(summary.byPurpose.LEAGUE_NIGHT).toMatchObject({ count: 1, collectedCents: 5_000, refundedCents: 2_500, netCents: 2_500 });
    expect(summary.byPurpose.CLUB_EVENT).toMatchObject({ count: 1, collectedCents: 4_000, refundedCents: 4_000, netCents: 0 });
  });

  it("returns zeros for an empty list", () => {
    const summary = summarizeFinance([]);
    expect(summary).toMatchObject({ count: 0, collectedCents: 0, refundedCents: 0, netCents: 0, feesCents: 0, discountsCents: 0 });
    expect(summary.byPurpose).toEqual({});
  });

  it("never refunds more than was paid", () => {
    expect(refundCentsOf({ status: "PAID", amountCents: 5_000, refundedCents: 2_000 })).toBe(0);
    expect(refundCentsOf({ status: "REFUNDED", amountCents: 5_000, refundedCents: 9_000 })).toBe(5_000);
    expect(refundCentsOf({ status: "REFUNDED", amountCents: 5_000, refundedCents: 1_250 })).toBe(1_250);
    expect(refundCentsOf({ status: "REFUNDED", amountCents: 5_000, refundedCents: 0 })).toBe(5_000);
  });

  it("groups collected and net money by month for the last six months", () => {
    const months = financeMonths(
      [
        { status: "PAID", amountCents: 10_000, refundedCents: 0, paidAt: "2026-12-02T10:00:00.000Z" },
        { status: "REFUNDED", amountCents: 4_000, refundedCents: 1_000, paidAt: "2026-12-10T10:00:00.000Z" },
        { status: "PAID", amountCents: 6_000, refundedCents: 0, paidAt: "2026-11-15T10:00:00.000Z" },
        { status: "PAID", amountCents: 9_000, refundedCents: 0, paidAt: "2025-12-01T10:00:00.000Z" },
        { status: "PENDING", amountCents: 7_000, refundedCents: 0, paidAt: "2026-12-03T10:00:00.000Z" },
      ],
      NOW,
    );
    expect(months.map((m) => m.label)).toEqual(["Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]);
    const december = months[5];
    expect(december).toMatchObject({ key: "2026-12", count: 2, collectedCents: 14_000, refundedCents: 1_000, netCents: 13_000 });
    expect(months[4]).toMatchObject({ count: 1, collectedCents: 6_000, netCents: 6_000 });
    expect(months[0]).toMatchObject({ count: 0, netCents: 0 });
  });
});

describe("spreadsheet export", () => {
  it("escapes commas, quotes and newlines", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell('Ann "Ace" Lee')).toBe('"Ann ""Ace"" Lee"');
    expect(csvCell("A, B")).toBe('"A, B"');
    expect(csvCell("line 1\nline 2")).toBe('"line 1\nline 2"');
    expect(csvCell(null)).toBe("");
  });

  it("stops spreadsheet apps from running a cell as a formula", () => {
    expect(csvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("-1")).toBe("'-1");
    expect(csvCell("@cmd")).toBe("'@cmd");
  });

  it("writes each payment and a totals row with plain dollar amounts", () => {
    const rows: FinanceCsvPayment[] = [
      {
        reference: "TRN-ABC123",
        purpose: "TOURNAMENT_REGISTRATION",
        status: "PAID",
        description: "Winter Open entry",
        method: "DEMO",
        discountCode: "EARLY",
        amountCents: 10_320,
        discountCents: 1_000,
        processingFeeCents: 320,
        refundedCents: 0,
        paidAt: new Date("2026-12-05T15:30:00.000Z"),
        createdAt: new Date("2026-12-05T15:00:00.000Z"),
        eventName: "Winter Open · Mixed 3.5",
        playerName: "Ann Lee",
        playerEmail: "ann@example.com",
      },
      {
        reference: "LGE-XYZ789",
        purpose: "LEAGUE_NIGHT",
        status: "REFUNDED",
        description: "Night sign-up",
        method: "CARD",
        amountCents: 5_000,
        discountCents: 500,
        processingFeeCents: 175,
        refundedCents: 2_500,
        paidAt: new Date("2026-12-08T09:00:00.000Z"),
        createdAt: new Date("2026-12-08T08:55:00.000Z"),
        eventName: "Tuesday League · Open (single nights)",
        playerName: "Bob, Jr.",
        playerEmail: "bob@example.com",
      },
    ];
    const csv = financeCsv(rows);
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe(
      "Reference,Paid (UTC),Status,Type,Event,Player,Email,Description,Method,Discount code,Collected (USD),Discount (USD),Card fee (USD),Refunded (USD),Net (USD)",
    );
    expect(lines[1]).toBe(
      "TRN-ABC123,2026-12-05 15:30,Paid,Tournament entries,Winter Open · Mixed 3.5,Ann Lee,ann@example.com,Winter Open entry,Demo,EARLY,103.20,10.00,3.20,0.00,103.20",
    );
    // A comma in a name is quoted. A refunded row shows no discount or card fee (they were refunded with the entry).
    expect(lines[2]).toBe(
      'LGE-XYZ789,2026-12-08 09:00,Refunded,League night sign-ups,Tuesday League · Open (single nights),"Bob, Jr.",bob@example.com,Night sign-up,Card,,50.00,0.00,0.00,25.00,25.00',
    );
    expect(lines[3]).toBe("");
    expect(lines[4]).toBe("TOTAL,,2 payments,,,,,,,,153.20,10.00,3.20,25.00,128.20");
    expect(csv.endsWith("\r\n")).toBe(true);
  });

  it("writes only the header when there are no payments", () => {
    const csv = financeCsv([]);
    expect(csv.split("\r\n").filter(Boolean)).toHaveLength(1);
    expect(csv).not.toContain("TOTAL");
  });
});

describe("marketing rows and totals", () => {
  it("works out open spots, fill share, conversion and days to start", () => {
    const row = marketingRow(event({ registered: 12, maxTeams: 16, views: 80, signups: 10, startDate: new Date("2027-01-05T00:00:00.000Z") }), NOW);
    expect(row.spotsLeft).toBe(4);
    expect(row.fillPercent).toBe(75);
    expect(row.conversionPercent).toBe(12.5);
    expect(row.daysToStart).toBe(7);
  });

  it("treats today as 0 days, past events as negative and needs 30 views before showing a conversion rate", () => {
    expect(marketingRow(event({ startDate: new Date("2026-12-29T23:00:00.000Z") }), NOW).daysToStart).toBe(0);
    expect(marketingRow(event({ startDate: new Date("2026-12-20T00:00:00.000Z") }), NOW).daysToStart).toBe(-9);
    const row = marketingRow(event({ views: 0, signups: 3 }), NOW);
    expect(row.conversionPercent).toBeNull();
    expect(row.spotsLeft).toBe(10);
    // A few views with sign-ups from before tracking started must not show as a huge rate.
    expect(marketingRow(event({ views: 2, signups: 135 }), NOW).conversionPercent).toBeNull();
    expect(marketingRow(event({ views: 29, signups: 5 }), NOW).conversionPercent).toBeNull();
    expect(marketingRow(event({ views: 30, signups: 3 }), NOW).conversionPercent).toBe(10);
  });

  it("never shows negative open spots when an event is over capacity", () => {
    const row = marketingRow(event({ registered: 20, maxTeams: 16 }), NOW);
    expect(row.spotsLeft).toBe(0);
    expect(row.fillPercent).toBe(100);
  });

  it("adds up views and sign-ups and counts published events", () => {
    const rows = [
      marketingRow(event({ id: "a", views: 100, signups: 5 }), NOW),
      marketingRow(event({ id: "b", views: 20, signups: 1, status: "COMPLETED" }), NOW),
      marketingRow(event({ id: "c", views: 80, signups: 4, kind: "LEAGUE", slug: "tue", status: "PUBLISHED" }), NOW),
    ];
    expect(marketingTotals(rows)).toEqual({ views: 200, signups: 10, conversionPercent: 5, openEvents: 2 });
    expect(marketingTotals([]).conversionPercent).toBeNull();
    expect(marketingTotals([marketingRow(event({ views: 2, signups: 135 }), NOW)]).conversionPercent).toBeNull();
  });
});

describe("what to push next", () => {
  it("suggests a push for open spots close to the start date", () => {
    const ideas = pushIdeas([marketingRow(event({ startDate: new Date("2027-01-02T00:00:00.000Z"), registered: 6, maxTeams: 16 }), NOW)], NOW);
    expect(ideas).toHaveLength(1);
    expect(ideas[0]).toMatchObject({
      priority: 1,
      tone: "amber",
      title: "Push Winter Open",
      href: "/manage/tournaments/t1/registrations",
    });
    expect(ideas[0].body).toContain("4 days");
    expect(ideas[0].body).toContain("10 spots are still open");
  });

  it("does not suggest a push for an event far in the future", () => {
    const ideas = pushIdeas([marketingRow(event({ startDate: new Date("2027-03-01T00:00:00.000Z") }), NOW)], NOW);
    expect(ideas.map((i) => i.key)).not.toContain("TOURNAMENT-t1-spots");
  });

  it("flags full events with a waitlist as act-now ideas", () => {
    const ideas = pushIdeas(
      [
        marketingRow(event({ startDate: new Date("2027-01-02T00:00:00.000Z") }), NOW),
        marketingRow(event({ id: "t2", name: "Spring Open", slug: "spring-open", registered: 16, maxTeams: 16, waitlisted: 3, startDate: new Date("2027-01-20T00:00:00.000Z") }), NOW),
      ],
      NOW,
    );
    const waitlist = ideas.find((i) => i.key === "TOURNAMENT-t2-waitlist");
    expect(waitlist).toMatchObject({ priority: 1, tone: "green" });
    expect(waitlist?.body).toContain("3 players are waiting");
    expect(waitlist?.href).toBe("/manage/tournaments/t2/divisions");
    // Act-now ideas show first, in start-date order: the event that starts soonest is first.
    expect(ideas.filter((i) => i.priority === 1).map((i) => i.key)).toEqual(["TOURNAMENT-t1-spots", "TOURNAMENT-t2-waitlist"]);
  });

  it("flags many views with few sign-ups", () => {
    const ideas = pushIdeas([marketingRow(event({ views: 200, signups: 4, startDate: new Date("2027-02-10T00:00:00.000Z") }), NOW)], NOW);
    const idea = ideas.find((i) => i.key === "TOURNAMENT-t1-conversion");
    expect(idea).toMatchObject({ priority: 2, tone: "blue", href: "/tournaments/winter-open" });
    expect(idea?.body).toContain("200 views and 4 sign-ups");
    expect(idea?.body).toContain("2%");
  });

  it("does not flag conversion for a full event or under 30 views", () => {
    const full = pushIdeas([marketingRow(event({ registered: 16, maxTeams: 16, views: 200, signups: 1 }), NOW)], NOW);
    expect(full.find((i) => i.key === "TOURNAMENT-t1-conversion")).toBeUndefined();
    const quiet = pushIdeas([marketingRow(event({ views: 20, signups: 0 }), NOW)], NOW);
    expect(quiet.find((i) => i.key === "TOURNAMENT-t1-conversion")).toBeUndefined();
  });

  it("asks the organizer to share an event page with no views when the start is close", () => {
    const soon = pushIdeas([marketingRow(event({ views: 0, startDate: new Date("2027-01-25T00:00:00.000Z") }), NOW)], NOW);
    expect(soon.find((i) => i.key === "TOURNAMENT-t1-views")).toMatchObject({ priority: 2, title: "Share Winter Open", href: "/tournaments/winter-open" });
    const far = pushIdeas([marketingRow(event({ views: 0, startDate: new Date("2027-04-01T00:00:00.000Z") }), NOW)], NOW);
    expect(far.find((i) => i.key === "TOURNAMENT-t1-views")).toBeUndefined();
  });

  it("suggests asking for feedback on a completed tournament and flags low ratings", () => {
    const asked = pushIdeas([marketingRow(event({ status: "COMPLETED", feedbackCount: 0 }), NOW)], NOW);
    expect(asked.find((i) => i.key === "TOURNAMENT-t1-feedback-ask")).toMatchObject({ priority: 3, title: "Ask Winter Open players for feedback" });

    const low = pushIdeas([marketingRow(event({ status: "COMPLETED", feedbackCount: 4, feedbackAverage: 3.1 }), NOW)], NOW);
    const idea = low.find((i) => i.key === "TOURNAMENT-t1-feedback-low");
    expect(idea).toMatchObject({ priority: 2, href: "/manage/dashboards/feedback" });
    expect(idea?.title).toBe("Winter Open: players rated it 3.1 / 5");

    const few = pushIdeas([marketingRow(event({ status: "COMPLETED", feedbackCount: 2, feedbackAverage: 3 }), NOW)], NOW);
    expect(few.find((i) => i.key === "TOURNAMENT-t1-feedback-low")).toBeUndefined();
  });

  it("ignores drafts, cancelled events and events whose registration date has passed", () => {
    const ideas = pushIdeas(
      [
        marketingRow(event({ id: "d", status: "DRAFT" }), NOW),
        marketingRow(event({ id: "c", status: "CANCELLED" }), NOW),
        marketingRow(event({ id: "closed", regClosesAt: new Date("2026-12-01T00:00:00.000Z"), startDate: new Date("2027-01-02T00:00:00.000Z") }), NOW),
      ],
      NOW,
    );
    expect(ideas).toEqual([]);
  });

  it("sorts act-now ideas by the nearest start date", () => {
    const ideas = pushIdeas(
      [
        marketingRow(event({ id: "late", name: "Late Open", slug: "late", startDate: new Date("2027-01-10T00:00:00.000Z") }), NOW),
        marketingRow(event({ id: "soon", name: "Soon Open", slug: "soon", startDate: new Date("2027-01-01T00:00:00.000Z") }), NOW),
        marketingRow(event({ id: "done", name: "Done Open", slug: "done", status: "COMPLETED", feedbackCount: 0 }), NOW),
      ],
      NOW,
    );
    expect(ideas.map((i) => i.title)).toEqual(["Push Soon Open", "Push Late Open", "Ask Done Open players for feedback"]);
  });
});

describe("player feedback", () => {
  it("summarizes ratings with an average, a split and a positive share", () => {
    expect(feedbackSummary([5, 4, 4, 2])).toEqual({ count: 4, average: 3.8, distribution: [0, 1, 0, 2, 1], positivePercent: 75 });
    expect(feedbackSummary([5, 5, 5])).toEqual({ count: 3, average: 5, distribution: [0, 0, 0, 0, 3], positivePercent: 100 });
    expect(feedbackSummary([])).toEqual({ count: 0, average: null, distribution: [0, 0, 0, 0, 0], positivePercent: null });
  });

  it("ignores ratings outside 1 to 5", () => {
    expect(feedbackSummary([0, 6, 4.5, 4])).toMatchObject({ count: 1, average: 4 });
  });

  it("blocks feedback before the event ends, from non-players and with a bad rating", () => {
    const base = { rating: 4, comment: "Great day", registered: true, completed: true };
    expect(feedbackProblem(base)).toBeNull();
    expect(feedbackProblem({ ...base, comment: "" })).toBeNull();
    expect(feedbackProblem({ ...base, completed: false })).toBe("Feedback opens after the organizer completes the event.");
    expect(feedbackProblem({ ...base, registered: false })).toBe("Only players who entered this tournament can leave feedback.");
    expect(feedbackProblem({ ...base, rating: 0 })).toBe("Choose a rating from 1 to 5 stars.");
    expect(feedbackProblem({ ...base, rating: Number.NaN })).toBe("Choose a rating from 1 to 5 stars.");
    expect(feedbackProblem({ ...base, rating: 2.5 })).toBe("Choose a rating from 1 to 5 stars.");
    expect(feedbackProblem({ ...base, comment: "x".repeat(FEEDBACK_COMMENT_MAX) })).toBeNull();
    expect(feedbackProblem({ ...base, comment: "x".repeat(FEEDBACK_COMMENT_MAX + 1) })).toBe("Keep your comment to 1,000 characters or fewer.");
  });
});

describe("page view visitor keys", () => {
  it("gives the same key for the same visitor on the same day and a new key on the next day", () => {
    const day = trackingDay(NOW);
    expect(day).toBe("2026-12-29");
    const a = visitorKey("203.0.113.9", "TestBrowser/1.0", day, "salt");
    const b = visitorKey("203.0.113.9", "TestBrowser/1.0", day, "salt");
    const other = visitorKey("203.0.113.9", "TestBrowser/1.0", "2026-12-30", "salt");
    const otherVisitor = visitorKey("203.0.113.10", "TestBrowser/1.0", day, "salt");
    expect(a).toBe(b);
    expect(a).not.toBe(other);
    expect(a).not.toBe(otherVisitor);
    expect(a).toHaveLength(32);
    expect(a).not.toContain("203.0.113.9");
    expect(utcDay("2026-12-29T23:59:59.000Z")).toBe("2026-12-29");
  });
});
