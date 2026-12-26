import Link from "next/link";
import { ExternalLink, Search, Settings, Star, Trophy } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { Badge, EmptyState, Flash, PageHead, StatusBadge, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { setTournamentFeaturedAction } from "@/app/actions/admin";

export const metadata = { title: "Admin · Tournaments" };

const STATUSES = ["DRAFT", "PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS", "COMPLETED", "CANCELLED"];

export default async function AdminTournamentsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  await requirePlatformAdmin();
  const q = (firstParam(sp.q) || "").trim();
  const status = firstParam(sp.status) || "";

  const where: Prisma.TournamentWhereInput = {};
  if (q) where.OR = [{ name: { contains: q, mode: "insensitive" } }, { city: { contains: q, mode: "insensitive" } }, { slug: { contains: q, mode: "insensitive" } }];
  if (STATUSES.includes(status)) where.status = status;

  const [tournaments, total, featuredCount, liveCount] = await Promise.all([
    prisma.tournament.findMany({
      where,
      orderBy: [{ isFeatured: "desc" }, { startDate: "desc" }],
      include: {
        club: { select: { name: true, slug: true } },
        _count: { select: { divisions: true, registrations: true } },
      },
    }),
    prisma.tournament.count(),
    prisma.tournament.count({ where: { isFeatured: true } }),
    prisma.tournament.count({ where: { status: { in: ["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS"] } } }),
  ]);
  const hasFilters = !!(q || status);

  return (
    <>
      <PageHead
        eyebrow="Platform admin · Tournaments"
        title="Tournaments"
        description={`${total} tournament${total === 1 ? "" : "s"} · ${liveCount} live or open for entries · ${featuredCount} featured on the home page. Featuring a tournament lifts it to the top of the public home and listing pages.`}
      />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="filter-panel">
        <form method="get" action="/admin/tournaments" className="search-bar two" role="search">
          <div className="search-cell">
            <label htmlFor="at-q">Search tournaments</label>
            <input id="at-q" name="q" type="search" defaultValue={q} placeholder="Name, city or slug…" />
          </div>
          <div className="search-cell">
            <label htmlFor="at-status">Status</label>
            <select id="at-status" name="status" defaultValue={status}>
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

      {tournaments.length === 0 ? (
        <div className="card card-pad-lg">
          <EmptyState
            icon={<Trophy />}
            title={hasFilters ? "No tournaments match those filters" : "No tournaments yet"}
            action={hasFilters ? <Link href="/admin/tournaments" className="btn btn-outline btn-sm">Clear filters</Link> : undefined}
          >
            {hasFilters ? "Try a different search or status." : "Tournaments created by organizers appear here."}
          </EmptyState>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Tournament</th>
                <th>Club</th>
                <th>Dates</th>
                <th>Divisions</th>
                <th>Entries</th>
                <th>Status</th>
                <th>Home page</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {tournaments.map((t) => (
                <tr key={t.id}>
                  <td>
                    <Link href={`/manage/tournaments/${t.id}`} className="strong" style={{ display: "block" }}>{t.name}</Link>
                    <span className="tiny muted">/{t.slug} · {t.city}, {t.state}</span>
                    {t.isFeatured ? <div><Badge tone="lime">★ Featured</Badge></div> : null}
                  </td>
                  <td className="small">{t.club.name}</td>
                  <td className="small muted nowrap">{fmtDate(t.startDate, "short")}</td>
                  <td className="num small">{t._count.divisions}</td>
                  <td className="num small">{t._count.registrations}</td>
                  <td><StatusBadge status={t.status} /></td>
                  <td>
                    <div className="inline-action">
                      <ActionForm
                        action={setTournamentFeaturedAction}
                        submitLabel={t.isFeatured ? "Unfeature" : "Feature"}
                        pendingText="Saving…"
                        submitClassName="btn btn-outline btn-sm"
                        actionsClassName=""
                        hideMessage
                      >
                        <input type="hidden" name="tournamentId" value={t.id} />
                        {t.isFeatured ? null : <input type="hidden" name="isFeatured" value="on" />}
                      </ActionForm>
                    </div>
                  </td>
                  <td>
                    <div className="row-wrap" style={{ gap: 6 }}>
                      <Link href={`/manage/tournaments/${t.id}`} className="btn btn-ghost btn-sm">
                        <Settings size={13} /> Manage
                      </Link>
                      {["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS", "COMPLETED"].includes(t.status) ? (
                        <Link href={`/tournaments/${t.slug}`} className="btn btn-ghost btn-sm" target="_blank">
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
          {featuredCount} featured tournament{featuredCount === 1 ? "" : "s"} appear first on the home page and in the public tournament list.
        </p>
      ) : null}
    </>
  );
}
