import Link from "next/link";
import { ExternalLink, ListChecks, Search, Settings, Star } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { Badge, EmptyState, Flash, PageHead, StatusBadge, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { setLeagueFeaturedAction } from "@/app/actions/admin";

export const metadata = { title: "Admin · Leagues" };

const STATUSES = ["DRAFT", "PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS", "COMPLETED", "CANCELLED"];

export default async function AdminLeaguesPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  await requirePlatformAdmin();
  const q = (firstParam(sp.q) || "").trim();
  const status = firstParam(sp.status) || "";

  const where: Prisma.LeagueWhereInput = {};
  if (q) where.OR = [{ name: { contains: q, mode: "insensitive" } }, { city: { contains: q, mode: "insensitive" } }, { slug: { contains: q, mode: "insensitive" } }];
  if (STATUSES.includes(status)) where.status = status;

  const [leagues, total, featuredCount, liveCount] = await Promise.all([
    prisma.league.findMany({
      where,
      orderBy: [{ isFeatured: "desc" }, { startDate: "desc" }],
      include: {
        club: { select: { name: true, slug: true } },
        _count: { select: { divisions: true, registrations: true, sessions: true } },
      },
    }),
    prisma.league.count(),
    prisma.league.count({ where: { isFeatured: true } }),
    prisma.league.count({ where: { status: { in: ["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS"] } } }),
  ]);
  const hasFilters = !!(q || status);

  return (
    <>
      <PageHead
        eyebrow="Platform admin · Leagues"
        title="Leagues"
        description={`${total} league${total === 1 ? "" : "s"} · ${liveCount} live or open for registration · ${featuredCount} featured on the home page.`}
      />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="filter-panel">
        <form method="get" action="/admin/leagues" className="search-bar two" role="search">
          <div className="search-cell">
            <label htmlFor="al-q">Search leagues</label>
            <input id="al-q" name="q" type="search" defaultValue={q} placeholder="Name, city or slug…" />
          </div>
          <div className="search-cell">
            <label htmlFor="al-status">Status</label>
            <select id="al-status" name="status" defaultValue={status}>
              <option value="">All statuses</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>{s.replaceAll("_", " ").toLowerCase()}</option>
              ))}
            </select>
          </div>
          <div className="search-submit">
            <button type="submit" className="btn btn-primary">
              <Search size={16} /> Filter
            </button>
          </div>
        </form>
      </div>

      {leagues.length === 0 ? (
        <div className="card card-pad-lg">
          <EmptyState
            icon={<ListChecks />}
            title={hasFilters ? "No leagues match those filters" : "No leagues yet"}
            action={hasFilters ? <Link href="/admin/leagues" className="btn btn-outline btn-sm">Clear filters</Link> : undefined}
          >
            {hasFilters ? "Try a different search or status." : "Leagues created by organizers appear here."}
          </EmptyState>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>League</th>
                <th>Club</th>
                <th>Starts</th>
                <th>Divisions</th>
                <th>Sessions</th>
                <th>Teams</th>
                <th>Status</th>
                <th>Home page</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {leagues.map((l) => (
                <tr key={l.id}>
                  <td>
                    <Link href={`/manage/leagues/${l.id}`} className="strong" style={{ display: "block" }}>{l.name}</Link>
                    <span className="tiny muted">/{l.slug} · {l.city}, {l.state}</span>
                    {l.isFeatured ? <div><Badge tone="lime">★ Featured</Badge></div> : null}
                  </td>
                  <td className="small">{l.club.name}</td>
                  <td className="small muted nowrap">{fmtDate(l.startDate, "short")}</td>
                  <td className="num small">{l._count.divisions}</td>
                  <td className="num small">{l._count.sessions}</td>
                  <td className="num small">{l._count.registrations}</td>
                  <td><StatusBadge status={l.status} /></td>
                  <td>
                    <div className="inline-action">
                      <ActionForm
                        action={setLeagueFeaturedAction}
                        submitLabel={l.isFeatured ? "Unfeature" : "Feature"}
                        pendingText="Saving…"
                        submitClassName="btn btn-outline btn-sm"
                        actionsClassName=""
                        hideMessage
                      >
                        <input type="hidden" name="leagueId" value={l.id} />
                        {l.isFeatured ? null : <input type="hidden" name="isFeatured" value="on" />}
                      </ActionForm>
                    </div>
                  </td>
                  <td>
                    <div className="row-wrap" style={{ gap: 6 }}>
                      <Link href={`/manage/leagues/${l.id}`} className="btn btn-ghost btn-sm">
                        <Settings size={13} /> Manage
                      </Link>
                      {["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS", "COMPLETED"].includes(l.status) ? (
                        <Link href={`/leagues/${l.slug}`} className="btn btn-ghost btn-sm" target="_blank">
                          <ExternalLink size={13} /> Public
                        </Link>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {featuredCount > 0 ? (
        <p className="tiny muted mt-2">
          <Star size={12} style={{ display: "inline", verticalAlign: "-1px", marginRight: 4 }} />
          {featuredCount} featured league{featuredCount === 1 ? "" : "s"} appear first on the home page and in the public league list.
        </p>
      ) : null}
    </>
  );
}
