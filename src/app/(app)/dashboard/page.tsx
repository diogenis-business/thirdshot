import Link from "next/link";
import type { Prisma } from "@prisma/client";
import {
  ArrowRight,
  Bell,
  CalendarDays,
  Plus,
  Search,
  Swords,
  Trophy,
  Users,
} from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { duprEnabled } from "@/lib/dupr";
import { fmtDate, fmtDateTime, fmtDateRangeCompact, fullName, money, teamName } from "@/lib/format";
import { eventLink, matchPerspective, playerMatchInclude, playerMatchWhere } from "@/lib/player";
import { Avatar, Badge, Flash, PageHead, StatCard, StatusBadge, firstParam } from "@/components/ui";

const tournamentCardInclude = {
  club: { select: { name: true, slug: true } },
  divisions: { select: { entryFeeCents: true } },
  _count: { select: { registrations: true } },
} as const;

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const notice = firstParam(sp.notice);
  const error = firstParam(sp.error);
  const user = await requireUser("/dashboard");
  const duprConn = duprEnabled() ? user.duprConnection : null;
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const where = playerMatchWhere(user.id);

  const [tournamentRegs, leagueRegs, eventRegs, allCompleted, upcomingMatches, notifications, allPublishedIds] = await Promise.all([
    prisma.tournamentRegistration.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      include: { tournament: true, division: true, team: { include: { members: { include: { user: true } } } }, payment: true },
    }),
    prisma.leagueRegistration.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      include: { league: true, division: true, team: { include: { members: { include: { user: true } } } }, payment: true },
    }),
    prisma.clubEventRegistration.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      include: { event: true, payment: true },
    }),
    prisma.match.findMany({ where: { AND: [where, { status: "COMPLETED" }] }, include: playerMatchInclude, orderBy: { completedAt: "desc" } }),
    prisma.match.findMany({
      where: { AND: [where, { status: { in: ["SCHEDULED", "IN_PROGRESS"] }, teamAId: { not: null }, teamBId: { not: null } }] },
      orderBy: [{ scheduledAt: "asc" }, { createdAt: "asc" }],
      take: 3,
      include: playerMatchInclude,
    }),
    prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 4 }),
    prisma.tournament.findMany({
      where: { status: "PUBLISHED", endDate: { gte: today } },
      select: { id: true },
    }),
  ]);

  const registeredTournamentIds = new Set(tournamentRegs.filter((r) => r.status !== "CANCELLED").map((r) => r.tournamentId));
  const suggested = await prisma.tournament.findMany({
    where: { status: "PUBLISHED", endDate: { gte: today }, id: { notIn: [...registeredTournamentIds] } },
    orderBy: { startDate: "asc" },
    take: 3,
    include: tournamentCardInclude,
  });

  const perspective = allCompleted.map((m) => ({ match: m, ...matchPerspective(m, user.id) }));
  const wins = perspective.filter((p) => p.won).length;
  const losses = perspective.length - wins;
  const winPct = perspective.length ? Math.round((wins / perspective.length) * 100) : 0;
  const activeTournamentRegs = tournamentRegs.filter((r) => !["CANCELLED", "WAITLISTED"].includes(r.status));
  const waitlisted = tournamentRegs.filter((r) => r.status === "WAITLISTED");
  const activeLeagueRegs = leagueRegs.filter((r) => !["CANCELLED", "WAITLISTED"].includes(r.status));
  const waitlistedLeagues = leagueRegs.filter((r) => r.status === "WAITLISTED");
  const activeEventRegs = eventRegs.filter((r) => r.status !== "CANCELLED");
  const pendingPayments = [
    ...tournamentRegs.filter((r) => r.status === "PENDING_PAYMENT" && r.payment?.status === "PENDING").map((reg) => ({ reg, href: "/my-tournaments" })),
    ...leagueRegs.filter((r) => r.status === "PENDING_PAYMENT" && r.payment?.status === "PENDING").map((reg) => ({ reg, href: "/my-leagues" })),
    ...eventRegs.filter((r) => r.status === "PENDING_PAYMENT" && r.payment?.status === "PENDING").map((reg) => ({ reg, href: `/checkout/${reg.payment!.id}` })),
  ];
  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const recentResults = perspective.slice(0, 4);
  const totalEvents = activeTournamentRegs.length + activeLeagueRegs.length + activeEventRegs.length;

  return (
    <>
      <PageHead
        eyebrow="Player dashboard"
        title={`Welcome back, ${user.firstName}.`}
        description="Your next match, entries and results in one quick view."
        actions={
          <>
            <Link href="/profile" className="btn btn-outline btn-sm">
              Edit profile
            </Link>
            <Link href="/tournaments" className="btn btn-primary btn-sm">
              <Search size={15} /> Find a tournament
            </Link>
          </>
        }
      />
      <Flash notice={notice} error={error} />

      {pendingPayments.length > 0 ? (
        <div className="alert alert-warning mb-3" style={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
          <span>
            <strong>{pendingPayments.length} entr{pendingPayments.length === 1 ? "y is" : "ies are"} waiting for payment.</strong> Your spot is held until checkout is complete.
          </span>
          <Link href={pendingPayments[0].href} className="btn btn-primary btn-sm">
            Complete payment <ArrowRight size={14} />
          </Link>
        </div>
      ) : null}

      <div className="stat-grid mb-3">
        <StatCard label="Upcoming matches" value={upcomingMatches.length} hint={upcomingMatches.length ? "Next match is on your schedule" : "No matches scheduled yet"} icon={<Swords />} tone="accent" />
        <StatCard label="Match record" value={`${wins}–${losses}`} hint={`${allCompleted.length} completed match${allCompleted.length === 1 ? "" : "es"} on ThirdShot`} icon={<Trophy />} />
        <StatCard label="Win rate" value={allCompleted.length ? `${winPct}%` : "—"} hint="Across tournament and league play" icon={<Users />} />
        <StatCard label="Active entries" value={totalEvents} hint={`${activeTournamentRegs.length} tournaments · ${activeLeagueRegs.length} leagues · ${activeEventRegs.length} club events`} icon={<CalendarDays />} tone="lime" />
      </div>

      <div className="detail-grid">
        <div className="detail-main">
          <div className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">Next up</span>
                <h3 style={{ marginTop: 3 }}>Your upcoming matches</h3>
              </div>
              <Link href="/my-matches" className="link-arrow">
                All matches <ArrowRight size={14} />
              </Link>
            </div>
            {upcomingMatches.length === 0 ? (
              <div className="empty" style={{ padding: "26px 18px" }}>
                <h3 style={{ fontSize: 17 }}>No matches on the schedule</h3>
                <p style={{ marginBottom: 12 }}>When a director generates a draw or assigns your court and time, it will show up here.</p>
                <Link href="/tournaments" className="btn btn-primary btn-sm">
                  Browse tournaments
                </Link>
              </div>
            ) : (
              <div className="stack-sm">
                {upcomingMatches.map((match) => {
                  const p = matchPerspective(match, user.id);
                  return (
                    <div className="match-item" key={match.id}>
                      <div className="match-time">
                        {match.scheduledAt ? fmtDate(match.scheduledAt, "day") : "TBD"}
                        <span>{match.scheduledAt ? fmtDateTime(match.scheduledAt).split(" · ")[1] : "Time TBA"}{match.court ? ` · ${match.court.name}` : ""}</span>
                      </div>
                      <div className="match-teams">
                        <div className="match-team-line">
                          <span>{teamName(p.myTeam)}</span>
                          <span className="tiny muted">You</span>
                        </div>
                        <div className="match-vs">vs</div>
                        <div className="match-team-line">
                          <span>{teamName(p.oppTeam)}</span>
                        </div>
                      </div>
                      <div className="match-meta">
                        <StatusBadge status={match.status} />
                        <Link href={eventLink(match)} className="link-arrow" style={{ fontSize: 12.5 }}>
                          Event <ArrowRight size={13} />
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">Entries</span>
                <h3 style={{ marginTop: 3 }}>My events</h3>
              </div>
              <div className="row-wrap">
                <Link href="/my-tournaments" className="link-arrow">
                  Tournaments <ArrowRight size={14} />
                </Link>
                <Link href="/my-leagues" className="link-arrow">
                  Leagues <ArrowRight size={14} />
                </Link>
              </div>
            </div>
            {activeTournamentRegs.length + activeLeagueRegs.length + activeEventRegs.length + waitlisted.length + waitlistedLeagues.length === 0 ? (
              <div className="empty" style={{ padding: "26px 18px" }}>
                <h3 style={{ fontSize: 17 }}>You have not registered for an event yet</h3>
                <p style={{ marginBottom: 12 }}>Find an upcoming tournament, league or club event that fits your level and schedule.</p>
                <div className="row-wrap" style={{ justifyContent: "center" }}>
                  <Link href="/tournaments" className="btn btn-primary btn-sm">
                    Tournaments
                  </Link>
                  <Link href="/leagues" className="btn btn-outline btn-sm">
                    Leagues
                  </Link>
                </div>
              </div>
            ) : (
              <div className="mini-list">
                {activeTournamentRegs.slice(0, 3).map((reg) => (
                  <div className="mini-item" key={reg.id}>
                    <div className="mini-item-icon">
                      <Trophy size={15} />
                    </div>
                    <div className="mini-item-main">
                      <strong>
                        <Link href={`/tournaments/${reg.tournament.slug}`}>{reg.tournament.name}</Link>
                      </strong>
                      <span>
                        {reg.division.name} · {teamName(reg.team)} · {fmtDateRangeCompact(reg.tournament.startDate, reg.tournament.endDate)}
                      </span>
                    </div>
                    <div className="mini-item-side">
                      <StatusBadge status={reg.status} />
                      {reg.status === "PENDING_PAYMENT" && reg.payment ? (
                        <div className="mt-1">
                          <Link href={`/checkout/${reg.payment.id}`} className="btn btn-primary btn-sm">
                            Pay {money(reg.payment.amountCents)}
                          </Link>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ))}
                {activeLeagueRegs.slice(0, 3).map((reg) => (
                  <div className="mini-item" key={reg.id}>
                    <div className="mini-item-icon">
                      <Users size={15} />
                    </div>
                    <div className="mini-item-main">
                      <strong>
                        <Link href={`/leagues/${reg.league.slug}`}>{reg.league.name}</Link>
                      </strong>
                      <span>
                        {reg.division.name} · {teamName(reg.team)} · {fmtDateRangeCompact(reg.league.startDate, reg.league.endDate)}
                      </span>
                    </div>
                    <div className="mini-item-side">
                      <StatusBadge status={reg.status} />
                      {reg.status === "PENDING_PAYMENT" && reg.payment ? (
                        <div className="mt-1">
                          <Link href={`/checkout/${reg.payment.id}`} className="btn btn-primary btn-sm">
                            Pay {money(reg.payment.amountCents)}
                          </Link>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ))}
                {activeEventRegs.slice(0, 3).map((reg) => (
                  <div className="mini-item" key={reg.id}>
                    <div className="mini-item-icon">
                      <CalendarDays size={15} />
                    </div>
                    <div className="mini-item-main">
                      <strong>
                        <Link href={`/events/${reg.event.id}`}>{reg.event.title}</Link>
                      </strong>
                      <span>Club event · {fmtDateTime(reg.event.startsAt)}</span>
                    </div>
                    <div className="mini-item-side">
                      <StatusBadge status={reg.status} />
                      {reg.status === "PENDING_PAYMENT" && reg.payment ? (
                        <div className="mt-1">
                          <Link href={`/checkout/${reg.payment.id}`} className="btn btn-primary btn-sm">
                            Pay {money(reg.payment.amountCents)}
                          </Link>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ))}
                {waitlisted.map((reg) => (
                  <div className="mini-item" key={reg.id}>
                    <div className="mini-item-icon">
                      <CalendarDays size={15} />
                    </div>
                    <div className="mini-item-main">
                      <strong>
                        <Link href={`/tournaments/${reg.tournament.slug}`}>{reg.tournament.name}</Link>
                      </strong>
                      <span>{reg.division.name} · {teamName(reg.team)} · Waitlisted — no payment due</span>
                    </div>
                    <div className="mini-item-side">
                      <StatusBadge status="WAITLISTED" />
                    </div>
                  </div>
                ))}
                {waitlistedLeagues.map((reg) => (
                  <div className="mini-item" key={reg.id}>
                    <div className="mini-item-icon">
                      <Users size={15} />
                    </div>
                    <div className="mini-item-main">
                      <strong>
                        <Link href={`/leagues/${reg.league.slug}`}>{reg.league.name}</Link>
                      </strong>
                      <span>{reg.division.name} · {teamName(reg.team)} · Waitlisted — no payment due</span>
                    </div>
                    <div className="mini-item-side">
                      <StatusBadge status="WAITLISTED" />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">Results</span>
                <h3 style={{ marginTop: 3 }}>Recent match results</h3>
              </div>
              <Link href="/my-matches" className="link-arrow">
                Full history <ArrowRight size={14} />
              </Link>
            </div>
            {recentResults.length === 0 ? (
              <p className="small muted">No completed matches yet. Your results will appear here as soon as a director posts them.</p>
            ) : (
              <div className="mini-list">
                {recentResults.map(({ match, won, myTeam, oppTeam, myGamesWon, oppGamesWon }) => (
                  <div className="mini-item" key={match.id}>
                    <Badge tone={won ? "green" : "red"}>{won ? "Win" : "Loss"}</Badge>
                    <div className="mini-item-main">
                      <strong>{teamName(myTeam)} vs {teamName(oppTeam)}</strong>
                      <span>
                        {match.tournament ? match.tournament.name : match.league ? match.league.name : "Match"} · {match.completedAt ? fmtDate(match.completedAt, "short") : ""}
                      </span>
                    </div>
                    <div className="mini-item-side">
                      <strong>{myGamesWon}–{oppGamesWon}</strong>
                      <span>Games</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <aside className="detail-side">
          <div className="side-box">
            <div className="row" style={{ alignItems: "flex-start" }}>
              <Avatar person={user} size="lg" />
              <div className="grow">
                <strong style={{ display: "block", fontFamily: "var(--font-display)", fontSize: 19, letterSpacing: "-0.02em" }}>{fullName(user)}</strong>
                <span className="small muted">@{user.username}{user.profile?.city ? ` · ${user.profile.city}, ${user.profile.state || ""}` : ""}</span>
              </div>
              <Link href="/profile" className="btn btn-outline btn-sm">
                Edit
              </Link>
            </div>
            <p className="small muted mt-2" style={{ lineHeight: 1.5 }}>{user.profile?.headline || "Add a short headline so players know your game."}</p>
            <div className="rating-grid mt-3">
              <div className="rating-box">
                <span>{duprConn ? "DUPR doubles" : "Club doubles"}</span>
                <strong>{(duprConn ? duprConn.doublesRating : user.profile?.duprDoubles)?.toFixed(2) ?? "—"}</strong>
              </div>
              <div className="rating-box">
                <span>{duprConn ? "DUPR singles" : "Club singles"}</span>
                <strong>{(duprConn ? duprConn.singlesRating : user.profile?.duprSingles)?.toFixed(2) ?? "—"}</strong>
              </div>
              <div className="rating-box">
                <span>Skill</span>
                <strong>{user.profile?.skillLevel || "—"}</strong>
              </div>
            </div>
            <Link href={`/players/${user.username}`} className="btn btn-outline btn-sm btn-block mt-3">
              View public profile
            </Link>
          </div>

          <div className="side-box">
            <div className="card-head" style={{ marginBottom: 8 }}>
              <div>
                <span className="eyebrow">Inbox</span>
                <h3 style={{ marginTop: 3 }}>Notifications {unreadCount > 0 ? <span className="badge badge-amber">{unreadCount} new</span> : null}</h3>
              </div>
              <Link href="/notifications" className="link-arrow">
                All <ArrowRight size={14} />
              </Link>
            </div>
            {notifications.length === 0 ? (
              <p className="small muted">No notifications yet.</p>
            ) : (
              <div className="mini-list">
                {notifications.map((n) => (
                  <Link href={n.link || "/notifications"} key={n.id} className="mini-item" style={{ alignItems: "flex-start", padding: "9px 0" }}>
                    <div className="mini-item-icon" style={{ width: 28, height: 28, background: n.isRead ? "#f0f2ee" : "var(--lime)", color: n.isRead ? "var(--muted)" : "var(--lime-ink)" }}>
                      <Bell size={13} />
                    </div>
                    <div className="mini-item-main">
                      <strong style={{ whiteSpace: "normal" }}>{n.title}</strong>
                      <span style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{n.body}</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div className="side-box">
            <div className="card-head" style={{ marginBottom: 8 }}>
              <div>
                <span className="eyebrow">Suggested</span>
                <h3 style={{ marginTop: 3 }}>Open tournaments</h3>
              </div>
              <Link href="/tournaments" className="link-arrow">
                All <ArrowRight size={14} />
              </Link>
            </div>
            {suggested.length === 0 ? (
              <p className="small muted">You are registered for every open tournament right now. Nice.</p>
            ) : (
              <div className="mini-list">
                {suggested.map((t) => (
                  <Link href={`/tournaments/${t.slug}`} key={t.id} className="mini-item">
                    <div className="mini-item-icon">
                      <Trophy size={15} />
                    </div>
                    <div className="mini-item-main">
                      <strong>{t.name}</strong>
                      <span>{fmtDateRangeCompact(t.startDate, t.endDate)} · {t.city}, {t.state}</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
            <Link href="/manage/clubs/new" className="btn btn-outline btn-sm btn-block mt-2">
              <Plus size={14} /> Host your own event
            </Link>
          </div>
        </aside>
      </div>
    </>
  );
}
