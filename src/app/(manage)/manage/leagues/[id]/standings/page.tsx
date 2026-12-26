import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, ListChecks, Trophy } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fullName, label as pretty, teamName } from "@/lib/format";
import { requireLeagueManager } from "@/lib/manage";
import { computeEliminationResult, computeStandings } from "@/lib/standings";
import { finalsSettingLabel, isPlayoffMatch } from "@/lib/league-finals";
import { isTieDivision, tieFormatLabel } from "@/lib/team-ties";
import { Badge, EmptyState, Flash, InfoNote, PageHead, StatusBadge, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { LeagueTabs } from "@/components/app/ManageNav";
import { setLeagueStatusAction } from "@/app/actions/manage-leagues";
import { rosterPlayers } from "@/lib/roster";

export const metadata = { title: "League standings" };

const matchInclude = {
  games: { orderBy: { gameNumber: "asc" as const } },
  teamA: { include: { members: { include: { user: { select: { id: true, firstName: true, lastName: true } } } } } },
  teamB: { include: { members: { include: { user: { select: { id: true, firstName: true, lastName: true } } } } } },
} as const;

export default async function LeagueStandingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/manage/leagues/${id}/standings`);
  const league = await prisma.league.findUnique({
    where: { id },
    include: {
      divisions: {
        orderBy: { sortOrder: "asc" },
        include: { teams: { where: { status: "ACTIVE" }, include: { members: { include: { user: { select: { firstName: true, lastName: true } } } } } } },
      },
    },
  });
  if (!league) notFound();
  await requireLeagueManager(user, league.clubId);

  const [matches, sessions] = await Promise.all([
    prisma.match.findMany({ where: { leagueId: id }, orderBy: [{ round: "asc" }, { matchNumber: "asc" }], include: matchInclude }),
    prisma.leagueSession.findMany({ where: { leagueId: id }, select: { id: true, status: true } }),
  ]);

  const completed = matches.filter((m) => m.status === "COMPLETED");
  const unfinished = matches.filter((m) => ["SCHEDULED", "IN_PROGRESS"].includes(m.status)).length;
  const completedSeason = league.status === "COMPLETED";

  // Player statistics across all completed matches in the league.
  type PlayerStat = { id: string; name: string; team: string; played: number; wins: number; losses: number; ptsFor: number; ptsAgainst: number; gamesWon: number; gamesLost: number };
  const statMap = new Map<string, PlayerStat>();
  for (const match of completed) {
    if (!match.winnerTeamId) continue;
    const sides = [
      { team: match.teamA, mine: "A" as const },
      { team: match.teamB, mine: "B" as const },
    ];
    for (const { team, mine } of sides) {
      if (!team) continue;
      const won = match.winnerTeamId === team.id;
      for (const m of rosterPlayers(team.members)) {
        const entry = statMap.get(m.userId) || { id: m.userId, name: fullName(m.user), team: teamName(team), played: 0, wins: 0, losses: 0, ptsFor: 0, ptsAgainst: 0, gamesWon: 0, gamesLost: 0 };
        entry.name = fullName(m.user);
        entry.team = teamName(team);
        entry.played += 1;
        if (won) entry.wins += 1;
        else entry.losses += 1;
        for (const g of match.games) {
          const pf = mine === "A" ? g.teamAScore : g.teamBScore;
          const pa = mine === "A" ? g.teamBScore : g.teamAScore;
          entry.ptsFor += pf;
          entry.ptsAgainst += pa;
          if (pf > pa) entry.gamesWon += 1;
          else entry.gamesLost += 1;
        }
        statMap.set(m.userId, entry);
      }
    }
  }
  const playerStats = [...statMap.values()].sort((a, b) => b.wins - a.wins || b.played - a.played || b.ptsFor - b.ptsAgainst - (a.ptsFor - a.ptsAgainst) || a.name.localeCompare(b.name)).slice(0, 60);

  const divisions = league.divisions.map((division) => {
    const allMatches = matches.filter((m) => m.leagueDivisionId === division.id);
    // Standings use round-robin matches only. Playoff results decide the finals.
    const divisionMatches = allMatches.filter((m) => !isPlayoffMatch(m));
    const playoffMatches = allMatches
      .filter(isPlayoffMatch)
      .sort((a, b) => a.round - b.round || a.matchNumber - b.matchNumber);
    const tie = isTieDivision(division);
    const rows = computeStandings(division.teams, divisionMatches, { headToHead: true, gamesFirst: tie });
    const finals = computeEliminationResult(playoffMatches);
    const bronze = playoffMatches.find((m) => m.bracketType === "BRONZE");
    return {
      division,
      tie,
      rows,
      matches: divisionMatches,
      playoffMatches,
      finals,
      bronze,
      completed: divisionMatches.filter((m) => m.status === "COMPLETED").length,
    };
  });

  return (
    <>
      <PageHead
        eyebrow={`${league.name} · Standings`}
        title="Standings, stats & season close"
        description="Standings are computed from completed matches using wins, head-to-head, point differential and points scored. Player statistics cover the whole league."
        actions={
          <>
            <Link href={`/manage/leagues/${league.id}`} className="btn btn-outline btn-sm">
              <ArrowLeft size={14} /> Overview
            </Link>
            <Link href={`/leagues/${league.slug}?tab=standings`} className="btn btn-outline btn-sm" target="_blank">
              Public standings
            </Link>
          </>
        }
      />
      <LeagueTabs id={league.id} active="standings" />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="card card-pad mb-3">
        <div className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 14 }}>
          <div>
            <div className="row-wrap" style={{ gap: 8 }}>
              <span className="eyebrow">Season status</span>
              <StatusBadge status={league.status} />
            </div>
            <h3 style={{ marginTop: 5 }}>
              {completedSeason
                ? "The season is complete and final."
                : matches.length === 0
                  ? "No schedule generated yet"
                  : unfinished === 0
                    ? "Every scheduled match is final — ready to close the season."
                    : `${completed.length} of ${matches.length - matches.filter((m) => m.status === "CANCELLED").length} active matches completed`}
            </h3>
            <p className="small muted mt-1" style={{ lineHeight: 1.5 }}>
              {completedSeason
                ? "Captains and players see final standings. Reopen the season to correct a match result, then complete it again."
                : `${sessions.filter((s) => s.status === "COMPLETED").length} of ${sessions.length} sessions complete. Completing the season requires every scheduled match to be completed or cancelled, and notifies every registered team.`}
            </p>
          </div>
          <div>
            {completedSeason ? (
              <ActionForm action={setLeagueStatusAction} submitLabel="Reopen season" pendingText="Reopening…" submitClassName="btn btn-outline btn-sm" actionsClassName="">
                <input type="hidden" name="leagueId" value={league.id} />
                <input type="hidden" name="status" value="IN_PROGRESS" />
              </ActionForm>
            ) : (
              <ActionForm
                action={setLeagueStatusAction}
                submitLabel="Complete season & notify teams"
                pendingText="Completing…"
                submitClassName="btn btn-primary"
                confirmTitle={`Complete ${league.name}?`}
                confirmMessage="The season will be marked completed, final standings become official, open sessions are marked complete and every registered team is notified. You can reopen it later if a correction is needed."
                confirmLabel="Complete season"
                actionsClassName=""
              >
                <input type="hidden" name="leagueId" value={league.id} />
                <input type="hidden" name="status" value="COMPLETED" />
              </ActionForm>
            )}
          </div>
        </div>
      </div>

      {divisions.length === 0 ? (
        <div className="card card-pad-lg">
          <EmptyState icon={<ListChecks />} title="No divisions yet" action={<Link href={`/manage/leagues/${league.id}/divisions`} className="btn btn-primary btn-sm">Add a division</Link>}>
            Add a division, register teams and generate a schedule. Standings appear as soon as matches are scored.
          </EmptyState>
        </div>
      ) : (
        <div className="stack-lg">
          {divisions.map(({ division, tie, rows, matches: divisionMatches, playoffMatches, finals, bronze, completed: done }) => (
            <section className="card card-pad" key={division.id}>
              <div className="row-between mb-2" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 10 }}>
                <div>
                  <div className="row-wrap" style={{ gap: 7 }}>
                    <h2 style={{ fontSize: 23 }}>{division.name}</h2>
                    <Badge tone="outline">{division.teamSize === 1 ? "Singles" : `${division.teamSize}-player teams`}</Badge>
                    {tie ? <Badge tone="outline">{tieFormatLabel(division)}</Badge> : null}
                    {finals.champion ? (
                      <Badge tone="lime">Champion: {teamName(finals.champion)}</Badge>
                    ) : rows.length > 0 && done > 0 ? (
                      <Badge tone="lime">Leader: {rows[0].teamName}</Badge>
                    ) : null}
                  </div>
                  <p className="small muted mt-1">
                    {rows.length} team{rows.length === 1 ? "" : "s"} · {done} of {divisionMatches.filter((m) => m.status !== "CANCELLED").length} active matches completed
                  </p>
                </div>
                <div className="row-wrap">
                  <Link href={`/manage/leagues/${league.id}/schedule?division=${division.id}`} className="btn btn-outline btn-sm">
                    Match schedule
                  </Link>
                  <Link href={`/leagues/${league.slug}?tab=standings`} className="btn btn-outline btn-sm" target="_blank">
                    Public view
                  </Link>
                </div>
              </div>

              {divisionMatches.length === 0 ? (
                <InfoNote tone="warning">
                  No schedule exists for this division yet.{" "}
                  <Link href={`/manage/leagues/${league.id}/schedule?division=${division.id}`} className="link">Generate the round-robin schedule</Link>.
                </InfoNote>
              ) : rows.length === 0 ? (
                <p className="small muted">No teams are entered in this division.</p>
              ) : (
                <>
                  {done === 0 ? (
                    <InfoNote>
                      No completed matches yet. Standings fill in automatically as scores are entered from the{" "}
                      <Link href={`/manage/leagues/${league.id}/schedule?division=${division.id}`} className="link">schedule</Link>.
                    </InfoNote>
                  ) : null}
                  <div className="table-wrap" style={{ boxShadow: "none" }}>
                    <table className="standing-table">
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Team</th>
                          <th className="num">Played</th>
                          <th className="num">W</th>
                          <th className="num">L</th>
                          {tie ? <th className="num">Games</th> : null}
                          <th className="num">Win %</th>
                          <th className="num">Pts for</th>
                          <th className="num">Pts against</th>
                          <th className="num">Diff</th>
                          <th>Form</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row) => (
                          <tr key={row.teamId} className={row.rank === 1 && done > 0 ? "qualify" : ""}>
                            <td><span className={`rank-num${row.rank <= 3 ? " top" : ""}`}>{row.rank}</span></td>
                            <td><strong>{row.teamName}</strong></td>
                            <td className="num">{row.played}</td>
                            <td className="num">{row.wins}</td>
                            <td className="num">{row.losses}</td>
                            {tie ? <td className="num">{row.gamesWon}–{row.gamesLost}</td> : null}
                            <td className="num">{row.played ? `${Math.round(row.winPct * 100)}%` : "—"}</td>
                            <td className="num">{row.pointsFor}</td>
                            <td className="num">{row.pointsAgainst}</td>
                            <td className="num">{row.diff > 0 ? `+${row.diff}` : row.diff}</td>
                            <td>
                              <span className="row" style={{ gap: 3 }}>
                                {row.form.length === 0 ? <span className="tiny muted">—</span> : row.form.map((f, i) => (
                                  <span key={i} className={`badge ${f === "W" ? "badge-green" : "badge-red"}`} style={{ padding: "1px 5px", fontSize: 10 }}>{f}</span>
                                ))}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="tiny muted mt-2">
                    {tie
                      ? "Tiebreakers: wins, head-to-head among tied teams, games won, point differential, points scored, seed, team name. Playoff matches do not count in the table."
                      : "Tiebreakers: wins, head-to-head among tied teams, point differential, points scored, seed, team name. Playoff matches do not count in the table."}
                  </p>
                  {finals.champion ? (
                    <div className="mt-3">
                      <InfoNote tone="success">
                        <strong>Champion: {teamName(finals.champion)}</strong>
                        {finals.runnerUp ? ` · Runner-up: ${teamName(finals.runnerUp)}` : ""}
                        {bronze?.winnerTeamId
                          ? ` · Bronze: ${teamName(bronze.winnerTeamId === bronze.teamAId ? bronze.teamA : bronze.teamB)}`
                          : ""}
                      </InfoNote>
                    </div>
                  ) : playoffMatches.length > 0 ? (
                    <div className="mt-3">
                      <InfoNote>
                        Finals in progress ({finalsSettingLabel(division.finalsTeams, division.bronzeMatch)}):{" "}
                        {playoffMatches.filter((m) => m.status === "COMPLETED").length} of {playoffMatches.filter((m) => m.status !== "CANCELLED").length} playoff matches complete.{" "}
                        <Link href={`/manage/leagues/${league.id}/schedule?division=${division.id}`} className="link">Open the finals on the schedule</Link>.
                      </InfoNote>
                    </div>
                  ) : division.finalsTeams > 0 ? (
                    <div className="mt-3">
                      <InfoNote>
                        Finals: {finalsSettingLabel(division.finalsTeams, division.bronzeMatch)}.{" "}
                        <Link href={`/manage/leagues/${league.id}/schedule?division=${division.id}`} className="link">Generate the finals on the schedule</Link>{" "}
                        once every round-robin match has a final score.
                      </InfoNote>
                    </div>
                  ) : null}
                </>
              )}
            </section>
          ))}

          <section className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">Individual performance</span>
                <h3 style={{ marginTop: 3 }}>Player statistics</h3>
                <p className="small muted mt-1">Every player on a roster, across all completed league matches. Top {playerStats.length} shown, sorted by wins.</p>
              </div>
              <span className="stat-icon">
                <Trophy size={16} />
              </span>
            </div>
            {playerStats.length === 0 ? (
              <p className="small muted">Player statistics appear after the first completed match.</p>
            ) : (
              <div className="table-wrap" style={{ boxShadow: "none" }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Player</th>
                      <th>Team</th>
                      <th className="num">Played</th>
                      <th className="num">Wins</th>
                      <th className="num">Losses</th>
                      <th className="num">Win %</th>
                      <th className="num">Games W–L</th>
                      <th className="num">Points for</th>
                      <th className="num">Diff</th>
                    </tr>
                  </thead>
                  <tbody>
                    {playerStats.map((p) => (
                      <tr key={p.id}>
                        <td><strong>{p.name}</strong></td>
                        <td className="small muted">{p.team}</td>
                        <td className="num">{p.played}</td>
                        <td className="num">{p.wins}</td>
                        <td className="num">{p.losses}</td>
                        <td className="num">{p.played ? `${Math.round((p.wins / p.played) * 100)}%` : "—"}</td>
                        <td className="num">{p.gamesWon}–{p.gamesLost}</td>
                        <td className="num">{p.ptsFor}</td>
                        <td className="num">{p.ptsFor - p.ptsAgainst > 0 ? `+${p.ptsFor - p.ptsAgainst}` : p.ptsFor - p.ptsAgainst}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {completedSeason ? (
              <p className="small muted mt-3">
                <CheckCircle2 size={14} style={{ display: "inline", verticalAlign: "-2px", marginRight: 5, color: "var(--green)" }} />
                Season completed. Final standings are public on the league page.
              </p>
            ) : null}
          </section>
        </div>
      )}
    </>
  );
}
