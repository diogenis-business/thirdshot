import Link from "next/link";
import { CalendarClock, ExternalLink, FileDown } from "lucide-react";
import { ActionForm } from "@/components/client/ActionForm";
import { Badge, InfoNote } from "@/components/ui";
import { cn, fmtDate } from "@/lib/format";
import { notifyPrepStartTimesAction, savePrepTimesAction } from "@/app/actions/manage-prep";
import {
  clockInput,
  defaultMatchMinutes,
  fmtClock,
  fmtLength,
  resolveDayStart,
  type PrepConflict,
  type PrepSimResult,
} from "@/lib/prep-sim";
import { AllClear, PanelHead } from "./PrepPanels";

export type PrepDayOption = { value: string; label: string };

export type PrepSimControlsData = {
  tournamentId: string;
  /** Wizard step to return to; empty on the full-page timeline. */
  step: string;
  /** Page the day form submits to. Defaults to the Prep Wizard step page. */
  formAction?: string;
  days: PrepDayOption[];
  day: string;
  courts: Array<{ id: string; name: string }>;
  courtIds: string[];
  teamCounts: Array<{ id: string; name: string; teamCount: number; registered: number; maxTeams: number }>;
};

function DaySelect({ id, days, day }: { id: string; days: PrepDayOption[]; day: string }) {
  return (
    <div className="field" style={{ marginBottom: 0 }}>
      <label className="label" htmlFor={id}>
        Day
      </label>
      <select className="select" id={id} name="day" defaultValue={day}>
        {days.map((d) => (
          <option key={d.value} value={d.value}>
            {d.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** The simulator controls stay in the page link only; nothing here is saved. */
function HiddenState({ data }: { data: PrepSimControlsData }) {
  return (
    <>
      {data.courtIds.map((id) => (
        <input key={id} type="hidden" name="courts" value={id} />
      ))}
      {data.teamCounts.map((d) => (
        <input key={d.id} type="hidden" name={`teams.${d.id}`} value={d.teamCount} />
      ))}
    </>
  );
}

/** Query text that carries the day, courts and team counts in a link. */
export function controlsQuery(data: PrepSimControlsData): string {
  const params = new URLSearchParams();
  params.set("day", data.day);
  if (data.courtIds.length === 0) params.append("courts", "");
  for (const id of data.courtIds) params.append("courts", id);
  for (const d of data.teamCounts) params.set(`teams.${d.id}`, String(d.teamCount));
  return params.toString();
}

export function SimControls({ data, compact = false }: { data: PrepSimControlsData; compact?: boolean }) {
  const action = data.formAction ?? `/manage/tournaments/${data.tournamentId}/prep`;
  if (compact) {
    return (
      <form method="get" action={action} className="prep-sim-day">
        {data.step ? <input type="hidden" name="step" value={data.step} /> : null}
        <HiddenState data={data} />
        <DaySelect id="prep-day-compact" days={data.days} day={data.day} />
        <button type="submit" className="btn btn-outline btn-sm">
          Show day
        </button>
      </form>
    );
  }
  const chosen = new Set(data.courtIds);
  return (
    <form method="get" action={action} className="prep-sim-controls">
      {data.step ? <input type="hidden" name="step" value={data.step} /> : null}
      <div className="prep-sim-grid">
        <DaySelect id="prep-day-full" days={data.days} day={data.day} />
        <button type="submit" className="btn btn-primary btn-sm">
          Run simulation
        </button>
      </div>
      <div>
        <span className="label">Courts in use</span>
        <div className="prep-sim-courts">
          {/* Empty value: shows the boxes were sent, so "none ticked" means no courts. */}
          <input type="hidden" name="courts" value="" />
          {data.courts.map((c) => (
            <label className="prep-check" key={c.id}>
              <input type="checkbox" name="courts" value={c.id} defaultChecked={chosen.has(c.id)} /> {c.name}
            </label>
          ))}
        </div>
      </div>
      <div>
        <span className="label">Teams per division</span>
        <div className="prep-sim-teams">
          {data.teamCounts.map((d) => (
            <label className="prep-team-input" key={d.id}>
              <span className="prep-team-name">{d.name}</span>
              <span className="tiny muted">
                {d.registered} registered · max {d.maxTeams}
              </span>
              <input className="input" type="number" name={`teams.${d.id}`} min={0} max={128} step={1} defaultValue={d.teamCount} />
            </label>
          ))}
        </div>
      </div>
    </form>
  );
}

/* -------------------------------- Simulator -------------------------------- */

export function SimulatorPanel({
  controls,
  sim,
  settings,
}: {
  controls: PrepSimControlsData;
  sim: PrepSimResult;
  settings: {
    dayStart: string | null;
    divisions: Array<{ id: string; name: string; bestOf: number; startTime: string | null; matchMinutes: number | null }>;
  };
}) {
  const usedCourts = new Set(sim.slots.map((s) => s.courtId)).size;
  return (
    <>
      <PanelHead
        title="Simulator"
        intro="Builds a slot plan for one day from the times below. Nothing is saved to the draw; the plan is an estimate."
      />

      <div className="prep-subcard">
        <div className="prep-subhead">
          <h3>Times and day start</h3>
          <p className="small muted">
            Saved to the tournament and its divisions. Empty fields use the defaults: day start 8:00 AM, a division starts at
            the day start, and a match lasts 25 minutes for best of 1, 40 for best of 3 and 55 for best of 5.
          </p>
        </div>
        <ActionForm
          action={savePrepTimesAction}
          submitLabel="Save times"
          pendingText="Saving…"
          submitClassName="btn btn-outline btn-sm"
        >
          <input type="hidden" name="tournamentId" value={controls.tournamentId} />
          <div className="field" style={{ marginBottom: 6, maxWidth: 180 }}>
            <label className="label" htmlFor="prep-day-start">
              Day start
            </label>
            <input
              className="input"
              id="prep-day-start"
              name="dayStart"
              type="time"
              defaultValue={clockInput(resolveDayStart(settings.dayStart))}
            />
          </div>
          {settings.divisions.map((d) => (
            <div className="prep-time-row" key={d.id}>
              <strong>{d.name}</strong>
              <div className="field" style={{ marginBottom: 0 }}>
                <label className="label" htmlFor={`prep-start-${d.id}`}>
                  Start time
                </label>
                <input
                  className="input"
                  id={`prep-start-${d.id}`}
                  name={`start:${d.id}`}
                  type="time"
                  defaultValue={d.startTime ?? ""}
                />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label className="label" htmlFor={`prep-min-${d.id}`}>
                  Minutes per match
                </label>
                <input
                  className="input"
                  id={`prep-min-${d.id}`}
                  name={`minutes:${d.id}`}
                  type="number"
                  min={5}
                  max={240}
                  step={1}
                  placeholder={`${defaultMatchMinutes(d.bestOf)}`}
                  defaultValue={d.matchMinutes ?? ""}
                />
              </div>
            </div>
          ))}
        </ActionForm>
      </div>

      <div className="prep-subcard">
        <div className="prep-subhead">
          <h3>Simulate a day</h3>
          <p className="small muted">
            Change the day, the courts and the team counts to test a plan. These choices stay in the page link and are not
            saved.
          </p>
        </div>
        <SimControls data={controls} />
      </div>

      {sim.totalMatches === 0 ? (
        <InfoNote tone="warning">
          No matches to simulate. Each division needs at least 2 teams, and at least one court must be ticked.
        </InfoNote>
      ) : (
        <>
          <div className="prep-stat-row">
            <div className="prep-stat">
              <span>Matches</span>
              <strong>{sim.totalMatches}</strong>
            </div>
            <div className="prep-stat">
              <span>Courts in use</span>
              <strong>
                {usedCourts} / {sim.courts.length}
              </strong>
            </div>
            <div className="prep-stat">
              <span>First match</span>
              <strong>{fmtClock(sim.startMinute ?? sim.dayStart)}</strong>
            </div>
            <div className="prep-stat">
              <span>Last match ends</span>
              <strong>{fmtClock(sim.endMinute ?? sim.dayStart)}</strong>
            </div>
          </div>

          <h3 className="prep-h3">Matches by division</h3>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Division</th>
                  <th className="num">Teams</th>
                  <th className="num">Matches</th>
                  <th className="num">Rounds</th>
                  <th className="num">First match</th>
                  <th className="num">Last match ends</th>
                  <th className="num">Length</th>
                </tr>
              </thead>
              <tbody>
                {sim.divisions.map((d) => (
                  <tr key={d.divisionId}>
                    <td>
                      <strong>{d.divisionName}</strong>
                    </td>
                    <td className="num">{d.teamCount}</td>
                    <td className="num">{d.matches}</td>
                    <td className="num">{d.rounds > 0 ? d.rounds : "—"}</td>
                    <td className="num">{d.startMinute != null ? fmtClock(d.startMinute) : "—"}</td>
                    <td className="num">{d.endMinute != null ? fmtClock(d.endMinute) : "—"}</td>
                    <td className="num">
                      {d.startMinute != null && d.endMinute != null ? fmtLength(d.endMinute - d.startMinute) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3 className="prep-h3">Slot plan</h3>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Division</th>
                  <th>Match</th>
                  <th>Court</th>
                  <th>Start</th>
                  <th>End</th>
                  <th>Teams</th>
                </tr>
              </thead>
              <tbody>
                {sim.slots.map((s) => (
                  <tr key={s.key}>
                    <td>{s.divisionName}</td>
                    <td>
                      <strong>{s.code}</strong>
                    </td>
                    <td>{s.courtName}</td>
                    <td>{fmtClock(s.startMinute)}</td>
                    <td>{fmtClock(s.endMinute)}</td>
                    <td>
                      {s.teamAName} vs {s.teamBName}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

/* --------------------------------- Timeline --------------------------------- */

export function TimelinePanel({ controls, sim, day, fullPage = false }: { controls: PrepSimControlsData; sim: PrepSimResult; day: string; fullPage?: boolean }) {
  const query = controlsQuery(controls);
  const prepBase = `/manage/tournaments/${controls.tournamentId}/prep`;
  const pdfHref = `${prepBase}/timeline-pdf?${query}`;
  const fullHref = `${prepBase}/timeline?${query}`;
  const firstStart = sim.startMinute ?? sim.dayStart;
  const lastEnd = sim.endMinute ?? sim.dayStart + 60;
  const axisStart = Math.floor(Math.min(sim.dayStart, firstStart) / 15) * 15;
  const axisEnd = Math.max(axisStart + 60, Math.ceil(lastEnd / 15) * 15);
  const span = axisEnd - axisStart;
  const pct = (minute: number) => ((minute - axisStart) / span) * 100;
  // Long days scroll sideways (2px per minute, within limits) so short blocks stay readable.
  const innerWidth = Math.min(2400, Math.max(680, span * 2));
  const trackPx = innerWidth - 140;
  // Widest tick step that still leaves room between ruler labels (the first label is left-aligned).
  const tickStep = [15, 30, 60, 120, 240].find((step) => step * (trackPx / span) >= 70) ?? 240;
  const ticks: number[] = [];
  for (let t = Math.ceil(axisStart / tickStep) * tickStep; t <= axisEnd; t += tickStep) ticks.push(t);
  const rows = sim.courts.map((court) => ({ court, slots: sim.slots.filter((s) => s.courtId === court.id) }));
  const legend = sim.divisions.filter((d) => d.matches > 0);

  return (
    <>
      {fullPage ? null : (
        <PanelHead
          title="Timeline"
          intro="Court rows and time across the top for one day. Each block is one match in the slot plan."
        />
      )}
      {sim.courts.length === 0 ? (
        <InfoNote tone="warning">No courts are ticked. Tick at least one court in the Simulator to see the timeline.</InfoNote>
      ) : (
        <>
          <div className="tl-head">
            <div>
              <strong>
                Day starts {fmtClock(sim.dayStart)} · {sim.courts.length} court{sim.courts.length === 1 ? "" : "s"} ·{" "}
                {sim.totalMatches} match{sim.totalMatches === 1 ? "" : "es"}
              </strong>
              <div className="small muted mt-1">{fmtDate(`${day}T00:00:00.000Z`, "long")}</div>
            </div>
            <div className="tl-tools">
              <SimControls data={controls} compact />
              {fullPage ? null : (
                <Link href={fullHref} target="_blank" rel="noopener" className="btn btn-outline btn-sm">
                  <ExternalLink size={14} /> Open Full-Page Timeline
                </Link>
              )}
              <a href={pdfHref} className="btn btn-outline btn-sm">
                <FileDown size={14} /> Export PDF
              </a>
            </div>
          </div>
          {legend.length > 0 ? (
            <div className="tl-legend" style={{ marginBottom: 10 }}>
              {legend.map((d) => (
                <span className="tl-chip" key={d.divisionId}>
                  <span className={cn("tl-dot", `c${d.divisionIndex % 8}`)} aria-hidden="true" />
                  {d.divisionName}
                </span>
              ))}
            </div>
          ) : null}
          <div className={cn("tl-scroll", fullPage && "tl-full")}>
            <div className="tl-inner" style={{ minWidth: innerWidth }}>
              <div className="tl-row tl-ruler-row">
                <span />
                <div className="tl-ruler">
                  {ticks.map((t, i) => (
                    <span
                      key={t}
                      className={cn("tl-tick", i === 0 && "is-first", i === ticks.length - 1 && "is-last")}
                      style={{ left: `${pct(t)}%` }}
                    >
                      {fmtClock(t)}
                    </span>
                  ))}
                </div>
              </div>
              {rows.map(({ court, slots }) => (
                <div className="tl-row" key={court.id}>
                  <div className="tl-row-label">
                    {court.name}
                    <span>
                      {slots.length} match{slots.length === 1 ? "" : "es"}
                    </span>
                  </div>
                  <div className="tl-track">
                    {ticks.map((t) => (
                      <span key={t} className="tl-line" style={{ left: `${pct(t)}%` }} />
                    ))}
                    {slots.map((s) => (
                      <div
                        key={s.key}
                        className={cn("tl-block", `c${s.divisionIndex % 8}`)}
                        style={{ left: `calc(${pct(s.startMinute)}% + 2px)`, width: `calc(${pct(s.endMinute) - pct(s.startMinute)}% - 4px)`, minWidth: 4 }}
                        title={`${s.code} · ${fmtClock(s.startMinute)}–${fmtClock(s.endMinute)} · ${s.divisionName} · ${s.teamAName} vs ${s.teamBName}`}
                      >
                        <span>{fullPage && pct(s.endMinute) - pct(s.startMinute) >= 7 ? `${s.code} · ${s.divisionName}` : s.code}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <p className="small muted mt-3">Times are estimates and subject to change.</p>
        </>
      )}
    </>
  );
}

/* ----------------------------- Player Conflicts ----------------------------- */

export function ConflictsPanel({
  controls,
  sim,
  conflicts,
  existingCount,
}: {
  controls: PrepSimControlsData;
  sim: PrepSimResult;
  conflicts: PrepConflict[];
  existingCount: number;
}) {
  const overlap = conflicts.filter((c) => c.kind === "overlap").length;
  const backToBack = conflicts.length - overlap;
  return (
    <>
      <PanelHead
        title="Player Conflicts"
        intro="Flags a player in two matches at the same time, and a player with two matches back to back and no rest slot. Checks the simulated slots and the matches already on this club's calendar for the day."
      />
      <div className="tl-head">
        <p className="small muted">
          {existingCount === 0
            ? "No other matches are scheduled at this club on this day."
            : `${existingCount} match${existingCount === 1 ? " is" : "es are"} already scheduled at this club on this day and included in the check.`}
        </p>
        <SimControls data={controls} compact />
      </div>
      {sim.totalMatches === 0 ? (
        <InfoNote tone="warning">No simulated matches for this day yet. Run the Simulator first.</InfoNote>
      ) : conflicts.length === 0 ? (
        <AllClear title="No player conflicts on this day.">
          Every player is free at the start of each match, or gets at least one slot of rest.
        </AllClear>
      ) : (
        <>
          <div className="row" style={{ gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
            {overlap > 0 ? (
              <Badge tone="red">
                {overlap} overlap{overlap === 1 ? "" : "s"}
              </Badge>
            ) : null}
            {backToBack > 0 ? (
              <Badge tone="amber">
                {backToBack} back to back
              </Badge>
            ) : null}
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Player</th>
                  <th>Problem</th>
                  <th>First match</th>
                  <th>Second match</th>
                </tr>
              </thead>
              <tbody>
                {conflicts.map((c, i) => (
                  <tr key={`${c.userId}-${c.kind}-${i}`}>
                    <td>
                      <strong>{c.playerName}</strong>
                    </td>
                    <td>
                      <Badge tone={c.kind === "overlap" ? "red" : "amber"}>
                        {c.kind === "overlap" ? "Overlap" : "Back to back"}
                      </Badge>
                    </td>
                    <td>
                      {c.first.label}
                      <div className="tiny muted">
                        {fmtClock(c.first.startMinute)}–{fmtClock(c.first.endMinute)}
                      </div>
                    </td>
                    <td>
                      {c.second.label}
                      <div className="tiny muted">
                        {fmtClock(c.second.startMinute)}–{fmtClock(c.second.endMinute)}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p className="small muted mt-3">
        Simulated teams above the registered count have no players yet, so they are not checked.
      </p>
    </>
  );
}

/* -------------------------------- Start Times ------------------------------- */

export function StartTimesPanel({ controls, sim }: { controls: PrepSimControlsData; sim: PrepSimResult }) {
  const registered = new Map(controls.teamCounts.map((d) => [d.id, d.registered]));
  return (
    <>
      <PanelHead
        title="Start Times"
        intro="Estimated start, finish and length for each division from the slot plan. Times are estimates and subject to change."
      />
      <div className="tl-head">
        <div>
          <strong>
            Day starts {fmtClock(sim.dayStart)} · {sim.courts.length} court{sim.courts.length === 1 ? "" : "s"}
          </strong>
        </div>
        <SimControls data={controls} compact />
      </div>
      {sim.courts.length === 0 ? (
        <InfoNote tone="warning">No courts are ticked. Tick at least one court in the Simulator to see the start times.</InfoNote>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Start</th>
                  <th>Est. end</th>
                  <th>Division</th>
                  <th className="num">Registered teams</th>
                  <th className="num">Simulated teams</th>
                  <th className="num">Matches</th>
                  <th className="num">Length</th>
                </tr>
              </thead>
              <tbody>
                {sim.divisions.map((d) => (
                  <tr key={d.divisionId}>
                    <td className="tight">
                      {d.startMinute != null ? (
                        <strong>{fmtClock(d.startMinute)}</strong>
                      ) : (
                        <span className="small muted">Needs 2 teams</span>
                      )}
                    </td>
                    <td className="tight">{d.endMinute != null ? fmtClock(d.endMinute) : "—"}</td>
                    <td>
                      <strong>{d.divisionName}</strong>
                    </td>
                    <td className="num">{registered.get(d.divisionId) ?? 0}</td>
                    <td className="num">{d.teamCount}</td>
                    <td className="num">{d.matches}</td>
                    <td className="num">
                      {d.startMinute != null && d.endMinute != null ? fmtLength(d.endMinute - d.startMinute) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted mt-3">
            <CalendarClock size={13} style={{ verticalAlign: "-2px", marginRight: 4 }} />
            Times are estimates and subject to change.
          </p>
        </>
      )}
    </>
  );
}

/* ----------------------------- Notify Participants --------------------------- */

export type PrepNotifyRow = {
  divisionId: string;
  divisionName: string;
  startMinute: number | null;
  endMinute: number | null;
  matches: number;
  /** Players in the division (roster players and entry holders). */
  players: number;
};

export function NotifyPanel({
  controls,
  sim,
  rows,
}: {
  controls: PrepSimControlsData;
  sim: PrepSimResult;
  rows: PrepNotifyRow[];
}) {
  const ready = rows.filter((r) => r.matches > 0 && r.startMinute != null && r.players > 0);
  const total = ready.reduce((sum, r) => sum + r.players, 0);
  return (
    <>
      <PanelHead
        title="Notify Participants"
        intro="Sends each player the planned start time of their division: an in-app notice, plus an email copy when the player has an email address. The notices use the current slot plan: the day and courts chosen in the Simulator."
      />
      <InfoNote>
        Players with an email address get the notice in the app and by email. Players with no email address get the in-app notice only. The result shows how many emails were sent, failed and skipped.
      </InfoNote>
      <div className="tl-head" style={{ marginTop: 12 }}>
        <div>
          <strong>
            {fmtClock(sim.dayStart)} start · {sim.courts.length} court{sim.courts.length === 1 ? "" : "s"} · {sim.totalMatches}{" "}
            match{sim.totalMatches === 1 ? "" : "es"}
          </strong>
          <div className="small muted mt-1">{controls.days.find((d) => d.value === controls.day)?.label ?? controls.day}</div>
        </div>
        <SimControls data={controls} compact />
      </div>
      {sim.totalMatches === 0 ? (
        <InfoNote tone="warning">
          No division has a planned start time yet. Run the Simulator first, with at least one court ticked and two or more
          teams in a division.
        </InfoNote>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Division</th>
                  <th>Planned start</th>
                  <th>Est. end</th>
                  <th className="num">Matched teams</th>
                  <th className="num">Players notified</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const hasStart = r.matches > 0 && r.startMinute != null;
                  return (
                    <tr key={r.divisionId}>
                      <td>
                        <strong>{r.divisionName}</strong>
                      </td>
                      <td className="tight">
                        {hasStart ? fmtClock(r.startMinute!) : <span className="small muted">No start time</span>}
                      </td>
                      <td className="tight">{hasStart && r.endMinute != null ? fmtClock(r.endMinute) : "—"}</td>
                      <td className="num">{r.matches}</td>
                      <td className="num">{hasStart ? r.players : 0}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="small muted mt-3">
            Times are estimates and subject to change. A player in two divisions gets one notice for each division.
          </p>
          {total > 0 ? (
            <div style={{ marginTop: 12 }}>
              <ActionForm
                action={notifyPrepStartTimesAction}
                submitLabel={`Send ${total} notice${total === 1 ? "" : "s"}`}
                pendingText="Sending…"
                submitClassName="btn btn-primary btn-sm"
                confirmTitle="Send start-time notices?"
                confirmMessage={`Send an in-app notice to ${total} player${total === 1 ? "" : "s"} across ${ready.length} division${
                  ready.length === 1 ? "" : "s"
                } with the planned start times? Players with an email address also get an email copy.`}
                confirmLabel="Send notices"
              >
                <input type="hidden" name="tournamentId" value={controls.tournamentId} />
                <input type="hidden" name="day" value={controls.day} />
                <HiddenState data={controls} />
              </ActionForm>
            </div>
          ) : (
            <InfoNote tone="warning">No players are in the matched divisions yet, so there is nobody to notify.</InfoNote>
          )}
        </>
      )}
    </>
  );
}

