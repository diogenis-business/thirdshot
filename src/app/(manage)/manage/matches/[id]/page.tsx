import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ArrowRight, CalendarClock, GitBranch, Play, RotateCcw, Trash2, Trophy } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtDateTime, label as pretty, teamName, toDateTimeInput } from "@/lib/format";
import { AppError, assertCanManageLeague, assertCanManageTournament } from "@/lib/rbac";
import { BackLink, Badge, Flash, InfoNote, PageHead, StatusBadge, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import DateField from "@/components/client/DateField";
import { ConfirmSubmit } from "@/components/client/ConfirmSubmit";
import { ScoreForm } from "@/components/client/ScoreForm";
import { TieScoreForm } from "@/components/client/TieScoreForm";
import { deleteScheduledMatchAction, reopenMatchAction, saveMatchScheduleAction, saveTieResultAction, startMatchAction, submitScoreAction } from "@/app/actions/manage-matches";
import { ensureTieGames, isTieDivision } from "@/lib/team-ties";

export const metadata = { title: "Manage match" };

export default async function ManageMatchPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/manage/matches/${id}`);
  const match = await prisma.match.findUnique({
    where: { id },
    include: {
      tournament: { include: { club: { select: { id: true, name: true, slug: true } } } },
      league: { include: { club: { select: { id: true, name: true, slug: true } } } },
      division: true,
      leagueDivision: true,
      session: true,
      bracket: { select: { name: true, stage: true } },
      court: { select: { id: true, name: true } },
      games: { orderBy: { gameNumber: "asc" } },
      nextMatch: { select: { id: true, round: true, matchNumber: true, bracketType: true } },
      loserNextMatch: { select: { id: true, round: true, matchNumber: true, bracketType: true } },
      teamA: { include: { members: { include: { user: { select: { firstName: true, lastName: true, username: true, profile: { select: { gender: true } } } } } } } },
      teamB: { include: { members: { include: { user: { select: { firstName: true, lastName: true, username: true, profile: { select: { gender: true } } } } } } } },
    },
  });
  if (!match) notFound();
  try {
    if (match.tournament) await assertCanManageTournament(user, match.tournament);
    else if (match.league) await assertCanManageLeague(user, match.league);
    else redirect("/manage");
  } catch (error) {
    if (error instanceof AppError) redirect("/manage?error=" + encodeURIComponent(error.message));
    throw error;
  }

  const tieDivision = match.leagueDivision && isTieDivision(match.leagueDivision) ? match.leagueDivision : null;
  if (tieDivision) await ensureTieGames(match.id);
  const tieGames = tieDivision
    ? await prisma.tieGame.findMany({ where: { matchId: match.id }, orderBy: { gameNumber: "asc" } })
    : [];
  const rosterA = (match.teamA?.members ?? []).map((m) => ({ id: m.userId, name: `${m.user.firstName} ${m.user.lastName}`.trim(), gender: m.user.profile?.gender ?? null }));
  const rosterB = (match.teamB?.members ?? []).map((m) => ({ id: m.userId, name: `${m.user.firstName} ${m.user.lastName}`.trim(), gender: m.user.profile?.gender ?? null }));
  const nameA = new Map(rosterA.map((p) => [p.id, p.name]));
  const nameB = new Map(rosterB.map((p) => [p.id, p.name]));
  const pairName = (names: Map<string, string>, p1: string | null, p2: string | null) =>
    [p1, p2].map((id) => (id ? names.get(id) ?? "Unknown" : "TBD")).join(" & ");
  const isTournament = !!match.tournament;
  const event = match.tournament || match.league;
  const club = match.tournament?.club || match.league?.club;
  const eventName = match.tournament?.name || match.league?.name || "Match";
  const eventStatus = match.tournament?.status || match.league?.status || "";
  const scoringOpen = ["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS"].includes(eventStatus);
  const scheduleHref = isTournament ? `/manage/tournaments/${match.tournamentId}/schedule` : `/manage/leagues/${match.leagueId}/schedule`;
  const backHref = isTournament ? `/manage/tournaments/${match.tournamentId}` : `/manage/leagues/${match.leagueId}`;
  const bracketHref = isTournament ? `/manage/tournaments/${match.tournamentId}/brackets` : `/manage/leagues/${match.leagueId}/standings`;

  const [courts, sessions] = await Promise.all([
    club ? prisma.court.findMany({ where: { clubId: club.id }, orderBy: { name: "asc" }, select: { id: true, name: true, status: true } }) : Promise.resolve([]),
    match.leagueId
      ? prisma.leagueSession.findMany({ where: { leagueId: match.leagueId }, orderBy: { sessionNumber: "asc" }, select: { id: true, name: true } })
      : Promise.resolve([]),
  ]);

  const source = match.division || match.league;
  const rules = {
    bestOf: match.bestOf || 1,
    gamesTo: source?.gamesTo ?? 11,
    winBy: source?.winBy ?? 2,
    pointsCap: source?.pointsCap ?? null,
  };
  const teamA = match.teamAId ? teamName(match.teamA) : "TBD";
  const teamB = match.teamBId ? teamName(match.teamB) : "TBD";
  const ready = !!match.teamAId && !!match.teamBId;
  const aWon = match.status === "COMPLETED" && match.winnerTeamId === match.teamAId;
  const bWon = match.status === "COMPLETED" && match.winnerTeamId === match.teamBId;
  const roundText = match.roundName || match.poolName || `Round ${match.round}`;

  return (
    <>
      <BackLink href={scheduleHref}>Back to schedule</BackLink>
      <div className="mt-2">
        <PageHead
          eyebrow={`${eventName} · Match #${match.matchNumber}`}
          title={ready ? `${teamA} vs ${teamB}` : "Match waiting for teams"}
          description={`${roundText}${match.poolName && match.roundName ? ` · ${match.poolName}` : ""} · Best of ${rules.bestOf}, games to ${rules.gamesTo}, win by ${rules.winBy}${rules.pointsCap ? `, cap ${rules.pointsCap}` : ""}${match.bracket ? ` · ${match.bracket.name}` : ""}`}
          actions={
            <>
              <Link href={scheduleHref} className="btn btn-outline btn-sm">
                <ArrowLeft size={14} /> Schedule
              </Link>
              <Link href={bracketHref} className="btn btn-outline btn-sm">
                <GitBranch size={14} /> {isTournament ? "Bracket" : "Standings"}
              </Link>
            </>
          }
        />
      </div>
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="detail-grid">
        <div className="detail-main">
          <div className="card card-pad">
            <div className="row-between mb-3" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 10 }}>
              <div>
                <span className="eyebrow">Scoreboard</span>
                <h3 style={{ marginTop: 3 }}>{match.status === "COMPLETED" ? "Final result" : match.status === "IN_PROGRESS" ? "Match in progress" : match.status === "CANCELLED" ? "Slot cancelled" : "Match scheduled"}</h3>
              </div>
              <div className="row-wrap" style={{ alignItems: "center", gap: 8 }}>
                {match.status === "COMPLETED" && match.scoreSource === "PLAYER" ? <Badge tone="blue">Entered by a player</Badge> : null}
                <StatusBadge status={match.status} className="badge-lg" />
              </div>
            </div>

            <div className="stack-sm">
              <div className="row-between" style={{ padding: "11px 14px", borderRadius: 11, background: aWon ? "#eef8f2" : "var(--surface-2)", border: "1px solid var(--line)" }}>
                <span className="row" style={{ gap: 8 }}>
                  {aWon ? <Trophy size={16} style={{ color: "var(--clay)" }} /> : null}
                  <strong style={{ fontSize: 16 }}>{teamA}</strong>
                  {match.teamA ? <span className="small muted">{match.teamA.members.map((m) => `${m.user.firstName} ${m.user.lastName}`).join(" & ")}</span> : null}
                </span>
                {match.status === "COMPLETED" ? <Badge tone={aWon ? "green" : "neutral"}>{aWon ? "Winner" : "Runner-up"}</Badge> : <span className="badge badge-outline">Team A</span>}
              </div>
              {match.games.length > 0 ? (
                <div className="row-wrap" style={{ justifyContent: "center", gap: 6 }}>
                  {match.games.map((g) => (
                    <span key={g.id} className="code-chip" style={{ fontSize: 13, padding: "4px 10px" }}>
                      Game {g.gameNumber}: {g.teamAScore}–{g.teamBScore}
                    </span>
                  ))}
                </div>
              ) : (
                <div className="center small muted">vs</div>
              )}
              <div className="row-between" style={{ padding: "11px 14px", borderRadius: 11, background: bWon ? "#eef8f2" : "var(--surface-2)", border: "1px solid var(--line)" }}>
                <span className="row" style={{ gap: 8 }}>
                  {bWon ? <Trophy size={16} style={{ color: "var(--clay)" }} /> : null}
                  <strong style={{ fontSize: 16 }}>{teamB}</strong>
                  {match.teamB ? <span className="small muted">{match.teamB.members.map((m) => `${m.user.firstName} ${m.user.lastName}`).join(" & ")}</span> : null}
                </span>
                {match.status === "COMPLETED" ? <Badge tone={bWon ? "green" : "neutral"}>{bWon ? "Winner" : "Runner-up"}</Badge> : <span className="badge badge-outline">Team B</span>}
              </div>
            </div>

            <div className="divider" />

            {match.status === "CANCELLED" ? (
              <InfoNote tone="warning">This slot is empty and was cancelled automatically by the bracket. It holds no match to score.</InfoNote>
            ) : !ready ? (
              <InfoNote tone="warning">
                Both teams must be assigned before this match can start. In a bracket, the slots fill automatically when the feeding matches finish.{" "}
                <Link href={bracketHref} className="link">Open the bracket</Link> to check progress. For a manual match, assign teams on the schedule.
              </InfoNote>
            ) : match.status === "COMPLETED" ? (
              <>
                <div className="alert alert-success" style={{ background: "#eef8f2", borderColor: "#cbe6d6", color: "#155c3c" }}>
                  <Trophy size={17} />
                  <span>
                    <strong>{aWon ? teamA : teamB} won</strong> {match.completedAt ? `on ${fmtDateTime(match.completedAt)}` : ""}.{" "}
                    {match.nextMatch ? `The winner advanced to Match #${match.nextMatch.matchNumber} (Round ${match.nextMatch.round}).` : "This was the final match on the winner path."}
                  </span>
                </div>
                {tieDivision ? (
                  <div className="stack-sm mt-3">
                    {tieGames.map((g) => (
                      <div
                        key={g.id}
                        className="row-between"
                        style={{ padding: "9px 12px", borderRadius: 11, background: "var(--surface-2)", border: "1px solid var(--line)", gap: 8, flexWrap: "wrap" }}
                      >
                        <span className="small">
                          <strong>{g.label}</strong>
                          {g.kind === "DOUBLES" ? (
                            <span className="muted"> · {pairName(nameA, g.teamAPlayer1Id, g.teamAPlayer2Id)} vs {pairName(nameB, g.teamBPlayer1Id, g.teamBPlayer2Id)}</span>
                          ) : (
                            <span className="muted"> · singles relay</span>
                          )}
                        </span>
                        {g.status === "SKIPPED" ? (
                          <Badge tone="neutral">Not needed</Badge>
                        ) : g.teamAScore != null && g.teamBScore != null ? (
                          <strong>{g.teamAScore}–{g.teamBScore}</strong>
                        ) : (
                          <Badge tone="neutral">No score</Badge>
                        )}
                      </div>
                    ))}
                  </div>
                ) : null}
                {scoringOpen ? (
                  <ActionForm
                    action={reopenMatchAction}
                    submitLabel="Reopen match to correct the score"
                    pendingText="Reopening…"
                    submitClassName="btn btn-outline"
                    confirmTitle="Reopen this match?"
                    confirmMessage="The result is cleared, the team that advanced to the next round is removed from that slot, and any reset match created from this grand final is kept in place. Later matches that have already started block reopening."
                    confirmLabel="Reopen match"
                  >
                    <input type="hidden" name="matchId" value={match.id} />
                    <p className="small muted" style={{ lineHeight: 1.5 }}>
                      <RotateCcw size={14} style={{ display: "inline", verticalAlign: "-2px", marginRight: 5 }} />
                      To change who won, reopen the match first. That clears advancement so you can enter the corrected score safely.
                    </p>
                  </ActionForm>
                ) : (
                  <InfoNote tone="warning">
                    This event is marked completed, so scores are locked. Reopen the event from its{" "}
                    <Link href={isTournament ? `/manage/tournaments/${match.tournamentId}/results` : `/manage/leagues/${match.leagueId}/standings`} className="link">results page</Link>{" "}
                    to edit results.
                  </InfoNote>
                )}
              </>
            ) : (
              <>
                {match.status === "SCHEDULED" ? (
                  <div className="row-wrap mb-3" style={{ alignItems: "center", gap: 10 }}>
                    <ActionForm action={startMatchAction} submitLabel="Start match" pendingText="Starting…" submitClassName="btn btn-outline btn-sm" actionsClassName="">
                      <input type="hidden" name="matchId" value={match.id} />
                    </ActionForm>
                    <span className="small muted">Starting marks the match live for players and sends a court call when a court is set. You can also enter the final score directly below when it finishes.</span>
                  </div>
                ) : null}
                {scoringOpen ? (
                  tieDivision ? (
                    <TieScoreForm
                      action={saveTieResultAction}
                      matchId={match.id}
                      teamAName={teamA}
                      teamBName={teamB}
                      rosterA={rosterA}
                      rosterB={rosterB}
                      games={tieGames.map((g) => ({
                        id: g.id,
                        gameNumber: g.gameNumber,
                        label: g.label,
                        kind: g.kind,
                        teamAPlayer1Id: g.teamAPlayer1Id,
                        teamAPlayer2Id: g.teamAPlayer2Id,
                        teamBPlayer1Id: g.teamBPlayer1Id,
                        teamBPlayer2Id: g.teamBPlayer2Id,
                        teamAScore: g.teamAScore,
                        teamBScore: g.teamBScore,
                        status: g.status,
                      }))}
                      tieFormat={tieDivision.tieFormat}
                      gamesTo={match.league?.gamesTo ?? 11}
                      winBy={match.league?.winBy ?? 2}
                      pointsCap={match.league?.pointsCap ?? null}
                    />
                  ) : (
                    <ScoreForm
                      action={submitScoreAction}
                      matchId={match.id}
                      teamAName={teamA}
                      teamBName={teamB}
                      bestOf={rules.bestOf}
                      gamesTo={rules.gamesTo}
                      winBy={rules.winBy}
                      pointsCap={rules.pointsCap}
                      initialGames={match.games.map((g) => ({ teamAScore: g.teamAScore, teamBScore: g.teamBScore }))}
                      submitLabel={match.status === "IN_PROGRESS" ? "Save final score & advance" : "Save final score"}
                    />
                  )
                ) : (
                  <InfoNote tone="warning">
                    This event is {pretty(eventStatus).toLowerCase()} and is not open for scoring. Change its status on the{" "}
                    <Link href={backHref} className="link">overview page</Link> first.
                  </InfoNote>
                )}
              </>
            )}
          </div>

          <div className="card card-pad">
            <span className="eyebrow">Match details</span>
            <h3 style={{ marginTop: 3 }}>Context</h3>
            <div className="divider" />
            <div className="stack-sm small">
              <div className="row-between"><span className="muted">Event</span><strong>{eventName}</strong></div>
              <div className="row-between"><span className="muted">Division</span><strong>{match.division?.name || match.leagueDivision?.name || "—"}</strong></div>
              <div className="row-between"><span className="muted">Stage</span><strong>{match.bracket ? match.bracket.name : match.bracketId ? pretty(match.bracketType) : "Manual / extra match"}</strong></div>
              <div className="row-between"><span className="muted">Round / match</span><strong>{roundText} · Match #{match.matchNumber}</strong></div>
              <div className="row-between"><span className="muted">Scoring rules</span><strong>Best of {rules.bestOf} to {rules.gamesTo}, win by {rules.winBy}{rules.pointsCap ? `, cap ${rules.pointsCap}` : ""}</strong></div>
              <div className="row-between"><span className="muted">Scheduled</span><strong>{match.scheduledAt ? fmtDateTime(match.scheduledAt) : "Time TBA"}</strong></div>
              <div className="row-between"><span className="muted">Court</span><strong>{match.court?.name || "Not assigned"}</strong></div>
              {match.session ? <div className="row-between"><span className="muted">Session</span><strong>{match.session.name}</strong></div> : null}
              {match.completedAt ? <div className="row-between"><span className="muted">Completed</span><strong>{fmtDateTime(match.completedAt)}</strong></div> : null}
              {match.scoreSource ? (
                <div className="row-between"><span className="muted">Score entered by</span><strong>{match.scoreSource === "PLAYER" ? "Player (phone)" : "Organizer"}</strong></div>
              ) : null}
            </div>
          </div>
        </div>

        <aside className="detail-side">
          <div className="side-box">
            <span className="eyebrow">Court &amp; time</span>
            <h3 style={{ marginTop: 4 }}>Match schedule</h3>
            {["SCHEDULED", "IN_PROGRESS"].includes(match.status) ? (
              <ActionForm action={saveMatchScheduleAction} submitLabel="Save schedule" pendingText="Saving…" submitClassName="btn btn-primary btn-sm">
                <input type="hidden" name="matchId" value={match.id} />
                <div className="stack-sm">
                  <div className="field">
                    <label className="label" htmlFor="m-court">Court</label>
                    <select className="select" id="m-court" name="courtId" defaultValue={match.courtId || ""}>
                      <option value="">No court yet</option>
                      {courts.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}{c.status !== "ACTIVE" ? ` (${c.status.toLowerCase()})` : ""}</option>
                      ))}
                    </select>
                    {courts.length === 0 ? (
                      <span className="hint">
                        No courts at this club. <Link href="/manage/club/courts" className="link">Add courts</Link>.
                      </span>
                    ) : null}
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="m-time">Date &amp; time (event time)</label>
                    <DateField id="m-time" name="scheduledAt" variant="input" withTime defaultValue={toDateTimeInput(match.scheduledAt)} />
                    <span className="hint">Leave blank for &ldquo;Time TBA&rdquo;. Players see this in My matches.</span>
                  </div>
                  {match.leagueId ? (
                    <div className="field">
                      <label className="label" htmlFor="m-session">League session</label>
                      <select className="select" id="m-session" name="sessionId" defaultValue={match.leagueSessionId || ""}>
                        <option value="">No session</option>
                        {sessions.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                      <span className="hint">Clearing the time uses the session date.</span>
                    </div>
                  ) : null}
                </div>
              </ActionForm>
            ) : (
              <p className="small muted mt-1">
                <CalendarClock size={14} style={{ display: "inline", verticalAlign: "-2px", marginRight: 5 }} />
                {match.status === "COMPLETED" ? "Completed matches keep their recorded schedule." : "Cancelled slots cannot be rescheduled."}
              </p>
            )}
          </div>

          <div className="side-box">
            <span className="eyebrow">Advancement</span>
            <h3 style={{ marginTop: 4 }}>What happens next</h3>
            <div className="stack-sm mt-2 small" style={{ lineHeight: 1.5 }}>
              {match.nextMatch ? (
                <Link href={`/manage/matches/${match.nextMatch.id}`} className="side-step">
                  Winner → Match #{match.nextMatch.matchNumber} (Round {match.nextMatch.round}) <ArrowRight size={13} />
                </Link>
              ) : (
                <span className="muted">Winner: no onward match. This is a final or standalone match.</span>
              )}
              {match.loserNextMatch ? (
                <Link href={`/manage/matches/${match.loserNextMatch.id}`} className="side-step">
                  Loser → Match #{match.loserNextMatch.matchNumber} (Round {match.loserNextMatch.round}) <ArrowRight size={13} />
                </Link>
              ) : (
                <span className="muted">Loser: eliminated, or the match has no losers-bracket drop.</span>
              )}
              {match.bracketType === "GRAND_FINAL" ? (
                <span className="muted">If the losers-side finalist wins the grand final, a winner-take-all reset match is created automatically.</span>
              ) : null}
              <span className="muted"><Play size={12} style={{ display: "inline", verticalAlign: "-1px" }} /> Players on both teams are notified when a result is saved.</span>
            </div>
          </div>

          {!match.bracketId && match.status === "SCHEDULED" ? (
            <div className="side-box">
              <span className="eyebrow">Danger zone</span>
              <h3 style={{ marginTop: 4, fontSize: 18 }}>Delete manual match</h3>
              <p className="small muted mt-1" style={{ lineHeight: 1.5 }}>This match is not part of a generated draw, so it can be removed safely.</p>
              <form action={deleteScheduledMatchAction} className="mt-2">
                <input type="hidden" name="matchId" value={match.id} />
                <input type="hidden" name="next" value={scheduleHref} />
                <ConfirmSubmit
                  confirmTitle="Delete this scheduled match?"
                  confirmMessage="The match will be removed from the schedule permanently. This cannot be undone."
                  confirmLabel="Delete match"
                  className="btn btn-danger btn-sm"
                >
                  <Trash2 size={14} /> Delete match
                </ConfirmSubmit>
              </form>
            </div>
          ) : null}
        </aside>
      </div>
    </>
  );
}
