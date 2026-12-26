import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarDays, MapPin, Users } from "lucide-react";
import { prisma } from "@/lib/db";
import { fmtDate, fmtDateTime, fmtTime, fullName } from "@/lib/format";
import { computeStandings } from "@/lib/standings";
import { isPlayoffMatch } from "@/lib/league-finals";
import { isTieDivision } from "@/lib/team-ties";
import { rosterPlayers, substituteMembers } from "@/lib/roster";
import { Avatar, Badge, EmptyState, StatusBadge } from "@/components/ui";

export const metadata = { title: "Club league dashboard" };

const userSelect = {
  id: true,
  firstName: true,
  lastName: true,
  username: true,
  profile: { select: { avatarUrl: true } },
} as const;

export default async function InterClubDashboardPage({
  params,
}: {
  params: Promise<{ slug: string; clubSlug: string }>;
}) {
  const { slug, clubSlug } = await params;
  const league = await prisma.league.findUnique({
    where: { slug },
    include: {
      club: { select: { name: true, slug: true } },
      divisions: {
        orderBy: { sortOrder: "asc" },
        include: {
          teams: {
            where: { status: "ACTIVE" },
            orderBy: [{ seed: "asc" }, { name: "asc" }],
            include: {
              club: { select: { id: true, name: true } },
              members: {
                include: { user: { select: userSelect }, club: { select: { name: true } } },
                orderBy: { createdAt: "asc" },
              },
            },
          },
        },
      },
      matches: {
        orderBy: [{ round: "asc" }, { matchNumber: "asc" }],
        include: {
          games: { orderBy: { gameNumber: "asc" } },
          teamA: { select: { id: true, name: true } },
          teamB: { select: { id: true, name: true } },
          court: { select: { name: true } },
          session: { select: { name: true, date: true, startTime: true } },
        },
      },
    },
  });
  if (!league || league.status === "DRAFT" || league.format !== "INTER_CLUB") notFound();

  const club = await prisma.club.findUnique({
    where: { slug: clubSlug },
    select: { id: true, name: true, slug: true, city: true, state: true },
  });
  if (!club) notFound();

  const clubTeams = league.divisions.flatMap((division) =>
    division.teams.filter((t) => t.clubId === club.id).map((team) => ({ division, team })),
  );
  const teamIds = new Set(clubTeams.map((x) => x.team.id));

  const divisionBoards = league.divisions
    .filter((division) => division.teams.some((t) => t.clubId === club.id))
    .map((division) => {
      const regular = league.matches.filter((m) => m.leagueDivisionId === division.id && !isPlayoffMatch(m));
      const standings = computeStandings(division.teams, regular, { headToHead: true, gamesFirst: isTieDivision(division) });
      return { division, tie: isTieDivision(division), standings };
    });

  const fixtures = league.matches
    .filter((m) => m.status !== "CANCELLED" && ((m.teamAId && teamIds.has(m.teamAId)) || (m.teamBId && teamIds.has(m.teamBId))))
    .map((m) => {
      const oursA = !!m.teamAId && teamIds.has(m.teamAId);
      const ourTeam = oursA ? m.teamA : m.teamB;
      const opponent = oursA ? m.teamB : m.teamA;
      const played = m.status === "COMPLETED" && m.games.length > 0;
      const ourWins = m.games.filter((g) => (oursA ? g.teamAScore > g.teamBScore : g.teamBScore > g.teamAScore)).length;
      const oppWins = m.games.length - ourWins;
      const ourPts = m.games.reduce((sum, g) => sum + (oursA ? g.teamAScore : g.teamBScore), 0);
      const oppPts = m.games.reduce((sum, g) => sum + (oursA ? g.teamBScore : g.teamAScore), 0);
      const opponentName = opponent?.name || "TBD";
      return {
        id: m.id,
        ourName: ourTeam?.name || "Our team",
        opponentName,
        divisionName: league.divisions.find((d) => d.id === m.leagueDivisionId)?.name || "",
        roundName: m.roundName || (m.bracketType === "ROUND_ROBIN" ? `Round ${m.round}` : "Final"),
        scheduledAt: m.scheduledAt ?? m.session?.date ?? null,
        timeLabel: m.scheduledAt
          ? m.session?.startTime
            ? `${fmtDate(m.scheduledAt, "monthDay")} · ${fmtTime(m.session.date, m.session.startTime)}`
            : fmtDateTime(m.scheduledAt)
          : m.session
            ? `${fmtDate(m.session.date, "monthDay")} · ${fmtTime(m.session.date, m.session.startTime)}`
            : "time TBA",
        court: m.court?.name || null,
        status: m.status,
        played,
        ourWins,
        oppWins,
        ourPts,
        oppPts,
        won: m.winnerTeamId === ourTeam?.id,
        tie: ourWins === oppWins,
      };
    });
  const upcoming = fixtures.filter((f) => f.status === "SCHEDULED" || f.status === "IN_PROGRESS");
  const results = fixtures.filter((f) => f.played).reverse();

  return (
    <>
      <section className="page-hero">
        <div className="wrap">
          <div className="breadcrumb breadcrumb-light">
            <Link href="/leagues">Leagues</Link>
            <span>/</span>
            <Link href={`/leagues/${league.slug}`}>{league.name}</Link>
            <span>/</span>
            <span className="current">{club.name}</span>
          </div>
          <div className="pill-row mb-2">
            <Badge tone="outline">Inter-club league</Badge>
            <Badge tone="outline">Club dashboard</Badge>
          </div>
          <h1>{club.name}</h1>
          <p>
            {league.name} · {club.city}, {club.state}
          </p>
          <div className="page-hero-stats">
            <div>
              <strong>{clubTeams.length}</strong>
              <span>Team{clubTeams.length === 1 ? "" : "s"} in this league</span>
            </div>
            <div>
              <strong>{divisionBoards.length}</strong>
              <span>Division{divisionBoards.length === 1 ? "" : "s"}</span>
            </div>
            <div>
              <strong>{upcoming.length}</strong>
              <span>Upcoming fixtures</span>
            </div>
            <div>
              <strong>{results.length}</strong>
              <span>Results</span>
            </div>
          </div>
        </div>
      </section>

      <div className="wrap overlap-top">
        <div className="row-wrap mb-3" style={{ gap: 8 }}>
          <Link href={`/leagues/${league.slug}?tab=clubs`} className="btn btn-outline btn-sm">
            <ArrowLeft size={14} /> All clubs in {league.name}
          </Link>
          <Link href={`/clubs/${club.slug}`} className="btn btn-outline btn-sm">
            Club page
          </Link>
          <Link href={`/leagues/${league.slug}?tab=standings`} className="btn btn-outline btn-sm">
            Full standings
          </Link>
          <Link href={`/leagues/${league.slug}`} className="btn btn-outline btn-sm">
            Full schedule
          </Link>
        </div>

        {clubTeams.length === 0 ? (
          <div className="card card-pad-lg">
            <EmptyState
              icon={<Users />}
              title={`${club.name} has no confirmed teams yet`}
              action={
                <Link href={`/leagues/${league.slug}?tab=clubs`} className="btn btn-primary btn-sm">
                  Back to league clubs
                </Link>
              }
            >
              This club&apos;s teams appear here once the commissioner approves their application for {league.name}.
            </EmptyState>
          </div>
        ) : (
          <div className="detail-grid">
            <div className="detail-main">
              {divisionBoards.map(({ division, tie, standings }) => (
                <div className="card card-pad" key={division.id}>
                  <div className="card-head">
                    <div>
                      <span className="eyebrow">Division table</span>
                      <h3 style={{ marginTop: 3 }}>{division.name}</h3>
                    </div>
                    <span className="small muted">
                      {standings.filter((s) => s.played > 0).length} teams with results
                    </span>
                  </div>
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
                          <th className="num">Diff</th>
                          <th className="num">Win %</th>
                        </tr>
                      </thead>
                      <tbody>
                        {standings.map((row) => {
                          const ours = teamIds.has(row.teamId);
                          return (
                            <tr key={row.teamId} style={ours ? { background: "var(--surface-2)", fontWeight: 700 } : undefined}>
                              <td>
                                <span className={`rank-num${row.rank === 1 && row.played > 0 ? " top" : ""}`}>{row.rank}</span>
                              </td>
                              <td>
                                <strong>{row.teamName}</strong>{" "}
                                {ours ? <Badge tone="lime">{club.name}</Badge> : null}
                              </td>
                              <td className="num">{row.played}</td>
                              <td className="num">
                                <strong>{row.wins}</strong>
                              </td>
                              <td className="num">{row.losses}</td>
                              {tie ? (
                                <td className="num">
                                  {row.gamesWon}–{row.gamesLost}
                                </td>
                              ) : null}
                              <td className="num">{row.diff > 0 ? `+${row.diff}` : row.diff}</td>
                              <td className="num">{row.played ? `${Math.round(row.winPct * 100)}%` : "—"}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}

              <div>
                <span className="eyebrow">Rosters</span>
                <h2 style={{ fontSize: 24, margin: "3px 0 10px" }}>Our teams</h2>
                <div className="stack">
                  {clubTeams.map(({ division, team }) => {
                    const players = rosterPlayers(team.members);
                    const subs = substituteMembers(team.members);
                    return (
                      <div className="card card-pad" key={team.id}>
                        <div className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
                          <div>
                            <span className="eyebrow">{division.name}</span>
                            <h3 style={{ fontSize: 20, marginTop: 3 }}>{team.name || players.map((m) => m.user.lastName).join(" / ")}</h3>
                          </div>
                          <div className="row-wrap" style={{ gap: 6 }}>
                            {team.seed ? <Badge tone="lime">Seed {team.seed}</Badge> : null}
                            <Badge tone="neutral">
                              {players.length} / {division.teamSize} players
                            </Badge>
                          </div>
                        </div>
                        <div className="stack-sm mt-3">
                          {players.map((member) => (
                            <Link href={`/players/${member.user.username}`} key={member.userId} className="row">
                              <Avatar person={member.user} size="sm" />
                              <div className="grow">
                                <div className="small strong">{fullName(member.user)}</div>
                                <div className="tiny muted">
                                  @{member.user.username} · {member.role === "CAPTAIN" ? "Captain" : "Player"}
                                </div>
                              </div>
                            </Link>
                          ))}
                        </div>
                        {players.length < division.teamSize ? (
                          <p className="tiny muted mt-2">
                            {division.teamSize - players.length} roster spot{division.teamSize - players.length === 1 ? "" : "s"} still open — the organizer completes the roster before the schedule includes this team.
                          </p>
                        ) : null}
                        {subs.length > 0 ? (
                          <div className="mt-3" style={{ borderTop: "1px solid var(--line)", paddingTop: 9 }}>
                            <span className="eyebrow">Substitutes</span>
                            <div className="stack-sm mt-2">
                              {subs.map((sub) => (
                                <div className="row" key={sub.userId}>
                                  <Avatar person={sub.user} size="sm" />
                                  <div className="grow">
                                    <div className="small strong">{fullName(sub.user)}</div>
                                    <div className="tiny muted">
                                      @{sub.user.username} · substitute{sub.club ? ` · from ${sub.club.name}` : ""}
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <aside className="detail-side">
              <div className="card card-pad">
                <div className="card-head">
                  <div>
                    <span className="eyebrow">Fixtures</span>
                    <h3 style={{ marginTop: 3 }}>Upcoming &amp; scheduled</h3>
                  </div>
                  <CalendarDays size={18} className="muted" />
                </div>
                {upcoming.length === 0 ? (
                  <p className="small muted">
                    No scheduled fixtures yet. They appear when the commissioner generates the schedule and approves {club.name}&apos;s teams.
                  </p>
                ) : (
                  <div className="mini-list">
                    {upcoming.map((f) => (
                      <div className="mini-item" key={f.id} style={{ alignItems: "flex-start" }}>
                        <div className="mini-item-main">
                          <strong>
                            {f.ourName} vs {f.opponentName}
                          </strong>
                          <span>
                            {f.divisionName} · {f.roundName}
                            {` · ${f.timeLabel}`}
                            {f.court ? ` · ${f.court}` : ""}
                          </span>
                        </div>
                        <div className="mini-item-side">
                          <StatusBadge status={f.status} />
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
                    <h3 style={{ marginTop: 3 }}>Played matches</h3>
                  </div>
                </div>
                {results.length === 0 ? (
                  <p className="small muted">No results for {club.name} yet.</p>
                ) : (
                  <div className="mini-list">
                    {results.map((f) => (
                      <div className="mini-item" key={f.id} style={{ alignItems: "flex-start" }}>
                        <div className="mini-item-main">
                          <strong>
                            {f.ourName} vs {f.opponentName}
                          </strong>
                          <span>
                            {f.divisionName}
                            {f.scheduledAt ? ` · ${fmtDate(f.scheduledAt, "monthDay")}` : ""} · Games {f.ourWins}–{f.oppWins} · Points {f.ourPts}–{f.oppPts}
                          </span>
                        </div>
                        <div className="mini-item-side">
                          <Badge tone={f.won ? "green" : f.tie ? "amber" : "red"}>{f.won ? "Win" : f.tie ? "Tie" : "Loss"}</Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="side-box">
                <span className="eyebrow">Club</span>
                <div className="row mt-2">
                  <MapPin size={15} className="muted" />
                  <span className="small">
                    {club.name} · {club.city}, {club.state}
                  </span>
                </div>
                <Link href={`/clubs/${club.slug}`} className="btn btn-outline btn-sm btn-block mt-2">
                  Visit club page
                </Link>
                <Link href={`/leagues/${league.slug}`} className="btn btn-outline btn-sm btn-block mt-2">
                  Back to {league.name}
                </Link>
              </div>
            </aside>
          </div>
        )}
        <div style={{ height: 30 }} />
      </div>
    </>
  );
}
