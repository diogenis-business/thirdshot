import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  CalendarDays,
  CreditCard,
  ExternalLink,
  ListChecks,
  MapPin,
  Plus,
  Settings,
  ShieldCheck,
  Trophy,
  Users,
} from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getClubWorkspace } from "@/lib/club-context";
import { CLUB_PLANS, type PlanKey } from "@/lib/constants";
import { fmtDate, fmtDateTime, fullName, money, toneForStatus } from "@/lib/format";
import { Badge, ClubMark, Flash, PageHead, StatCard, StatusBadge, firstParam } from "@/components/ui";
import { ClubTabs } from "@/components/app/ManageNav";

export const metadata = { title: "Club workspace" };

export default async function ClubWorkspacePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const user = await requireUser("/manage/club");
  const { active, perms } = await getClubWorkspace(user);
  if (!active || !perms) redirect("/manage");

  const clubId = active.club.id;
  const now = new Date();
  const [membersCounts, upcomingEventCount, tournamentCount, leagueCount, subscription, upcomingEvents, recentMembers, tournaments, leagues] = await Promise.all([
    prisma.clubMembership.count({ where: { clubId, status: "ACTIVE" } }),
    prisma.clubEvent.count({ where: { clubId, startsAt: { gte: now }, published: true } }),
    prisma.tournament.count({ where: { clubId } }),
    prisma.league.count({ where: { clubId } }),
    prisma.subscription.findFirst({ where: { clubId }, orderBy: { createdAt: "desc" } }),
    prisma.clubEvent.findMany({ where: { clubId, startsAt: { gte: now } }, orderBy: { startsAt: "asc" }, take: 4, include: { _count: { select: { registrations: { where: { status: "CONFIRMED" } } } } } }),
    prisma.clubMembership.findMany({ where: { clubId }, orderBy: { joinedAt: "desc" }, take: 5, include: { user: { select: { firstName: true, lastName: true, username: true, profile: { select: { avatarUrl: true } } } } } }),
    prisma.tournament.findMany({ where: { clubId }, orderBy: { startDate: "desc" }, take: 4, select: { id: true, name: true, status: true, startDate: true } }),
    prisma.league.findMany({ where: { clubId }, orderBy: { startDate: "desc" }, take: 4, select: { id: true, name: true, status: true, startDate: true } }),
  ]);
  const planKey = (subscription?.plan || "STARTER") as PlanKey;
  const plan = CLUB_PLANS[planKey] ?? CLUB_PLANS.STARTER;

  const quickCards = [
    perms.canManageEvents ? { href: "/manage/club/events", icon: <CalendarDays />, title: "Club events", sub: "Open play, socials, clinics" } : null,
    perms.canManageMembers ? { href: "/manage/club/members", icon: <Users />, title: "Members & staff", sub: "Roles and permissions" } : null,
    perms.canManageCourts ? { href: "/manage/club/courts", icon: <MapPin />, title: "Courts", sub: "Names, surfaces, status" } : null,
    perms.canManageTournaments ? { href: "/manage/tournaments", icon: <Trophy />, title: "Tournaments", sub: "Draws, brackets, scoring" } : null,
    perms.canManageLeagues ? { href: "/manage/leagues", icon: <ListChecks />, title: "Leagues", sub: "Seasons, sessions, standings" } : null,
    perms.canManageClub ? { href: "/manage/club/settings", icon: <Settings />, title: "Club settings", sub: "Profile, public page, plan" } : null,
  ].filter(Boolean) as Array<{ href: string; icon: React.ReactNode; title: string; sub: string }>;

  return (
    <>
      <PageHead
        eyebrow="Club workspace"
        title={active.club.name}
        description={`${active.club.city}, ${active.club.state} · ${active.club.email} · Your access: ${active.membership ? `${active.membership.role.toLowerCase()}${active.membership.title ? ` (${active.membership.title})` : ""}` : "platform admin"}`}
        actions={
          <>
            <Link href={`/clubs/${active.club.slug}`} className="btn btn-outline btn-sm" target="_blank">
              <ExternalLink size={14} /> Public club page
            </Link>
            {perms.canManageClub ? (
              <Link href="/manage/club/settings" className="btn btn-primary btn-sm">
                <Settings size={14} /> Edit club
              </Link>
            ) : null}
          </>
        }
      />
      <ClubTabs active="overview" />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="stat-grid mb-3">
        <StatCard label="Active members" value={membersCounts} hint="Owners, staff and players" icon={<Users />} tone="accent" />
        <StatCard label="Upcoming events" value={upcomingEventCount} hint="Published on the public calendar" icon={<CalendarDays />} />
        <StatCard label="Tournaments & leagues" value={tournamentCount + leagueCount} hint={`${tournamentCount} tournaments · ${leagueCount} leagues`} icon={<Trophy />} tone="lime" />
        <StatCard label="Current plan" value={plan.name.replace("Club ", "")} hint={subscription ? `${subscription.status.toLowerCase()}${subscription.currentPeriodEnd ? ` · renews ${fmtDate(subscription.currentPeriodEnd, "short")}` : ""}` : "No subscription record"} icon={<CreditCard />} />
      </div>

      {quickCards.length > 0 ? (
        <div className="quick-grid mb-3">
          {quickCards.map((c) => (
            <Link href={c.href} className="quick-card" key={c.href}>
              {c.icon} {c.title} <span>{c.sub}</span>
            </Link>
          ))}
        </div>
      ) : null}

      <div className="detail-grid">
        <div className="detail-main">
          <div className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">Calendar</span>
                <h3 style={{ marginTop: 3 }}>Upcoming club events</h3>
              </div>
              {perms.canManageEvents ? (
                <Link href="/manage/club/events" className="link-arrow">
                  Manage events <ArrowRight size={14} />
                </Link>
              ) : null}
            </div>
            {upcomingEvents.length === 0 ? (
              <div className="empty" style={{ padding: "22px 12px" }}>
                <h3 style={{ fontSize: 17 }}>No upcoming events</h3>
                <p style={{ marginBottom: 12 }}>Open play, socials and clinics are a great way to keep members active between tournaments.</p>
                {perms.canManageEvents ? (
                  <Link href="/manage/club/events" className="btn btn-primary btn-sm">
                    <Plus size={14} /> Add a club event
                  </Link>
                ) : null}
              </div>
            ) : (
              <div className="mini-list">
                {upcomingEvents.map((e) => (
                  <Link href="/manage/club/events" key={e.id} className="mini-item">
                    <div className="mini-item-icon">
                      <CalendarDays size={15} />
                    </div>
                    <div className="mini-item-main">
                      <strong>{e.title}</strong>
                      <span>{fmtDateTime(e.startsAt)} · {e.venue || active.club.name} · {e._count.registrations}{e.capacity ? ` / ${e.capacity}` : ""} signed up{e.feeCents ? ` · ${money(e.feeCents)}` : " · Free"}</span>
                    </div>
                    <div className="mini-item-side">
                      <Badge tone={e.published ? "green" : "amber"}>{e.published ? "Published" : "Hidden"}</Badge>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-2">
            <div className="card card-pad">
              <div className="card-head">
                <div>
                  <span className="eyebrow">Competition</span>
                  <h3 style={{ marginTop: 3 }}>Tournaments</h3>
                </div>
                {perms.canManageTournaments ? <Link href="/manage/tournaments" className="link-arrow">All <ArrowRight size={14} /></Link> : null}
              </div>
              {tournaments.length === 0 ? (
                <p className="small muted">No tournaments yet.</p>
              ) : (
                <div className="mini-list">
                  {tournaments.map((t) => (
                    <Link href={`/manage/tournaments/${t.id}`} key={t.id} className="mini-item">
                      <div className="mini-item-icon"><Trophy size={15} /></div>
                      <div className="mini-item-main">
                        <strong>{t.name}</strong>
                        <span>{fmtDate(t.startDate, "short")}</span>
                      </div>
                      <div className="mini-item-side"><StatusBadge status={t.status} /></div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
            <div className="card card-pad">
              <div className="card-head">
                <div>
                  <span className="eyebrow">Competition</span>
                  <h3 style={{ marginTop: 3 }}>Leagues</h3>
                </div>
                {perms.canManageLeagues ? <Link href="/manage/leagues" className="link-arrow">All <ArrowRight size={14} /></Link> : null}
              </div>
              {leagues.length === 0 ? (
                <p className="small muted">No leagues yet.</p>
              ) : (
                <div className="mini-list">
                  {leagues.map((l) => (
                    <Link href={`/manage/leagues/${l.id}`} key={l.id} className="mini-item">
                      <div className="mini-item-icon"><ListChecks size={15} /></div>
                      <div className="mini-item-main">
                        <strong>{l.name}</strong>
                        <span>{fmtDate(l.startDate, "short")}</span>
                      </div>
                      <div className="mini-item-side"><StatusBadge status={l.status} /></div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <aside className="detail-side">
          <div className="side-box">
            <span className="eyebrow">Public page preview</span>
            <div className="row mt-2" style={{ alignItems: "flex-start" }}>
              <ClubMark club={active.club} size="lg" />
              <div className="grow">
                <strong style={{ display: "block", fontFamily: "var(--font-display)", fontSize: 19, letterSpacing: "-0.02em" }}>{active.club.name}</strong>
                <span className="small muted">{active.club.city}, {active.club.state}</span>
              </div>
              <Badge tone={active.club.isPublished ? "green" : "amber"}>{active.club.isPublished ? "Live" : "Hidden"}</Badge>
            </div>
            <p className="small muted mt-2" style={{ lineHeight: 1.55 }}>{active.club.description}</p>
            <div className="stack-sm mt-2 small muted">
              <span>{active.club.address}, {active.club.city}, {active.club.state} {active.club.zip}</span>
              {active.club.website ? <span>{active.club.website}</span> : null}
              <span>Member since {fmtDate(active.club.createdAt, "month")}</span>
            </div>
            <Link href={`/clubs/${active.club.slug}`} className="btn btn-outline btn-sm btn-block mt-3" target="_blank">
              Open public page
            </Link>
          </div>

          <div className="side-box">
            <span className="eyebrow">Subscription</span>
            <h3 style={{ marginTop: 4 }}>{plan.name}</h3>
            <p className="small muted mt-1" style={{ lineHeight: 1.5 }}>{plan.blurb}</p>
            <div className="price-row">
              <span>Status</span>
              <strong><StatusBadge status={subscription?.status || "ACTIVE"} /></strong>
            </div>
            <div className="price-row">
              <span>Billing</span>
              <strong>{subscription?.billingInterval === "YEARLY" ? "Yearly" : "Monthly"}</strong>
            </div>
            <div className="price-row">
              <span>Current period ends</span>
              <strong>{subscription?.currentPeriodEnd ? fmtDate(subscription.currentPeriodEnd, "short") : "—"}</strong>
            </div>
            <div className="price-row total">
              <span>Recurring amount</span>
              <strong>{money(subscription?.amountCents ?? 0)}{subscription?.amountCents ? <span className="tiny muted"> / {subscription?.billingInterval === "YEARLY" ? "yr" : "mo"}</span> : null}</strong>
            </div>
            {perms.canManageClub ? (
              <Link href="/manage/club/settings#plan" className="btn btn-outline btn-sm btn-block mt-2">
                <CreditCard size={14} /> Change plan
              </Link>
            ) : null}
          </div>

          <div className="side-box">
            <span className="eyebrow">Your permissions</span>
            <h3 style={{ marginTop: 4 }}>What you can manage</h3>
            <div className="pill-row mt-2">
              {perms.canManageClub ? <Badge tone="green">Club settings</Badge> : null}
              {perms.canManageMembers ? <Badge tone="green">Members &amp; staff</Badge> : null}
              {perms.canManageCourts ? <Badge tone="green">Courts</Badge> : null}
              {perms.canManageEvents ? <Badge tone="green">Club events</Badge> : null}
              {perms.canManageTournaments ? <Badge tone="green">Tournaments</Badge> : null}
              {perms.canManageLeagues ? <Badge tone="green">Leagues</Badge> : null}
            </div>
            <p className="tiny muted mt-2">
              <ShieldCheck size={12} style={{ display: "inline", verticalAlign: "-1px" }} /> Access is checked on every action, not just in this menu.
            </p>
          </div>

          <div className="side-box">
            <span className="eyebrow">Newest members</span>
            <div className="mini-list mt-1">
              {recentMembers.length === 0 ? <p className="small muted">No members yet.</p> : recentMembers.map((m) => (
                <div className="mini-item" key={m.id} style={{ padding: "8px 0" }}>
                  <div className="mini-item-main">
                    <strong style={{ whiteSpace: "normal" }}>{fullName(m.user)}</strong>
                    <span>@{m.user.username} · joined {fmtDate(m.joinedAt, "short")}</span>
                  </div>
                  <div className="mini-item-side">
                    <Badge tone={toneForStatus(m.status)}>{m.role === "OWNER" ? "Owner" : m.role === "ADMIN" ? "Admin" : m.role === "STAFF" ? "Staff" : "Member"}</Badge>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}
