import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Check, CircleAlert } from "lucide-react";
import { ActionForm } from "@/components/client/ActionForm";
import { Badge, InfoNote } from "@/components/ui";
import { fmtDate, money } from "@/lib/format";
import { ratingSourceMode } from "@/lib/dupr";
import { savePrepMaxTeamsAction } from "@/app/actions/manage-prep";
import type {
  PrepAgeIssue,
  PrepDivision,
  PrepFieldRow,
  PrepIncompleteRow,
  PrepRatingIssue,
  PrepStep,
  PrepUnpaidRow,
} from "@/lib/prep";

export function PanelHead({ title, intro, link }: { title: string; intro?: string; link?: { href: string; label: string } }) {
  return (
    <div className="prep-panel-head">
      <div>
        <h2>{title}</h2>
        {intro ? <p className="small muted mt-1">{intro}</p> : null}
      </div>
      {link ? (
        <Link href={link.href} className="btn btn-outline btn-sm">
          {link.label} <ArrowRight size={14} />
        </Link>
      ) : null}
    </div>
  );
}

export function AllClear({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="alert alert-success" role="status">
      <Check size={17} />
      <div>
        <strong>{title}</strong>
        {children ? <div className="small">{children}</div> : null}
      </div>
    </div>
  );
}

function ratingRange(min: number | null, max: number | null) {
  if (min != null && max != null) return `${min.toFixed(2)}–${max.toFixed(2)}`;
  if (min != null) return `${min.toFixed(2)}+`;
  if (max != null) return `up to ${max.toFixed(2)}`;
  return "—";
}

function ageRange(min: number | null, max: number | null) {
  if (min != null && max != null) return `${min}–${max}`;
  if (min != null) return `${min}+`;
  if (max != null) return `up to ${max}`;
  return "—";
}

export function WelcomePanel({
  tournamentId,
  startDate,
  divisions,
  activeTeams,
  entries,
  courts,
  checks,
}: {
  tournamentId: string;
  startDate: Date;
  divisions: number;
  activeTeams: number;
  entries: number;
  courts: { active: number; total: number };
  checks: Array<{ stepId: string; label: string; count: number; detail: string }>;
}) {
  return (
    <>
      <PanelHead
        title="Welcome"
        intro="The Event Planner checks the tournament before the day starts. All 12 steps work now. Notify Participants sends in-app notices; email and SMS wait for the email/SMS backlog item."
      />
      <div className="rating-grid" style={{ marginBottom: 18 }}>
        <div className="rating-box">
          <span>Divisions</span>
          <strong>{divisions}</strong>
        </div>
        <div className="rating-box">
          <span>Active teams</span>
          <strong>{activeTeams}</strong>
        </div>
        <div className="rating-box">
          <span>Entries</span>
          <strong>{entries}</strong>
        </div>
        <div className="rating-box">
          <span>Courts in use</span>
          <strong>
            {courts.active} / {courts.total}
          </strong>
        </div>
      </div>
      <div className="mini-list">
        {checks.map((c) => (
          <div className="mini-item" key={c.stepId}>
            <span className={`prep-step-num ${c.count === 0 ? "is-clear" : "is-open"}`}>
              {c.count === 0 ? <Check size={14} /> : c.count}
            </span>
            <div className="mini-item-main">
              <strong>{c.label}</strong>
              <span>{c.detail}</span>
            </div>
            <div className="mini-item-side">
              <Link href={`/manage/tournaments/${tournamentId}/prep?step=${c.stepId}`} className="btn btn-outline btn-sm">
                Open
              </Link>
            </div>
          </div>
        ))}
      </div>
      <p className="small muted mt-3">
        First day: {fmtDate(startDate, "long")}. Use Back and Next below, or pick a step from the list.
      </p>
    </>
  );
}

export function UnpaidPanel({ tournamentId, rows }: { tournamentId: string; rows: PrepUnpaidRow[] }) {
  const head = (
    <PanelHead
      title="Unpaid Balances"
      intro="Entries still waiting for payment. The balance is the full entry total; there are no part payments."
      link={{ href: `/manage/tournaments/${tournamentId}/registrations?status=PENDING_PAYMENT`, label: "Open registrations" }}
    />
  );
  if (rows.length === 0) {
    return (
      <>
        {head}
        <AllClear title="No unpaid balances.">Every active entry is paid or free.</AllClear>
      </>
    );
  }
  return (
    <>
      {head}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Player</th>
              <th>Division</th>
              <th>Team</th>
              <th>Payment</th>
              <th className="num">Balance due</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.registrationId}>
                <td>
                  <strong>{r.playerName}</strong>
                </td>
                <td>{r.divisionName}</td>
                <td>{r.teamName}</td>
                <td>
                  <Badge tone={r.paymentStatus === "FAILED" ? "red" : "amber"}>
                    {r.paymentStatus === "FAILED" ? "Payment failed" : r.paymentStatus === "PENDING" ? "Payment pending" : "No payment started"}
                  </Badge>
                </td>
                <td className="num">
                  <strong>{r.amountCents != null ? money(r.amountCents) : "—"}</strong>
                </td>
                <td className="tight">
                  <Link
                    href={`/manage/tournaments/${tournamentId}/registrations?division=${r.divisionId}&status=PENDING_PAYMENT`}
                    className="link"
                  >
                    View
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function IncompletePanel({ tournamentId, rows }: { tournamentId: string; rows: PrepIncompleteRow[] }) {
  const head = (
    <PanelHead
      title="Incomplete Teams"
      intro="Active teams with fewer players than the division needs. Substitutes do not count toward team size."
      link={{ href: `/manage/tournaments/${tournamentId}/teams`, label: "Open teams" }}
    />
  );
  if (rows.length === 0) {
    return (
      <>
        {head}
        <AllClear title="All active teams have full rosters." />
      </>
    );
  }
  return (
    <>
      {head}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Team</th>
              <th>Division</th>
              <th>Roster</th>
              <th>Missing</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.teamId}>
                <td>
                  <strong>{r.teamName}</strong>
                </td>
                <td>{r.divisionName}</td>
                <td>
                  {r.rosterCount} / {r.teamSize}
                </td>
                <td>
                  <Badge tone="amber">
                    {r.missing} player{r.missing === 1 ? "" : "s"}
                  </Badge>
                </td>
                <td className="tight">
                  <Link href={`/manage/tournaments/${tournamentId}/teams?division=${r.divisionId}`} className="link">
                    Fix roster
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function RatingPanel({
  tournamentId,
  rows,
  hasRanges,
}: {
  tournamentId: string;
  rows: PrepRatingIssue[];
  hasRanges: boolean;
}) {
  const ratingSource = ratingSourceMode();
  const intro =
    ratingSource === "dupr"
      ? "Compares each full team's average official DUPR rating with its division's rating range. Ratings come from connected DUPR accounts; a player with no rating shows as missing."
      : ratingSource === "demo"
        ? "Compares each full team's average club rating with its division's rating range. The demo site uses demo club ratings, because it does not call DUPR. A player with no rating shows as missing."
        : "DUPR is off, so rating checks have no ratings until DUPR is turned on.";
  const head = (
    <PanelHead
      title="Rating Check"
      intro={intro}
      link={{ href: `/manage/tournaments/${tournamentId}/teams`, label: "Open teams" }}
    />
  );
  if (!hasRanges) {
    return (
      <>
        {head}
        <InfoNote>No division sets a rating range, so there is nothing to check.</InfoNote>
      </>
    );
  }
  if (rows.length === 0) {
    return (
      <>
        {head}
        <AllClear title="Every full team is inside its division's rating range." />
      </>
    );
  }
  return (
    <>
      {head}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Team</th>
              <th>Division</th>
              <th className="num">Avg rating</th>
              <th>Division range</th>
              <th>Problem</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.teamId}-${r.kind}`}>
                <td>
                  <strong>{r.teamName}</strong>
                </td>
                <td>{r.divisionName}</td>
                <td className="num">{r.average != null ? r.average.toFixed(2) : "—"}</td>
                <td>{ratingRange(r.min, r.max)}</td>
                <td>
                  <span className="row" style={{ gap: 6, alignItems: "flex-start" }}>
                    <CircleAlert
                      size={15}
                      style={{ flex: "none", marginTop: 2, color: r.kind === "outside" ? "var(--red)" : "var(--amber)" }}
                    />
                    <span className="small">{r.message}</span>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function AgePanel({
  tournamentId,
  rows,
  on,
  hasLimits,
}: {
  tournamentId: string;
  rows: PrepAgeIssue[];
  on: Date;
  hasLimits: boolean;
}) {
  const head = (
    <PanelHead
      title="Age Check"
      intro={`Compares each player's age on ${fmtDate(on, "long")} with the division's age limits. Birth dates come from player profiles.`}
      link={{ href: `/manage/tournaments/${tournamentId}/teams`, label: "Open teams" }}
    />
  );
  if (!hasLimits) {
    return (
      <>
        {head}
        <InfoNote>No division sets age limits, so there is nothing to check.</InfoNote>
      </>
    );
  }
  if (rows.length === 0) {
    return (
      <>
        {head}
        <AllClear title="Every player is inside their division's age limits." />
      </>
    );
  }
  return (
    <>
      {head}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Player</th>
              <th>Team</th>
              <th>Division</th>
              <th className="num">Age</th>
              <th>Limits</th>
              <th>Problem</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.teamId}-${r.userId}-${r.kind}`}>
                <td>
                  <strong>{r.playerName}</strong>
                </td>
                <td>{r.teamName}</td>
                <td>{r.divisionName}</td>
                <td className="num">{r.age != null ? r.age : "—"}</td>
                <td>{ageRange(r.min, r.max)}</td>
                <td>
                  <span className="row" style={{ gap: 6, alignItems: "flex-start" }}>
                    <CircleAlert size={15} style={{ flex: "none", marginTop: 2, color: "var(--amber)" }} />
                    <span className="small">{r.message}</span>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const FIELD_TONE: Record<PrepFieldRow["status"], "green" | "amber" | "blue"> = {
  ok: "green",
  few: "amber",
  not_ready: "amber",
  full: "blue",
};

const FIELD_LABEL: Record<PrepFieldRow["status"], string> = {
  ok: "OK",
  few: "Too few",
  not_ready: "Not ready",
  full: "At capacity",
};

export function FieldPanel({ tournamentId, rows }: { tournamentId: string; rows: PrepFieldRow[] }) {
  const head = (
    <PanelHead
      title="Field Size"
      intro="Teams in each division against its max teams and the number the draw needs."
      link={{ href: `/manage/tournaments/${tournamentId}/divisions`, label: "Open divisions" }}
    />
  );
  if (rows.length === 0) {
    return (
      <>
        {head}
        <InfoNote tone="warning">No divisions yet. Add a division before the field can be checked.</InfoNote>
      </>
    );
  }
  return (
    <>
      {head}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Division</th>
              <th className="num">Active teams</th>
              <th className="num">Ready for draw</th>
              <th className="num">Max teams</th>
              <th className="num">Waitlisted</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.divisionId}>
                <td>
                  <strong>{r.divisionName}</strong>
                </td>
                <td className="num">{r.activeTeams}</td>
                <td className="num">{r.completeTeams}</td>
                <td className="num">{r.maxTeams}</td>
                <td className="num">{r.waitlisted}</td>
                <td>
                  <Badge tone={FIELD_TONE[r.status]}>{FIELD_LABEL[r.status]}</Badge>
                  <div className="tiny muted mt-1">{r.message}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function MaxTeamsPanel({ tournamentId, divisions }: { tournamentId: string; divisions: PrepDivision[] }) {
  const head = (
    <PanelHead
      title="Max Teams"
      intro="Set the most entries each division can take. Max teams cannot go below the entries already in the division."
      link={{ href: `/manage/tournaments/${tournamentId}/divisions`, label: "Open divisions" }}
    />
  );
  if (divisions.length === 0) {
    return (
      <>
        {head}
        <InfoNote tone="warning">No divisions yet. Add a division first, then set its max teams here.</InfoNote>
      </>
    );
  }
  return (
    <>
      {head}
      <div className="stack" style={{ gap: 12 }}>
        {divisions.map((d) => (
          <div className="prep-max-card" key={d.id}>
            <div className="row-between" style={{ gap: 10, flexWrap: "wrap" }}>
              <div>
                <strong>{d.name}</strong>
                <div className="small muted mt-1">
                  {d.activeEntries} active {d.activeEntries === 1 ? "entry" : "entries"} · {d.waitlisted} waitlisted ·{" "}
                  {d.teamSize === 1 ? "singles" : `${d.teamSize}-player teams`}
                </div>
              </div>
              <Badge tone={d.activeEntries >= d.maxTeams ? "blue" : "neutral"}>
                {d.activeEntries} / {d.maxTeams} used
              </Badge>
            </div>
            <ActionForm
              action={savePrepMaxTeamsAction}
              submitLabel="Save max teams"
              pendingText="Saving…"
              submitClassName="btn btn-outline btn-sm"
            >
              <input type="hidden" name="tournamentId" value={tournamentId} />
              <input type="hidden" name="divisionId" value={d.id} />
              <div className="field" style={{ marginTop: 12, marginBottom: 0 }}>
                <label className="label" htmlFor={`prep-max-${d.id}`}>
                  Max teams for {d.name}
                </label>
                <input
                  className="input"
                  id={`prep-max-${d.id}`}
                  name="maxTeams"
                  type="number"
                  min={2}
                  max={128}
                  step={1}
                  required
                  defaultValue={d.maxTeams}
                  style={{ maxWidth: 140 }}
                />
              </div>
            </ActionForm>
          </div>
        ))}
      </div>
    </>
  );
}

export function LockedPanel({ step }: { step: PrepStep }) {
  return (
    <>
      <PanelHead title={step.label} intro={step.note} />
      <InfoNote>This step is not built yet. It comes in Phase {step.phase}.</InfoNote>
    </>
  );
}
