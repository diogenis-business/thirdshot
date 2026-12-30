import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowRight,
  CalendarDays,
  Car,
  Clock,
  Mail,
  MapPin,
  Navigation,
  Phone,
  Trophy,
  Users,
} from "lucide-react";
import { prisma } from "@/lib/db";
import { fmtDate, fmtDateRangeCompact, fmtTime, fullName, label as pretty, money } from "@/lib/format";
import { disciplineRating, disciplineReliability } from "@/lib/ratings";
import { ratingSourceMode } from "@/lib/dupr";
import { Avatar, Badge, ClubMark, EmptyState, StatusBadge, Tabs, firstParam } from "@/components/ui";
import { LeagueCard, TournamentCard, type PublicLeagueCard, type PublicTournamentCard } from "@/components/site/EventCards";
import { ShareButton } from "@/components/client/ShareButton";
import { CalendarSubscribe } from "@/components/client/CalendarSubscribe";

export const metadata = { title: "Club profile" };

type TabKey = "overview" | "tournaments" | "leagues" | "events" | "members";

const tournamentInclude = {
  club: { select: { name: true, slug: true } },
  divisions: { select: { entryFeeCents: true } },
  _count: { select: { registrations: true } },
} as const;

const leagueInclude = {
  club: { select: { name: true, slug: true } },
  divisions: { select: { teamSize: true }, orderBy: { sortOrder: "asc" as const } },
  _count: { select: { registrations: true } },
} as const;

export default async function ClubDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const tabParam = firstParam(sp.tab);
  const tab: TabKey = tabParam === "tournaments" || tabParam === "leagues" || tabParam === "events" || tabParam === "members" ? tabParam : "overview";

  const club = await prisma.club.findUnique({
    where: { slug },
    include: {
      courts: { orderBy: { name: "asc" } },
      memberships: {
        where: { status: "ACTIVE" },
        include: {
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              username: true,
              createdAt: true,
              profile: { select: { avatarUrl: true, duprDoubles: true, duprSingles: true, duprReliability: true, skillLevel: true, city: true, state: true, headline: true } },
              duprConnection: { select: { doublesRating: true, singlesRating: true, doublesReliability: true, singlesReliability: true } },
            },
          },
        },
      },
      tournaments: {
        where: { status: { in: ["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS", "COMPLETED"] } },
        orderBy: { startDate: "desc" },
        include: tournamentInclude,
      },
      leagues: {
        where: { status: { in: ["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS", "COMPLETED"] } },
        orderBy: { startDate: "desc" },
        include: leagueInclude,
      },
      events: {
        where: { published: true },
        orderBy: { startsAt: "asc" },
        include: { _count: { select: { registrations: { where: { status: { not: "CANCELLED" } } } } } },
      },
      _count: { select: { courts: true, memberships: { where: { status: "ACTIVE" } }, tournaments: true, leagues: true } },
    },
  });
  if (!club || !club.isPublished) notFound();

  const now = new Date();
  const base = `/clubs/${club.slug}`;
  const tabHref = (t: TabKey) => `${base}${t === "overview" ? "" : `?tab=${t}`}`;
  type ClubMemberUser = (typeof club.memberships)[number]["user"];
  const doublesOf = (u: ClubMemberUser) => disciplineRating({ dupr: u.duprConnection, profile: u.profile }, "DOUBLES");
  const singlesOf = (u: ClubMemberUser) => disciplineRating({ dupr: u.duprConnection, profile: u.profile }, "SINGLES");
  const doublesReliabilityOf = (u: ClubMemberUser) => disciplineReliability({ dupr: u.duprConnection, profile: u.profile }, "DOUBLES");
  const ratingSource = ratingSourceMode();
  const membersRatingHint =
    ratingSource === "dupr"
      ? "Ratings are the official DUPR ratings from connected DUPR accounts."
      : ratingSource === "demo"
        ? "Demo club ratings are shown. The demo site does not call DUPR."
        : "DUPR is off, so official DUPR ratings are hidden. Club ratings stay on player profiles.";
  const leaderboardRatingLabel = ratingSource === "dupr" ? "Doubles DUPR" : ratingSource === "demo" ? "Demo club doubles" : "Club doubles";
  const leaderboardEmptyText =
    ratingSource === "dupr"
      ? "Members with a connected DUPR account and a doubles rating appear on the club leaderboard."
      : ratingSource === "demo"
        ? "Members with a doubles club rating appear on the club leaderboard."
        : "DUPR is off, so the club leaderboard has no ratings.";
  const activeMembers = club.memberships.filter((m) => m.role === "MEMBER");
  const leaderboard = [...activeMembers]
    .filter((m) => doublesOf(m.user) != null)
    .sort((a, b) => (doublesOf(b.user) || 0) - (doublesOf(a.user) || 0))
    .slice(0, 5);
  const membersSorted = [...club.memberships].sort((a, b) => {
    const order: Record<string, number> = { OWNER: 0, ADMIN: 1, STAFF: 2, MEMBER: 3 };
    const roleDiff = (order[a.role] ?? 9) - (order[b.role] ?? 9);
    if (roleDiff !== 0) return roleDiff;
    return (doublesOf(b.user) || 0) - (doublesOf(a.user) || 0) || fullName(a.user).localeCompare(fullName(b.user));
  });
  const upcomingTournaments = club.tournaments.filter((t) => t.endDate >= now && t.status !== "COMPLETED");
  const upcomingEvents = club.events.filter((e) => e.endsAt >= now);
  const pastEvents = club.events.filter((e) => e.endsAt < now);

  const eventCard = (event: (typeof club.events)[number]) => {
    const start = new Date(event.startsAt);
    const full = event.capacity != null && event._count.registrations >= event.capacity;
    return (
      <article className="event-card" key={event.id}>
        <div className="event-card-top">
          <div className="date-tile" aria-hidden="true">
            <strong>{start.getUTCDate()}</strong>
            <span>{fmtDate(start, "monthDay").split(" ")[0]}</span>
          </div>
          <Badge tone="neutral">{pretty(event.type)}</Badge>
        </div>
        <div className="event-card-body">
          <div className="event-card-kicker">
            <MapPin /> {club.name} · {club.city}, {club.state}
          </div>
          <h3>
            <Link href={`/events/${event.id}`}>{event.title}</Link>
          </h3>
          <p>{event.description}</p>
          <div className="event-card-meta">
            <span>
              <CalendarDays /> {fmtDate(event.startsAt, "day")} · {fmtTime(event.startsAt)}
            </span>
            <span>
              <Users /> {event._count.registrations}
              {event.capacity ? ` / ${event.capacity}` : ""} registered
            </span>
          </div>
        </div>
        <div className="event-card-foot">
          <span className="price">{event.feeCents === 0 ? "Free" : <>Entry <strong>{money(event.feeCents)}</strong></>}</span>
          <Link href={`/events/${event.id}`} className="link-arrow">
            {event.registrationOpen && !full ? "Register" : "Details"} <ArrowRight size={14} />
          </Link>
        </div>
      </article>
    );
  };

  return (
    <>
      <section className="page-hero">
        <div className="wrap">
          <div className="hero-top">
            <div className="breadcrumb breadcrumb-light">
              <Link href="/clubs">Clubs</Link>
              <span>/</span>
              <span className="current">{club.name}</span>
            </div>
            <ShareButton title={club.name} />
          </div>
          <div className="row" style={{ alignItems: "flex-start", gap: 18 }}>
            <ClubMark club={club} size="lg" />
            <div className="grow">
              <h1 style={{ marginTop: 0 }}>{club.name}</h1>
              <p>{club.description}</p>
            </div>
          </div>
          <div className="page-hero-stats">
            <div>
              <strong>{club._count.courts}</strong>
              <span>Courts</span>
            </div>
            <div>
              <strong>{club._count.memberships}</strong>
              <span>Members</span>
            </div>
            <div>
              <strong>{club.foundedYear || "—"}</strong>
              <span>Founded</span>
            </div>
            <div>
              <strong>{club.city}, {club.state}</strong>
              <span>Location</span>
            </div>
          </div>
        </div>
      </section>

      <div className="wrap overlap-top">
        <Tabs
          tabs={[
            { href: tabHref("overview"), label: "Overview", active: tab === "overview" },
            { href: tabHref("tournaments"), label: "Tournaments", count: club.tournaments.length, active: tab === "tournaments" },
            { href: tabHref("leagues"), label: "Leagues", count: club.leagues.length, active: tab === "leagues" },
            { href: tabHref("events"), label: "Events", count: club.events.length, active: tab === "events" },
            { href: tabHref("members"), label: "Members", count: club._count.memberships, active: tab === "members" },
          ]}
        />

        {tab === "overview" ? (
          <div className="detail-grid">
            <div className="detail-main">
              <div className="card card-pad-lg">
                <span className="eyebrow">About the club</span>
                <h2 style={{ fontSize: 26, margin: "5px 0 13px" }}>{club.name}</h2>
                {club.photos.length > 0 ? (
                  <div className="club-gallery">
                    {club.photos.map((url, index) => (
                      <a key={url} href={url} target="_blank" rel="noopener noreferrer" aria-label={`${club.name} photo ${index + 1}`}>
                        <img src={url} alt={`${club.name} photo ${index + 1}`} loading={index === 0 ? "eager" : "lazy"} />
                      </a>
                    ))}
                  </div>
                ) : null}
                <div className="prose">
                  {(club.about || club.description).split(/\n{2,}/).filter(Boolean).map((p, i) => (
                    <p key={i}>{p}</p>
                  ))}
                </div>
              </div>

              {club.hours || club.parkingInfo || club.directionsInfo ? (
                <div className="card card-pad-lg">
                  <span className="eyebrow">Plan your visit</span>
                  <h2 style={{ fontSize: 24, margin: "5px 0 13px" }}>Hours, parking &amp; directions</h2>
                  <div className="visit-grid">
                    {club.hours ? (
                      <div className="visit-block">
                        <div className="visit-head"><Clock size={15} /> Opening hours</div>
                        <p className="visit-text">{club.hours}</p>
                      </div>
                    ) : null}
                    {club.parkingInfo ? (
                      <div className="visit-block">
                        <div className="visit-head"><Car size={15} /> Parking</div>
                        <p className="visit-text">{club.parkingInfo}</p>
                      </div>
                    ) : null}
                    {club.directionsInfo ? (
                      <div className="visit-block visit-wide">
                        <div className="visit-head"><Navigation size={15} /> Directions</div>
                        <p className="visit-text">{club.directionsInfo}</p>
                      </div>
                    ) : null}
                  </div>
                  <a
                    className="btn btn-outline btn-sm mt-3"
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${club.address}, ${club.city}, ${club.state} ${club.zip}`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <MapPin size={14} /> Open in Maps
                  </a>
                </div>
              ) : null}

              <div className="grid grid-2">
                <div className="card card-pad">
                  <div className="card-head">
                    <div>
                      <span className="eyebrow">Courts</span>
                      <h3 style={{ marginTop: 3 }}>{club.courts.length} courts on site</h3>
                    </div>
                  </div>
                  <div className="pill-row">
                    {club.courts.map((court) => (
                      <Badge key={court.id} tone={court.status === "ACTIVE" ? "green" : court.status === "MAINTENANCE" ? "amber" : "red"}>
                        {court.name} · {court.indoor ? "Indoor" : "Outdoor"}
                      </Badge>
                    ))}
                  </div>
                  <p className="small muted mt-2">
                    {club.courts.filter((c) => c.status === "ACTIVE").length} courts are currently active. Court surfaces include cushioned and acrylic hard courts.
                  </p>
                </div>
                <div className="card card-pad">
                  <div className="card-head">
                    <div>
                      <span className="eyebrow">Coming up</span>
                      <h3 style={{ marginTop: 3 }}>Next at {club.name}</h3>
                    </div>
                    <Link href={tabHref("events")} className="link-arrow">
                      All events <ArrowRight size={14} />
                    </Link>
                  </div>
                  {upcomingEvents.length === 0 && upcomingTournaments.length === 0 ? (
                    <p className="small muted">Nothing on the calendar right now. Check back soon or follow the club&apos;s organizers.</p>
                  ) : (
                    <div className="mini-list">
                      {upcomingTournaments.slice(0, 2).map((t) => (
                        <Link href={`/tournaments/${t.slug}`} key={t.id} className="mini-item">
                          <div className="mini-item-icon">
                            <Trophy size={15} />
                          </div>
                          <div className="mini-item-main">
                            <strong>{t.name}</strong>
                            <span>{fmtDateRangeCompact(t.startDate, t.endDate)} · {t._count.registrations} entries</span>
                          </div>
                          <div className="mini-item-side">
                            <StatusBadge status={t.status} />
                          </div>
                        </Link>
                      ))}
                      {upcomingEvents.slice(0, 3).map((e) => (
                        <Link href={`/events/${e.id}`} key={e.id} className="mini-item">
                          <div className="mini-item-icon">
                            <CalendarDays size={15} />
                          </div>
                          <div className="mini-item-main">
                            <strong>{e.title}</strong>
                            <span>{fmtDate(e.startsAt, "day")} · {fmtTime(e.startsAt)}</span>
                          </div>
                          <div className="mini-item-side">
                            <strong>{e.feeCents === 0 ? "Free" : money(e.feeCents)}</strong>
                            <span>{e._count.registrations}{e.capacity ? `/${e.capacity}` : ""} in</span>
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="card card-pad">
                <div className="card-head">
                  <div>
                    <span className="eyebrow">Club leaderboard</span>
                    <h3 style={{ marginTop: 3 }}>Top rated members</h3>
                  </div>
                  <Link href={tabHref("members")} className="link-arrow">
                    See all players <ArrowRight size={14} />
                  </Link>
                </div>
                {leaderboard.length === 0 ? (
                  <p className="small muted">{leaderboardEmptyText}</p>
                ) : (
                  <div className="mini-list">
                    {leaderboard.map((m, i) => (
                      <Link href={`/players/${m.user.username}`} key={m.id} className="mini-item">
                        <span className={`rank-num${i === 0 ? " top" : ""}`}>{i + 1}</span>
                        <Avatar person={m.user} size="sm" />
                        <div className="mini-item-main">
                          <strong>{fullName(m.user)}</strong>
                          <span>{m.user.profile?.city || club.city}, {m.user.profile?.state || club.state} · @{m.user.username}</span>
                        </div>
                        <div className="mini-item-side">
                          <strong>{doublesOf(m.user)?.toFixed(2)}</strong>
                          <span>{leaderboardRatingLabel}</span>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <aside className="detail-side">
              <div className="side-box">
                <span className="eyebrow">Visit the club</span>
                <h3 style={{ marginTop: 5 }}>{club.name}</h3>
                <div className="stack-sm mt-2 small">
                  <div className="row" style={{ alignItems: "flex-start" }}>
                    <MapPin size={15} className="muted" style={{ marginTop: 2 }} />
                    <span>{club.address}, {club.city}, {club.state} {club.zip}</span>
                  </div>
                  <div className="row">
                    <Phone size={15} className="muted" /> <span>{club.phone || "Phone not listed"}</span>
                  </div>
                  <div className="row">
                    <Mail size={15} className="muted" /> <a className="link" href={`mailto:${club.email}`}>{club.email}</a>
                  </div>
                  <div className="row">
                    <Clock size={15} className="muted" /> <span>{club.courts.length} courts · {club.courts.filter((c) => c.indoor).length} indoor</span>
                  </div>
                </div>
                <div className="divider" />
                <CalendarSubscribe slug={club.slug} />
                <p className="tiny muted mt-1">
                  Adds this club&apos;s upcoming events, tournaments and leagues to your calendar app.
                </p>
                <div className="divider" />
                <p className="small muted" style={{ lineHeight: 1.55 }}>
                  Looking for a game at {club.name}? Browse the club&apos;s open tournaments and events, or contact the front desk about court times.
                </p>
              </div>
              {club.ownerId === club.ownerId && upcomingTournaments.length > 0 ? (
                <div className="side-box" style={{ background: "var(--lime)", borderColor: "transparent", color: "var(--lime-ink)" }}>
                  <span className="eyebrow" style={{ color: "#46551f" }}>Next tournament</span>
                  <h3 style={{ margin: "5px 0 5px" }}>{upcomingTournaments[0].name}</h3>
                  <p className="small" style={{ color: "#34421c" }}>{fmtDateRangeCompact(upcomingTournaments[0].startDate, upcomingTournaments[0].endDate)}</p>
                  <Link href={`/tournaments/${upcomingTournaments[0].slug}`} className="btn btn-primary btn-block mt-2">
                    View tournament <ArrowRight size={15} />
                  </Link>
                </div>
              ) : null}
            </aside>
          </div>
        ) : null}

        {tab === "tournaments" ? (
          club.tournaments.length === 0 ? (
            <EmptyState icon={<Trophy />} title="No public tournaments yet">This club has not published a tournament. Check the events tab for open play and socials.</EmptyState>
          ) : (
            <div className="grid grid-3">
              {(club.tournaments as PublicTournamentCard[]).map((t) => (
                <TournamentCard key={t.id} tournament={t} />
              ))}
            </div>
          )
        ) : null}

        {tab === "leagues" ? (
          club.leagues.length === 0 ? (
            <EmptyState icon={<Users />} title="No public leagues yet">This club has not published a league season. Check back soon.</EmptyState>
          ) : (
            <div className="grid grid-3">
              {(club.leagues as PublicLeagueCard[]).map((l) => (
                <LeagueCard key={l.id} league={l} />
              ))}
            </div>
          )
        ) : null}

        {tab === "events" ? (
          club.events.length === 0 ? (
            <EmptyState icon={<CalendarDays />} title="No public events yet">Open play, socials and clinics will appear here when the club publishes them.</EmptyState>
          ) : (
            <div className="stack-lg">
              <div>
                <div className="row-between mb-2">
                  <h2 style={{ fontSize: 24 }}>Upcoming events</h2>
                  <span className="small muted">{upcomingEvents.length} on the calendar</span>
                </div>
                {upcomingEvents.length === 0 ? (
                  <div className="card card-pad small muted">No upcoming events are open right now.</div>
                ) : (
                  <div className="grid grid-3">{upcomingEvents.map(eventCard)}</div>
                )}
              </div>
              {pastEvents.length > 0 ? (
                <div>
                  <h2 style={{ fontSize: 22, marginBottom: 10 }}>Past events</h2>
                  <div className="grid grid-3">{pastEvents.map(eventCard)}</div>
                </div>
              ) : null}
            </div>
          )
        ) : null}

        {tab === "members" ? (
          <div>
            <div className="row-between mb-2" style={{ flexWrap: "wrap" }}>
              <div>
                <span className="eyebrow">Member directory</span>
                <h2 style={{ fontSize: 24, marginTop: 3 }}>{club._count.memberships} active members</h2>
              </div>
              <span className="small muted">{membersRatingHint}</span>
            </div>
            {membersSorted.length === 0 ? (
              <EmptyState icon={<Users />} title="No members yet">Members appear here when they join through the club.</EmptyState>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Member</th>
                      <th>Role</th>
                      <th className="num">Doubles</th>
                      <th className="num">Singles</th>
                      <th>Rating reliability</th>
                      <th>Joined</th>
                    </tr>
                  </thead>
                  <tbody>
                    {membersSorted.map((m) => (
                      <tr key={m.id}>
                        <td>
                          <Link href={`/players/${m.user.username}`} className="table-person">
                            <Avatar person={m.user} size="sm" />
                            <span>
                              <strong>{fullName(m.user)}</strong>
                              <span>@{m.user.username}{m.user.profile?.city ? ` · ${m.user.profile.city}, ${m.user.profile.state || ""}` : ""}</span>
                            </span>
                          </Link>
                        </td>
                        <td>
                          <Badge tone={m.role === "OWNER" ? "lime" : m.role === "MEMBER" ? "neutral" : "green"}>{pretty(m.role)}{m.title ? ` · ${m.title}` : ""}</Badge>
                        </td>
                        <td className="num"><strong>{doublesOf(m.user)?.toFixed(2) ?? "—"}</strong></td>
                        <td className="num">{singlesOf(m.user)?.toFixed(2) ?? "—"}</td>
                        <td className="small muted">{doublesReliabilityOf(m.user) ? `${Math.round((doublesReliabilityOf(m.user) as number) * 100)}%` : "—"}</td>
                        <td className="small muted">{fmtDate(m.joinedAt, "short")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}

        <div style={{ height: 30 }} />
      </div>
    </>
  );
}
