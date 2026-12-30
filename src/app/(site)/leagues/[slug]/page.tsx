import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  CalendarDays,
  Clock,
  MapPin,
  ShieldCheck,
  Table2,
  Trophy,
  Users,
} from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { getClubPermissions } from "@/lib/rbac";
import { fmtDate, fmtDateRange, fmtDateTime, fmtTime, fullName, label as pretty, leagueFormatLabel, money, teamName } from "@/lib/format";
import { activePriceTier } from "@/lib/pricing";
import { seasonSavingsLabel } from "@/lib/night-signup";
import { computeEliminationResult, computeStandings } from "@/lib/standings";
import { finalsSettingLabel, isPlayoffMatch, playoffMatchLabel } from "@/lib/league-finals";
import { isTieDivision, tieFormatLabel } from "@/lib/team-ties";
import { disciplineLabel, disciplineRating, hasRatingRange, ratingDisciplineForLeague, ratingRangeError, ratingRangeLabel, ratingSubject, teamAverageRating } from "@/lib/ratings";
import { ratingSourceMode } from "@/lib/dupr";
import { rosterPlayers, substituteMembers } from "@/lib/roster";
import { Avatar, Badge, ClubMark, EmptyState, InfoNote, StatusBadge, Tabs, firstParam } from "@/components/ui";
import { PublicEventBadge } from "@/components/site/EventCards";
import { FullDivisionNote } from "@/components/site/FullDivisionNote";
import { isDivisionFull } from "@/lib/interclub";
import { appliedCountsByDivision } from "@/lib/interclub-server";
import { PublicPageTools } from "@/components/client/PublicPageTools";
import { ViewBeacon } from "@/components/site/ViewBeacon";
import { UnpaidBalance } from "@/components/app/UnpaidBalance";

export const metadata = { title: "League details" };

const userSelect = {
  id: true,
  firstName: true,
  lastName: true,
  username: true,
  profile: { select: { avatarUrl: true, duprDoubles: true, duprSingles: true } },
  duprConnection: { select: { doublesRating: true, singlesRating: true } },
} as const;

const teamInclude = {
  members: { include: { user: { select: userSelect }, club: { select: { name: true } } }, orderBy: { createdAt: "asc" as const } },
} as const;

type TabKey = "overview" | "schedule" | "standings" | "teams" | "clubs" | "stats";

/** Games won by each side, for list rows. */
function playMatchScore(match: { games: Array<{ teamAScore: number; teamBScore: number }> }) {
  return {
    a: match.games.filter((g) => g.teamAScore > g.teamBScore).length,
    b: match.games.filter((g) => g.teamBScore > g.teamAScore).length,
  };
}

export default async function LeagueDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const tabParam = firstParam(sp.tab);
  const rawTab: TabKey = tabParam === "overview" || tabParam === "standings" || tabParam === "teams" || tabParam === "clubs" || tabParam === "stats" ? tabParam : "schedule";

  const league = await prisma.league.findUnique({
    where: { slug },
    include: {
      club: true,
      commissioner: { select: { firstName: true, lastName: true, username: true } },
      divisions: {
        orderBy: { sortOrder: "asc" },
        include: {
          teams: {
            where: { status: "ACTIVE" },
            orderBy: [{ seed: "asc" }, { name: "asc" }],
            include: { ...teamInclude, club: { select: { id: true, name: true, slug: true } } },
          },
        },
      },
      sessions: { orderBy: { sessionNumber: "asc" } },
      priceTiers: { orderBy: { endsAt: "asc" } },
      matches: {
        orderBy: [{ round: "asc" }, { matchNumber: "asc" }],
        include: {
          games: { orderBy: { gameNumber: "asc" } },
          teamA: { include: teamInclude },
          teamB: { include: teamInclude },
          court: { select: { name: true } },
        },
      },
    },
  });
  if (!league || league.status === "DRAFT") notFound();
  const formatLabel = leagueFormatLabel(league.format, league.divisions[0]?.teamSize);
  const singlesLeague = formatLabel === "Singles league";
  const interClub = league.format === "INTER_CLUB";
  const tab: TabKey = rawTab === "clubs" && !interClub ? "schedule" : rawTab;
  const ratingCategory = ratingDisciplineForLeague(league.format);
  const ratingDisciplineText = disciplineLabel(ratingCategory);
  const ratingSource = ratingSourceMode();
  const ratingRangeText =
    ratingSource === "dupr"
      ? singlesLeague
        ? `Divisions with a rating range check the player's own official DUPR ${ratingDisciplineText} rating from a connected DUPR account, and fall back to the other rating when the main one is missing. A player without a rating cannot enter until they connect DUPR.`
        : `Divisions with a rating range check the average of the roster's official DUPR ratings from connected DUPR accounts. This league uses the ${ratingDisciplineText} rating, and falls back to the other rating when it is missing. A player without a rating cannot enter until they connect DUPR. Solo entries and short rosters are checked when the roster is full.`
      : ratingSource === "demo"
        ? singlesLeague
          ? "Divisions with a rating range check the player's own club rating. The demo site uses demo club ratings, because it does not call DUPR."
          : "Divisions with a rating range check the average of the roster's club ratings. The demo site uses demo club ratings, because it does not call DUPR. Solo entries and short rosters are checked when the roster is full."
        : "DUPR is off, so players cannot enter a division with a rating range until DUPR is turned on.";

  const user = await getCurrentUser();
  const perms = user ? await getClubPermissions(user, league.clubId) : null;
  const canManage = !!perms?.canManageLeagues;
  const now = new Date();
  const currentTier = activePriceTier(league.priceTiers, now);
  const currentFeeCents = currentTier ? currentTier.amountCents : league.feeCents;
  // Season vs. night sign-up: single-night drop-ins show on the register box.
  const nightSignupAllowed = league.nightSignupEnabled && !interClub;
  const nightCount = league.sessions.filter((s) => s.status !== "CANCELLED").length;
  const seasonSavingsNote = nightSignupAllowed
    ? seasonSavingsLabel({ seasonCents: currentFeeCents, dropInCents: league.dropInFeeCents, nightCount }, money)
    : null;
  const tierNote = currentTier ? `${currentTier.label} price ends ${fmtDateTime(currentTier.endsAt)}${currentTier.amountCents !== league.feeCents ? `, then ${money(league.feeCents)}` : ""}.` : null;
  const unpaidEntry = user
    ? await prisma.leagueRegistration.findFirst({
        where: { leagueId: league.id, userId: user.id, status: "PENDING_PAYMENT", payment: { status: "PENDING" } },
        include: { payment: true, division: { select: { name: true } } },
      })
    : null;
  const closedByDate = league.regClosesAt ? now > league.regClosesAt : false;
  const registrationOpen = league.status === "PUBLISHED" && !closedByDate;
  // Inter-club leagues: applications waiting for review, per division.
  const appliedCounts = interClub ? await appliedCountsByDivision(league.id) : new Map<string, number>();
  const teamCount = league.divisions.reduce((sum, d) => sum + d.teams.length, 0);
  // Inter-club divisions that are full while applications are still open. Shown on every tab.
  const fullDivisions =
    interClub && registrationOpen
      ? league.divisions
          .filter((d) => isDivisionFull(d.teams.length, d.maxTeams))
          .map((d) => ({
            id: d.id,
            name: d.name,
            teams: d.teams.length,
            maxTeams: d.maxTeams,
            teamSize: d.teamSize,
            appliedCount: appliedCounts.get(d.id) ?? 0,
          }))
      : [];
  const completedMatches = league.matches.filter((m) => m.status === "COMPLETED").length;
  // Regular-season table from round-robin matches only. Playoff matches decide the finals.
  const divisionSummaries = league.divisions.map((division) => {
    const allMatches = league.matches.filter((m) => m.leagueDivisionId === division.id);
    const regularMatches = allMatches.filter((m) => !isPlayoffMatch(m));
    const playoffMatches = allMatches
      .filter(isPlayoffMatch)
      .sort((a, b) => a.round - b.round || a.matchNumber - b.matchNumber);
    const tie = isTieDivision(division);
    const standings = computeStandings(division.teams, regularMatches, { headToHead: true, gamesFirst: tie });
    const finals = computeEliminationResult(playoffMatches);
    const bronze = playoffMatches.find((m) => m.bracketType === "BRONZE");
    return { division, tie, regularMatches, playoffMatches, standings, finals, bronze };
  });
  const unscheduledMatches = league.matches.filter((m) => !m.leagueSessionId && !isPlayoffMatch(m));
  const playoffDivisions = divisionSummaries.filter((s) => s.playoffMatches.length > 0);
  const divisionSummariesWithFinals = divisionSummaries.filter((s) => s.playoffMatches.length > 0 || s.division.finalsTeams > 0);
  // A session's stored status can lag behind its matches; show what the matches say.
  const sessionStatus = (session: (typeof league.sessions)[number]) => {
    const scheduled = league.matches.filter((m) => m.leagueSessionId === session.id && m.status !== "CANCELLED");
    if (session.status === "COMPLETED" || scheduled.length === 0) return session.status;
    if (scheduled.every((m) => m.status === "COMPLETED")) return "COMPLETED";
    if (scheduled.some((m) => m.status === "IN_PROGRESS" || m.status === "COMPLETED")) return "IN_PROGRESS";
    return session.status;
  };
  const base = `/leagues/${league.slug}`;
  const tabHref = (t: TabKey) => `${base}${t === "schedule" ? "" : `?tab=${t}`}`;
  // Inter-club leagues: each club's teams, rank and record for the Clubs tab and club dashboards.
  const clubRows = (() => {
    const map = new Map<
      string,
      {
        club: { id: string; name: string; slug: string };
        teams: Array<{ id: string; name: string; divisionName: string; rank: number; played: number; wins: number; losses: number; diff: number }>;
      }
    >();
    if (interClub) {
      for (const { division, standings } of divisionSummaries) {
        for (const row of standings) {
          const team = division.teams.find((t) => t.id === row.teamId);
          const club = team?.club;
          if (!club) continue;
          const entry = map.get(club.id) || { club, teams: [] };
          entry.teams.push({ id: team.id, name: row.teamName, divisionName: division.name, rank: row.rank, played: row.played, wins: row.wins, losses: row.losses, diff: row.diff });
          map.set(club.id, entry);
        }
      }
    }
    return [...map.values()].sort((a, b) => a.club.name.localeCompare(b.club.name));
  })();
  const publicTabs = [
    { href: tabHref("schedule"), label: "Schedule", count: league.matches.length || undefined, active: tab === "schedule" },
    { href: tabHref("standings"), label: "Standings", active: tab === "standings" },
    { href: tabHref("teams"), label: "Teams", count: teamCount, active: tab === "teams" },
    ...(interClub ? [{ href: tabHref("clubs"), label: "Clubs", count: clubRows.length || undefined, active: tab === "clubs" }] : []),
    { href: tabHref("stats"), label: "Player stats", active: tab === "stats" },
    { href: tabHref("overview"), label: "Overview", active: tab === "overview" },
  ];

  const statsRows = (() => {
    const map = new Map<
      string,
      { user: (typeof league.divisions)[number]["teams"][number]["members"][number]["user"]; teamName: string; wins: number; losses: number; pointsFor: number; pointsAgainst: number }
    >();
    for (const m of league.matches) {
      if (m.status !== "COMPLETED" || !m.winnerTeamId || !m.teamA || !m.teamB) continue;
      for (const [team, opp, isA] of [
        [m.teamA, m.teamB, true] as const,
        [m.teamB, m.teamA, false] as const,
      ]) {
        const won = m.winnerTeamId === team.id;
        for (const member of rosterPlayers(team.members)) {
          const existing = map.get(member.userId) || {
            user: member.user,
            teamName: team.name || "—",
            wins: 0,
            losses: 0,
            pointsFor: 0,
            pointsAgainst: 0,
          };
          if (won) existing.wins += 1;
          else existing.losses += 1;
          for (const g of m.games) {
            existing.pointsFor += isA ? g.teamAScore : g.teamBScore;
            existing.pointsAgainst += isA ? g.teamBScore : g.teamAScore;
          }
          map.set(member.userId, existing);
        }
        void opp;
      }
    }
    return [...map.entries()]
      .map(([userId, row]) => ({
        userId,
        ...row,
        played: row.wins + row.losses,
        diff: row.pointsFor - row.pointsAgainst,
        winPct: row.wins + row.losses > 0 ? row.wins / (row.wins + row.losses) : 0,
      }))
      .sort((a, b) => b.wins - a.wins || b.winPct - a.winPct || b.diff - a.diff || fullName(a.user).localeCompare(fullName(b.user)));
  })();

  return (
    <>
      <section className="page-hero">
        <div className="wrap">
          <div className="breadcrumb breadcrumb-light">
            <Link href="/leagues">Leagues</Link>
            <span>/</span>
            <span className="current">{league.name}</span>
          </div>
          <div className="pill-row mb-2">
            <PublicEventBadge status={league.status} />
            <Badge tone="outline">{formatLabel}</Badge>
            {league.skillLevel ? <Badge tone="outline">{league.skillLevel}</Badge> : null}
          </div>
          <h1>{league.name}</h1>
          <p>{league.summary || `A league season hosted by ${league.club.name}.`}</p>
          <div className="page-hero-stats">
            <div>
              <strong>{fmtDateRange(league.startDate, league.endDate)}</strong>
              <span>Season dates</span>
            </div>
            <div>
              <strong>{teamCount}</strong>
              <span>{singlesLeague ? "Players registered" : "Teams registered"}</span>
            </div>
            <div>
              <strong>{league.sessions.length}</strong>
              <span>Sessions scheduled</span>
            </div>
            <div>
              <strong>{currentFeeCents === 0 ? "Free" : money(currentFeeCents)}</strong>
              <span>{singlesLeague ? "Player fee" : "Team fee"}</span>
            </div>
          </div>
        </div>
      </section>

      <div className="wrap overlap-top">
        <Tabs tabs={publicTabs} />

        <ViewBeacon type="LEAGUE" id={league.id} />
        <PublicPageTools live={league.status === "IN_PROGRESS"} />

        {unpaidEntry?.payment && tab !== "overview" ? (
          <div style={{ maxWidth: 520, marginBottom: 14 }}>
            <UnpaidBalance
              payment={unpaidEntry.payment}
              note={`Your team's place in ${unpaidEntry.division.name} is held until payment is complete.`}
            />
          </div>
        ) : null}

        {tab !== "overview" && fullDivisions.length > 0 ? (
          <div className="stack-sm mb-3">
            {fullDivisions.map((d) => (
              <FullDivisionNote
                key={d.id}
                variant="warning"
                divisionName={d.name}
                registeredCount={d.teams}
                maxTeams={d.maxTeams}
                teamSize={d.teamSize}
                appliedCount={d.appliedCount}
              />
            ))}
          </div>
        ) : null}

        {tab === "overview" ? (
          <div className="detail-grid">
            <div className="detail-main">
              <div className="card card-pad-lg">
                <span className="eyebrow">About this league</span>
                <h2 style={{ fontSize: 26, margin: "5px 0 13px" }}>{league.name}</h2>
                <div className="prose">
                  {league.description.split(/\n{2,}/).filter(Boolean).map((p, i) => (
                    <p key={i}>{p}</p>
                  ))}
                  <h3>Format & scoring</h3>
                  <p>
                    {formatLabel} · {league.gender === "ANY" ? "Open to all players" : pretty(league.gender)} ·{" "}
                    {league.bestOf > 1 ? `Best of ${league.bestOf} games` : "One game per match"}, first to {league.gamesTo}
                    {league.winBy > 1 ? `, win by ${league.winBy}` : ""}
                    {league.pointsCap ? `, cap ${league.pointsCap}` : ""}.
                  </p>
                  <p>Standings are calculated automatically from completed match results: match wins first, then point differential, then points scored.</p>
                  {league.divisions.some(isTieDivision) ? (
                    <p>Divisions set to a custom team tie or MiLP v4 play ties of several games. Their table counts match wins first, then head-to-head, games won, point differential and points scored.</p>
                  ) : null}
                  {league.divisions.some(hasRatingRange) ? <p>{ratingRangeText}</p> : null}
                  {interClub ? (
                    <p>
                      Inter-club league: every team represents a home club. Teams apply with their home club, captain and partner, and the commissioner reviews each application before the team joins the schedule. Each club has its own dashboard under the Clubs tab. Substitutes may come from any club and do not count toward team size or the team rating.
                    </p>
                  ) : null}
                </div>
              </div>
              <div>
                <span className="eyebrow">Divisions</span>
                <div className="mt-2 stack-sm">
                  {league.divisions.map((d) => {
                    const appliedCount = appliedCounts.get(d.id) ?? 0;
                    const full = interClub && isDivisionFull(d.teams.length, d.maxTeams);
                    return (
                      <div className="division-card" key={d.id}>
                        <div>
                          <h3>{d.name}</h3>
                          <div className="division-meta">
                            <span>
                              <Users /> {d.teamSize === 1 ? "Singles" : `${d.teamSize} players per team`}
                            </span>
                            <span>{d.teams.length} / {d.maxTeams} {d.teamSize === 1 ? "players" : "teams"}</span>
                            {full ? <Badge tone="amber">Full</Badge> : null}
                            {isTieDivision(d) ? <span>{tieFormatLabel(d)}</span> : null}
                            {ratingRangeLabel(d.ratingMin, d.ratingMax, ratingSubject(d.teamSize)) ? <span>{ratingRangeLabel(d.ratingMin, d.ratingMax, ratingSubject(d.teamSize))}</span> : null}
                            {d.description ? <span>{d.description}</span> : null}
                          </div>
                          {full && registrationOpen ? (
                            <FullDivisionNote
                              style={{ marginTop: 10, fontSize: 12.5 }}
                              registeredCount={d.teams.length}
                              maxTeams={d.maxTeams}
                              teamSize={d.teamSize}
                              appliedCount={appliedCount}
                            />
                          ) : null}
                        </div>
                        <div className="division-side">
                          <Link href={tabHref("standings")} className="btn btn-outline btn-sm">
                            View table
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="card card-pad">
                <div className="card-head">
                  <div>
                    <span className="eyebrow">Sessions</span>
                    <h3 style={{ marginTop: 3 }}>Season calendar</h3>
                  </div>
                  <CalendarDays size={18} className="muted" />
                </div>
                {league.sessions.length === 0 ? (
                  <p className="small muted">Sessions have not been scheduled yet.</p>
                ) : (
                  <div className="mini-list">
                    {league.sessions.map((session) => (
                      <div className="mini-item" key={session.id}>
                        <div className="mini-item-icon">
                          <CalendarDays size={15} />
                        </div>
                        <div className="mini-item-main">
                          <strong>{session.name}</strong>
                          <span>{fmtDate(session.date, "long")}{session.startTime ? ` · ${fmtTime(session.date, session.startTime)}` : ""}{session.venue ? ` · ${session.venue}` : ""}</span>
                        </div>
                        <div className="mini-item-side">
                          <StatusBadge status={sessionStatus(session)} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {divisionSummariesWithFinals.length > 0 ? (
                <div className="card card-pad">
                  <div className="card-head">
                    <div>
                      <span className="eyebrow">Finals</span>
                      <h3 style={{ marginTop: 3 }}>Playoffs &amp; champions</h3>
                    </div>
                    <Trophy size={18} className="muted" />
                  </div>
                  <div className="stack-sm">
                    {divisionSummariesWithFinals.map(({ division, finals, bronze, playoffMatches }) => (
                      <div key={division.id} className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
                        <div>
                          <strong>{division.name}</strong>
                          <div className="tiny muted">
                            {finalsSettingLabel(division.finalsTeams, division.bronzeMatch)}
                            {playoffMatches.length === 0 ? " · not generated yet" : finals.champion ? "" : " · in progress"}
                          </div>
                        </div>
                        <div style={{ textAlign: "right" }}>
                          {finals.champion ? (
                            <>
                              <Badge tone="green">Champion: {teamName(finals.champion)}</Badge>
                              <div className="tiny muted" style={{ marginTop: 4 }}>
                                {finals.runnerUp ? `Runner-up: ${teamName(finals.runnerUp)}` : ""}
                                {bronze?.winnerTeamId ? `${finals.runnerUp ? " · " : ""}Bronze: ${teamName(bronze.winnerTeamId === bronze.teamAId ? bronze.teamA : bronze.teamB)}` : ""}
                              </div>
                            </>
                          ) : (
                            <Badge tone="neutral">{playoffMatches.length === 0 ? "Finals not generated" : "Finals in progress"}</Badge>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
            <aside className="detail-side">
              <div className="side-box reg-box">
                {registrationOpen ? (
                  <>
                    <span className="eyebrow eyebrow-lime">Registration open</span>
                    <h3 style={{ marginTop: 5 }}>{singlesLeague ? "Enter as a player." : interClub ? "Apply with your club." : "Enter your team."}</h3>
                    <p className="side-sub">
                      {league.regClosesAt ? `Closes ${fmtDate(league.regClosesAt, "long")}.` : interClub ? "Application review before the season starts." : "Register before the season starts."}{" "}
                      {interClub ? "Applications are free; the team fee is due if the commissioner approves your team." : singlesLeague ? "One fee covers your season." : "Team fee is split however you like."}
                    </p>
                    {fullDivisions.map((d) => (
                      <FullDivisionNote
                        key={d.id}
                        variant="warning"
                        tone="dark"
                        style={{ marginTop: 12 }}
                        divisionName={d.name}
                        registeredCount={d.teams}
                        maxTeams={d.maxTeams}
                        teamSize={d.teamSize}
                        appliedCount={d.appliedCount}
                      />
                    ))}
                  </>
                ) : (
                  <>
                    <PublicEventBadge status={league.status} />
                    <h3 style={{ marginTop: 9 }}>
                      {league.status === "IN_PROGRESS" ? "Season in progress." : league.status === "COMPLETED" ? "Season complete." : "Registration is closed."}
                    </h3>
                    <p className="side-sub">Follow the schedule, table and player stats from this page.</p>
                  </>
                )}
                {unpaidEntry?.payment ? (
                  <UnpaidBalance
                    payment={unpaidEntry.payment}
                    note={`Your team's place in ${unpaidEntry.division.name} is held until payment is complete.`}
                  />
                ) : null}
                <div className="price-row">
                  <span>{currentTier ? `${currentTier.label} ${singlesLeague ? "player" : "team"} fee` : singlesLeague ? "Player fee" : "Team fee"}</span>
                  <strong>{currentFeeCents === 0 ? "Free" : money(currentFeeCents)}</strong>
                </div>
                {nightSignupAllowed ? (
                  <div className="price-row">
                    <span>Single night (drop-in)</span>
                    <strong>{league.dropInFeeCents === 0 ? "Free" : money(league.dropInFeeCents)}</strong>
                  </div>
                ) : null}
                <div className="price-row total">
                  <span>Due at checkout</span>
                  <strong>{currentFeeCents === 0 ? "Free" : money(currentFeeCents)}</strong>
                </div>
                {registrationOpen && seasonSavingsNote ? (
                  <p className="tiny" style={{ marginTop: 4 }}>Whole season: {seasonSavingsNote.toLowerCase()}.</p>
                ) : null}
                {registrationOpen && tierNote ? (
                  <p className="tiny" style={{ marginTop: 4 }}>{tierNote}</p>
                ) : null}
                {registrationOpen ? (
                  <Link href={`/leagues/${league.slug}/register`} className="btn btn-lime btn-block btn-lg mt-2">
                    {singlesLeague ? "Register as a player" : interClub ? "Apply with your team" : "Register a team"} <ArrowRight size={16} />
                  </Link>
                ) : (
                  <Link href={tabHref("standings")} className="btn btn-lime btn-block mt-2">
                    View standings <ArrowRight size={16} />
                  </Link>
                )}
                {registrationOpen && nightSignupAllowed ? (
                  <Link href={`/leagues/${league.slug}/register?mode=nights`} className="btn btn-ghost-light btn-block mt-2">
                    <CalendarDays size={15} /> Sign up for single nights
                  </Link>
                ) : null}
                {canManage ? (
                  <Link href={`/manage/leagues/${league.id}`} className="btn btn-ghost-light btn-block mt-2">
                    <ShieldCheck size={15} /> Manage this league
                  </Link>
                ) : null}
              </div>
              <div className="side-box">
                <div className="row" style={{ alignItems: "flex-start" }}>
                  <ClubMark club={league.club} size="lg" />
                  <div className="grow">
                    <div className="eyebrow">Host club</div>
                    <h3 style={{ fontSize: 19, marginTop: 3 }}>{league.club.name}</h3>
                    <div className="small muted">{league.city}, {league.state}</div>
                  </div>
                </div>
                <p className="small muted mt-2" style={{ lineHeight: 1.55 }}>{league.club.description}</p>
                <Link href={`/clubs/${league.club.slug}`} className="btn btn-outline btn-sm btn-block mt-2">
                  Visit club page
                </Link>
              </div>
              <div className="side-box">
                <h3 style={{ fontSize: 18 }}>League details</h3>
                <div className="stack-sm mt-2 small">
                  <div className="row">
                    <MapPin size={15} className="muted" /> <span>{league.venueName || league.club.name}, {league.city}, {league.state}</span>
                  </div>
                  <div className="row">
                    <CalendarDays size={15} className="muted" /> <span>{fmtDateRange(league.startDate, league.endDate)}</span>
                  </div>
                  <div className="row">
                    <Clock size={15} className="muted" /> <span>{league.sessions.length} scheduled session{league.sessions.length === 1 ? "" : "s"}</span>
                  </div>
                  <div className="row">
                    <Trophy size={15} className="muted" /> <span>{completedMatches} of {league.matches.length} matches completed</span>
                  </div>
                  {interClub ? (
                    <div className="row">
                      <ShieldCheck size={15} className="muted" /> <span>Commissioner: {league.commissioner ? fullName(league.commissioner) : league.club.name}</span>
                    </div>
                  ) : null}
                  {league.duprSubmit ? (
                    <div className="row">
                      <ShieldCheck size={15} className="muted" /> <span>Results are sent to DUPR for players who connected a DUPR account</span>
                    </div>
                  ) : null}
                  {league.duprPremiumOnly ? (
                    <div className="row">
                      <ShieldCheck size={15} className="muted" /> <span>DUPR+ members only: players need an active DUPR+ membership to register</span>
                    </div>
                  ) : null}
                </div>
              </div>
            </aside>
          </div>
        ) : null}

        {tab === "schedule" ? (
          league.matches.length === 0 ? (
            <EmptyState
              icon={<CalendarDays />}
              title="The schedule is not out yet"
              action={registrationOpen ? <Link href={`/leagues/${league.slug}/register`} className="btn btn-primary btn-sm">{singlesLeague ? "Register as a player" : interClub ? "Apply with your team" : "Register a team"}</Link> : undefined}
            >
              The organizer has not generated matches yet. Once the schedule is built, every session, court and start time will appear here.
            </EmptyState>
          ) : (
            <div>
              <div className="row-between mb-3" style={{ flexWrap: "wrap" }}>
                <p className="small muted">All times are shown in the event time zone. Winners are highlighted once a score is posted.</p>
                <div className="pill-row">
                  <Badge tone="green">Completed {completedMatches}</Badge>
                  <Badge tone="neutral">Scheduled {league.matches.filter((m) => m.status === "SCHEDULED").length}</Badge>
                </div>
              </div>
              {league.sessions.map((session) => {
                const matches = league.matches.filter((m) => m.leagueSessionId === session.id && !isPlayoffMatch(m));
                if (matches.length === 0) return null;
                return (
                  <div className="session-block" key={session.id}>
                    <div className="session-head">
                      <div>
                        <h3>{session.name}</h3>
                        <span>
                          {fmtDate(session.date, "long")}
                          {session.startTime ? ` · ${fmtTime(session.date, session.startTime)}${session.endTime ? `–${fmtTime(session.date, session.endTime)}` : ""}` : ""}
                          {session.venue ? ` · ${session.venue}` : ""}
                        </span>
                      </div>
                      <StatusBadge status={sessionStatus(session)} />
                    </div>
                    <div className="match-list">
                      {matches.map((match) => {
                        const played = match.status === "COMPLETED" && match.games.length > 0;
                        const aWins = match.games.filter((g) => g.teamAScore > g.teamBScore).length;
                        const bWins = match.games.filter((g) => g.teamBScore > g.teamAScore).length;
                        const division = league.divisions.find((d) => d.id === match.leagueDivisionId);
                        return (
                          <div className="match-item" key={match.id}>
                            <div className="match-time">
                              {session.startTime ? fmtTime(session.date, session.startTime) : fmtDate(session.date, "day")}
                              <span>{match.court?.name || "Court TBD"}</span>
                            </div>
                            <div className="match-teams">
                              <div className={`match-team-line${match.winnerTeamId === match.teamAId ? " winner" : played ? " lost" : ""}`}>
                                <span>{match.teamA?.name || match.teamA?.members.map((m) => m.user.lastName).join(" / ") || "TBD"}</span>
                                <span className="score">{played ? aWins : ""}</span>
                              </div>
                              <div className={`match-team-line${match.winnerTeamId === match.teamBId ? " winner" : played ? " lost" : ""}`}>
                                <span>{match.teamB?.name || match.teamB?.members.map((m) => m.user.lastName).join(" / ") || "TBD"}</span>
                                <span className="score">{played ? bWins : ""}</span>
                              </div>
                            </div>
                            <div className="match-meta">
                              {division ? <Badge tone="neutral">{division.name}</Badge> : null}
                              <span className="tiny muted">Round {match.round}</span>
                              <StatusBadge status={match.status} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              {unscheduledMatches.length > 0 ? (
                <div className="session-block">
                  <div className="session-head">
                    <h3>Unscheduled matches</h3>
                  </div>
                  <div className="match-list">
                    {unscheduledMatches.map((match) => (
                      <div className="match-item" key={match.id}>
                        <div className="match-time">TBD<span>{match.court?.name || "Court TBD"}</span></div>
                        <div className="match-teams">
                          <div className={`match-team-line${match.winnerTeamId === match.teamAId ? " winner" : ""}`}><span>{match.teamA?.name || match.teamA?.members.map((m) => m.user.lastName).join(" / ") || "TBD"}</span><span className="score">{playMatchScore(match).a}</span></div>
                          <div className={`match-team-line${match.winnerTeamId === match.teamBId ? " winner" : ""}`}><span>{match.teamB?.name || match.teamB?.members.map((m) => m.user.lastName).join(" / ") || "TBD"}</span><span className="score">{playMatchScore(match).b}</span></div>
                        </div>
                        <div className="match-meta"><StatusBadge status={match.status} /></div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
              {playoffDivisions.length > 0 ? (
                <div className="stack-lg mt-3">
                  {playoffDivisions.map(({ division, playoffMatches, finals, bronze }) => (
                    <div className="session-block" key={division.id}>
                      <div className="session-head">
                        <div>
                          <h3>Finals · {division.name}</h3>
                          <span>{finalsSettingLabel(division.finalsTeams, division.bronzeMatch)}</span>
                        </div>
                        <div className="pill-row">
                          {finals.champion ? <Badge tone="green">Champion: {teamName(finals.champion)}</Badge> : <Badge tone="neutral">Finals in progress</Badge>}
                          {bronze?.winnerTeamId ? <Badge tone="outline">Bronze: {teamName(bronze.winnerTeamId === bronze.teamAId ? bronze.teamA : bronze.teamB)}</Badge> : null}
                        </div>
                      </div>
                      <div className="match-list">
                        {playoffMatches.map((match) => {
                          const score = playMatchScore(match);
                          const played = match.status === "COMPLETED" && match.games.length > 0;
                          return (
                            <div className="match-item" key={match.id}>
                              <div className="match-time">
                                {match.scheduledAt ? fmtDateTime(match.scheduledAt) : "Time TBA"}
                                <span>{match.court?.name || "Court TBD"}</span>
                              </div>
                              <div className="match-teams">
                                <div className={`match-team-line${match.winnerTeamId === match.teamAId ? " winner" : played ? " lost" : ""}`}>
                                  <span>{match.teamA?.name || match.teamA?.members.map((m) => m.user.lastName).join(" / ") || "TBD"}</span>
                                  <span className="score">{played ? score.a : ""}</span>
                                </div>
                                <div className={`match-team-line${match.winnerTeamId === match.teamBId ? " winner" : played ? " lost" : ""}`}>
                                  <span>{match.teamB?.name || match.teamB?.members.map((m) => m.user.lastName).join(" / ") || "TBD"}</span>
                                  <span className="score">{played ? score.b : ""}</span>
                                </div>
                              </div>
                              <div className="match-meta">
                                <Badge tone="neutral">{match.roundName || playoffMatchLabel(match, division.finalsTeams)}</Badge>
                                <StatusBadge status={match.status} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          )
        ) : null}

        {tab === "standings" ? (
          <div className="stack-lg">
            {divisionSummaries.map(({ division, tie, standings, finals, bronze, playoffMatches }) => {
              return (
                <div key={division.id}>
                  <div className="row-between mb-2" style={{ flexWrap: "wrap" }}>
                    <div>
                      <span className="eyebrow">Division table</span>
                      <h2 style={{ fontSize: 24, marginTop: 3 }}>{division.name}</h2>
                    </div>
                    <span className="small muted">
                      <Table2 size={14} style={{ display: "inline", marginRight: 5, verticalAlign: "-2px" }} />
                      {standings.filter((s) => s.played > 0).length} teams with results
                    </span>
                  </div>
                  {finals.champion ? (
                    <div className="mb-3">
                      <InfoNote tone="success">
                        <strong>Champion: {teamName(finals.champion)}</strong>
                        {finals.runnerUp ? ` · Runner-up: ${teamName(finals.runnerUp)}` : ""}
                        {bronze?.winnerTeamId ? ` · Bronze: ${teamName(bronze.winnerTeamId === bronze.teamAId ? bronze.teamA : bronze.teamB)}` : ""}
                        {" · "}Finals: {finalsSettingLabel(division.finalsTeams, division.bronzeMatch)}.{" "}
                        <Link href={tabHref("schedule")} className="link">See the finals on the schedule</Link>.
                      </InfoNote>
                    </div>
                  ) : playoffMatches.length > 0 ? (
                    <div className="mb-3">
                      <InfoNote>
                        Finals in progress ({finalsSettingLabel(division.finalsTeams, division.bronzeMatch)}):{" "}
                        {playoffMatches.filter((m) => m.status === "COMPLETED").length} of {playoffMatches.filter((m) => m.status !== "CANCELLED").length} playoff matches complete.{" "}
                        <Link href={tabHref("schedule")} className="link">See the finals on the schedule</Link>.
                      </InfoNote>
                    </div>
                  ) : division.finalsTeams > 0 ? (
                    <div className="mb-3">
                      <InfoNote>Finals: {finalsSettingLabel(division.finalsTeams, division.bronzeMatch)}. The bracket is made after the round robin ends.</InfoNote>
                    </div>
                  ) : null}
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th style={{ width: 56 }}>Rank</th>
                          <th>Team</th>
                          <th className="num">Played</th>
                          <th className="num">Wins</th>
                          <th className="num">Losses</th>
                          {tie ? <th className="num">Games</th> : null}
                          <th className="num">Points for</th>
                          <th className="num">Points against</th>
                          <th className="num">Diff</th>
                          <th className="num">Win %</th>
                          <th>Form</th>
                        </tr>
                      </thead>
                      <tbody>
                        {standings.map((row) => (
                          <tr key={row.teamId}>
                            <td>
                              <span className={`rank-num${row.rank === 1 && row.played > 0 ? " top" : ""}`}>{row.rank}</span>
                            </td>
                            <td>
                              <strong>{row.teamName}</strong>
                            </td>
                            <td className="num">{row.played}</td>
                            <td className="num"><strong>{row.wins}</strong></td>
                            <td className="num">{row.losses}</td>
                            {tie ? <td className="num">{row.gamesWon}–{row.gamesLost}</td> : null}
                            <td className="num">{row.pointsFor}</td>
                            <td className="num">{row.pointsAgainst}</td>
                            <td className="num">{row.diff > 0 ? `+${row.diff}` : row.diff}</td>
                            <td className="num">{row.played ? `${Math.round(row.winPct * 100)}%` : "—"}</td>
                            <td>
                              <span className="row" style={{ gap: 3 }}>
                                {row.form.length === 0 ? <span className="muted small">—</span> : row.form.map((f, i) => <span key={i} className={`form-badge ${f.toLowerCase()}`}>{f}</span>)}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
            <p className="small muted">
              {league.divisions.some(isTieDivision)
                ? "Table order: match wins, head-to-head, games won, point differential, points scored. Playoff matches do not count in the table."
                : "Table order: match wins, head-to-head, point differential, points scored. Playoff matches do not count in the table."}
            </p>
          </div>
        ) : null}

        {tab === "teams" ? (
          teamCount === 0 ? (
            <EmptyState icon={<Users />} title="No teams registered yet" action={registrationOpen ? <Link href={`/leagues/${league.slug}/register`} className="btn btn-primary btn-sm">{singlesLeague ? "Register as a player" : interClub ? "Apply with your team" : "Register a team"}</Link> : undefined}>
              Teams appear here as soon as their registration is confirmed.
            </EmptyState>
          ) : (
            <div className="stack-lg">
              {league.divisions.map((division) => (
                <div key={division.id}>
                  <div className="row-between mb-2">
                    <div>
                      <h2 style={{ fontSize: 24 }}>{division.name}</h2>
                      {ratingRangeLabel(division.ratingMin, division.ratingMax, ratingSubject(division.teamSize)) ? (
                        <span className="small muted">
                          {ratingRangeLabel(division.ratingMin, division.ratingMax, ratingSubject(division.teamSize))} · {ratingDisciplineText} rating{division.teamSize === 1 ? "" : " average"}
                        </span>
                      ) : null}
                    </div>
                    <span className="small muted">{division.teams.length} of {division.maxTeams} {division.teamSize === 1 ? "players" : "teams"}</span>
                  </div>
                  {division.teams.length === 0 ? (
                    <div className="card card-pad small muted">No teams in this division yet.</div>
                  ) : (
                    <div className="grid grid-2">
                      {division.teams.map((team) => {
                        const players = rosterPlayers(team.members);
                        const subs = substituteMembers(team.members);
                        return (
                          <div className="card card-pad" key={team.id}>
                            <div className="row-between" style={{ alignItems: "flex-start" }}>
                              <div>
                                <div className="eyebrow">{team.seed ? `Seed ${team.seed}` : "Team"}</div>
                                <h3 style={{ fontSize: 21, marginTop: 3 }}>{team.name || players.map((m) => m.user.lastName).join(" / ")}</h3>
                                {interClub && team.club ? (
                                  <div className="tiny" style={{ marginTop: 3 }}>
                                    <Link href={`/leagues/${league.slug}/clubs/${team.club.slug}`} className="link">
                                      {team.club.name}
                                    </Link>
                                  </div>
                                ) : null}
                              </div>
                              <div className="row-wrap" style={{ alignItems: "center", gap: 6, justifyContent: "flex-end" }}>
                                <Badge tone="neutral">{players.length} player{players.length === 1 ? "" : "s"}</Badge>
                                {players.length >= division.teamSize
                                  ? (() => {
                                      const average = teamAverageRating(players.map((m) => disciplineRating({ dupr: m.user.duprConnection, profile: m.user.profile }, ratingCategory)));
                                      if (average == null) return <Badge tone="neutral">Rating pending</Badge>;
                                      const out = ratingRangeError(average, division.ratingMin, division.ratingMax, ratingSubject(division.teamSize));
                                      return <Badge tone={out ? "red" : hasRatingRange(division) ? "green" : "neutral"}>{division.teamSize === 1 ? "Rating" : "Team avg"} {average.toFixed(2)}</Badge>;
                                    })()
                                  : null}
                              </div>
                            </div>
                            <div className="stack-sm mt-3">
                              {players.map((member) => {
                                const memberRating = disciplineRating({ dupr: member.user.duprConnection, profile: member.user.profile }, ratingCategory);
                                return (
                                  <Link href={`/players/${member.user.username}`} key={member.userId} className="row">
                                    <Avatar person={member.user} size="sm" />
                                    <div className="grow">
                                      <div className="small strong">{fullName(member.user)}</div>
                                      <div className="tiny muted">
                                        @{member.user.username} · {member.role === "CAPTAIN" ? "Captain" : "Player"}
                                      </div>
                                    </div>
                                    {memberRating != null ? <Badge tone="green">{memberRating.toFixed(2)}</Badge> : null}
                                  </Link>
                                );
                              })}
                            </div>
                            {subs.length > 0 ? (
                              <div className="tiny muted" style={{ marginTop: 10, paddingTop: 9, borderTop: "1px solid var(--line)" }}>
                                <strong style={{ display: "block", marginBottom: 3 }}>Substitutes</strong>
                                {subs.map((sub) => (
                                  <div key={sub.userId}>
                                    {fullName(sub.user)}{sub.club ? ` · from ${sub.club.name}` : ""}
                                  </div>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )
        ) : null}

        {tab === "clubs" ? (
          clubRows.length === 0 ? (
            <EmptyState
              icon={<Users />}
              title="No clubs in this league yet"
              action={registrationOpen ? <Link href={`/leagues/${league.slug}/register`} className="btn btn-primary btn-sm">Apply with your team</Link> : undefined}
            >
              Clubs appear here when their teams apply with their home club and the commissioner approves them. Each club then gets its own dashboard for its teams, standings and fixtures.
            </EmptyState>
          ) : (
            <div>
              <div className="row-between mb-2" style={{ flexWrap: "wrap" }}>
                <h2 style={{ fontSize: 24 }}>Clubs in this league</h2>
                <span className="small muted">{clubRows.length} club{clubRows.length === 1 ? "" : "s"} · open a club dashboard for its teams, standings and fixtures</span>
              </div>
              <div className="grid grid-2">
                {clubRows.map(({ club, teams }) => (
                  <div className="card card-pad" key={club.id}>
                    <div className="row-between" style={{ alignItems: "flex-start", gap: 8 }}>
                      <div>
                        <span className="eyebrow">Club</span>
                        <h3 style={{ fontSize: 21, marginTop: 3 }}>{club.name}</h3>
                      </div>
                      <Badge tone="neutral">{teams.length} team{teams.length === 1 ? "" : "s"}</Badge>
                    </div>
                    <div className="stack-sm mt-3">
                      {teams.map((t) => (
                        <div className="row-between small" key={t.id} style={{ gap: 8, flexWrap: "wrap" }}>
                          <span>
                            <strong>{t.name}</strong> <span className="muted">· {t.divisionName}</span>
                          </span>
                          <span className="muted">
                            #{t.rank} · {t.wins}–{t.losses}{t.played ? ` · ${t.diff > 0 ? `+${t.diff}` : t.diff} diff` : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                    <Link href={`/leagues/${league.slug}/clubs/${club.slug}`} className="btn btn-outline btn-sm mt-3">
                      Club dashboard <ArrowRight size={14} />
                    </Link>
                  </div>
                ))}
              </div>
            </div>
          )
        ) : null}

        {tab === "stats" ? (
          statsRows.length === 0 ? (
            <EmptyState icon={<BarChart3 />} title="Player stats arrive with the first result">
              Once matches are completed, individual win-loss records and point totals for this league appear here.
            </EmptyState>
          ) : (
            <div>
              <div className="row-between mb-2" style={{ flexWrap: "wrap" }}>
                <h2 style={{ fontSize: 24 }}>Player statistics</h2>
                <span className="small muted">From {completedMatches} completed matches</span>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th style={{ width: 56 }}>Rank</th>
                      <th>Player</th>
                      <th>Team</th>
                      <th className="num">Played</th>
                      <th className="num">Wins</th>
                      <th className="num">Losses</th>
                      <th className="num">Win %</th>
                      <th className="num">Points diff</th>
                    </tr>
                  </thead>
                  <tbody>
                    {statsRows.map((row, index) => (
                      <tr key={row.userId}>
                        <td>
                          <span className={`rank-num${index === 0 ? " top" : ""}`}>{index + 1}</span>
                        </td>
                        <td>
                          <Link href={`/players/${row.user.username}`} className="table-person">
                            <Avatar person={row.user} size="sm" />
                            <span>
                              <strong>{fullName(row.user)}</strong>
                              <span>@{row.user.username}</span>
                            </span>
                          </Link>
                        </td>
                        <td className="small">{row.teamName}</td>
                        <td className="num">{row.played}</td>
                        <td className="num"><strong>{row.wins}</strong></td>
                        <td className="num">{row.losses}</td>
                        <td className="num">{Math.round(row.winPct * 100)}%</td>
                        <td className="num">{row.diff > 0 ? `+${row.diff}` : row.diff}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )
        ) : null}

        <div style={{ height: 30 }} />
      </div>
    </>
  );
}
