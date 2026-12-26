import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  MapPin,
  Search,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
} from "lucide-react";
import { prisma } from "@/lib/db";
import { fmtDate, fmtDateRange, money } from "@/lib/format";
import { Avatar, Badge, ClubMark, SectionHead } from "@/components/ui";
import { LeagueCard, PublicEventBadge, TournamentCard, tournamentStartingCents, type PublicLeagueCard, type PublicTournamentCard } from "@/components/site/EventCards";
import DateField from "@/components/client/DateField";
import { SearchCellClicks } from "@/components/client/SearchCellClicks";
import LocationField from "@/components/client/LocationField";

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

export default async function HomePage() {
  const startOfToday = new Date();
  startOfToday.setUTCHours(0, 0, 0, 0);

  const [featured, upcomingRaw, liveLeagues, clubs, counts, players] = await Promise.all([
    prisma.tournament.findFirst({
      where: { status: { in: ["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS"] }, endDate: { gte: startOfToday } },
      orderBy: [{ isFeatured: "desc" }, { startDate: "asc" }],
      include: tournamentInclude,
    }),
    prisma.tournament.findMany({
      where: { status: { in: ["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS"] }, endDate: { gte: startOfToday } },
      orderBy: [{ startDate: "asc" }],
      take: 7,
      include: tournamentInclude,
    }),
    prisma.league.findMany({
      where: { status: { in: ["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS"] } },
      orderBy: [{ isFeatured: "desc" }, { startDate: "asc" }],
      take: 3,
      include: leagueInclude,
    }),
    prisma.club.findMany({
      where: { isPublished: true },
      orderBy: { name: "asc" },
      take: 4,
      include: { _count: { select: { courts: true, memberships: { where: { status: "ACTIVE" } } } } },
    }),
    Promise.all([
      prisma.user.count({ where: { isActive: true } }),
      prisma.club.count({ where: { isPublished: true } }),
      prisma.tournament.count({ where: { status: { in: ["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS"] }, endDate: { gte: startOfToday } } }),
      prisma.league.count({ where: { status: { in: ["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS"] } } }),
    ]),
    prisma.playerProfile.findMany({
      where: { duprDoubles: { not: null }, user: { isActive: true } },
      orderBy: { duprDoubles: "desc" },
      take: 4,
      include: { user: true },
    }),
  ]);

  const [playerCount, clubCount, upcomingCount, leagueCount] = counts;
  const featuredCard = featured as PublicTournamentCard | null;
  const upcoming = (upcomingRaw as PublicTournamentCard[]).filter((t) => t.id !== featured?.id).slice(0, 3);
  const citySet = new Map<string, { city: string; state: string }>();
  for (const c of clubs) citySet.set(`${c.city}-${c.state}`, { city: c.city, state: c.state });

  return (
    <>
      <section className="home-hero">
        <div className="court-art" aria-hidden="true">
          <div className="kitchen" />
        </div>
        <div className="court-ball" aria-hidden="true" />
        <div className="wrap hero-grid">
          <div className="hero-copy">
            <span className="eyebrow eyebrow-lime">Pickleball, properly organised</span>
            <h1>
              Find your next <em>rally.</em>
            </h1>
            <p className="hero-lede">
              Discover tournaments and leagues near you, register with a partner in minutes, and follow every score from first serve
              to final point.
            </p>
            <div className="hero-actions">
              <Link href="/tournaments" className="btn btn-lime btn-lg btn-pill">
                Find a tournament <ArrowRight size={17} />
              </Link>
              <Link href="/manage/clubs/new" className="btn btn-ghost-light btn-lg btn-pill">
                Host an event <ArrowUpRight size={17} />
              </Link>
            </div>
            <div className="hero-proof">
              <div className="avatar-stack">
                {players.map((p) => (
                  <Avatar key={p.id} person={p.user} size="sm" />
                ))}
              </div>
              <span>
                <strong>{playerCount} players</strong> across {clubCount} clubs · {upcomingCount} tournaments open
              </span>
            </div>
            <div className="hero-stat-strip">
              <div>
                <strong>{upcomingCount}</strong>
                <span>Tournaments open</span>
              </div>
              <div>
                <strong>{leagueCount}</strong>
                <span>Active leagues</span>
              </div>
              <div>
                <strong>{clubCount}</strong>
                <span>Partner clubs</span>
              </div>
            </div>
          </div>

          {featuredCard ? (
            <div className="hero-feature">
              <div className="feature-top">
                <Badge tone="dark">Featured tournament</Badge>
                <PublicEventBadge status={featuredCard.status} />
              </div>
              <div className="hero-feature-loc">
                <MapPin size={13} /> {featuredCard.city}, {featuredCard.state} · {featuredCard.club.name}
              </div>
              <h3>
                <Link href={`/tournaments/${featuredCard.slug}`}>{featuredCard.name}</Link>
              </h3>
              <p className="small muted">{featuredCard.summary}</p>
              <div className="hero-feature-meta">
                <div>
                  <span>When</span>
                  <strong>{fmtDateRange(featuredCard.startDate, featuredCard.endDate)}</strong>
                </div>
                <div>
                  <span>Entries</span>
                  <strong>{featuredCard._count.registrations} teams</strong>
                </div>
                <div>
                  <span>From</span>
                  <strong>{money(tournamentStartingCents(featuredCard))}</strong>
                </div>
              </div>
              <div className="row-wrap">
                <Link href={`/tournaments/${featuredCard.slug}`} className="btn btn-primary btn-sm">
                  Event details
                </Link>
                <Link href={`/tournaments/${featuredCard.slug}/register`} className="btn btn-outline btn-sm">
                  Register now <ArrowRight size={14} />
                </Link>
              </div>
            </div>
          ) : null}
        </div>

        <div className="wrap hero-search-wrap">
          <SearchCellClicks />
          <form action="/tournaments" method="get" className="search-bar" role="search">
            <div className="search-cell">
              <label htmlFor="home-q">Keyword</label>
              <input id="home-q" name="q" type="search" placeholder="Event, club or city" />
            </div>
            <div className="search-cell">
              <label htmlFor="home-location">Location</label>
              <LocationField id="home-location" name="location" placeholder="City or state" />
            </div>
            <div className="search-cell">
              <label htmlFor="home-from">From</label>
              <DateField id="home-from" name="from" />
            </div>
            <div className="search-cell">
              <label htmlFor="home-to">To</label>
              <DateField id="home-to" name="to" />
            </div>
            <div className="search-submit">
              <button type="submit" className="btn btn-primary">
                <Search size={16} /> Search
              </button>
            </div>
          </form>
          <div className="hero-search-note">
            <span>Every listing comes straight from organizer records and updates live.</span>
            <Link href="/leagues">Looking for a league instead? Browse leagues →</Link>
          </div>
        </div>
      </section>

      <div className="marquee-strip">
        <div className="wrap marquee-inner">
          <span>
            <Trophy /> 4 draw formats
          </span>
          <span>
            <BarChart3 /> Live standings
          </span>
          <span>
            <CalendarCheck /> League sessions & courts
          </span>
          <span>
            <ShieldCheck /> Role-based club tools
          </span>
          <span>
            <Sparkles /> Waitlists, payments & notifications
          </span>
        </div>
      </div>

      <section className="section">
        <div className="wrap">
          <SectionHead
            eyebrow="On the calendar"
            title="Tournaments worth clearing your weekend for."
            description="Skill-bracketed draws, round robins and pool play from clubs that care about a good match day."
            link={{ href: "/tournaments", label: "All tournaments" }}
          />
          {upcoming.length > 0 ? (
            <div className="grid grid-3">
              <TournamentCard tournament={featuredCard!} />
              {upcoming.slice(0, 2).map((tournament) => (
                <TournamentCard key={tournament.id} tournament={tournament} />
              ))}
            </div>
          ) : (
            <div className="empty">
              <h3>No upcoming tournaments yet</h3>
              <p>New events are added every week. Check the full directory or host the next one.</p>
              <Link href="/tournaments" className="btn btn-primary btn-sm">
                Browse directory
              </Link>
            </div>
          )}
          <div className="row-between city-row mt-3">
            <div className="city-list" style={{ marginTop: 0 }}>
              {[...citySet.values()].slice(0, 4).map((place) => (
                <Link key={`${place.city}-${place.state}`} href={`/tournaments?location=${encodeURIComponent(place.city)}`} className="city-chip">
                  <MapPin size={12} /> {place.city}, {place.state}
                </Link>
              ))}
            </div>
            <Link href="/tournaments?view=past" className="link-arrow">
              Browse past results <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      </section>

      <section className="section" style={{ background: "#fff", borderTop: "1px solid var(--line)", borderBottom: "1px solid var(--line)" }}>
        <div className="wrap">
          <SectionHead
            eyebrow="Leagues"
            title="A season beats a single Saturday."
            description="Join a weekly league with real teams, real schedules and a table that updates as every score is posted."
            link={{ href: "/leagues", label: "All leagues" }}
          />
          <div className="grid grid-3">
            {(liveLeagues as PublicLeagueCard[]).map((league) => (
              <LeagueCard key={league.id} league={league} />
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <SectionHead
            eyebrow="How it works"
            title="From first click to final point."
            description="No app to download. No spreadsheet to chase. Just a clear path from finding a game to seeing the result."
          />
          <div className="steps-grid">
            <div className="step-card">
              <div className="step-num">1</div>
              <h3>Find your event</h3>
              <p>Filter tournaments and leagues by location, date, format and skill level.</p>
            </div>
            <div className="step-card">
              <div className="step-num">2</div>
              <h3>Register your way</h3>
              <p>Enter as a singles player, bring a partner, or ask the organizer to match you.</p>
            </div>
            <div className="step-card">
              <div className="step-num">3</div>
              <h3>Play your matches</h3>
              <p>See court assignments, start times and opponents in one place before you arrive.</p>
            </div>
            <div className="step-card">
              <div className="step-num">4</div>
              <h3>Follow every result</h3>
              <p>Brackets progress, standings recalculate and your player history builds itself.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="section-sm" style={{ paddingBottom: 66 }}>
        <div className="wrap">
          <SectionHead
            eyebrow="Club directory"
            title="Find your home court."
            description="Indoor warehouses, shaded outdoor courts and neighborhood racquet clubs. Every club page keeps its events and members together."
            link={{ href: "/clubs", label: "All clubs" }}
          />
          <div className="grid grid-4">
            {clubs.map((club) => (
              <article className="club-card" key={club.id}>
                <div className="club-card-top">
                  <ClubMark club={club} size="lg" />
                  <div>
                    <h3>
                      <Link href={`/clubs/${club.slug}`}>{club.name}</Link>
                    </h3>
                    <div className="club-card-loc">
                      <MapPin size={12} /> {club.city}, {club.state}
                    </div>
                  </div>
                </div>
                <p>{club.description}</p>
                <div className="club-card-foot">
                  <span>
                    <strong>{club._count.courts}</strong> courts
                  </span>
                  <span>
                    <strong>{club._count.memberships}</strong> members
                  </span>
                  <Link href={`/clubs/${club.slug}`} className="link-arrow" aria-label={`View ${club.name}`}>
                    View club <ArrowRight size={15} />
                  </Link>
                </div>
              </article>
            ))}
          </div>

          <div className="host-band mt-4">
            <div>
              <span className="eyebrow" style={{ color: "#46551f" }}>
                For organizers
              </span>
              <h2>Run the event. Not the spreadsheet.</h2>
              <p>
                Publish a tournament page, take registrations, seed the draw, assign courts and post results — all from one workspace
                your whole staff can share.
              </p>
              <div className="host-band-points">
                <span>
                  <CheckCircle2 size={14} /> Free to start
                </span>
                <span>
                  <CheckCircle2 size={14} /> Four draw formats
                </span>
                <span>
                  <CheckCircle2 size={14} /> League scheduling
                </span>
              </div>
            </div>
            <div className="host-band-actions">
              <Link href="/manage/clubs/new" className="btn btn-primary btn-lg">
                Create your club <ArrowRight size={16} />
              </Link>
              <Link href="/pricing" className="btn btn-outline btn-lg">
                See club plans
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
