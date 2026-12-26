import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { Search, Trophy } from "lucide-react";
import { prisma } from "@/lib/db";
import { EmptyState, Pager, Tabs, firstParam } from "@/components/ui";
import { TournamentCard, type PublicTournamentCard } from "@/components/site/EventCards";
import DateField from "@/components/client/DateField";
import LocationField from "@/components/client/LocationField";
import { SearchCellClicks } from "@/components/client/SearchCellClicks";
import { findTournamentsByLocation, locationTerms, nearbyPlaces, parseNear } from "@/lib/location-search";

export const metadata = {
  title: "Pickleball tournaments",
  description: "Find upcoming and past pickleball tournaments by keyword, location and date.",
};

const PAGE_SIZE = 9;

const include = {
  club: { select: { name: true, slug: true } },
  divisions: { select: { entryFeeCents: true } },
  _count: { select: { registrations: true } },
} as const;

type SP = Promise<{ [key: string]: string | string[] | undefined }>;

function parseDate(value: string | undefined, endOfDay = false) {
  if (!value) return null;
  const d = new Date(`${value}T${endOfDay ? "23:59:59" : "00:00:00"}.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export default async function TournamentsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const q = (firstParam(sp.q) || "").trim();
  const location = (firstParam(sp.location) || "").trim();
  const nearRaw = (firstParam(sp.near) || "").trim();
  const near = parseNear(nearRaw);
  const fromRaw = firstParam(sp.from) || "";
  const toRaw = firstParam(sp.to) || "";
  const view = firstParam(sp.view) === "past" ? "past" : firstParam(sp.view) === "all" ? "all" : "upcoming";
  const page = Math.max(1, Number(firstParam(sp.page) || "1") || 1);
  const from = parseDate(fromRaw);
  const to = parseDate(toRaw, true);

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  const where: Prisma.TournamentWhereInput = {};
  if (view === "past") where.status = "COMPLETED";
  else if (view === "upcoming") {
    where.status = { in: ["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS"] };
    where.endDate = { gte: today };
  } else {
    where.status = { in: ["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS", "COMPLETED"] };
  }
  if (q) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { summary: { contains: q, mode: "insensitive" } },
      { city: { contains: q, mode: "insensitive" } },
      { state: { contains: q, mode: "insensitive" } },
      { club: { name: { contains: q, mode: "insensitive" } } },
    ];
  }
  if (from || to) {
    const dateFilter: Prisma.DateTimeFilter = {};
    if (from) dateFilter.gte = from;
    if (to) dateFilter.lte = to;
    const and = Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : [];
    and.push({ endDate: dateFilter });
    if (from) and.push({ startDate: { lte: to || new Date("2099-12-31T00:00:00.000Z") } });
    where.AND = and;
  }

  const terms = near ? [] : locationTerms(location);
  const baseAnd = Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : [];
  const run = async (locationClause: Prisma.TournamentWhereInput | null) => {
    const scoped: Prisma.TournamentWhereInput = locationClause ? { ...where, AND: [...baseAnd, locationClause] } : where;
    const [total, tournaments] = await Promise.all([
      prisma.tournament.count({ where: scoped }),
      prisma.tournament.findMany({
        where: scoped,
        include,
        orderBy: { startDate: view === "past" ? "desc" : "asc" },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
    ]);
    return { total, tournaments };
  };
  type CardRow = PublicTournamentCard & { distanceMiles?: number };
  let total = 0;
  let tournaments: CardRow[] = [];
  if (near) {
    // "Near me": keep events within 50 miles of the given point, nearest first.
    const candidates = await prisma.tournament.findMany({
      where,
      include: {
        club: { select: { name: true, slug: true, latitude: true, longitude: true } },
        divisions: { select: { entryFeeCents: true } },
        _count: { select: { registrations: true } },
      },
      orderBy: { startDate: view === "past" ? "desc" : "asc" },
    });
    const nearby = nearbyPlaces(candidates, near, (tournament) => tournament.club);
    total = nearby.length;
    tournaments = nearby.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  } else {
    const result = await findTournamentsByLocation(terms, run);
    total = result.total;
    tournaments = result.tournaments;
  }
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const buildHref = (overrides: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    const merged: Record<string, string | undefined> = {
      q: q || undefined,
      location: near ? undefined : location || undefined,
      near: nearRaw || undefined,
      from: fromRaw || undefined,
      to: toRaw || undefined,
      view: view !== "upcoming" ? view : undefined,
      ...overrides,
    };
    for (const [key, value] of Object.entries(merged)) if (value) params.set(key, value);
    const query = params.toString();
    return `/tournaments${query ? `?${query}` : ""}`;
  };

  return (
    <>
      <section className="page-hero">
        <div className="wrap">
          <span className="eyebrow">Tournament directory</span>
          <h1>Find your next start line.</h1>
          <p>From round robins to double-elimination weekends, browse every public tournament and register straight from the event page.</p>
        </div>
      </section>

      <div className="wrap overlap-top">
        <div className="filter-panel">
          <SearchCellClicks />
          <form method="get" action="/tournaments" className="search-bar" role="search">
            {view !== "upcoming" ? <input type="hidden" name="view" value={view} /> : null}
            <div className="search-cell">
              <label htmlFor="t-q">Keyword</label>
              <input id="t-q" name="q" type="search" defaultValue={q} placeholder="Event, club or city" />
            </div>
            <div className="search-cell">
              <label htmlFor="t-location">Location</label>
              <LocationField id="t-location" name="location" defaultValue={near ? location || "Near me" : location} defaultNear={nearRaw} placeholder="City or state" />
            </div>
            <div className="search-cell">
              <label htmlFor="t-from">From</label>
              <DateField id="t-from" name="from" defaultValue={fromRaw} />
            </div>
            <div className="search-cell">
              <label htmlFor="t-to">To</label>
              <DateField id="t-to" name="to" defaultValue={toRaw} />
            </div>
            <div className="search-submit">
              <button type="submit" className="btn btn-primary" aria-label="Search" title="Search">
                <Search size={18} aria-hidden="true" />
              </button>
            </div>
          </form>
        </div>

        <Tabs
          tabs={[
            { href: buildHref({ view: undefined, page: undefined }), label: "Upcoming & live", active: view === "upcoming" },
            { href: buildHref({ view: "past", page: undefined }), label: "Past results", active: view === "past" },
            { href: buildHref({ view: "all", page: undefined }), label: "All events", active: view === "all" },
          ]}
        />

        <div className="row-between mb-3">
          <span className="eyebrow">
            {view === "past" ? "Past tournaments" : view === "all" ? "All tournaments" : "Upcoming tournaments"} · {total}
          </span>
          {(q || location || near || fromRaw || toRaw || view !== "upcoming") && (
            <Link href="/tournaments" className="btn btn-ghost btn-sm">
              Clear filters
            </Link>
          )}
        </div>

        {tournaments.length > 0 ? (
          <>
            <div className="grid grid-3">
              {tournaments.map((tournament) => (
                <TournamentCard key={tournament.id} tournament={tournament} distanceMiles={tournament.distanceMiles} />
              ))}
            </div>
            <Pager page={page} totalPages={totalPages} buildHref={(p) => buildHref({ page: p > 1 ? String(p) : undefined })} />
          </>
        ) : (
          <EmptyState
            icon={<Trophy />}
            title="No tournaments match those filters"
            action={
              <div className="row-wrap" style={{ justifyContent: "center" }}>
                <Link href="/tournaments" className="btn btn-primary btn-sm">
                  See all tournaments
                </Link>
                <Link href="/manage/clubs/new" className="btn btn-outline btn-sm">
                  Host your own
                </Link>
              </div>
            }
          >
            Try a wider date range or clear the location filter. New events are added all the time.
          </EmptyState>
        )}
        <div style={{ height: 30 }} />
      </div>
    </>
  );
}
