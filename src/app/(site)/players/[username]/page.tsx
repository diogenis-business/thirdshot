import Link from "next/link";
import { notFound } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { CalendarDays, MapPin, Pencil, Swords, Trophy, Users } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { duprEnabled } from "@/lib/dupr";
import { fmtDate, fmtDateTime, fullName, label as pretty, teamDisplayName } from "@/lib/format";
import { gamesSummary } from "@/lib/scoring";
import { Avatar, Badge, ClubMark, EmptyState, StatusBadge } from "@/components/ui";

const matchInclude = {
  games: { orderBy: { gameNumber: "asc" as const } },
  teamA: { include: { members: { include: { user: { select: { firstName: true, lastName: true, username: true } } } } } },
  teamB: { include: { members: { include: { user: { select: { firstName: true, lastName: true, username: true } } } } } },
  tournament: { select: { name: true, slug: true } },
  league: { select: { name: true, slug: true } },
  court: { select: { name: true } },
} as const;

export async function generateMetadata({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const user = await prisma.user.findUnique({ where: { username }, select: { firstName: true, lastName: true } });
  return { title: user ? `${user.firstName} ${user.lastName} — Player profile` : "Player profile" };
}

export default async function PlayerProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ username: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { username } = await params;
  void searchParams;

  const player = await prisma.user.findUnique({
    where: { username },
    include: {
      profile: true,
      duprConnection: true,
      clubMemberships: { where: { status: "ACTIVE" }, include: { club: true }, orderBy: { joinedAt: "asc" } },
      tournamentRegs: {
        orderBy: { createdAt: "desc" },
        include: { tournament: { select: { name: true, slug: true, status: true, startDate: true } }, division: { select: { name: true } }, team: { include: { members: { include: { user: { select: { firstName: true, lastName: true } } } } } } },
      },
      leagueRegs: {
        orderBy: { createdAt: "desc" },
        include: { league: { select: { name: true, slug: true, status: true, startDate: true } }, division: { select: { name: true } }, team: { include: { members: { include: { user: { select: { firstName: true, lastName: true } } } } } } },
      },
    },
  });
  if (!player || !player.isActive) notFound();

  const viewer = await getCurrentUser();
  const matchFilter: Prisma.MatchWhereInput = {
    OR: [
      { teamA: { is: { members: { some: { userId: player.id } } } } },
      { teamB: { is: { members: { some: { userId: player.id } } } } },
    ],
  };
  const [recentMatches, upcomingMatches] = await Promise.all([
    prisma.match.findMany({
      where: { AND: [matchFilter, { status: "COMPLETED" }] },
      orderBy: { completedAt: "desc" },
      take: 20,
      include: matchInclude,
    }),
    prisma.match.findMany({
      where: { AND: [matchFilter, { status: { in: ["SCHEDULED", "IN_PROGRESS"] }, teamAId: { not: null }, teamBId: { not: null } }] },
      orderBy: { scheduledAt: "asc" },
      take: 5,
      include: matchInclude,
    }),
  ]);

  let wins = 0;
  let losses = 0;
  let pointsFor = 0;
  let pointsAgainst = 0;
  const history = recentMatches.map((match) => {
    const inA = match.teamA?.members.some((m) => m.userId === player.id) ?? false;
    const myTeam = inA ? match.teamA : match.teamB;
    const oppTeam = inA ? match.teamB : match.teamA;
    const won = !!myTeam && match.winnerTeamId === myTeam.id;
    if (won) wins += 1;
    else losses += 1;
    for (const g of match.games) {
      pointsFor += inA ? g.teamAScore : g.teamBScore;
      pointsAgainst += inA ? g.teamBScore : g.teamAScore;
    }
    const partners = (myTeam?.members || []).filter((m) => m.userId !== player.id).map((m) => fullName(m.user));
    return {
      match,
      won,
      myTeam,
      oppTeam,
      partners,
      score: gamesSummary(match.games),
    };
  });
  const played = wins + losses;
  const winPct = played ? wins / played : 0;
  const isOwn = viewer?.id === player.id;
  const profile = player.profile;
  const duprConn = duprEnabled() ? player.duprConnection : null;
  const doublesShown = duprConn?.doublesRating ?? profile?.duprDoubles ?? null;
  const singlesShown = duprConn?.singlesRating ?? profile?.duprSingles ?? null;
  const location = [profile?.city, profile?.state].filter(Boolean).join(", ");

  return (
    <div className="wrap" style={{ paddingTop: 26 }}>
      <div className="breadcrumb">
        <Link href="/rankings">Rankings</Link>
        <span>/</span>
        <span>{fullName(player)}</span>
      </div>

      <div className="profile-banner">
        <div className="profile-head">
          <Avatar person={player} size="xl" />
          <div className="grow">
            <span className="eyebrow eyebrow-lime">Player profile</span>
            <h1>{fullName(player)}</h1>
            <p>
              @{player.username}
              {location ? ` · ${location}` : ""}
              {profile?.skillLevel ? ` · ${profile.skillLevel} level` : ""}
            </p>
            <div className="pill-row mt-2">
              {doublesShown != null ? <Badge tone="lime">{doublesShown.toFixed(2)} {duprConn ? "DUPR" : "club"} doubles</Badge> : null}
              {singlesShown != null ? <Badge tone="outline">{singlesShown.toFixed(2)} {duprConn ? "DUPR" : "club"} singles</Badge> : null}
              {profile?.lookingForPartner ? <Badge tone="outline">Open to partner requests</Badge> : null}
              {player.clubMemberships[0] ? <Badge tone="outline">{player.clubMemberships[0].club.name}</Badge> : null}
            </div>
          </div>
          {isOwn ? (
            <div className="profile-head-actions">
              <Link href="/profile" className="btn btn-lime">
                <Pencil size={15} /> Edit profile
              </Link>
            </div>
          ) : null}
        </div>
      </div>

      <div className="stat-grid mb-3">
        <div className="stat-card lime">
          <div className="stat-card-top">
            <span className="stat-label">Match record</span>
            <span className="stat-icon"><Trophy size={15} /></span>
          </div>
          <div className="stat-value">{wins}–{losses}</div>
          <div className="stat-hint">Wins–losses in recent completed matches</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Win rate</div>
          <div className="stat-value">{played ? `${Math.round(winPct * 100)}%` : "—"}</div>
          <div className="stat-hint">{played} completed matches tracked</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Point differential</div>
          <div className="stat-value">{played ? `${pointsFor - pointsAgainst > 0 ? "+" : ""}${pointsFor - pointsAgainst}` : "—"}</div>
          <div className="stat-hint">{pointsFor} for · {pointsAgainst} against</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Events played</div>
          <div className="stat-value">{player.tournamentRegs.length + player.leagueRegs.length}</div>
          <div className="stat-hint">{player.tournamentRegs.length} tournaments · {player.leagueRegs.length} leagues</div>
        </div>
      </div>

      <div className="detail-grid">
        <div className="detail-main">
          <div className="card card-pad-lg">
            <div className="row" style={{ alignItems: "flex-start", gap: 14 }}>
              <div className="grow">
                <span className="eyebrow">About</span>
                <h2 style={{ fontSize: 24, margin: "4px 0 8px" }}>{profile?.headline || "Player on ThirdShot"}</h2>
                <p className="prose">{profile?.bio || "This player has not added a bio yet."}</p>
              </div>
            </div>
            <div className="divider" />
            <div className="pill-row small">
              {profile?.preferredFormats ? <Badge tone="neutral">Prefers {profile.preferredFormats}</Badge> : null}
              {profile?.handedness ? <Badge tone="neutral">{profile.handedness}-handed</Badge> : null}
              {profile?.yearsPlaying ? <Badge tone="neutral">{profile.yearsPlaying} years playing</Badge> : null}
              {profile?.gender ? <Badge tone="neutral">{pretty(profile.gender === "MALE" ? "MENS" : profile.gender === "FEMALE" ? "WOMENS" : profile.gender)}</Badge> : null}
            </div>
          </div>

          <div>
            <div className="row-between mb-2" style={{ flexWrap: "wrap" }}>
              <div>
                <span className="eyebrow">Match history</span>
                <h2 style={{ fontSize: 24, marginTop: 3 }}>Recent results</h2>
              </div>
              <span className="small muted">Last {history.length} completed matches</span>
            </div>
            {history.length === 0 ? (
              <EmptyState icon={<Swords />} title="No completed matches yet">
                Once {player.firstName} plays a tournament or league match, the result and score will appear here.
              </EmptyState>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Result</th>
                      <th>Event</th>
                      <th>Team & partner</th>
                      <th>Opponents</th>
                      <th>Score</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((row) => (
                      <tr key={row.match.id}>
                        <td>
                          <Badge tone={row.won ? "green" : "red"}>{row.won ? "Win" : "Loss"}</Badge>
                        </td>
                        <td>
                          {row.match.tournament ? (
                            <Link href={`/tournaments/${row.match.tournament.slug}/brackets`} className="link">
                              {row.match.tournament.name}
                            </Link>
                          ) : row.match.league ? (
                            <Link href={`/leagues/${row.match.league.slug}?tab=schedule`} className="link">
                              {row.match.league.name}
                            </Link>
                          ) : (
                            "Match"
                          )}
                          <div className="tiny muted">Round {row.match.round}{row.match.bracketType !== "ROUND_ROBIN" && row.match.bracketType !== "POOL" ? ` · ${pretty(row.match.bracketType)}` : ""}</div>
                        </td>
                        <td>
                          <strong>{teamDisplayName(row.myTeam)}</strong>
                          <div className="tiny muted">{row.partners.length ? `With ${row.partners.join(", ")}` : "Singles"}</div>
                        </td>
                        <td className="small">{teamDisplayName(row.oppTeam)}</td>
                        <td className="mono small strong">{row.score}</td>
                        <td className="small muted nowrap">{row.match.completedAt ? fmtDate(row.match.completedAt, "short") : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="grid grid-2">
            <div>
              <span className="eyebrow">Tournament history</span>
              <h2 style={{ fontSize: 22, margin: "3px 0 10px" }}>Tournaments</h2>
              {player.tournamentRegs.length === 0 ? (
                <div className="card card-pad small muted">No tournament registrations yet.</div>
              ) : (
                <div className="mini-list card card-pad" style={{ paddingTop: 6, paddingBottom: 6 }}>
                  {player.tournamentRegs.map((reg) => (
                    <Link href={`/tournaments/${reg.tournament.slug}`} key={reg.id} className="mini-item">
                      <div className="mini-item-icon">
                        <Trophy size={15} />
                      </div>
                      <div className="mini-item-main">
                        <strong>{reg.tournament.name}</strong>
                        <span>{reg.division.name} · {teamDisplayName(reg.team)}</span>
                      </div>
                      <div className="mini-item-side">
                        <StatusBadge status={reg.status} />
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
            <div>
              <span className="eyebrow">League history</span>
              <h2 style={{ fontSize: 22, margin: "3px 0 10px" }}>Leagues</h2>
              {player.leagueRegs.length === 0 ? (
                <div className="card card-pad small muted">No league registrations yet.</div>
              ) : (
                <div className="mini-list card card-pad" style={{ paddingTop: 6, paddingBottom: 6 }}>
                  {player.leagueRegs.map((reg) => (
                    <Link href={`/leagues/${reg.league.slug}`} key={reg.id} className="mini-item">
                      <div className="mini-item-icon">
                        <Users size={15} />
                      </div>
                      <div className="mini-item-main">
                        <strong>{reg.league.name}</strong>
                        <span>{reg.division.name} · {teamDisplayName(reg.team)}</span>
                      </div>
                      <div className="mini-item-side">
                        <StatusBadge status={reg.status} />
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <aside className="detail-side">
          <div className="side-box">
            <span className="eyebrow">Ratings</span>
            <h3 style={{ marginTop: 4 }}>{duprConn ? "DUPR ratings" : "Club ratings"}</h3>
            {duprConn ? (
              <>
                <div className="rating-grid mt-2">
                  <div className="rating-box">
                    <span>Doubles</span>
                    <strong>{duprConn.doublesRating?.toFixed(2) ?? "—"}</strong>
                    <small>DUPR</small>
                  </div>
                  <div className="rating-box">
                    <span>Singles</span>
                    <strong>{duprConn.singlesRating?.toFixed(2) ?? "—"}</strong>
                    <small>DUPR</small>
                  </div>
                  <div className="rating-box">
                    <span>Club doubles</span>
                    <strong>{profile?.duprDoubles?.toFixed(2) ?? "—"}</strong>
                    <small>ThirdShot</small>
                  </div>
                </div>
                <p className="tiny muted mt-2">
                  Official ratings from this player&apos;s connected DUPR account{duprConn.duprId ? ` (${duprConn.duprId})` : ""}. They update when DUPR sends a rating change.
                </p>
              </>
            ) : (
              <>
                <div className="rating-grid mt-2">
                  <div className="rating-box">
                    <span>Doubles</span>
                    <strong>{profile?.duprDoubles?.toFixed(2) ?? "—"}</strong>
                    <small>Club</small>
                  </div>
                  <div className="rating-box">
                    <span>Singles</span>
                    <strong>{profile?.duprSingles?.toFixed(2) ?? "—"}</strong>
                    <small>Club</small>
                  </div>
                  <div className="rating-box">
                    <span>Reliability</span>
                    <strong>{profile?.duprReliability ? `${Math.round(profile.duprReliability * 100)}%` : "—"}</strong>
                    <small>Club</small>
                  </div>
                </div>
                <p className="tiny muted mt-2">This player has not connected a DUPR account. These ratings are recorded on ThirdShot.</p>
              </>
            )}
          </div>

          <div className="side-box">
            <h3 style={{ fontSize: 18 }}>Upcoming matches</h3>
            {upcomingMatches.length === 0 ? (
              <p className="small muted mt-1">No scheduled matches right now. <Link href="/tournaments" className="link">Find a tournament</Link>.</p>
            ) : (
              <div className="mini-list mt-1">
                {upcomingMatches.map((match) => {
                  const inA = match.teamA?.members.some((m) => m.userId === player.id) ?? false;
                  const myTeam = inA ? match.teamA : match.teamB;
                  const opp = inA ? match.teamB : match.teamA;
                  return (
                    <div className="mini-item" key={match.id}>
                      <div className="mini-item-icon">
                        <CalendarDays size={15} />
                      </div>
                      <div className="mini-item-main">
                        <strong>{teamDisplayName(myTeam)} vs {teamDisplayName(opp)}</strong>
                        <span>
                          {match.scheduledAt ? fmtDateTime(match.scheduledAt) : "Time to be announced"}
                          {match.court ? ` · ${match.court.name}` : ""}
                          {match.tournament ? ` · ${match.tournament.name}` : match.league ? ` · ${match.league.name}` : ""}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="side-box">
            <h3 style={{ fontSize: 18 }}>Clubs</h3>
            {player.clubMemberships.length === 0 ? (
              <p className="small muted mt-1">Not a member of a public club yet.</p>
            ) : (
              <div className="stack-sm mt-2">
                {player.clubMemberships.map((m) => (
                  <Link href={`/clubs/${m.club.slug}`} key={m.id} className="row">
                    <ClubMark club={m.club} size="sm" />
                    <div className="grow">
                      <div className="small strong">{m.club.name}</div>
                      <div className="tiny muted">
                        <MapPin size={11} style={{ display: "inline", verticalAlign: "-1px" }} /> {m.club.city}, {m.club.state}
                      </div>
                    </div>
                    <Badge tone={m.role === "MEMBER" ? "neutral" : "lime"}>{pretty(m.role)}</Badge>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
      <div style={{ height: 30 }} />
    </div>
  );
}
