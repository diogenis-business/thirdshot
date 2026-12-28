import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Building2,
  CircleDollarSign,
  CreditCard,
  ListChecks,
  Mail,
  Trophy,
  UserPlus,
  Users,
} from "lucide-react";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/auth";
import { CLUB_PLANS, type PlanKey } from "@/lib/constants";
import { fmtDate, fmtDateTime, fullName, money } from "@/lib/format";
import { Avatar, Badge, Flash, PageHead, StatCard, StatusBadge, firstParam } from "@/components/ui";

export const metadata = { title: "Platform analytics" };

const PURPOSE_LABELS: Record<string, string> = {
  TOURNAMENT_REGISTRATION: "Tournament entries",
  LEAGUE_REGISTRATION: "League entries",
  LEAGUE_NIGHT: "League night sign-ups",
  CLUB_EVENT: "Club events",
  SUBSCRIPTION: "Club subscriptions",
};

function monthKey(d: Date) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export default async function AdminAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  await requirePlatformAdmin();
  const now = new Date();
  const since30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [
    userCount,
    activeUserCount,
    newUsers30,
    clubCount,
    publishedClubs,
    tournamentCount,
    leagueCount,
    liveTournaments,
    liveLeagues,
    regCount,
    leagueRegCount,
    paidAll,
    paid30,
    recentPayments,
    recentUsers,
    subscriptions,
    newMessages,
    topClubs,
    tournamentsByStatus,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { isActive: true } }),
    prisma.user.count({ where: { createdAt: { gte: since30 } } }),
    prisma.club.count(),
    prisma.club.count({ where: { isPublished: true } }),
    prisma.tournament.count(),
    prisma.league.count(),
    prisma.tournament.count({ where: { status: "IN_PROGRESS" } }),
    prisma.league.count({ where: { status: "IN_PROGRESS" } }),
    prisma.tournamentRegistration.count({ where: { status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } } }),
    prisma.leagueRegistration.count({ where: { status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } } }),
    prisma.payment.findMany({ where: { status: "PAID" }, select: { amountCents: true, paidAt: true, createdAt: true, purpose: true } }),
    prisma.payment.aggregate({ _sum: { amountCents: true }, _count: { _all: true }, where: { status: "PAID", paidAt: { gte: since30 } } }),
    prisma.payment.findMany({
      where: { status: "PAID" },
      orderBy: { paidAt: "desc" },
      take: 6,
      include: { user: { select: { firstName: true, lastName: true, username: true } } },
    }),
    prisma.user.findMany({ orderBy: { createdAt: "desc" }, take: 5, select: { id: true, firstName: true, lastName: true, username: true, email: true, role: true, createdAt: true, profile: { select: { avatarUrl: true } } } }),
    prisma.subscription.findMany({ include: { club: { select: { name: true, slug: true } } }, orderBy: { createdAt: "desc" } }),
    prisma.contactMessage.count({ where: { status: "NEW" } }),
    prisma.club.findMany({
      orderBy: { memberships: { _count: "desc" } },
      take: 5,
      include: { _count: { select: { memberships: { where: { status: "ACTIVE" } }, tournaments: true, leagues: true } }, subscriptions: { orderBy: { createdAt: "desc" }, take: 1 } },
    }),
    prisma.tournament.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);

  const totalRevenue = paidAll.reduce((sum, p) => sum + p.amountCents, 0);
  const byPurpose = new Map<string, { total: number; count: number }>();
  for (const p of paidAll) {
    const entry = byPurpose.get(p.purpose) || { total: 0, count: 0 };
    entry.total += p.amountCents;
    entry.count += 1;
    byPurpose.set(p.purpose, entry);
  }

  const months: Array<{ key: string; label: string; total: number; count: number }> = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    months.push({
      key: monthKey(d),
      label: d.toLocaleString("en-US", { month: "short", timeZone: "UTC" }),
      total: 0,
      count: 0,
    });
  }
  const monthIndex = new Map(months.map((m, i) => [m.key, i]));
  for (const p of paidAll) {
    const d = p.paidAt || p.createdAt;
    const idx = monthIndex.get(monthKey(d));
    if (idx !== undefined) {
      months[idx].total += p.amountCents;
      months[idx].count += 1;
    }
  }
  const maxMonth = Math.max(1, ...months.map((m) => m.total));

  let mrrCents = 0;
  let activeSubs = 0;
  let pastDueSubs = 0;
  for (const s of subscriptions) {
    if (s.status === "ACTIVE") {
      activeSubs += 1;
      if (s.plan !== "STARTER" && s.amountCents > 0) {
        mrrCents += s.billingInterval === "YEARLY" ? Math.round(s.amountCents / 12) : s.amountCents;
      }
    }
    if (s.status === "PAST_DUE") pastDueSubs += 1;
  }
  const planCounts = new Map<string, number>();
  for (const s of subscriptions) {
    if (s.status === "ACTIVE") planCounts.set(s.plan, (planCounts.get(s.plan) ?? 0) + 1);
  }

  return (
    <>
      <PageHead
        eyebrow="Platform admin"
        title="Platform analytics."
        description="Live view of users, clubs, competition, revenue and inbox across ThirdShot."
        actions={
          <>
            <Link href="/admin/messages" className="btn btn-outline btn-sm">
              <Mail size={14} /> Inbox {newMessages > 0 ? `(${newMessages} new)` : ""}
            </Link>
            <Link href="/admin/users" className="btn btn-primary btn-sm">
              <Users size={14} /> Manage users
            </Link>
          </>
        }
      />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="stat-grid mb-3">
        <StatCard label="Paid revenue" value={money(totalRevenue)} hint={`${money(paid30._sum.amountCents ?? 0)} in the last 30 days (${paid30._count._all} payments)`} icon={<CircleDollarSign />} tone="lime" />
        <StatCard label="Active subscriptions" value={activeSubs} hint={`${money(mrrCents)} estimated MRR · ${pastDueSubs} past due`} icon={<CreditCard />} tone="accent" />
        <StatCard label="Users" value={userCount} hint={`${activeUserCount} active · ${newUsers30} joined in 30 days`} icon={<Users />} />
        <StatCard label="Clubs" value={clubCount} hint={`${publishedClubs} published in the public directory`} icon={<Building2 />} />
      </div>

      <div className="detail-grid mb-3">
        <div className="detail-main">
          <div className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">Revenue</span>
                <h3 style={{ marginTop: 3 }}>Paid revenue, last 6 months</h3>
                <p className="small muted mt-1">All paid payments across entries, club events and subscriptions. Demo and card payments are both included.</p>
              </div>
              <span className="stat-icon">
                <BarChart3 size={16} />
              </span>
            </div>
            <div className="admin-bars" role="img" aria-label="Monthly paid revenue for the last six months">
              {months.map((m) => (
                <div className="admin-bar" key={m.key}>
                  <span className="admin-bar-value">{m.total > 0 ? money(m.total) : "—"}</span>
                  <div className="admin-bar-fill" style={{ height: `${Math.max(3, Math.round((m.total / maxMonth) * 120))}px` }} title={`${m.label}: ${money(m.total)} across ${m.count} payments`} />
                  <span className="admin-bar-label">{m.label}</span>
                </div>
              ))}
            </div>
            <div className="divider" />
            <div className="grid grid-2">
              {Object.keys(PURPOSE_LABELS).map((purpose) => {
                const entry = byPurpose.get(purpose) || { total: 0, count: 0 };
                return (
                  <div className="row-between" key={purpose} style={{ padding: "6px 0", gap: 10 }}>
                    <span className="small"><strong>{PURPOSE_LABELS[purpose]}</strong> <span className="muted">· {entry.count} payment{entry.count === 1 ? "" : "s"}</span></span>
                    <strong style={{ fontSize: 14 }}>{money(entry.total)}</strong>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">Competition</span>
                <h3 style={{ marginTop: 3 }}>Tournaments &amp; leagues</h3>
              </div>
              <div className="row-wrap">
                <Link href="/admin/tournaments" className="link-arrow">Tournaments <ArrowRight size={14} /></Link>
                <Link href="/admin/leagues" className="link-arrow">Leagues <ArrowRight size={14} /></Link>
              </div>
            </div>
            <div className="rating-grid" style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>
              <div className="rating-box">
                <span>Tournaments</span>
                <strong>{tournamentCount}</strong>
                <small>{liveTournaments} live now</small>
              </div>
              <div className="rating-box">
                <span>Leagues</span>
                <strong>{leagueCount}</strong>
                <small>{liveLeagues} live now</small>
              </div>
              <div className="rating-box">
                <span>Tournament entries</span>
                <strong>{regCount}</strong>
                <small>Active or pending</small>
              </div>
              <div className="rating-box">
                <span>League teams</span>
                <strong>{leagueRegCount}</strong>
                <small>Active or pending</small>
              </div>
            </div>
            <div className="pill-row mt-3">
              {tournamentsByStatus.map((t) => (
                <span key={t.status} className="badge badge-neutral">{t.status.replaceAll("_", " ").toLowerCase()}: {t._count._all}</span>
              ))}
            </div>
          </div>

          <div className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">Ledger</span>
                <h3 style={{ marginTop: 3 }}>Recent payments</h3>
              </div>
              <Link href="/admin/subscriptions" className="link-arrow">Subscriptions <ArrowRight size={14} /></Link>
            </div>
            {recentPayments.length === 0 ? (
              <p className="small muted">No paid payments yet.</p>
            ) : (
              <div className="table-wrap" style={{ boxShadow: "none" }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Paid</th>
                      <th>Player</th>
                      <th>Description</th>
                      <th className="num">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentPayments.map((p) => (
                      <tr key={p.id}>
                        <td className="small muted nowrap">{p.paidAt ? fmtDateTime(p.paidAt) : fmtDate(p.createdAt, "short")}</td>
                        <td className="small"><Link href={`/players/${p.user.username}`} className="link">{fullName(p.user)}</Link></td>
                        <td className="small muted">{p.description}</td>
                        <td className="num strong">{money(p.amountCents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <aside className="detail-side">
          <div className="side-box">
            <span className="eyebrow">Admin shortcuts</span>
            <div className="stack-sm mt-2">
              <Link href="/admin/users" className="side-step"><UserPlus size={14} /> Users &amp; access <ArrowRight size={13} /></Link>
              <Link href="/admin/clubs" className="side-step"><Building2 size={14} /> Clubs &amp; visibility <ArrowRight size={13} /></Link>
              <Link href="/admin/tournaments" className="side-step"><Trophy size={14} /> Tournaments &amp; featured <ArrowRight size={13} /></Link>
              <Link href="/admin/leagues" className="side-step"><ListChecks size={14} /> Leagues &amp; featured <ArrowRight size={13} /></Link>
              <Link href="/admin/subscriptions" className="side-step"><CreditCard size={14} /> Subscriptions <ArrowRight size={13} /></Link>
              <Link href="/admin/messages" className="side-step"><Mail size={14} /> Contact messages {newMessages > 0 ? `(${newMessages} new)` : ""} <ArrowRight size={13} /></Link>
            </div>
          </div>

          <div className="side-box">
            <span className="eyebrow">Plans</span>
            <h3 style={{ marginTop: 4 }}>Active subscriptions by plan</h3>
            <div className="stack-sm mt-2">
              {(["STARTER", "PRO", "ASSOCIATION"] as PlanKey[]).map((key) => (
                <div className="row-between" key={key}>
                  <span className="small"><strong>{CLUB_PLANS[key].name}</strong></span>
                  <Badge tone={key === "STARTER" ? "neutral" : "lime"}>{planCounts.get(key) ?? 0} club{planCounts.get(key) === 1 ? "" : "s"}</Badge>
                </div>
              ))}
            </div>
            <div className="price-row total mt-2">
              <span>Estimated MRR</span>
              <strong>{money(mrrCents)}</strong>
            </div>
            <Link href="/admin/subscriptions" className="btn btn-outline btn-sm btn-block mt-2">
              Manage subscriptions
            </Link>
          </div>

          <div className="side-box">
            <span className="eyebrow">Biggest clubs</span>
            <h3 style={{ marginTop: 4 }}>By active members</h3>
            <div className="mini-list mt-1">
              {topClubs.map((c) => (
                <Link href={`/clubs/${c.slug}`} key={c.id} className="mini-item" style={{ padding: "8px 0" }}>
                  <div className="mini-item-main">
                    <strong style={{ whiteSpace: "normal" }}>{c.name}</strong>
                    <span>{c._count.memberships} active members · {c._count.tournaments} tournaments · {c._count.leagues} leagues</span>
                  </div>
                  <div className="mini-item-side">
                    <StatusBadge status={c.subscriptions[0]?.plan || "STARTER"} />
                  </div>
                </Link>
              ))}
            </div>
          </div>

          <div className="side-box">
            <span className="eyebrow">Newest users</span>
            <h3 style={{ marginTop: 4 }}>Recent signups</h3>
            <div className="mini-list mt-1">
              {recentUsers.map((u) => (
                <div className="mini-item" key={u.id} style={{ padding: "8px 0" }}>
                  <Avatar person={u} size="sm" />
                  <div className="mini-item-main">
                    <strong style={{ whiteSpace: "normal" }}>{fullName(u)}</strong>
                    <span>@{u.username} · {fmtDate(u.createdAt, "short")}</span>
                  </div>
                  {u.role === "PLATFORM_ADMIN" ? <div className="mini-item-side"><Badge tone="dark">Admin</Badge></div> : null}
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}
