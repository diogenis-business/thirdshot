import Link from "next/link";
import { redirect } from "next/navigation";
import { Plus, Search, Trophy } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getClubWorkspace } from "@/lib/club-context";
import { fmtDateRangeCompact, label as pretty, money } from "@/lib/format";
import { EmptyState, Flash, PageHead, StatusBadge, firstParam } from "@/components/ui";

export const metadata = { title: "Manage tournaments" };

export default async function ManageTournamentsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const user = await requireUser("/manage/tournaments");
  const { active, perms } = await getClubWorkspace(user);
  if (!active || !perms) redirect("/manage");

  if (!perms.canManageTournaments) {
    return (
      <>
        <PageHead eyebrow="Tournaments" title="Tournaments" />
        <div className="card card-pad-lg">
          <EmptyState icon={<Trophy />} title="You do not have tournament access" action={<Link href="/manage" className="btn btn-primary btn-sm">Back to overview</Link>}>
            Your role at {active.club.name} does not include tournament management. Ask a club owner or admin to grant it on the Members &amp; staff page.
          </EmptyState>
        </div>
      </>
    );
  }

  const status = firstParam(sp.status) || "";
  const q = (firstParam(sp.q) || "").trim();
  const where: Prisma.TournamentWhereInput = {
    clubId: active.club.id,
    ...(status ? { status } : {}),
    ...(q ? { name: { contains: q, mode: "insensitive" } } : {}),
  };
  const [tournaments, stats] = await Promise.all([
    prisma.tournament.findMany({
      where,
      orderBy: [{ startDate: "desc" }],
      include: {
        divisions: { select: { id: true } },
        _count: { select: { registrations: { where: { status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } } }, matches: true } },
      },
    }),
    prisma.tournament.groupBy({ by: ["status"], where: { clubId: active.club.id }, _count: { _all: true } }),
  ]);
  const countBy = new Map(stats.map((s) => [s.status, s._count._all]));
  const totalCount = stats.reduce((sum, s) => sum + s._count._all, 0);
  const statuses = ["DRAFT", "PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS", "COMPLETED", "CANCELLED"];

  return (
    <>
      <PageHead
        eyebrow={`${active.club.name} · Tournaments`}
        title="Tournaments"
        description="Build divisions, take entries, generate draws, assign courts and post scores."
        actions={
          <Link href="/manage/tournaments/new" className="btn btn-primary btn-sm">
            <Plus size={15} /> New tournament
          </Link>
        }
      />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="filter-panel">
        <form method="get" action="/manage/tournaments" className="search-bar two">
          <div className="search-cell">
            <label htmlFor="mt-q">Search by name</label>
            <input id="mt-q" name="q" type="search" defaultValue={q} placeholder="Tournament name…" />
          </div>
          <div className="search-cell">
            <label htmlFor="mt-status">Status</label>
            <select id="mt-status" name="status" defaultValue={status}>
              <option value="">All statuses ({totalCount})</option>
              {statuses.map((s) => (
                <option key={s} value={s}>{pretty(s)} ({countBy.get(s) ?? 0})</option>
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
            title={q || status ? "No tournaments match those filters" : "No tournaments yet"}
            action={
              q || status ? (
                <Link href="/manage/tournaments" className="btn btn-outline btn-sm">Clear filters</Link>
              ) : (
                <Link href="/manage/tournaments/new" className="btn btn-primary btn-sm">
                  <Plus size={14} /> Create your first tournament
                </Link>
              )
            }
          >
            {q || status
              ? "Try a different search or status."
              : "Start with a name, dates and venue. Add divisions and publish when you are ready for entries."}
          </EmptyState>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Tournament</th>
                <th>Dates</th>
                <th>Divisions</th>
                <th className="num">Entries</th>
                <th className="num">Matches</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {tournaments.map((t) => (
                <tr key={t.id}>
                  <td>
                    <Link href={`/manage/tournaments/${t.id}`} className="table-person" style={{ display: "inline-flex" }}>
                      <span>
                        <strong>{t.name}</strong>
                        <span>{t.city}, {t.state} · {money(t.registrationFeeCents)} base fee</span>
                      </span>
                    </Link>
                  </td>
                  <td className="small muted nowrap">{fmtDateRangeCompact(t.startDate, t.endDate)}</td>
                  <td className="num">{t.divisions.length}</td>
                  <td className="num">{t._count.registrations}</td>
                  <td className="num">{t._count.matches}</td>
                  <td><StatusBadge status={t.status} /></td>
                  <td className="nowrap">
                    <Link href={`/manage/tournaments/${t.id}`} className="btn btn-outline btn-sm">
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
