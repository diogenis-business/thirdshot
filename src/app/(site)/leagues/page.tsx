import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { CalendarDays, Search, Users } from "lucide-react";
import { prisma } from "@/lib/db";
import { LEAGUE_FORMATS, LEGACY_LEAGUE_FORMATS } from "@/lib/constants";
import { EmptyState, Pager, Tabs, firstParam } from "@/components/ui";
import { LeagueCard, type PublicLeagueCard } from "@/components/site/EventCards";
import DateField from "@/components/client/DateField";
import LocationField from "@/components/client/LocationField";
import { SearchCellClicks } from "@/components/client/SearchCellClicks";
import { findLeaguesByLocation, locationTerms, nearbyPlaces, parseNear } from "@/lib/location-search";

export const metadata = {
  title: "Pickleball leagues",
  description: "Find upcoming and past pickleball leagues by format, location and date.",
};

const PAGE_SIZE = 9;

function parseDate(value: string | undefined, endOfDay = false) {
  if (!value) return null;
  const d = new Date(`${value}T${endOfDay ? "23:59:59" : "00:00:00"}.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export default async function LeaguesPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const q = (firstParam(sp.q) || "").trim();
  const format = firstParam(sp.format) || "";
  const location = (firstParam(sp.location) || "").trim();
  const nearRaw = (firstParam(sp.near) || "").trim();
  const near = parseNear(nearRaw);
  const fromRaw = firstParam(sp.from) || "";
  const toRaw = firstParam(sp.to) || "";
  const viewParam = firstParam(sp.view);
  const view = viewParam === "past" ? "past" : viewParam === "all" ? "all" : "upcoming";
  const page = Math.max(1, Number(firstParam(sp.page) || "1") || 1);

  const where: Prisma.LeagueWhereInput = {};
  if (view === "past") where.status = "COMPLETED";
  else if (view === "upcoming") where.status = { in: ["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS"] };
  else where.status = { in: ["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS", "COMPLETED"] };

  const and: Prisma.LeagueWhereInput[] = [];
  if (q) {
    and.push({
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { summary: { contains: q, mode: "insensitive" } },
        { city: { contains: q, mode: "insensitive" } },
        { state: { contains: q, mode: "insensitive" } },
        { club: { name: { contains: q, mode: "insensitive" } } },
      ],
    });
  }
  if (format === "FIXED_DOUBLES") {
    and.push({
      OR: [
        { format: "FIXED_DOUBLES" },
        { format: { in: [...LEGACY_LEAGUE_FORMATS] }, divisions: { some: { teamSize: { gt: 1 } } } },
      ],
    });
  } else if (format === "INTER_CLUB") {
    and.push({ format: "INTER_CLUB" });
  } else if (format === "SINGLES") {
    and.push({
      OR: [
        { format: "SINGLES" },
        { format: { in: [...LEGACY_LEAGUE_FORMATS] }, divisions: { some: { teamSize: 1 } } },
      ],
    });
  } else if (format) {
    where.format = format;
  }
  const from = parseDate(fromRaw);
  const to = parseDate(toRaw, true);
  if (from) and.push({ endDate: { gte: from } });
  if (to) and.push({ startDate: { lte: to } });
  if (and.length) where.AND = and;

  const terms = near ? [] : locationTerms(location);
  const run = async (locationClause: Prisma.LeagueWhereInput | null) => {
    const scoped: Prisma.LeagueWhereInput = locationClause ? { ...where, AND: [...and, locationClause] } : where;
    const [total, leagues] = await Promise.all([
      prisma.league.count({ where: scoped }),
      prisma.league.findMany({
        where: scoped,
        include: {
          club: { select: { name: true, slug: true } },
          divisions: { select: { teamSize: true }, orderBy: { sortOrder: "asc" as const } },
          _count: { select: { registrations: true } },
        },
        orderBy: { startDate: view === "past" ? "desc" : "asc" },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
    ]);
    return { total, leagues };
  };
  type CardRow = PublicLeagueCard & { distanceMiles?: number };
  let total = 0;
  let leagues: CardRow[] = [];
  if (near) {
    // "Near me": keep leagues within 50 miles of the given point, nearest first.
    const candidates = await prisma.league.findMany({
      where,
      include: {
        club: { select: { name: true, slug: true, latitude: true, longitude: true } },
        divisions: { select: { teamSize: true }, orderBy: { sortOrder: "asc" as const } },
        _count: { select: { registrations: true } },
      },
      orderBy: { startDate: view === "past" ? "desc" : "asc" },
    });
    const nearby = nearbyPlaces(candidates, near, (league) => league.club);
    total = nearby.length;
    leagues = nearby.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  } else {
    const result = await findLeaguesByLocation(terms, run);
    total = result.total;
    leagues = result.leagues;
  }
  const formatCounts = await prisma.league.groupBy({ by: ["format"], where: { status: { in: ["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS"] } }, _count: { _all: true } });

  const buildHref = (overrides: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    const merged: Record<string, string | undefined> = {
      q: q || undefined,
      format: format || undefined,
      location: near ? undefined : location || undefined,
      near: nearRaw || undefined,
      from: fromRaw || undefined,
      to: toRaw || undefined,
      view: view !== "upcoming" ? view : undefined,
      ...overrides,
    };
    for (const [key, value] of Object.entries(merged)) if (value) params.set(key, value);
    const query = params.toString();
    return `/leagues${query ? `?${query}` : ""}`;
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      <section className="page-hero">
        <div className="wrap">
          <span className="eyebrow">League directory</span>
          <h1>Find your next league.</h1>
          <p>Weekly sessions, real teams and a table that means something. Join a fixed-team season or a singles league.</p>
          <div className="page-hero-stats">
            <div>
              <strong>{formatCounts.reduce((sum, f) => sum + f._count._all, 0)}</strong>
              <span>Open & live leagues</span>
            </div>
            <div>
              <strong>{LEAGUE_FORMATS.length}</strong>
              <span>League formats</span>
            </div>
            <div>
              <strong>{total}</strong>
              <span>Matching this view</span>
            </div>
          </div>
        </div>
      </section>

      <div className="wrap overlap-top">
        <div className="filter-panel">
          <SearchCellClicks />
          <form method="get" action="/leagues" className="search-bar six" role="search">
            {view !== "upcoming" ? <input type="hidden" name="view" value={view} /> : null}
            <div className="search-cell">
              <label htmlFor="l-q">Keyword</label>
              <input id="l-q" name="q" type="search" defaultValue={q} placeholder="League or club" />
            </div>
            <div className="search-cell">
              <label htmlFor="l-format">Format</label>
              <select id="l-format" name="format" defaultValue={format}>
                <option value="">All formats</option>
                {LEAGUE_FORMATS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="search-cell">
              <label htmlFor="l-location">Location</label>
              <LocationField id="l-location" name="location" defaultValue={near ? location || "Near me" : location} defaultNear={nearRaw} placeholder="City or state" />
            </div>
            <div className="search-cell">
              <label htmlFor="l-from">From</label>
              <DateField id="l-from" name="from" defaultValue={fromRaw} />
            </div>
            <div className="search-cell">
              <label htmlFor="l-to">To</label>
              <DateField id="l-to" name="to" defaultValue={toRaw} />
            </div>
            <div className="search-submit">
              <button type="submit" className="btn btn-primary">
                <Search size={16} /> Search
              </button>
            </div>
          </form>
        </div>

        <Tabs
          tabs={[
            { href: buildHref({ view: undefined, page: undefined }), label: "Open & live", active: view === "upcoming" },
            { href: buildHref({ view: "past", page: undefined }), label: "Past seasons", active: view === "past" },
            { href: buildHref({ view: "all", page: undefined }), label: "All leagues", active: view === "all" },
          ]}
        />

        <div className="row-between mb-3">
          <span className="eyebrow">
            {view === "past" ? "Past leagues" : view === "all" ? "All leagues" : "Open & live leagues"} · {total}
          </span>
          {(q || format || location || near || fromRaw || toRaw || view !== "upcoming") && (
            <Link href="/leagues" className="btn btn-ghost btn-sm">
              Clear filters
            </Link>
          )}
        </div>

        {leagues.length > 0 ? (
          <>
            <div className="grid grid-3">
              {leagues.map((league) => (
                <LeagueCard key={league.id} league={league} distanceMiles={league.distanceMiles} />
              ))}
            </div>
            <Pager page={page} totalPages={totalPages} buildHref={(p) => buildHref({ page: p > 1 ? String(p) : undefined })} />
          </>
        ) : (
          <EmptyState
            icon={<CalendarDays />}
            title="No leagues match those filters"
            action={
              <Link href="/leagues" className="btn btn-primary btn-sm">
                See all leagues
              </Link>
            }
          >
            Try another format or clear the date range. Club organizers publish new seasons every month.
          </EmptyState>
        )}
        <div style={{ height: 30 }} />
      </div>
    </>
  );
}
