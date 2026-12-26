import Link from "next/link";
import { redirect } from "next/navigation";
import { ListChecks, Plus, Search } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getClubWorkspace } from "@/lib/club-context";
import { fmtDateRangeCompact, label as pretty, money } from "@/lib/format";
import { EmptyState, Flash, PageHead, StatusBadge, firstParam } from "@/components/ui";

export const metadata = { title: "Manage leagues" };

export default async function ManageLeaguesPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const user = await requireUser("/manage/leagues");
  const { active, perms } = await getClubWorkspace(user);
  if (!active || !perms) redirect("/manage");

  if (!perms.canManageLeagues) {
    return (
      <>
        <PageHead eyebrow="Leagues" title="Leagues" />
        <div className="card card-pad-lg">
          <EmptyState icon={<ListChecks />} title="You do not have league access" action={<Link href="/manage" className="btn btn-primary btn-sm">Back to overview</Link>}>
            Your role at {active.club.name} does not include league management. Ask a club owner or admin to grant it on the Members &amp; staff page.
          </EmptyState>
        </div>
      </>
    );
  }

  const status = firstParam(sp.status) || "";
  const q = (firstParam(sp.q) || "").trim();
  const [leagues, stats] = await Promise.all([
    prisma.league.findMany({
      where: { clubId: active.club.id, ...(status ? { status } : {}), ...(q ? { name: { contains: q } } : {}) },
      orderBy: [{ startDate: "desc" }],
      include: {
        divisions: { select: { id: true } },
        _count: { select: { registrations: { where: { status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } } }, matches: true, sessions: true } },
      },
    }),
    prisma.league.groupBy({ by: ["status"], where: { clubId: active.club.id }, _count: { _all: true } }),
  ]);
  const countBy = new Map(stats.map((s) => [s.status, s._count._all]));
  const statuses = ["DRAFT", "PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS", "COMPLETED", "CANCELLED"];

  return (
    <>
      <PageHead
        eyebrow={`${active.club.name} · Leagues`}
        title="Leagues"
        description="Season-long competition with divisions, weekly sessions, automatic round-robin schedules and standings."
        actions={
          <Link href="/manage/leagues/new" className="btn btn-primary btn-sm">
            <Plus size={15} /> New league
          </Link>
        }
      />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="filter-panel">
        <form method="get" action="/manage/leagues" className="search-bar">
          <div className="search-cell">
            <label htmlFor="ml-q">Search by name</label>
            <input id="ml-q" name="q" type="search" defaultValue={q} placeholder="League name…" />
          </div>
          <div className="search-cell">
            <label htmlFor="ml-status">Status</label>
            <select id="ml-status" name="status" defaultValue={status}>
              <option value="">All statuses ({countBy.get("DRAFT") ?? 0} draft, {countBy.get("IN_PROGRESS") ?? 0} live, {countBy.get("COMPLETED") ?? 0} completed)</option>
              {statuses.map((s) => (
                <option key={s} value={s}>{pretty(s)} ({countBy.get(s) ?? 0})</option>
              ))}
            </select>
          </div>
          <div className="search-submit">
            <button type="submit" className="btn btn-primary" aria-label="Filter" title="Filter">
              <Search size={18} aria-hidden="true" />
            </button>
          </div>
        </form>
      </div>

      {leagues.length === 0 ? (
        <div className="card card-pad-lg">
          <EmptyState
            icon={<ListChecks />}
            title={q || status ? "No leagues match those filters" : "No leagues yet"}
            action={
              q || status ? (
                <Link href="/manage/leagues" className="btn btn-outline btn-sm">Clear filters</Link>
              ) : (
                <Link href="/manage/leagues/new" className="btn btn-primary btn-sm">
                  <Plus size={14} /> Create your first league
                </Link>
              )
            }
          >
            {q || status ? "Try a different search or status." : "Set a season window, add a division, and publish so captains can register their teams."}
          </EmptyState>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>League</th>
                <th>Season</th>
                <th>Divisions</th>
                <th className="num">Teams</th>
                <th className="num">Sessions</th>
                <th className="num">Matches</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {leagues.map((l) => (
                <tr key={l.id}>
                  <td>
                    <Link href={`/manage/leagues/${l.id}`} className="table-person" style={{ display: "inline-flex" }}>
                      <span>
                        <strong>{l.name}</strong>
                        <span>{l.city}, {l.state} · {money(l.feeCents)} team fee</span>
                      </span>
                    </Link>
                  </td>
                  <td className="small muted nowrap">{fmtDateRangeCompact(l.startDate, l.endDate)}</td>
                  <td className="num">{l.divisions.length}</td>
                  <td className="num">{l._count.registrations}</td>
                  <td className="num">{l._count.sessions}</td>
                  <td className="num">{l._count.matches}</td>
                  <td><StatusBadge status={l.status} /></td>
                  <td className="nowrap">
                    <Link href={`/manage/leagues/${l.id}`} className="btn btn-outline btn-sm">
                      Manage
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
