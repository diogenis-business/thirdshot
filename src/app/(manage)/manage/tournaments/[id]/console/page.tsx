import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, CalendarClock, ChevronDown, ChevronUp, Clock, ListOrdered, Play, RotateCcw, Trophy, Tv } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { requireTournamentManager } from "@/lib/manage";
import { fmtDateTime } from "@/lib/format";
import { loadTournamentConsole } from "@/lib/match-console-data";
import { elapsedMinutes, liveMatchOnCourt, matchLabel, matchStage, openCourts, queueEntries } from "@/lib/match-console";
import { ActionForm } from "@/components/client/ActionForm";
import { ElapsedTimer } from "@/components/app/ConsoleTimer";
import { CopyField } from "@/components/client/CopyField";
import { Badge, Flash, InfoNote, PageHead, StatCard, firstParam } from "@/components/ui";
import { TournamentTabs } from "@/components/app/ManageNav";
import {
  assignMatchToCourtAction,
  moveQueueMatchAction,
  returnMatchToQueueAction,
  runAutoAssignAction,
  setAutoAssignAction,
  setTvDisplayAction,
} from "@/app/actions/manage-console";

export const metadata = { title: "Match day" };

export default async function TournamentConsolePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/manage/tournaments/${id}/console`);
  const data = await loadTournamentConsole(id);
  if (!data) notFound();
  await requireTournamentManager(user, data.tournament.clubId);

  const { tournament, courts, matches } = data;
  const now = new Date();
  const activeCourts = courts.filter((c) => c.status === "ACTIVE");
  const open = openCourts(courts, matches);
  const openIds = new Set(open.map((c) => c.id));
  const queue = queueEntries(matches, courts);
  const liveCount = matches.filter((m) => m.status === "IN_PROGRESS").length;
  const ready = queue.filter((q) => q.waitingOn.length === 0);
  const waiting = queue.filter((q) => q.waitingOn.length > 0);
  const done = matches.filter((m) => m.status === "COMPLETED").length;
  const waitingTeams = matches.filter((m) => m.status === "SCHEDULED" && (!m.teamA || !m.teamB)).length;

  // Public TV address for this tournament (the key is the only secret).
  const hdrs = await headers();
  const host = hdrs.get("x-forwarded-host") ?? hdrs.get("host") ?? "";
  const proto = hdrs.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  const tvUrl = tournament.tvKey ? (host ? `${proto}://${host}/live/${tournament.tvKey}` : `/live/${tournament.tvKey}`) : null;

  return (
    <>
      <PageHead
        eyebrow={`${tournament.name} · Match day`}
        title="Match-day console"
        description="See what is live on each court, pick the next match from the queue across every division and pool, send it to an open court, watch the court timer, and show the board on a TV."
        actions={
          <>
            <Link href={`/manage/tournaments/${tournament.id}`} className="btn btn-outline btn-sm">
              <ArrowLeft size={14} /> Overview
            </Link>
            <Link href={`/manage/tournaments/${tournament.id}/schedule`} className="btn btn-outline btn-sm">
              <CalendarClock size={14} /> Schedule &amp; courts
            </Link>
          </>
        }
      />
      <TournamentTabs id={tournament.id} active="console" />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="grid grid-4" style={{ marginBottom: 18 }}>
        <StatCard label="Live on court" value={liveCount} hint={`${open.length} of ${activeCourts.length} active court${activeCourts.length === 1 ? "" : "s"} open`} icon={<Play size={16} />} tone="lime" />
        <StatCard label="Ready in queue" value={ready.length} hint="Both teams set, no player on court" icon={<ListOrdered size={16} />} />
        <StatCard label="Waiting on players" value={waiting.length} hint="A player is still in a live match" icon={<Clock size={16} />} />
        <StatCard label="Completed" value={done} hint={waitingTeams > 0 ? `${waitingTeams} slot${waitingTeams === 1 ? "" : "s"} still waiting for teams` : "All teams are set"} icon={<Trophy size={16} />} />
      </div>

      <div className="card card-pad" style={{ marginBottom: 18, display: "flex", justifyContent: "space-between", gap: 14, flexWrap: "wrap", alignItems: "center" }}>
        <div>
          <div className="row-wrap" style={{ gap: 8, alignItems: "center" }}>
            <strong>Auto-assign</strong>
            {tournament.autoAssign ? <Badge tone="lime">On</Badge> : <Badge tone="neutral">Paused</Badge>}
          </div>
          <p className="small muted mt-1" style={{ marginBottom: 0, maxWidth: 640 }}>
            {tournament.autoAssign
              ? "Ready matches go to open courts by themselves when a court frees after a final score. They go out in the queue order below. After you return a match to the queue, its court stays open until the next score or Run auto-assign now."
              : "Off. Send matches to courts by hand from the queue below. Turn it on to fill open courts in the queue order."}
          </p>
        </div>
        <div className="row-wrap" style={{ gap: 8, alignItems: "flex-start" }}>
          <ActionForm
            action={setAutoAssignAction}
            submitLabel={tournament.autoAssign ? "Pause auto-assign" : "Turn on auto-assign"}
            pendingText={tournament.autoAssign ? "Pausing…" : "Starting…"}
            submitClassName={tournament.autoAssign ? "btn btn-outline btn-sm" : "btn btn-primary btn-sm"}
            actionsClassName=""
          >
            <input type="hidden" name="tournamentId" value={tournament.id} />
            <input type="hidden" name="enabled" value={tournament.autoAssign ? "0" : "1"} />
          </ActionForm>
          {tournament.autoAssign ? (
            <ActionForm
              action={runAutoAssignAction}
              submitLabel="Run auto-assign now"
              pendingText="Assigning…"
              submitClassName="btn btn-outline btn-sm"
              actionsClassName=""
            >
              <input type="hidden" name="tournamentId" value={tournament.id} />
            </ActionForm>
          ) : null}
        </div>
      </div>

      <div className="card card-pad" style={{ marginBottom: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 14, flexWrap: "wrap", alignItems: "center" }}>
          <div>
            <div className="row-wrap" style={{ gap: 8, alignItems: "center" }}>
              <strong>TV display</strong>
              {tournament.tvKey ? <Badge tone="lime">On</Badge> : <Badge tone="neutral">Off</Badge>}
            </div>
            <p className="small muted mt-1" style={{ marginBottom: 0, maxWidth: 640 }}>
              {tournament.tvKey
                ? "Read-only board with the live courts and the next matches from the queue. It updates by itself every 5 seconds. Anyone with this address can see it, so turn it off after the event."
                : "Off. Turn it on to get an address for the TV browser. The address is the only key, so the TV does not need a sign-in."}
            </p>
          </div>
          <div className="row-wrap" style={{ gap: 8, alignItems: "flex-start" }}>
            <Link href={`/manage/tournaments/${tournament.id}/console/tv`} className="btn btn-outline btn-sm">
              <Tv size={14} /> Open TV mode
            </Link>
            {tournament.tvKey ? (
              <>
                <ActionForm
                  action={setTvDisplayAction}
                  submitLabel="New link"
                  pendingText="Making…"
                  submitClassName="btn btn-outline btn-sm"
                  actionsClassName=""
                  confirmTitle="Make a new TV link?"
                  confirmMessage="The old TV address stops working at once. The TV needs the new address."
                  confirmLabel="Make a new link"
                >
                  <input type="hidden" name="tournamentId" value={tournament.id} />
                  <input type="hidden" name="mode" value="rotate" />
                </ActionForm>
                <ActionForm
                  action={setTvDisplayAction}
                  submitLabel="Turn off TV display"
                  pendingText="Turning off…"
                  submitClassName="btn btn-ghost btn-sm"
                  actionsClassName=""
                  confirmTitle="Turn off the TV display?"
                  confirmMessage="The TV address stops working at once. You can turn it on again later to get a new address."
                  confirmLabel="Turn off TV display"
                >
                  <input type="hidden" name="tournamentId" value={tournament.id} />
                  <input type="hidden" name="mode" value="off" />
                </ActionForm>
              </>
            ) : (
              <ActionForm
                action={setTvDisplayAction}
                submitLabel="Turn on TV display"
                pendingText="Starting…"
                submitClassName="btn btn-primary btn-sm"
                actionsClassName=""
              >
                <input type="hidden" name="tournamentId" value={tournament.id} />
                <input type="hidden" name="mode" value="on" />
              </ActionForm>
            )}
          </div>
        </div>
        {tvUrl ? <CopyField value={tvUrl} label="TV display address" /> : null}
      </div>

      {courts.length === 0 ? (
        <div className="alert alert-warning mb-3">
          <CalendarClock size={17} />
          <span>
            This club has no courts yet. <Link href="/manage/club/courts" className="link">Add courts in the club workspace</Link> to
            run matches from the console.
          </span>
        </div>
      ) : activeCourts.length === 0 ? (
        <InfoNote tone="warning">
          No court is marked active for this club. <Link href="/manage/club/courts" className="link">Set a court to active</Link> to
          use the court board.
        </InfoNote>
      ) : null}

      <section style={{ marginBottom: 24 }}>
        <span className="eyebrow">Courts</span>
        <h2 style={{ fontSize: 24, marginTop: 3, marginBottom: 12 }}>Live courts</h2>
        {activeCourts.length === 0 ? null : (
          <div className="grid grid-2">
            {activeCourts.map((court) => {
              const live = liveMatchOnCourt(matches, court.id);
              if (!live) {
                return (
                  <div key={court.id} className="card card-pad" style={{ borderStyle: "dashed", background: "var(--surface-2)" }}>
                    <div className="row-between" style={{ alignItems: "flex-start", gap: 8 }}>
                      <div>
                        <span className="eyebrow">Court</span>
                        <h3 style={{ marginTop: 3 }}>{court.name}</h3>
                      </div>
                      <Badge tone="outline">Open</Badge>
                    </div>
                    <p className="small muted mt-2" style={{ marginBottom: 0 }}>
                      No match in progress. Send a ready match from the queue below to start the court timer.
                    </p>
                  </div>
                );
              }
              const started = live.startedAt;
              const initial = elapsedMinutes(started, now) ?? 0;
              const roundText = matchStage(live);
              return (
                <div key={court.id} className="card card-pad" style={{ borderColor: "var(--lime)", boxShadow: "0 0 0 1px var(--lime) inset" }}>
                  <div className="row-between" style={{ alignItems: "flex-start", gap: 8 }}>
                    <div>
                      <span className="eyebrow">Court</span>
                      <h3 style={{ marginTop: 3 }}>{court.name}</h3>
                    </div>
                    <div className="row-wrap" style={{ gap: 6, alignItems: "center" }}>
                      <Badge tone="lime">Live</Badge>
                      <Badge tone="dark">
                        <Clock size={12} style={{ verticalAlign: "-2px", marginRight: 4 }} />
                        {started ? <ElapsedTimer startedAt={started.toISOString()} initialMinutes={initial} /> : "No timer"}
                      </Badge>
                    </div>
                  </div>
                  <p className="small muted mt-1" style={{ marginBottom: 8 }}>
                    {live.divisionName} · {roundText} · Match #{live.matchNumber}
                  </p>
                  <div className="stack-sm">
                    {[live.teamA, live.teamB].map((team, i) => (
                      <div key={i} className="row-between" style={{ padding: "9px 12px", borderRadius: 11, background: "var(--surface-2)", border: "1px solid var(--line)", gap: 8, flexWrap: "wrap" }}>
                        <strong>{team?.name ?? "TBD"}</strong>
                        <span className="small muted">{team?.players.map((p) => p.name).join(" & ") || "Roster not set"}</span>
                      </div>
                    ))}
                  </div>
                  <div className="row-wrap mt-3" style={{ gap: 8, alignItems: "flex-start" }}>
                    <Link href={`/manage/matches/${live.id}`} className="btn btn-primary btn-sm">
                      <Trophy size={14} /> Enter final score
                    </Link>
                    <ActionForm
                      action={returnMatchToQueueAction}
                      submitLabel="Return to queue"
                      pendingText="Returning…"
                      submitClassName="btn btn-ghost btn-sm"
                      actionsClassName=""
                      confirmTitle="Return this match to the queue?"
                      confirmMessage={`${matchLabel(live)} goes back to the queue and ${court.name} becomes open. No score is saved.`}
                      confirmLabel="Return to queue"
                    >
                      <input type="hidden" name="matchId" value={live.id} />
                    </ActionForm>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <div className="row-between" style={{ alignItems: "flex-end", flexWrap: "wrap", gap: 10, marginBottom: 10 }}>
          <div>
            <span className="eyebrow">Across every division and pool</span>
            <h2 style={{ fontSize: 24, marginTop: 3 }}>Match queue</h2>
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            {queue.length} match{queue.length === 1 ? "" : "es"} ready or waiting · {open.length} open court{open.length === 1 ? "" : "s"} ·
            use the arrows to change the order
          </p>
        </div>

        {matches.length === 0 ? (
          <InfoNote tone="warning">
            This tournament has no matches yet. <Link href={`/manage/tournaments/${tournament.id}/brackets`} className="link">Generate the draws on the Brackets tab</Link>{" "}
            or add matches on the Schedule tab.
          </InfoNote>
        ) : queue.length === 0 ? (
          <InfoNote>
            No match is in the queue right now. Matches appear here when both teams are set, they are not live, and they are not
            finished.
          </InfoNote>
        ) : (
          <>
            {open.length === 0 ? (
              <InfoNote tone="warning">
                All active courts are busy. Enter a score or return a live match to the queue to free a court.
              </InfoNote>
            ) : null}
            <div className="stack-sm" style={{ marginTop: open.length === 0 ? 12 : 0 }}>
              {queue.map(({ match, waitingOn }, i) => {
                const isWaiting = waitingOn.length > 0;
                const roundText = matchStage(match);
                return (
                  <div key={match.id} className="card card-pad" style={{ padding: "14px 17px" }}>
                    <div className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
                      <div className="row-wrap" style={{ gap: 6 }}>
                        <Badge tone="outline">{match.divisionName}</Badge>
                        <Badge tone="neutral">{roundText}</Badge>
                        <Badge tone="neutral">Match #{match.matchNumber}</Badge>
                        {match.scheduledAt ? <span className="tiny muted">{fmtDateTime(match.scheduledAt)}</span> : null}
                      </div>
                      <div className="row-wrap" style={{ gap: 6, alignItems: "center" }}>
                        <form action={moveQueueMatchAction} className="row" style={{ gap: 2, margin: 0 }}>
                          <input type="hidden" name="matchId" value={match.id} />
                          <button
                            type="submit"
                            name="direction"
                            value="up"
                            className="btn btn-ghost btn-sm"
                            style={{ padding: "4px 6px" }}
                            disabled={i === 0}
                            title="Move up in the queue"
                            aria-label={`Move ${matchLabel(match)} up in the queue`}
                          >
                            <ChevronUp size={15} />
                          </button>
                          <button
                            type="submit"
                            name="direction"
                            value="down"
                            className="btn btn-ghost btn-sm"
                            style={{ padding: "4px 6px" }}
                            disabled={i === queue.length - 1}
                            title="Move down in the queue"
                            aria-label={`Move ${matchLabel(match)} down in the queue`}
                          >
                            <ChevronDown size={15} />
                          </button>
                        </form>
                        {isWaiting ? <Badge tone="amber">Waiting on players</Badge> : <Badge tone="green">Ready</Badge>}
                      </div>
                    </div>
                    <div className="mt-2">
                      <strong style={{ fontSize: 16 }}>{match.teamA?.name ?? "TBD"}</strong>{" "}
                      <span className="muted" style={{ fontWeight: 500 }}>vs</span>{" "}
                      <strong style={{ fontSize: 16 }}>{match.teamB?.name ?? "TBD"}</strong>
                    </div>
                    {isWaiting ? (
                      <p className="small muted mt-1" style={{ marginBottom: 0 }}>
                        {waitingOn.map((w) => `${w.playerName} is still playing on ${w.courtName} (${w.matchLabel})`).join(" · ")}.
                        This match can go on court when that one ends.
                      </p>
                    ) : open.length === 0 ? null : (
                      <div style={{ marginTop: 8 }}>
                        <ActionForm
                          action={assignMatchToCourtAction}
                          submitLabel="Send to court"
                          pendingText="Sending…"
                          submitClassName="btn btn-primary btn-sm"
                          actionsClassName=""
                        >
                          <input type="hidden" name="matchId" value={match.id} />
                          <div className="row-wrap" style={{ gap: 8, alignItems: "flex-end" }}>
                            <div className="field" style={{ marginBottom: 0, minWidth: 190 }}>
                              <label className="label" htmlFor={`court-${match.id}`}>Open court</label>
                              <select className="select" id={`court-${match.id}`} name="courtId" required defaultValue="">
                                <option value="" disabled>Choose an open court…</option>
                                {open.map((c) => (
                                  <option key={c.id} value={c.id}>{c.name}</option>
                                ))}
                              </select>
                            </div>
                          </div>
                        </ActionForm>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="small muted mt-3">
              Sending a match to a court marks it live, starts the court timer and sends every player on both teams a court call:
              an in-app notice, and an email copy when email is set up. The match shows as live in My matches. A player can only be
              on one court at a time.
            </p>
          </>
        )}
      </section>

      <p className="tiny muted mt-3">
        <RotateCcw size={12} style={{ verticalAlign: "-1px", marginRight: 4 }} />
        Live matches on a court without a number can be assigned on the match page. Audio court calls and the referee kiosk come in
        later phases.
        <Link href={`/manage/tournaments/${tournament.id}/prep`} className="link" style={{ marginLeft: 6 }}>
          Plan the day in the Prep Wizard <ArrowRight size={12} style={{ verticalAlign: "-1px" }} />
        </Link>
      </p>
    </>
  );
}
