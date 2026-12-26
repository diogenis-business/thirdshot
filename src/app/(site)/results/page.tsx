import Link from "next/link";
import { Trophy } from "lucide-react";
import { prisma } from "@/lib/db";
import { EmptyState, Pager, firstParam } from "@/components/ui";
import { LeagueCard, TournamentCard, type PublicLeagueCard, type PublicTournamentCard } from "@/components/site/EventCards";
import { SearchCellClicks } from "@/components/client/SearchCellClicks";
import { FilterBar } from "@/components/FilterBar";
import { ShareButton } from "@/components/client/ShareButton";

export const metadata = {
  title: "Results archive",
  description: "Past pickleball tournament and league results from ThirdShot clubs.",
};

const PAGE_SIZE = 6;

function parseDate(value: string | undefined, endOfDay = false) {
  if (!value) return null;
  const d = new Date(`${value}T${endOfDay ? "23:59:59" : "00:00:00"}.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export default async function ResultsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const q = (firstParam(sp.q) || "").trim().toLowerCase();
  const fromRaw = firstParam(sp.from) || "";
  const toRaw = firstParam(sp.to) || "";
  const page = Math.max(1, Number(firstParam(sp.page) || "1") || 1);
  const from = parseDate(fromRaw);
  const to = parseDate(toRaw, true);

  const dateFilter = from || to ? { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } : undefined;

  const [tournaments, leagues] = await Promise.all([
    prisma.tournament.findMany({
      where: { status: "COMPLETED", ...(dateFilter ? { endDate: dateFilter } : {}) },
      include: {
        club: { select: { name: true, slug: true } },
        divisions: { select: { entryFeeCents: true } },
        _count: { select: { registrations: true } },
      },
      orderBy: { endDate: "desc" },
    }),
    prisma.league.findMany({
      where: { status: "COMPLETED", ...(dateFilter ? { endDate: dateFilter } : {}) },
      include: { club: { select: { name: true, slug: true } }, divisions: { select: { teamSize: true }, orderBy: { sortOrder: "asc" } }, _count: { select: { registrations: true } } },
      orderBy: { endDate: "desc" },
    }),
  ]);

  type Item =
    | { kind: "tournament"; date: Date; id: string; search: string; data: PublicTournamentCard }
    | { kind: "league"; date: Date; id: string; search: string; data: PublicLeagueCard };

  const items: Item[] = [
    ...tournaments.map((t) => ({
      kind: "tournament" as const,
      date: new Date(t.endDate),
      id: t.id,
      search: `${t.name} ${t.city} ${t.state} ${t.club.name}`.toLowerCase(),
      data: t as PublicTournamentCard,
    })),
    ...leagues.map((l) => ({
      kind: "league" as const,
      date: new Date(l.endDate),
      id: l.id,
      search: `${l.name} ${l.city} ${l.state} ${l.club.name}`.toLowerCase(),
      data: l as PublicLeagueCard,
    })),
  ]
    .filter((item) => !q || item.search.includes(q))
    .sort((a, b) => b.date.getTime() - a.date.getTime());

  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageItems = items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const buildHref = (overrides: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    const merged: Record<string, string | undefined> = { q: q || undefined, from: fromRaw || undefined, to: toRaw || undefined, ...overrides };
    for (const [key, value] of Object.entries(merged)) if (value) params.set(key, value);
    const query = params.toString();
    return `/results${query ? `?${query}` : ""}`;
  };

  return (
    <>
      <section className="page-hero">
        <div className="wrap">
          <div className="hero-top">
            <span className="eyebrow">Results archive</span>
            <ShareButton title="Results archive · ThirdShot" />
          </div>
          <h1>Every final. Every table.</h1>
          <p>Completed tournament brackets, round-robin tables and league seasons stay online, so players and organizers can always find the record.</p>
        </div>
      </section>

      <div className="wrap overlap-top">
        <SearchCellClicks />
        <FilterBar
          action="/results"
          submitLabel="Search"
          active={!!(q || fromRaw || toRaw)}
          clearHref="/results"
          count={{ shown: total, one: "result", many: "results" }}
          fields={[
            { type: "search", id: "r-q", name: "q", label: "Keyword", defaultValue: firstParam(sp.q) || "", placeholder: "Event, club or city" },
            { type: "date", id: "r-from", name: "from", label: "From date", defaultValue: fromRaw },
            { type: "date", id: "r-to", name: "to", label: "To date", defaultValue: toRaw },
          ]}
        />

        <div className="row-between mb-3">
          <span className="eyebrow">Past tournaments and leagues · {total}</span>
          <div className="row-wrap">
            <span className="small muted">Most recent first</span>
          </div>
        </div>

        {pageItems.length > 0 ? (
          <>
            <div className="grid grid-3">
              {pageItems.map((item) =>
                item.kind === "tournament" ? (
                  <TournamentCard key={`t-${item.id}`} tournament={item.data} />
                ) : (
                  <LeagueCard key={`l-${item.id}`} league={item.data} />
                ),
              )}
            </div>
            <Pager page={page} totalPages={totalPages} buildHref={(p) => buildHref({ page: p > 1 ? String(p) : undefined })} />
          </>
        ) : (
          <EmptyState
            icon={<Trophy />}
            title="No completed events match those filters"
            action={
              <Link href="/results" className="btn btn-primary btn-sm">
                See all results
              </Link>
            }
          >
            Completed tournaments and leagues appear here as soon as organizers publish their final standings.
          </EmptyState>
        )}
        <div style={{ height: 30 }} />
      </div>
    </>
  );
}
