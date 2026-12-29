import { prisma } from "./db";
import { fullName } from "./format";
import {
  FINANCE_PURPOSES,
  feedbackSummary,
  marketingRow,
  marketingTotals,
  periodStart,
  summarizeFinance,
  utcDay,
  type DashboardPeriod,
  type FinancePaymentLike,
  type FinanceSummary,
  type MarketingRow,
} from "./dashboards";

/* --------------------------------- Finance --------------------------------- */

export type FinanceRow = FinancePaymentLike & {
  id: string;
  reference: string;
  paidAt: Date | null;
  createdAt: Date;
  description: string;
  method: string | null;
  discountCode: string | null;
  eventName: string;
  playerId: string;
  playerName: string;
  playerEmail: string;
};

export type FinanceData = {
  from: Date | null;
  rows: FinanceRow[];
  summary: FinanceSummary;
};

/** Paid and refunded club entry payments in the period, newest first. */
export async function loadFinance(clubId: string, period: DashboardPeriod, now = new Date()): Promise<FinanceData> {
  const from = periodStart(period, now);
  const payments = await prisma.payment.findMany({
    where: {
      status: { in: ["PAID", "REFUNDED"] },
      purpose: { in: FINANCE_PURPOSES },
      AND: [
        {
          OR: [
            { tournamentRegistration: { tournament: { clubId } } },
            { leagueRegistration: { league: { clubId } } },
            { leagueNightSignup: { league: { clubId } } },
            { clubEventRegistration: { event: { clubId } } },
          ],
        },
        ...(from ? [{ OR: [{ paidAt: { gte: from } }, { paidAt: null, createdAt: { gte: from } }] }] : []),
      ],
    },
    orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      reference: true,
      purpose: true,
      status: true,
      description: true,
      method: true,
      discountCode: true,
      amountCents: true,
      discountCents: true,
      processingFeeCents: true,
      refundedCents: true,
      paidAt: true,
      createdAt: true,
      user: { select: { id: true, firstName: true, lastName: true, email: true } },
      tournamentRegistration: { select: { tournament: { select: { name: true } }, division: { select: { name: true } } } },
      leagueRegistration: { select: { league: { select: { name: true } }, division: { select: { name: true } } } },
      leagueNightSignup: { select: { league: { select: { name: true } }, division: { select: { name: true } } } },
      clubEventRegistration: { select: { event: { select: { title: true } } } },
    },
  });

  const rows: FinanceRow[] = payments.map((p) => {
    const eventName = p.tournamentRegistration
      ? `${p.tournamentRegistration.tournament.name} · ${p.tournamentRegistration.division.name}`
      : p.leagueRegistration
        ? `${p.leagueRegistration.league.name} · ${p.leagueRegistration.division.name}`
        : p.leagueNightSignup
          ? `${p.leagueNightSignup.league.name} · ${p.leagueNightSignup.division.name} (single nights)`
          : p.clubEventRegistration
            ? p.clubEventRegistration.event.title
            : p.description;
    return {
      id: p.id,
      reference: p.reference,
      purpose: p.purpose,
      status: p.status,
      description: p.description,
      method: p.method,
      discountCode: p.discountCode,
      amountCents: p.amountCents,
      discountCents: p.discountCents,
      processingFeeCents: p.processingFeeCents,
      refundedCents: p.refundedCents,
      paidAt: p.paidAt,
      createdAt: p.createdAt,
      eventName,
      playerId: p.user.id,
      playerName: fullName(p.user),
      playerEmail: p.user.email,
    };
  });

  return { from, rows, summary: summarizeFinance(rows) };
}

/* --------------------------------- Marketing --------------------------------- */

export type MarketingData = {
  rows: MarketingRow[];
  totals: ReturnType<typeof marketingTotals>;
  /** Start of the 30-day window for views and sign-ups. */
  since: Date;
};

const PLACE_STATUSES = ["CONFIRMED", "PENDING_PAYMENT"];

/** Public page views, new sign-ups, fill rates and feedback averages for every event of the club. */
export async function loadMarketing(clubId: string, now = new Date()): Promise<MarketingData> {
  const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const sinceDay = utcDay(since);

  const [tournaments, leagues, viewGroups, feedbackGroups, tournamentPlaces, tournamentWaiting, tournamentSignups, leaguePlaces, leagueWaiting, leagueSignups] =
    await Promise.all([
      prisma.tournament.findMany({
        where: { clubId, status: { not: "DRAFT" } },
        select: { id: true, name: true, slug: true, status: true, startDate: true, regClosesAt: true, divisions: { select: { maxTeams: true } } },
      }),
      prisma.league.findMany({
        where: { clubId, status: { not: "DRAFT" } },
        select: { id: true, name: true, slug: true, status: true, startDate: true, regClosesAt: true, divisions: { select: { maxTeams: true } } },
      }),
      prisma.eventView.groupBy({
        by: ["targetType", "targetId"],
        where: { clubId, day: { gte: sinceDay } },
        _count: { _all: true },
      }),
      prisma.eventFeedback.groupBy({
        by: ["tournamentId"],
        where: { tournament: { clubId } },
        _avg: { rating: true },
        _count: { _all: true },
      }),
      prisma.tournamentRegistration.groupBy({
        by: ["tournamentId"],
        where: { tournament: { clubId }, status: { in: PLACE_STATUSES } },
        _count: { _all: true },
      }),
      prisma.tournamentRegistration.groupBy({
        by: ["tournamentId"],
        where: { tournament: { clubId }, status: "WAITLISTED" },
        _count: { _all: true },
      }),
      prisma.tournamentRegistration.groupBy({
        by: ["tournamentId"],
        where: { tournament: { clubId }, status: { not: "CANCELLED" }, createdAt: { gte: since } },
        _count: { _all: true },
      }),
      prisma.leagueRegistration.groupBy({
        by: ["leagueId"],
        where: { league: { clubId }, status: { in: PLACE_STATUSES } },
        _count: { _all: true },
      }),
      prisma.leagueRegistration.groupBy({
        by: ["leagueId"],
        where: { league: { clubId }, status: "WAITLISTED" },
        _count: { _all: true },
      }),
      prisma.leagueRegistration.groupBy({
        by: ["leagueId"],
        where: { league: { clubId }, status: { not: "CANCELLED" }, createdAt: { gte: since } },
        _count: { _all: true },
      }),
    ]);

  const views = new Map<string, number>();
  for (const group of viewGroups) views.set(`${group.targetType}-${group.targetId}`, group._count._all);
  const feedback = new Map<string, { count: number; average: number | null }>();
  for (const group of feedbackGroups) {
    feedback.set(group.tournamentId, { count: group._count._all, average: group._avg.rating });
  }
  const toMap = (groups: Array<{ _count: { _all: number } } & Record<string, unknown>>, key: string) => {
    const map = new Map<string, number>();
    for (const group of groups) map.set(String(group[key]), group._count._all);
    return map;
  };
  const tPlaces = toMap(tournamentPlaces, "tournamentId");
  const tWaiting = toMap(tournamentWaiting, "tournamentId");
  const tSignups = toMap(tournamentSignups, "tournamentId");
  const lPlaces = toMap(leaguePlaces, "leagueId");
  const lWaiting = toMap(leagueWaiting, "leagueId");
  const lSignups = toMap(leagueSignups, "leagueId");

  const rows: MarketingRow[] = [
    ...tournaments.map((t) =>
      marketingRow(
        {
          kind: "TOURNAMENT",
          id: t.id,
          name: t.name,
          slug: t.slug,
          status: t.status,
          startDate: t.startDate,
          regClosesAt: t.regClosesAt,
          maxTeams: t.divisions.reduce((sum, d) => sum + d.maxTeams, 0),
          registered: tPlaces.get(t.id) ?? 0,
          waitlisted: tWaiting.get(t.id) ?? 0,
          views: views.get(`TOURNAMENT-${t.id}`) ?? 0,
          signups: tSignups.get(t.id) ?? 0,
          feedbackCount: feedback.get(t.id)?.count ?? 0,
          feedbackAverage: feedback.get(t.id)?.average ?? null,
        },
        now,
      ),
    ),
    ...leagues.map((l) =>
      marketingRow(
        {
          kind: "LEAGUE",
          id: l.id,
          name: l.name,
          slug: l.slug,
          status: l.status,
          startDate: l.startDate,
          regClosesAt: l.regClosesAt,
          maxTeams: l.divisions.reduce((sum, d) => sum + d.maxTeams, 0),
          registered: lPlaces.get(l.id) ?? 0,
          waitlisted: lWaiting.get(l.id) ?? 0,
          views: views.get(`LEAGUE-${l.id}`) ?? 0,
          signups: lSignups.get(l.id) ?? 0,
        },
        now,
      ),
    ),
  ];

  // Active events first (soonest start first), then finished events (newest first).
  const rank = (status: string) => (status === "PUBLISHED" ? 0 : status === "IN_PROGRESS" ? 1 : status === "REGISTRATION_CLOSED" ? 2 : status === "COMPLETED" ? 3 : 4);
  rows.sort((a, b) => {
    const byRank = rank(a.status) - rank(b.status);
    if (byRank !== 0) return byRank;
    const aDone = a.status === "COMPLETED";
    const bDone = b.status === "COMPLETED";
    if (aDone && bDone) return b.startDate.getTime() - a.startDate.getTime();
    return a.startDate.getTime() - b.startDate.getTime();
  });

  return { rows, totals: marketingTotals(rows), since };
}

/* ---------------------------------- Feedback ---------------------------------- */

export async function loadFeedback(clubId: string) {
  const [responses, awaiting] = await Promise.all([
    prisma.eventFeedback.findMany({
      where: { tournament: { clubId } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        rating: true,
        comment: true,
        createdAt: true,
        updatedAt: true,
        tournament: { select: { id: true, name: true, slug: true, startDate: true } },
        user: { select: { id: true, firstName: true, lastName: true, username: true, profile: { select: { avatarUrl: true } } } },
      },
    }),
    prisma.tournament.findMany({
      where: { clubId, status: "COMPLETED", feedback: { none: {} } },
      orderBy: { startDate: "desc" },
      take: 6,
      select: { id: true, name: true, slug: true, startDate: true },
    }),
  ]);
  return { responses, awaiting, summary: feedbackSummary(responses.map((r) => r.rating)) };
}
