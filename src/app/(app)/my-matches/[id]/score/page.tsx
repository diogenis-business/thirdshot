import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CircleCheck, Info, Lock, Trophy } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtDateTime, label as pretty, teamName } from "@/lib/format";
import { rulesForMatch } from "@/lib/matches";
import { submitPlayerScoreAction } from "@/app/actions/player-matches";
import { BackLink, Badge, InfoNote, PageHead } from "@/components/ui";
import { ScoreForm } from "@/components/client/ScoreForm";

export const metadata = { title: "Enter match score" };

const SCORING_OPEN = ["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS"];

export default async function PlayerScorePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser(`/my-matches/${id}/score`);
  const match = await prisma.match.findUnique({
    where: { id },
    include: {
      games: { orderBy: { gameNumber: "asc" } },
      teamA: { include: { members: { include: { user: { select: { firstName: true, lastName: true } } } } } },
      teamB: { include: { members: { include: { user: { select: { firstName: true, lastName: true } } } } } },
      tournament: { select: { name: true, slug: true, status: true } },
      league: { select: { name: true, slug: true, status: true, gamesTo: true, winBy: true, pointsCap: true } },
      division: true,
      leagueDivision: { select: { name: true } },
      session: { select: { name: true } },
      court: { select: { name: true } },
      bracket: { select: { name: true } },
    },
  });
  if (!match) notFound();
  if (!match.tournament && !match.league) notFound();

  const playerInA = match.teamA?.members.some((m) => m.userId === user.id) ?? false;
  const playerInB = match.teamB?.members.some((m) => m.userId === user.id) ?? false;
  if (!playerInA && !playerInB) notFound();

  const event = match.tournament ?? match.league;
  const eventStatus = match.tournament?.status ?? match.league?.status ?? "";
  const eventName = match.tournament?.name ?? match.league?.name ?? "Match";
  const rules = rulesForMatch(match);
  const myTeam = playerInA ? match.teamA : match.teamB;
  const oppTeam = playerInA ? match.teamB : match.teamA;
  const myTeamName = teamName(myTeam);
  const oppTeamName = teamName(oppTeam);
  const ready = !!match.teamAId && !!match.teamBId;
  const scoringOpen = SCORING_OPEN.includes(eventStatus);
  const completed = match.status === "COMPLETED";
  const cancelled = match.status === "CANCELLED";
  const roundText = match.roundName || match.poolName || `Round ${match.round}`;
  const iWon = completed && !!match.winnerTeamId && match.winnerTeamId === myTeam?.id;
  // Show the player's team first in the form. The action swaps team B games back.
  const initialGames = match.games.map((g) =>
    playerInA ? { teamAScore: g.teamAScore, teamBScore: g.teamBScore } : { teamAScore: g.teamBScore, teamBScore: g.teamAScore },
  );
  const membersLine = (team: typeof myTeam) =>
    team?.members.map((m) => `${m.user.firstName} ${m.user.lastName}`).join(" & ") || "";

  return (
    <>
      <BackLink href="/my-matches">Back to my matches</BackLink>
      <div className="mt-2">
        <PageHead
          eyebrow={`${eventName} · ${roundText} · Match #${match.matchNumber}`}
          title={completed ? "Match result" : "Enter match score"}
          description={`${match.division?.name || match.leagueDivision?.name || ""}${match.court ? ` · ${match.court.name}` : ""}${match.scheduledAt ? ` · ${fmtDateTime(match.scheduledAt)}` : ""}${match.session ? ` · ${match.session.name}` : ""}`}
          actions={
            <Link href="/my-matches" className="btn btn-outline btn-sm">
              <ArrowLeft size={14} /> My matches
            </Link>
          }
        />
      </div>

      <div className="card card-pad">
        <div className="row-between mb-3" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 10 }}>
          <div>
            <span className="eyebrow">Scoreboard</span>
            <h3 style={{ marginTop: 3 }}>{completed ? "Final score" : cancelled ? "Match cancelled" : ready ? "Your match" : "Waiting for teams"}</h3>
          </div>
          {match.scoreSource === "PLAYER" && completed ? <Badge tone="blue">Entered by a player</Badge> : null}
        </div>

        <div className="stack-sm">
          <div
            className="row-between"
            style={{
              padding: "11px 14px",
              borderRadius: 11,
              background: iWon ? "#eef8f2" : "var(--surface-2)",
              border: "1px solid var(--line)",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <span className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              {iWon ? <Trophy size={16} style={{ color: "var(--clay)" }} /> : null}
              <strong style={{ fontSize: 16 }}>{myTeamName}</strong>
              <span className="small muted">{membersLine(myTeam)}</span>
            </span>
            <Badge tone="neutral">Your team</Badge>
          </div>
          {completed && match.games.length > 0 ? (
            <div className="row-wrap" style={{ justifyContent: "center", gap: 6 }}>
              {initialGames.map((g, i) => (
                <span key={i} className="code-chip" style={{ fontSize: 14, padding: "5px 11px" }}>
                  Game {i + 1}: {g.teamAScore}–{g.teamBScore}
                </span>
              ))}
            </div>
          ) : (
            <div className="center small muted">vs</div>
          )}
          <div
            className="row-between"
            style={{
              padding: "11px 14px",
              borderRadius: 11,
              background: "var(--surface-2)",
              border: "1px solid var(--line)",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <span className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <strong style={{ fontSize: 16 }}>{oppTeamName}</strong>
              <span className="small muted">{membersLine(oppTeam)}</span>
            </span>
            <Badge tone="outline">Opponents</Badge>
          </div>
        </div>

        <div className="divider" />

        {cancelled ? (
          <InfoNote tone="warning">This match slot is empty and was cancelled. There is no score to enter.</InfoNote>
        ) : completed ? (
          <>
            <div className="alert alert-success" style={{ background: "#eef8f2", borderColor: "#cbe6d6", color: "#155c3c" }}>
              <CircleCheck size={17} />
              <span>
                <strong>{playerInA === (match.winnerTeamId === match.teamAId) ? "Your team won" : "Your team lost"}</strong>
                {match.completedAt ? ` · saved ${fmtDateTime(match.completedAt)}` : ""}. The score is final and the draw or standings are updated.
              </span>
            </div>
            <InfoNote tone="info">
              <Lock size={14} style={{ display: "inline", verticalAlign: "-2px", marginRight: 5 }} />
              Only the organizer can change a final score. If this score is wrong, contact your tournament director or league organizer. They can reopen the match and enter the correct score.
            </InfoNote>
            <div className="mt-2">
              <Link href="/my-matches" className="btn btn-outline btn-block">
                Back to my matches
              </Link>
            </div>
          </>
        ) : !ready ? (
          <InfoNote tone="warning">Both teams must be assigned before a score can be entered. Check back when the draw or schedule fills this match.</InfoNote>
        ) : !scoringOpen ? (
          <InfoNote tone="warning">
            <Info size={14} style={{ display: "inline", verticalAlign: "-2px", marginRight: 5 }} />
            This event is {pretty(eventStatus).toLowerCase()} and is not open for scoring. Ask the organizer for help.
          </InfoNote>
        ) : (
          <>
            <InfoNote tone="info">
              Enter the score from your side: <strong>{myTeamName}</strong> on the left, <strong>{oppTeamName}</strong> on the right. Check the score before you submit.
              Both teams get a notification with the result. Only the organizer can change a final score.
            </InfoNote>
            <div className="mt-3">
              <ScoreForm
                action={submitPlayerScoreAction}
                matchId={match.id}
                teamAName={myTeamName}
                teamBName={oppTeamName}
                bestOf={rules.bestOf}
                gamesTo={rules.gamesTo}
                winBy={rules.winBy}
                pointsCap={rules.pointsCap}
                initialGames={initialGames}
                submitLabel="Submit final score"
                footnote="Submitting checks the score against the event rules, updates the bracket or standings and notifies both teams. Only the organizer can change a final score."
              />
            </div>
            <p className="tiny muted mt-2" style={{ lineHeight: 1.5 }}>
              Wrong score after you submit? Contact the organizer. They can correct any score.
            </p>
          </>
        )}
      </div>
    </>
  );
}
