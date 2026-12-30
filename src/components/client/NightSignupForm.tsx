"use client";

import { useActionState, useState } from "react";
import { CalendarDays, Check, CircleAlert, CreditCard } from "lucide-react";
import type { ActionState } from "@/lib/action-state";
import type { RatingSourceMode } from "@/lib/dupr";
import { nightSignupQuote, seasonSavingsLabel } from "@/lib/night-signup";
import { rulesAcceptanceText } from "@/lib/policies";
import { cn, money } from "@/lib/format";

export type NightSignupSessionOption = {
  id: string;
  name: string;
  dateLabel: string;
  timeLabel: string | null;
  venue: string | null;
};

type Props = {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  leagueId: string;
  eventName: string;
  divisions: Array<{ id: string; name: string; teamSize: number; ratingLabel: string | null }>;
  defaultDivisionId?: string;
  sessions: NightSignupSessionOption[];
  /** Drop-in price for one night, in cents. */
  dropInFeeCents: number;
  /** Whole-season price, in cents (for the savings line). */
  seasonFeeCents: number;
  passFees: boolean;
  waiver?: { title: string; body: string; version: number } | null;
  waiverSigned?: boolean;
  isMinor?: boolean;
  /** Which rating source the rating hint describes. */
  ratingSource?: RatingSourceMode;
};

/** Hint under the division choice for a division with a rating range. */
function rangeHint(label: string, source: RatingSourceMode): string {
  const player = label.startsWith("Player");
  if (source === "dupr") {
    return player
      ? `${label}: your own rating must be inside this range. Ratings are official DUPR ratings from connected DUPR accounts. A player without a rating cannot enter until they connect DUPR.`
      : `${label}: single-night players need a connected DUPR account with an official rating. The range applies to full-season team rosters, not to single-night players.`;
  }
  if (source === "demo") {
    return player
      ? `${label}: your own rating must be inside this range. The demo site uses demo club ratings, because it does not call DUPR.`
      : `${label}: single-night players need a rating on their profile. The demo site uses demo club ratings, because it does not call DUPR. The range applies to full-season team rosters, not to single-night players.`;
  }
  return player
    ? `${label}: your own rating must be inside this range. DUPR is off, so official DUPR ratings are hidden and this division cannot take entries until DUPR is turned on.`
    : `${label}: single-night players need an official DUPR rating. DUPR is off, so entries are blocked until DUPR is turned on. The range applies to full-season team rosters, not to single-night players.`;
}

/** Single-night sign-up form: pick one or more league nights and pay the drop-in fee for each. */
export function NightSignupForm({
  action,
  leagueId,
  eventName,
  divisions,
  defaultDivisionId,
  sessions,
  dropInFeeCents,
  seasonFeeCents,
  passFees,
  waiver,
  waiverSigned,
  isMinor,
  ratingSource = "dupr",
}: Props) {
  const needsWaiver = !!waiver && !waiverSigned;
  const [state, formAction, pending] = useActionState(action, null);
  const [divisionId, setDivisionId] = useState(
    divisions.find((d) => d.id === defaultDivisionId)?.id || divisions[0]?.id || "",
  );
  const [picked, setPicked] = useState<string[]>([]);
  const selectedDivision = divisions.find((d) => d.id === divisionId) || divisions[0];

  function toggle(id: string) {
    setPicked((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));
  }

  const quote = nightSignupQuote({ dropInFeeCents, nightCount: picked.length, passFees });
  const savings = seasonSavingsLabel({ seasonCents: seasonFeeCents, dropInCents: dropInFeeCents, nightCount: sessions.length }, money);
  const nightWord = picked.length === 1 ? "night" : "nights";

  return (
    <form action={formAction}>
      <input type="hidden" name="leagueId" value={leagueId} />
      {state && !state.ok && state.message ? (
        <div className="alert alert-error mb-3" role="alert">
          <CircleAlert size={17} />
          <span>{state.message}</span>
        </div>
      ) : null}

      <div className="stack-lg">
        <div>
          <div className="form-section-head">
            <span className="eyebrow">Step 1</span>
            <h3>Choose your division</h3>
            <p>Your night sign-ups belong to one division.</p>
          </div>
          {divisions.length > 1 ? (
            <div className="field">
              <label className="label" htmlFor="nightDivision">Division</label>
              <select
                className="select"
                id="nightDivision"
                name="divisionId"
                value={divisionId}
                onChange={(e) => setDivisionId(e.target.value)}
              >
                {divisions.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
          ) : (
            <input type="hidden" name="divisionId" value={divisions[0]?.id || ""} />
          )}
          {selectedDivision?.ratingLabel ? (
            <p className="tiny muted" style={{ marginTop: 8 }}>{rangeHint(selectedDivision.ratingLabel, ratingSource)}</p>
          ) : null}
        </div>

        <div>
          <div className="form-section-head">
            <span className="eyebrow">Step 2</span>
            <h3>Pick your nights</h3>
            <p>
              {dropInFeeCents === 0
                ? "Single nights are free for this league. Pick every night you can play."
                : `Pay ${money(dropInFeeCents)} for each night you pick.`}
            </p>
          </div>
          {savings ? (
            <div className="alert alert-info mb-2" style={{ fontSize: 12.5 }}>
              <CalendarDays size={16} />
              <span>Whole season: {savings.toLowerCase()}. Go back to pay for the whole season in one go.</span>
            </div>
          ) : null}
          <div className="choice-list" role="group" aria-label="League nights">
            {sessions.map((s) => {
              const isPicked = picked.includes(s.id);
              return (
                <label key={s.id} className={cn("choice-card", isPicked && "selected")}>
                  <input type="checkbox" name="sessionIds" value={s.id} checked={isPicked} onChange={() => toggle(s.id)} />
                  <div className="choice-main">
                    <div className="choice-title">{s.name}</div>
                    <div className="choice-sub">
                      {s.dateLabel}
                      {s.timeLabel ? ` · ${s.timeLabel}` : ""}
                      {s.venue ? ` · ${s.venue}` : ""}
                    </div>
                  </div>
                  <div className="choice-price">{dropInFeeCents === 0 ? "Free" : money(dropInFeeCents)}</div>
                </label>
              );
            })}
          </div>
        </div>

        {needsWaiver && waiver ? (
          <div>
            <div className="form-section-head">
              <span className="eyebrow">Step 3</span>
              <h3>Waiver</h3>
              <p>
                {eventName} requires a signed waiver. Read it, then type your full name to sign. We keep a record of the version you signed.
              </p>
            </div>
            <div className="waiver-box">
              <strong className="waiver-title">{waiver.title}</strong>
              <div className="waiver-text">{waiver.body}</div>
            </div>
            <p className="tiny muted mt-2">Version {waiver.version}</p>
            <div className="stack mt-2">
              <div className="field">
                <label className="label" htmlFor="nightWaiverName">Type your full name to sign</label>
                <input className="input" id="nightWaiverName" name="waiverName" required minLength={2} maxLength={120} autoComplete="name" placeholder="Your full name" />
              </div>
              {isMinor ? (
                <>
                  <div className="alert alert-info" style={{ fontSize: 12.5 }}>
                    Players under 18 need a parent or guardian to sign with them.
                  </div>
                  <div className="form-grid">
                    <div className="field">
                      <label className="label" htmlFor="nightGuardianName">Parent or guardian name</label>
                      <input className="input" id="nightGuardianName" name="guardianName" required maxLength={120} autoComplete="off" />
                    </div>
                    <div className="field">
                      <label className="label" htmlFor="nightGuardianEmail">Parent or guardian email</label>
                      <input className="input" id="nightGuardianEmail" name="guardianEmail" type="email" required maxLength={160} autoComplete="off" />
                    </div>
                  </div>
                </>
              ) : null}
              <label className="check">
                <input type="checkbox" name="waiverAgree" required />
                <span>
                  I have read the {waiver.title} and I agree to it. I sign for myself{isMinor ? " and my parent or guardian co-signs" : ""}.
                </span>
              </label>
            </div>
          </div>
        ) : null}

        <label className="check">
          <input type="checkbox" name="agree" required />
          <span>{rulesAcceptanceText("league", eventName)}</span>
        </label>

        {picked.length > 0 ? (
          <div className="stack-sm" style={{ border: "1px solid var(--line)", borderRadius: 12, padding: "12px 14px" }}>
            <div className="row-between small">
              <span className="muted">
                {picked.length} {nightWord} × {dropInFeeCents === 0 ? "Free" : money(dropInFeeCents)}
              </span>
              <span>{quote.entryCents === 0 ? "Free" : money(quote.entryCents)}</span>
            </div>
            {passFees || quote.processingFeeCents > 0 ? (
              <div className="row-between small">
                <span className="muted">Card processing fee (2.9% + $0.30)</span>
                <span>{money(quote.processingFeeCents)}</span>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="register-total">
          <div>
            <div className="eyebrow">Total due today</div>
            <div className="small muted">
              {picked.length === 0
                ? "Pick at least one night to see your total."
                : quote.totalCents === 0
                  ? "No fee is due for these nights."
                  : "Drop-in fee for the nights you picked. No discount code applies to single nights."}
            </div>
          </div>
          <strong>{picked.length === 0 ? "—" : quote.totalCents === 0 ? "Free" : money(quote.totalCents)}</strong>
        </div>

        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={pending || picked.length === 0} aria-busy={pending}>
          {pending ? <span className="spinner" aria-hidden="true" /> : quote.totalCents > 0 ? <CreditCard size={17} /> : <Check size={17} />}
          {pending
            ? "Saving your nights…"
            : picked.length === 0
              ? "Pick your nights"
              : quote.totalCents > 0
                ? `Continue to payment · ${money(quote.totalCents)}`
                : "Confirm night sign-ups"}
        </button>
        <p className="tiny muted center">
          Single nights do not hold a team spot. The organizer sees who signed up for each night and can add a substitute to a team.
        </p>
      </div>
    </form>
  );
}
