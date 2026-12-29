// Pure rules for the organizer dashboards: money totals, spreadsheet export, marketing rows,
// "what to push next" ideas and player feedback. No database imports here.

import { label as pretty } from "./format";

/* ------------------------------- Date periods ------------------------------- */

export type DashboardPeriod = "30d" | "90d" | "year" | "all";

export const DASHBOARD_PERIODS: Array<{ key: DashboardPeriod; label: string }> = [
  { key: "30d", label: "Last 30 days" },
  { key: "90d", label: "Last 90 days" },
  { key: "year", label: "This year" },
  { key: "all", label: "All time" },
];

export function parsePeriod(value: string | null | undefined): DashboardPeriod {
  return value === "90d" || value === "year" || value === "all" ? value : "30d";
}

/** Start of the period, or null for all time. "This year" starts on 1 January (UTC). */
export function periodStart(period: DashboardPeriod, now = new Date()): Date | null {
  if (period === "all") return null;
  if (period === "year") return new Date(Date.UTC(now.getUTCFullYear(), 0, 1, 0, 0, 0, 0));
  const days = period === "30d" ? 30 : 90;
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

export function periodLabel(period: DashboardPeriod): string {
  return DASHBOARD_PERIODS.find((p) => p.key === period)?.label ?? "Last 30 days";
}

/** UTC calendar day as YYYY-MM-DD. */
export function utcDay(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toISOString().slice(0, 10);
}

/** Whole calendar days from `now` to `date` (UTC). Today is 0, tomorrow is 1. */
export function daysBetween(from: Date, to: Date): number {
  const a = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  const b = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  return Math.round((b - a) / 86_400_000);
}

/* --------------------------------- Finance --------------------------------- */

export type FinancePurpose = "TOURNAMENT_REGISTRATION" | "LEAGUE_REGISTRATION" | "LEAGUE_NIGHT" | "CLUB_EVENT";

export const FINANCE_PURPOSES: FinancePurpose[] = [
  "TOURNAMENT_REGISTRATION",
  "LEAGUE_REGISTRATION",
  "LEAGUE_NIGHT",
  "CLUB_EVENT",
];

export const FINANCE_PURPOSE_LABELS: Record<FinancePurpose, string> = {
  TOURNAMENT_REGISTRATION: "Tournament entries",
  LEAGUE_REGISTRATION: "League entries",
  LEAGUE_NIGHT: "League night sign-ups",
  CLUB_EVENT: "Club events",
};

export type FinancePaymentLike = {
  purpose: string;
  status: string;
  amountCents: number;
  discountCents: number;
  processingFeeCents: number;
  refundedCents: number;
};

export type FinanceBucket = {
  count: number;
  collectedCents: number;
  refundedCents: number;
  netCents: number;
  feesCents: number;
  discountsCents: number;
};

export type FinanceSummary = FinanceBucket & { byPurpose: Record<string, FinanceBucket> };

/** Amount refunded on a payment. Older REFUNDED rows have refundedCents 0 and count as full refunds. */
export function refundCentsOf(p: Pick<FinancePaymentLike, "status" | "amountCents" | "refundedCents">): number {
  if (p.status !== "REFUNDED") return 0;
  const refunded = p.refundedCents > 0 ? p.refundedCents : p.amountCents;
  return Math.max(0, Math.min(p.amountCents, refunded));
}

function emptyBucket(): FinanceBucket {
  return { count: 0, collectedCents: 0, refundedCents: 0, netCents: 0, feesCents: 0, discountsCents: 0 };
}

function addToBucket(bucket: FinanceBucket, p: FinancePaymentLike) {
  bucket.count += 1;
  bucket.collectedCents += p.amountCents;
  bucket.refundedCents += refundCentsOf(p);
  // Card fees and discounts count on entries that were kept (not refunded).
  if (p.status === "PAID") {
    bucket.feesCents += p.processingFeeCents;
    bucket.discountsCents += p.discountCents;
  }
}

/**
 * Money totals for a list of club payments (PAID and REFUNDED rows; other statuses are ignored).
 * Collected is every entry sold, including entries refunded later. Net is collected minus refunds.
 */
export function summarizeFinance(payments: FinancePaymentLike[]): FinanceSummary {
  const summary: FinanceSummary = { ...emptyBucket(), byPurpose: {} };
  for (const p of payments) {
    if (p.status !== "PAID" && p.status !== "REFUNDED") continue;
    addToBucket(summary, p);
    const bucket = summary.byPurpose[p.purpose] || emptyBucket();
    addToBucket(bucket, p);
    summary.byPurpose[p.purpose] = bucket;
  }
  summary.netCents = summary.collectedCents - summary.refundedCents;
  for (const bucket of Object.values(summary.byPurpose)) {
    bucket.netCents = bucket.collectedCents - bucket.refundedCents;
  }
  return summary;
}

export type FinanceMonth = {
  key: string;
  label: string;
  collectedCents: number;
  refundedCents: number;
  netCents: number;
  count: number;
};

export type DatedPaymentLike = Pick<FinancePaymentLike, "status" | "amountCents" | "refundedCents"> & {
  paidAt?: Date | string | null;
  createdAt?: Date | string | null;
};

/** Collected, refunded and net money per month for the last `months` months (UTC). */
export function financeMonths(payments: DatedPaymentLike[], now = new Date(), months = 6): FinanceMonth[] {
  const result: FinanceMonth[] = [];
  const index = new Map<string, number>();
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = utcDay(d).slice(0, 7);
    index.set(key, result.length);
    result.push({
      key,
      label: d.toLocaleString("en-US", { month: "short", timeZone: "UTC" }),
      collectedCents: 0,
      refundedCents: 0,
      netCents: 0,
      count: 0,
    });
  }
  for (const p of payments) {
    if (p.status !== "PAID" && p.status !== "REFUNDED") continue;
    const when = p.paidAt || p.createdAt;
    if (!when) continue;
    const d = typeof when === "string" ? new Date(when) : when;
    if (Number.isNaN(d.getTime())) continue;
    const idx = index.get(utcDay(d).slice(0, 7));
    if (idx === undefined) continue;
    const row = result[idx];
    row.count += 1;
    row.collectedCents += p.amountCents;
    row.refundedCents += refundCentsOf(p);
  }
  for (const row of result) row.netCents = row.collectedCents - row.refundedCents;
  return result;
}

/* ------------------------------ Spreadsheet export ------------------------------ */

export type FinanceCsvPayment = FinancePaymentLike & {
  reference: string;
  paidAt: Date | string | null;
  createdAt: Date | string;
  description: string;
  method?: string | null;
  discountCode?: string | null;
  eventName?: string | null;
  playerName?: string | null;
  playerEmail?: string | null;
};

/** Escape one spreadsheet cell and stop spreadsheet apps from running a cell as a formula. */
export function csvCell(value: string | number | null | undefined): string {
  let text = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

function dollars(cents: number): string {
  return (cents / 100).toFixed(2);
}

function isoDate(value: Date | string | null | undefined): string {
  if (!value) return "";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().replace("T", " ").slice(0, 16);
}

export const FINANCE_CSV_HEADER = [
  "Reference",
  "Paid (UTC)",
  "Status",
  "Type",
  "Event",
  "Player",
  "Email",
  "Description",
  "Method",
  "Discount code",
  "Collected (USD)",
  "Discount (USD)",
  "Card fee (USD)",
  "Refunded (USD)",
  "Net (USD)",
];

/**
 * Spreadsheet-ready CSV of club payments with a totals row at the end.
 * Money cells are plain numbers in dollars so they can be summed in the spreadsheet.
 */
export function financeCsv(payments: FinanceCsvPayment[], summary?: FinanceSummary): string {
  const lines: string[] = [FINANCE_CSV_HEADER.map(csvCell).join(",")];
  const totals = summary ?? summarizeFinance(payments);
  for (const p of payments) {
    const refunded = refundCentsOf(p);
    lines.push(
      [
        p.reference,
        isoDate(p.paidAt || p.createdAt),
        pretty(p.status),
        FINANCE_PURPOSE_LABELS[p.purpose as FinancePurpose] ?? pretty(p.purpose),
        p.eventName || "",
        p.playerName || "",
        p.playerEmail || "",
        p.description,
        p.method ? pretty(p.method) : "",
        p.discountCode || "",
        dollars(p.amountCents),
        dollars(p.status === "PAID" ? p.discountCents : 0),
        dollars(p.status === "PAID" ? p.processingFeeCents : 0),
        dollars(refunded),
        dollars(p.amountCents - refunded),
      ]
        .map(csvCell)
        .join(","),
    );
  }
  if (payments.length > 0) {
    lines.push("");
    lines.push(
      [
        "TOTAL",
        "",
        `${totals.count} payments`,
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        dollars(totals.collectedCents),
        dollars(totals.discountsCents),
        dollars(totals.feesCents),
        dollars(totals.refundedCents),
        dollars(totals.netCents),
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return lines.join("\r\n") + "\r\n";
}

/* --------------------------------- Marketing --------------------------------- */

export type MarketingEventInput = {
  kind: "TOURNAMENT" | "LEAGUE";
  id: string;
  name: string;
  slug: string;
  status: string;
  startDate: Date;
  regClosesAt?: Date | null;
  maxTeams: number;
  /** Teams or players in a place (confirmed or waiting to pay). */
  registered: number;
  waitlisted: number;
  /** Public page views in the last 30 days. */
  views: number;
  /** Entries created in the last 30 days (cancelled entries are not counted). */
  signups: number;
  feedbackCount?: number;
  feedbackAverage?: number | null;
};

export type MarketingRow = MarketingEventInput & {
  spotsLeft: number;
  fillPercent: number;
  /**
   * Sign-ups as a percentage of views, one decimal. Null until the event page has at least
   * MIN_VIEWS_FOR_CONVERSION views, because a handful of views gives a misleading rate.
   */
  conversionPercent: number | null;
  /** Whole days until the start date (UTC). Today is 0, past events are negative. */
  daysToStart: number;
};

/** Fewer views than this give a conversion rate too noisy to show. */
export const MIN_VIEWS_FOR_CONVERSION = 30;

export function conversionPercentOf(views: number, signups: number): number | null {
  return views >= MIN_VIEWS_FOR_CONVERSION ? Math.round((signups / views) * 1000) / 10 : null;
}

export function marketingRow(input: MarketingEventInput, now = new Date()): MarketingRow {
  const maxTeams = Math.max(0, input.maxTeams);
  const registered = Math.max(0, input.registered);
  const spotsLeft = Math.max(0, maxTeams - registered);
  const fillPercent = maxTeams > 0 ? Math.min(100, Math.round((registered / maxTeams) * 100)) : 0;
  const conversionPercent = conversionPercentOf(input.views, input.signups);
  return {
    ...input,
    registered,
    spotsLeft,
    fillPercent,
    conversionPercent,
    daysToStart: daysBetween(now, input.startDate),
  };
}

export type MarketingTotals = {
  views: number;
  signups: number;
  conversionPercent: number | null;
  openEvents: number;
};

export function marketingTotals(rows: MarketingRow[]): MarketingTotals {
  let views = 0;
  let signups = 0;
  let openEvents = 0;
  for (const row of rows) {
    views += row.views;
    signups += row.signups;
    if (row.status === "PUBLISHED") openEvents += 1;
  }
  return {
    views,
    signups,
    conversionPercent: conversionPercentOf(views, signups),
    openEvents,
  };
}

export type PushIdea = {
  key: string;
  /** 1 = act now, 2 = worth doing, 3 = follow-up. */
  priority: number;
  tone: "amber" | "green" | "blue" | "neutral";
  title: string;
  body: string;
  href: string;
  cta: string;
};

function whenText(days: number): string {
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}

function publicHref(kind: "TOURNAMENT" | "LEAGUE", slug: string): string {
  return kind === "TOURNAMENT" ? `/tournaments/${slug}` : `/leagues/${slug}`;
}

function manageHref(kind: "TOURNAMENT" | "LEAGUE", id: string): string {
  return kind === "TOURNAMENT" ? `/manage/tournaments/${id}` : `/manage/leagues/${id}`;
}

/**
 * Rule-based "what to push next" list for the organizer: open spots close to the start date,
 * waitlists, views without sign-ups, pages nobody has seen and missing or low feedback.
 */
export function pushIdeas(rows: MarketingRow[], now = new Date()): PushIdea[] {
  const ranked: Array<{ idea: PushIdea; days: number }> = [];
  const add = (idea: PushIdea, days: number) => ranked.push({ idea, days });
  for (const row of rows) {
    if (row.status === "DRAFT" || row.status === "CANCELLED") continue;
    const key = `${row.kind}-${row.id}`;
    const closesAt = row.regClosesAt ? new Date(row.regClosesAt).getTime() : null;
    const open = row.status === "PUBLISHED" && (closesAt == null || closesAt >= now.getTime());
    const publicUrl = publicHref(row.kind, row.slug);
    const manageUrl = manageHref(row.kind, row.id);

    if (open && row.waitlisted > 0) {
      add({
        key: `${key}-waitlist`,
        priority: 1,
        tone: "green",
        title: `${row.name} has a waitlist`,
        body: `Every spot is taken and ${row.waitlisted} ${row.waitlisted === 1 ? "player is" : "players are"} waiting. Open a bigger draw or add a second session.`,
        href: `${manageUrl}/divisions`,
        cta: "Divisions",
      }, row.daysToStart);
    }

    if (open && row.spotsLeft > 0 && row.daysToStart >= 0 && row.daysToStart <= 14) {
      add({
        key: `${key}-spots`,
        priority: 1,
        tone: "amber",
        title: `Push ${row.name}`,
        body: `${row.registered} of ${row.maxTeams} spots are filled and ${row.spotsLeft} ${row.spotsLeft === 1 ? "spot is" : "spots are"} still open. The event starts ${whenText(row.daysToStart)}.`,
        href: `${manageUrl}/registrations`,
        cta: "Registrations",
      }, row.daysToStart);
    }

    if (open && row.spotsLeft > 0 && row.conversionPercent != null && row.conversionPercent < 5) {
      add({
        key: `${key}-conversion`,
        priority: 2,
        tone: "blue",
        title: `${row.name}: views without sign-ups`,
        body: `${row.views} views and ${row.signups} sign-ups in the last 30 days (${row.conversionPercent}%). Check the price, closing date and divisions.`,
        href: publicUrl,
        cta: "Public page",
      }, row.daysToStart);
    }

    if (open && row.views === 0 && row.daysToStart >= 0 && row.daysToStart <= 45) {
      add({
        key: `${key}-views`,
        priority: 2,
        tone: "neutral",
        title: `Share ${row.name}`,
        body: "No views on the public page in the last 30 days. Share the event link with your members.",
        href: publicUrl,
        cta: "Public page",
      }, row.daysToStart);
    }

    if (row.kind === "TOURNAMENT" && row.status === "COMPLETED") {
      const count = row.feedbackCount ?? 0;
      const average = row.feedbackAverage ?? null;
      if (count === 0) {
        add({
          key: `${key}-feedback-ask`,
          priority: 3,
          tone: "neutral",
          title: `Ask ${row.name} players for feedback`,
          body: "No feedback yet. Players can rate the event from My tournaments.",
          href: publicUrl,
          cta: "Public page",
        }, row.daysToStart);
      } else if (count >= 3 && average != null && average < 3.5) {
        add({
          key: `${key}-feedback-low`,
          priority: 2,
          tone: "amber",
          title: `${row.name}: players rated it ${average.toFixed(1)} / 5`,
          body: `${count} responses. Read the comments on the Player feedback tab before your next event.`,
          href: "/manage/dashboards/feedback",
          cta: "Player feedback",
        }, row.daysToStart);
      }
    }
  }
  const sortDays = (days: number) => (days >= 0 ? days : Number.MAX_SAFE_INTEGER - Math.abs(days));
  return ranked
    .sort((a, b) => a.idea.priority - b.idea.priority || sortDays(a.days) - sortDays(b.days) || a.idea.title.localeCompare(b.idea.title))
    .map((entry) => entry.idea);
}

/* ---------------------------------- Feedback ---------------------------------- */

export const FEEDBACK_COMMENT_MAX = 1000;

export type FeedbackSummary = {
  count: number;
  average: number | null;
  /** Counts for 1, 2, 3, 4 and 5 stars, in that order. */
  distribution: [number, number, number, number, number];
  /** Share of ratings that are 4 or 5 stars. */
  positivePercent: number | null;
};

export function feedbackSummary(ratings: number[]): FeedbackSummary {
  const distribution: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  let sum = 0;
  let count = 0;
  for (const rating of ratings) {
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) continue;
    distribution[rating - 1] += 1;
    sum += rating;
    count += 1;
  }
  return {
    count,
    average: count > 0 ? Math.round((sum / count) * 10) / 10 : null,
    distribution,
    positivePercent: count > 0 ? Math.round(((distribution[3] + distribution[4]) / count) * 100) : null,
  };
}

/** Returns a player-facing message when the feedback cannot be saved, or null when it can. */
export function feedbackProblem(input: { rating: number; comment: string; registered: boolean; completed: boolean }): string | null {
  if (!input.completed) return "Feedback opens after the organizer completes the event.";
  if (!input.registered) return "Only players who entered this tournament can leave feedback.";
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) return "Choose a rating from 1 to 5 stars.";
  if (input.comment.trim().length > FEEDBACK_COMMENT_MAX) {
    return `Keep your comment to ${FEEDBACK_COMMENT_MAX.toLocaleString("en-US")} characters or fewer.`;
  }
  return null;
}
