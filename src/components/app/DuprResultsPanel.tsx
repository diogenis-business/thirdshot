import Link from "next/link";
import { ActionForm } from "@/components/client/ActionForm";
import { Badge, EmptyState } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { removeDuprMatchAction, sendAllDuprMatchesAction, sendDuprMatchAction } from "@/app/actions/dupr";
import type { DuprResultRow, DuprResultsData } from "@/lib/dupr-server";

function StatusBadge({ row }: { row: DuprResultRow }) {
  const status = row.submission?.status;
  if (!status) return <Badge tone="neutral">Not sent</Badge>;
  if (status === "SUBMITTED") return <Badge tone="green">Sent</Badge>;
  if (status === "FAILED") return <Badge tone="red">Failed</Badge>;
  if (status === "REMOVED") return <Badge tone="neutral">Removed</Badge>;
  return <Badge tone="outline">Sending</Badge>;
}

/** Organizer view of DUPR results for one tournament or league. */
export function DuprResultsPanel({
  kind,
  eventId,
  data,
  overviewHref,
}: {
  kind: "TOURNAMENT" | "LEAGUE";
  eventId: string;
  data: DuprResultsData;
  overviewHref: string;
}) {
  const { event, rows, counts } = data;
  const unsent = rows.filter((row) => row.sendLabel && row.submission?.status !== "SUBMITTED").length;

  return (
    <>
      <div className="pill-row mb-3">
        <Badge tone={counts.sent > 0 ? "green" : "neutral"}>{counts.sent} sent</Badge>
        <Badge tone={counts.failed > 0 ? "red" : "neutral"}>{counts.failed} failed</Badge>
        <Badge tone={counts.notSent > 0 ? "outline" : "neutral"}>{counts.notSent} not sent</Badge>
        {counts.removed > 0 ? <Badge tone="neutral">{counts.removed} removed</Badge> : null}
        <span className="small muted">
          {event.name} · DUPR match type: {event.duprMatchType === "RALLY" ? "Rally scoring" : "Sideout scoring"}
        </span>
      </div>

      {!event.duprSubmit ? (
        <div className="alert alert-warning mb-3" role="status">
          <span>
            Results are not sent to DUPR for this {kind === "TOURNAMENT" ? "tournament" : "league"}. Turn on{" "}
            <strong>Send results to DUPR</strong> on the <Link href={overviewHref} className="link">Overview tab</Link>, then come back
            here to send the completed matches.
          </span>
        </div>
      ) : null}

      <div className="card card-pad mb-3">
        <div className="row-between" style={{ flexWrap: "wrap", gap: 10 }}>
          <p className="small muted" style={{ lineHeight: 1.55, maxWidth: 760 }}>
            Send completed singles and doubles matches to DUPR. Each player in a match needs a connected DUPR account and an
            eligible DUPR status. A match that is sent updates automatically when a score changes. Team tie matches are not sent.
            Questions about a result can go to the organizer or through the{" "}
            <Link href="/contact" className="link">contact page</Link>.
          </p>
          {event.duprSubmit && unsent > 0 ? (
            <ActionForm
              action={sendAllDuprMatchesAction}
              submitLabel={`Send all eligible (${unsent})`}
              pendingText="Sending…"
              submitClassName="btn btn-outline btn-sm"
            >
              <input type="hidden" name="kind" value={kind} />
              <input type="hidden" name="eventId" value={eventId} />
            </ActionForm>
          ) : null}
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState icon={<span aria-hidden>✓</span>} title="No completed matches yet">
          DUPR results show here after matches in this {kind === "TOURNAMENT" ? "tournament" : "league"} have final scores.
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Match</th>
                <th>Played</th>
                <th>DUPR</th>
                <th>Details</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.matchId}>
                  <td>
                    <strong>{row.label}</strong>
                    <div className="tiny muted">
                      {row.division}
                      {row.format ? ` · ${row.format === "SINGLES" ? "Singles" : "Doubles"}` : ""}
                    </div>
                  </td>
                  <td className="small muted nowrap">{row.playedAt ? fmtDateTime(row.playedAt) : "—"}</td>
                  <td>
                    <StatusBadge row={row} />
                    {row.submission?.status === "SUBMITTED" && row.submission.matchCode ? (
                      <div className="tiny muted">Match {row.submission.matchCode}</div>
                    ) : null}
                  </td>
                  <td style={{ maxWidth: 320 }}>
                    {row.reason ? (
                      <span className="small muted">{row.reason}</span>
                    ) : row.submission?.lastError && row.submission.status === "FAILED" ? (
                      <span className="small dupr-error">Last error: {row.submission.lastError}</span>
                    ) : row.submission?.status === "SUBMITTED" ? (
                      <span className="small muted">Updated {fmtDateTime(row.submission.updatedAt)}</span>
                    ) : row.submission?.status === "REMOVED" ? (
                      <span className="small muted">Removed {fmtDateTime(row.submission.updatedAt)}</span>
                    ) : (
                      <span className="small muted">Ready to send</span>
                    )}
                  </td>
                  <td>
                    <div className="row-wrap" style={{ gap: 6 }}>
                      {row.sendLabel ? (
                        <ActionForm
                          action={sendDuprMatchAction}
                          submitLabel={row.sendLabel}
                          pendingText="Sending…"
                          submitClassName="btn btn-primary btn-sm"
                        >
                          <input type="hidden" name="matchId" value={row.matchId} />
                        </ActionForm>
                      ) : null}
                      {row.canRemove ? (
                        <ActionForm
                          action={removeDuprMatchAction}
                          submitLabel="Remove"
                          pendingText="Removing…"
                          submitClassName="btn btn-ghost btn-sm"
                          confirmTitle="Remove this match from DUPR?"
                          confirmMessage="DUPR reverses the rating change from this match. You can send the match again later."
                          confirmLabel="Remove from DUPR"
                        >
                          <input type="hidden" name="matchId" value={row.matchId} />
                        </ActionForm>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
