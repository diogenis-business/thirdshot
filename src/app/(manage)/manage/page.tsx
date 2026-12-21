import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Building2,
  CalendarDays,
  CreditCard,
  ListChecks,
  Plus,
  Settings,
  Trophy,
  Users,
} from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getClubWorkspace } from "@/lib/club-context";
import { fmtDate, fmtDateTime, money } from "@/lib/format";
import { Flash, PageHead, StatCard, StatusBadge, firstParam } from "@/components/ui";

export const metadata = { title: "Organizer workspace" };

export default async function ManageOverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const user = await requireUser("/manage");
  const { managed, active, perms } = await getClubWorkspace(user);

  if (!active || !perms) {
    return (
      <>
        <PageHead eyebrow="Organizer workspace" title={`Welcome, ${user.firstName}.`} description="Run tournaments, leagues and club events from one place." />
        <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />
        <div className="card card-pad-lg">
          <div className="empty">
            <div className="empty-icon">
              <Building2 size={24} />
            </div>
            <h2>Set up a club to start organizing</h2>
            <p>
              Tournaments, leagues, courts and club events all live inside a club workspace. Create a club for free — you become its owner and can invite staff,
              publish events and upgrade your plan whenever you are ready.
            </p>
            <div className="row-wrap" style={{ justifyContent: "center" }}>
              <Link href="/manage/clubs/new" className="btn btn-primary">
                <Plus size={16} /> Create your club
              </Link>
              <Link href="/dashboard" className="btn btn-outline">
                Back to player dashboard
              </Link>
            </div>
          </div>
        </div>
        {user.role === "PLATFORM_ADMIN" ? (
          <div className="alert mt-3">
            <BarChart3 size={17} />
            <span>
              As a platform admin you can also open the <Link href="/admin" className="link">platform admin dashboard</Link>. No clubs exist yet.
            </span>
          </div>
        ) : null}
      </>
    );
  }

  const clubId = active.club.id;
  const now = new Date();
  const [
    memberCount,
    courtCount,
    eventCount,
    tournamentCount,
    leagueCount,
    upcomingEvents,
    tournaments,
    leagues,
    paidTournament,
    paidLeague,
    paidEvent,
    paidSubscription,
    recentTournamentRegs,
  ] = await Promise.all([
    prisma.clubMembership.count({ where: { clubId, status: "ACTIVE" } }),
    prisma.court.count({ where: { clubId, status: "ACTIVE" } }),
    prisma.clubEvent.count({ where: { clubId } }),
    prisma.tournament.count({ where: { clubId } }),
    prisma.league.count({ where: { clubId } }),
    prisma.clubEvent.findMany({ where: { clubId, startsAt: { gte: now } }, orderBy: { startsAt: "asc" }, take: 4, include: { _count: { select: { registrations: { where: { status: "CONFIRMED" } } } } } }),
    prisma.tournament.findMany({
      where: { clubId },
      orderBy: [{ startDate: "desc" }],
      take: 5,
      include: { _count: { select: { registrations: { where: { status: { in: ["CONFIRMED", "PENDING_PAYMENT", "WAITLISTED"] } } }, matches: true } }, divisions: { select: { id: true } } },
    }),
    prisma.league.findMany({
      where: { clubId },
      orderBy: [{ startDate: "desc" }],
      take: 5,
      include: { _count: { select: { registrations: { where: { status: { in: ["CONFIRMED", "PENDING_PAYMENT", "WAITLISTED"] } } }, matches: true } }, divisions: { select: { id: true } } },
    }),
    prisma.payment.aggregate({ _sum: { amountCents: true }, _count: { _all: true }, where: { status: "PAID", tournamentRegistration: { tournament: { clubId } } } }),
    prisma.payment.aggregate({ _sum: { amountCents: true }, where: { status: "PAID", leagueRegistration: { league: { clubId } } } }),
    prisma.payment.aggregate({ _sum: { amountCents: true }, where: { status: "PAID", clubEventRegistration: { event: { clubId } } } }),
    prisma.payment.aggregate({ _sum: { amountCents: true }, where: { status: "PAID", subscription: { clubId } } }),
    prisma.tournamentRegistration.findMany({
      where: { tournament: { clubId }, status: "PENDING_PAYMENT" },
      orderBy: { createdAt: "desc" },
      take: 5,
      include: { tournament: { select: { name: true, id: true } }, division: { select: { name: true } }, user: { select: { firstName: true, lastName: true } }, payment: true },
    }),
  ]);

  const revenueCents = (paidTournament._sum.amountCents ?? 0) + (paidLeague._sum.amountCents ?? 0) + (paidEvent._sum.amountCents ?? 0) + (paidSubscription._sum.amountCents ?? 0);
  const entryRevenue = (paidTournament._sum.amountCents ?? 0) + (paidLeague._sum.amountCents ?? 0) + (paidEvent._sum.amountCents ?? 0);
  const paidCount = (paidTournament._count?._all ?? 0);

  return (
    <>
      <PageHead
        eyebrow="Organizer workspace"
        title={`${active.club.name} at a glance.`}
        description={`Signed in as ${user.firstName}. ${active.membership ? `Your role: ${active.membership.role.toLowerCase()}.` : "Platform admin access."} Jump into the area you need.`}
        actions={
          <>
            <Link href={`/clubs/${active.club.slug}`} className="btn btn-outline btn-sm">
              View public club
            </Link>
            {perms.canManageTournaments ? (
              <Link href="/manage/tournaments/new" className="btn btn-primary btn-sm">
                <Plus size={15} /> New tournament
              </Link>
            ) : null}
          </>
        }
      />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="stat-grid mb-3">
        <StatCard label="Paid revenue" value={money(revenueCents)} hint={`${money(entryRevenue)} entry fees · ${paidCount} tournament payments`} icon={<CreditCard />} tone="lime" />
        <StatCard label="Tournaments" value={tournamentCount} hint={`${tournaments.filter((t) => t.status === "PUBLISHED").length} published · ${tournaments.filter((t) => t.status === "IN_PROGRESS").length} live`} icon={<Trophy />} tone="accent" />
        <StatCard label="Leagues" value={leagueCount} hint={`${leagues.filter((l) => l.status === "IN_PROGRESS").length} in progress`} icon={<ListChecks />} />
        <StatCard label="Active members" value={memberCount} hint={`${courtCount} active court${courtCount === 1 ? "" : "s"} · ${eventCount} club event${eventCount === 1 ? "" : "s"}`} icon={<Users />} />
      </div>

      <div className="quick-grid mb-3">
        {perms.canManageTournaments ? (
          <Link href="/manage/tournaments/new" className="quick-card">
            <Trophy /> Create a tournament <span>Divisions, draws, brackets and scoring</span>
          </Link>
        ) : null}
        {perms.canManageLeagues ? (
          <Link href="/manage/leagues/new" className="quick-card">
            <ListChecks /> Create a league <span>Season, sessions, schedule and standings</span>
          </Link>
        ) : null}
        {perms.canManageEvents ? (
          <Link href="/manage/club/events" className="quick-card">
            <CalendarDays /> Club events <span>Open play, socials, clinics</span>
          </Link>
        ) : null}
        {perms.canManageMembers ? (
          <Link href="/manage/club/members" className="quick-card">
            <Users /> Members &amp; staff <span>Invite players and grant permissions</span>
          </Link>
        ) : null}
        {perms.canManageCourts ? (
          <Link href="/manage/club/courts" className="quick-card">
            <Building2 /> Courts <span>Names, surfaces and status</span>
          </Link>
        ) : null}
        {perms.canManageClub ? (
          <Link href="/manage/club/settings" className="quick-card">
            <Settings /> Club settings <span>Profile, public page and plan</span>
          </Link>
        ) : null}
      </div>

      <div className="detail-grid">
        <div className="detail-main">
          <div className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">Tournaments</span>
                <h3 style={{ marginTop: 3 }}>Recent &amp; upcoming tournaments</h3>
              </div>
              <Link href="/manage/tournaments" className="link-arrow">
                All tournaments <ArrowRight size={14} />
              </Link>
            </div>
            {tournaments.length === 0 ? (
              <div className="empty" style={{ padding: "22px 12px" }}>
                <h3 style={{ fontSize: 17 }}>No tournaments yet</h3>
                <p style={{ marginBottom: 12 }}>Create a tournament, add divisions and publish it to start taking entries.</p>
                {perms.canManageTournaments ? (
                  <Link href="/manage/tournaments/new" className="btn btn-primary btn-sm">
                    <Plus size={14} /> New tournament
                  </Link>
                ) : null}
              </div>
            ) : (
              <div className="mini-list">
                {tournaments.map((t) => (
                  <Link href={`/manage/tournaments/${t.id}`} key={t.id} className="mini-item">
                    <div className="mini-item-icon">
                      <Trophy size={15} />
                    </div>
                    <div className="mini-item-main">
                      <strong>{t.name}</strong>
                      <span>
                        {fmtDate(t.startDate, "short")} · {t.divisions.length} division{t.divisions.length === 1 ? "" : "s"} · {t._count.registrations} entr{t._count.registrations === 1 ? "y" : "ies"} · {t._count.matches} matches
                      </span>
                    </div>
                    <div className="mini-item-side">
                      <StatusBadge status={t.status} />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">Leagues</span>
                <h3 style={{ marginTop: 3 }}>League seasons</h3>
              </div>
              <Link href="/manage/leagues" className="link-arrow">
                All leagues <ArrowRight size={14} />
              </Link>
            </div>
            {leagues.length === 0 ? (
              <div className="empty" style={{ padding: "22px 12px" }}>
                <h3 style={{ fontSize: 17 }}>No leagues yet</h3>
                <p style={{ marginBottom: 12 }}>Run a seasonal league with weekly sessions, automatic round-robin schedules and live standings.</p>
                {perms.canManageLeagues ? (
                  <Link href="/manage/leagues/new" className="btn btn-primary btn-sm">
                    <Plus size={14} /> New league
                  </Link>
                ) : null}
              </div>
            ) : (
              <div className="mini-list">
                {leagues.map((l) => (
                  <Link href={`/manage/leagues/${l.id}`} key={l.id} className="mini-item">
                    <div className="mini-item-icon">
                      <ListChecks size={15} />
                    </div>
                    <div className="mini-item-main">
                      <strong>{l.name}</strong>
                      <span>
                        {fmtDate(l.startDate, "short")} – {fmtDate(l.endDate, "short")} · {l.divisions.length} division{l.divisions.length === 1 ? "" : "s"} · {l._count.registrations} entr{l._count.registrations === 1 ? "y" : "ies"} · {l._count.matches} matches
                      </span>
                    </div>
                    <div className="mini-item-side">
                      <StatusBadge status={l.status} />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {recentTournamentRegs.length > 0 ? (
            <div className="card card-pad">
              <div className="card-head">
                <div>
                  <span className="eyebrow">Follow up</span>
                  <h3 style={{ marginTop: 3 }}>Entries waiting for payment</h3>
                </div>
              </div>
              <div className="mini-list">
                {recentTournamentRegs.map((r) => (
                  <Link href={`/manage/tournaments/${r.tournament.id}/registrations`} key={r.id} className="mini-item">
                    <div className="mini-item-icon">
                      <CreditCard size={15} />
                    </div>
                    <div className="mini-item-main">
                      <strong>{r.user.firstName} {r.user.lastName} — {r.tournament.name}</strong>
                      <span>{r.division.name} · {money(r.payment?.amountCents ?? 0)} unpaid · entered {fmtDate(r.createdAt, "short")}</span>
                    </div>
                    <div className="mini-item-side">
                      <StatusBadge status={r.status} />
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <aside className="detail-side">
          <div className="side-box">
            <span className="eyebrow">Upcoming club events</span>
            <h3 style={{ marginTop: 4 }}>On the calendar</h3>
            {upcomingEvents.length === 0 ? (
              <p className="small muted mt-2">No upcoming events. Add an open play, social or clinic from the events page.</p>
            ) : (
              <div className="mini-list mt-1">
                {upcomingEvents.map((e) => (
                  <Link href={`/manage/club/events`} key={e.id} className="mini-item">
                    <div className="mini-item-icon">
                      <CalendarDays size={15} />
                    </div>
                    <div className="mini-item-main">
                      <strong>{e.title}</strong>
                      <span>{fmtDateTime(e.startsAt)} · {e._count.registrations}{e.capacity ? ` / ${e.capacity}` : ""} signed up</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
            {perms.canManageEvents ? (
              <Link href="/manage/club/events" className="btn btn-outline btn-sm btn-block mt-2">
                Manage club events
              </Link>
            ) : null}
          </div>

          <div className="side-box">
            <span className="eyebrow">Revenue breakdown</span>
            <h3 style={{ marginTop: 4 }}>Paid entries all-time</h3>
            <div className="price-row">
              <span>Tournament entries</span>
              <strong>{money(paidTournament._sum.amountCents ?? 0)}</strong>
            </div>
            <div className="price-row">
              <span>League entries</span>
              <strong>{money(paidLeague._sum.amountCents ?? 0)}</strong>
            </div>
            <div className="price-row">
              <span>Club events</span>
              <strong>{money(paidEvent._sum.amountCents ?? 0)}</strong>
            </div>
            <div className="price-row">
              <span>Club subscription</span>
              <strong>{money(paidSubscription._sum.amountCents ?? 0)}</strong>
            </div>
            <div className="price-row total">
              <span>Total collected</span>
              <strong>{money(revenueCents)}</strong>
            </div>
            <p className="tiny muted mt-2">Recorded payments only. Demo-mode payments are tracked in the same ledger as card payments.</p>
          </div>

          <div className="side-box">
            <span className="eyebrow">Your clubs</span>
            <div className="stack-sm mt-2">
              {managed.map(({ club, membership }) => (
                <div className="row-between" key={club.id}>
                  <span className="small"><strong>{club.name}</strong></span>
                  <span className="tiny muted">{membership ? membership.role.toLowerCase() : "platform admin"}</span>
                </div>
              ))}
            </div>
            <Link href="/manage/clubs/new" className="btn btn-outline btn-sm btn-block mt-3">
              <Plus size={14} /> Create another club
            </Link>
          </div>
        </aside>
      </div>
    </>
  );
}
