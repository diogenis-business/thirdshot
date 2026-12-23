import Link from "next/link";
import { CalendarClock, Trophy } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { fmtDateTime, teamName, toDateTimeInput } from "@/lib/format";
import { Badge, StatusBadge } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import DateField from "@/components/client/DateField";
import { ConfirmSubmit } from "@/components/client/ConfirmSubmit";
import { deleteScheduledMatchAction, saveMatchScheduleAction } from "@/app/actions/manage-matches";

export type ScheduleMatchData = Prisma.MatchGetPayload<{
  include: {
    teamA: { include: { members: { include: { user: { select: { firstName: true; lastName: true } } } } } };
    teamB: { include: { members: { include: { user: { select: { firstName: true; lastName: true } } } } } };
    games: true;
    court: { select: { name: true } };
  };
}>;

export function ScheduleMatchRow({
  match,
  courts,
  sessions = [],
  showSession = false,
  nextHref,
}: {
  match: ScheduleMatchData;
  courts: Array<{ id: string; name: string; status: string }>;
  sessions?: Array<{ id: string; name: string; date: Date; sessionNumber: number }>;
  showSession?: boolean;
  nextHref: string;
}) {
  const live = ["SCHEDULED", "IN_PROGRESS"].includes(match.status);
  const ready = !!match.teamAId && !!match.teamBId && match.status !== "CANCELLED";
  return (
    <div className="card card-pad" style={{ padding: "15px 17px" }}>
      <div className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
        <div className="row-wrap" style={{ gap: 6 }}>
          <Badge tone="outline">Round {match.round} · Match #{match.matchNumber}</Badge>
          {match.roundName ? <Badge tone="neutral">{match.roundName}</Badge> : null}
          {match.poolName ? <Badge tone="neutral">{match.poolName}</Badge> : null}
          {match.bracketId ? <Badge tone="neutral">Bracket match</Badge> : <Badge tone="neutral">Manual / extra</Badge>}
          <span className="tiny muted">Best of {match.bestOf}</span>
        </div>
        <StatusBadge status={match.status} />
      </div>

      <div className="row mt-2" style={{ flexWrap: "wrap", gap: 8 }}>
        <span className="score-teams" style={{ gap: 6 }}>
          <span style={{ opacity: match.winnerTeamId && match.winnerTeamId !== match.teamAId ? 0.6 : 1 }}>
            {match.winnerTeamId === match.teamAId ? <Trophy size={14} style={{ color: "var(--clay)" }} /> : null}
            {match.teamAId ? teamName(match.teamA) : "TBD"}
          </span>
          <span className="muted" style={{ fontWeight: 500 }}>vs</span>
          <span style={{ opacity: match.winnerTeamId && match.winnerTeamId !== match.teamBId ? 0.6 : 1 }}>
            {match.winnerTeamId === match.teamBId ? <Trophy size={14} style={{ color: "var(--clay)" }} /> : null}
            {match.teamBId ? teamName(match.teamB) : "TBD"}
          </span>
        </span>
        {match.games.length > 0 ? (
          <span className="row" style={{ gap: 5 }}>
            {[...match.games].sort((a, b) => a.gameNumber - b.gameNumber).map((g) => (
              <span key={g.id} className="code-chip">{g.teamAScore}–{g.teamBScore}</span>
            ))}
          </span>
        ) : null}
      </div>

      <div className="small muted mt-1">
        <CalendarClock size={13} style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} />
        {match.scheduledAt ? fmtDateTime(match.scheduledAt) : "Time to be announced"}
        {match.court ? ` · ${match.court.name}` : " · Court not set"}
        {!ready && match.status === "SCHEDULED" ? " · Waiting for both teams" : ""}
      </div>

      {live ? (
        <>
          <div className="divider" />
          <ActionForm
            action={saveMatchScheduleAction}
            submitLabel="Save schedule"
            pendingText="Saving…"
            submitClassName="btn btn-outline btn-sm"
            actionsClassName=""
          >
            <input type="hidden" name="matchId" value={match.id} />
            <div className="form-grid-3">
              <div className="field">
                <label className="label" htmlFor={`court-${match.id}`}>Court</label>
                <select className="select" id={`court-${match.id}`} name="courtId" defaultValue={match.courtId || ""}>
                  <option value="">No court yet</option>
                  {courts.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}{c.status !== "ACTIVE" ? ` (${c.status.toLowerCase()})` : ""}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="label" htmlFor={`time-${match.id}`}>Date &amp; time (event time)</label>
                <DateField id={`time-${match.id}`} name="scheduledAt" variant="input" withTime defaultValue={toDateTimeInput(match.scheduledAt)} />
                <span className="hint">Leave blank to show &ldquo;Time TBA&rdquo;.</span>
              </div>
              {showSession ? (
                <div className="field">
                  <label className="label" htmlFor={`session-${match.id}`}>League session</label>
                  <select className="select" id={`session-${match.id}`} name="sessionId" defaultValue={match.leagueSessionId || ""}>
                    <option value="">No session</option>
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="field" style={{ justifyContent: "flex-end" }}>
                  <span className="tiny muted">Players see court and time updates in My matches and notifications.</span>
                </div>
              )}
            </div>
          </ActionForm>
        </>
      ) : null}

      <div className="row-wrap mt-2" style={{ gap: 8, alignItems: "center" }}>
        {ready ? (
          <Link href={`/manage/matches/${match.id}`} className="btn btn-primary btn-sm">
            {match.status === "COMPLETED" ? "View / edit result" : match.status === "IN_PROGRESS" ? "Enter scores" : "Open match & score"}
          </Link>
        ) : null}
        {!match.bracketId && match.status === "SCHEDULED" ? (
          <form action={deleteScheduledMatchAction}>
            <input type="hidden" name="matchId" value={match.id} />
            <input type="hidden" name="next" value={nextHref} />
            <ConfirmSubmit
              confirmTitle="Delete this scheduled match?"
              confirmMessage="This manual match has no bracket links. It will be removed from the schedule permanently."
              confirmLabel="Delete match"
              className="btn btn-ghost btn-sm"
            >
              Delete match
            </ConfirmSubmit>
          </form>
        ) : null}
        {match.status === "CANCELLED" ? <span className="tiny muted">This slot is empty and was cancelled automatically.</span> : null}
      </div>
    </div>
  );
}
