"use client";

import { useActionState, useState, useTransition } from "react";
import { Check, CircleAlert, CreditCard, RotateCcw, TicketPercent, Users } from "lucide-react";
import type { ActionState } from "@/lib/action-state";
import type { RatingSourceMode } from "@/lib/dupr";
import { cardProcessingFeeCents } from "@/lib/pricing";
import { rulesAcceptanceText } from "@/lib/policies";
import { cn, money } from "@/lib/format";
import { quoteRegistrationAction } from "@/app/actions/registrations";
import { FullDivisionNote } from "@/components/site/FullDivisionNote";

export type RegisterDivisionOption = {
  id: string;
  name: string;
  formatLabel: string;
  categoryLabel: string;
  teamSize: number;
  totalFeeCents: number;
  maxTeams: number;
  registeredCount: number;
  /** Inter-club leagues: applications waiting for commissioner review. */
  appliedCount?: number;
  skillMin: number | null;
  skillMax: number | null;
  /** Team rating range label for league divisions (e.g. "Team rating 3.25–4.00"). */
  ratingLabel?: string | null;
};

export type RegisterPricing = {
  /** Server-formatted note about the active price tier, e.g. "Early bird price ends … (regular $10.00)". */
  tierNote: string | null;
  /** Server-formatted refund rules from the price tiers, shown before the player pays. */
  refundNote: string | null;
  /** True when the organizer passes the card processing fee to the player. */
  passFees: boolean;
};

type AppliedQuote = {
  divisionId: string;
  code: string;
  entryCents: number;
  discountCents: number;
  processingFeeCents: number;
  totalCents: number;
};

type Props = {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  kind: "tournament" | "league";
  eventId: string;
  eventName: string;
  divisions: RegisterDivisionOption[];
  defaultDivisionId?: string;
  pricing: RegisterPricing;
  waiver?: { title: string; body: string; version: number } | null;
  waiverSigned?: boolean;
  isMinor?: boolean;
  /** Inter-club league: the team applies with a home club and the commissioner reviews it. */
  applyMode?: boolean;
  /** Clubs the captain belongs to, for the home club choice in apply mode. */
  clubs?: Array<{ id: string; name: string }>;
  /** Which rating source the rating hint describes. */
  ratingSource?: RatingSourceMode;
};

/** Hint under the division choice for a division with a rating range. */
function rangeHint(label: string, source: RatingSourceMode): string {
  const player = label.startsWith("Player");
  if (source === "dupr") {
    return player
      ? `${label}: your own rating must be inside this range. Ratings are official DUPR ratings from connected DUPR accounts. A player without a rating cannot enter until they connect DUPR.`
      : `${label}: the average rating of the full roster must be inside this range. Ratings are official DUPR ratings from connected DUPR accounts. A player without a rating cannot enter until they connect DUPR. A solo or short roster is checked when the roster is full.`;
  }
  if (source === "demo") {
    return player
      ? `${label}: your own rating must be inside this range. The demo site uses demo club ratings, because it does not call DUPR.`
      : `${label}: the average rating of the full roster must be inside this range. The demo site uses demo club ratings, because it does not call DUPR. A solo or short roster is checked when the roster is full.`;
  }
  return player
    ? `${label}: your own rating must be inside this range. DUPR is off, so official DUPR ratings are hidden and this division cannot take entries until DUPR is turned on.`
    : `${label}: the average rating of the full roster must be inside this range. DUPR is off, so official DUPR ratings are hidden and this division cannot take entries until DUPR is turned on. A solo or short roster is checked when the roster is full.`;
}

export function RegisterForm({ action, kind, eventId, eventName, divisions, defaultDivisionId, pricing, waiver, waiverSigned, isMinor, applyMode = false, clubs = [], ratingSource = "dupr" }: Props) {
  const needsWaiver = !!waiver && !waiverSigned;
  const [state, formAction, pending] = useActionState(action, null);
  const initial = divisions.find((d) => d.id === defaultDivisionId)?.id || divisions[0]?.id || "";
  const [divisionId, setDivisionId] = useState(initial);
  const [partnerMode, setPartnerMode] = useState<"partner" | "solo">("partner");
  const [codeInput, setCodeInput] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [applied, setApplied] = useState<AppliedQuote | null>(null);
  const [checkingCode, startCheckingCode] = useTransition();
  const selected = divisions.find((d) => d.id === divisionId) || divisions[0];

  if (!selected) return null;

  const isFull = !applyMode && selected.registeredCount >= selected.maxTeams;
  // Inter-club leagues keep the form open when a division is full. Applications join the review queue.
  const applyFull = applyMode && selected.registeredCount >= selected.maxTeams;
  const appliedCount = selected.appliedCount ?? 0;
  const activeQuote = applied && applied.divisionId === selected.id ? applied : null;

  // Prices before any code: the current tier price (already in totalFeeCents) plus the card fee when passed on.
  const baseEntryCents = selected.totalFeeCents;
  const baseProcessingCents = pricing.passFees ? cardProcessingFeeCents(baseEntryCents) : 0;
  const dueTodayCents = isFull
    ? 0
    : activeQuote
      ? activeQuote.totalCents
      : baseEntryCents + baseProcessingCents;
  const entryShownCents = activeQuote ? activeQuote.entryCents : baseEntryCents;
  const processingShownCents = activeQuote ? activeQuote.processingFeeCents : baseProcessingCents;

  function changeDivision(nextId: string) {
    setDivisionId(nextId);
    setApplied(null);
    setCodeError(null);
  }

  function changeCode(value: string) {
    setCodeInput(value);
    if (applied) setApplied(null);
    if (codeError) setCodeError(null);
  }

  function applyCode() {
    const text = codeInput.trim();
    if (!text) {
      setApplied(null);
      setCodeError("Enter a discount code first.");
      return;
    }
    startCheckingCode(async () => {
      const result = await quoteRegistrationAction(kind, eventId, selected.id, text);
      if (result.ok && result.quote && result.quote.discountCode) {
        setApplied({
          divisionId: selected.id,
          code: result.quote.discountCode,
          entryCents: result.quote.entryCents,
          discountCents: result.quote.discountCents,
          processingFeeCents: result.quote.processingFeeCents,
          totalCents: result.quote.totalCents,
        });
        setCodeError(null);
      } else {
        setApplied(null);
        setCodeError(result.message || "That discount code cannot be used.");
      }
    });
  }

  function removeCode() {
    setApplied(null);
    setCodeError(null);
    setCodeInput("");
  }

  const feeNote = isFull
    ? "The division is full, so nothing is due today. If a spot opens, we send you a checkout link."
    : dueTodayCents === 0
      ? "No entry fee is due for this division."
      : kind === "tournament"
        ? "Includes the tournament registration fee plus this division's entry fee."
        : "Team fee for the season. Split it with your partner however you like.";

  return (
    <form action={formAction}>
      <input type="hidden" name={kind === "tournament" ? "tournamentId" : "leagueId"} value={eventId} />
      <input type="hidden" name="discountCode" value={isFull ? "" : activeQuote ? activeQuote.code : ""} />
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
            <p>Each entry is for one division. You can register again for another division from the event page.</p>
          </div>
          {pricing.tierNote ? (
            <div className="alert alert-info mb-2" style={{ fontSize: 12.5 }}>
              <TicketPercent size={16} />
              <span>{pricing.tierNote}</span>
            </div>
          ) : null}
          {pricing.refundNote ? (
            <div className="alert alert-info mb-2" style={{ fontSize: 12.5 }}>
              <RotateCcw size={16} />
              <span>{pricing.refundNote}</span>
            </div>
          ) : null}
          <div className="choice-list" role="radiogroup" aria-label="Division">
            {divisions.map((d) => {
              const isSelected = d.id === divisionId;
              const full = d.registeredCount >= d.maxTeams;
              return (
                <label key={d.id} className={cn("choice-card", isSelected && "selected")}>
                  <input type="radio" name="divisionId" value={d.id} checked={isSelected} onChange={() => changeDivision(d.id)} />
                  <div className="choice-main">
                    <div className="choice-title">
                      {d.name}
                      {full ? <span className="badge badge-amber">{applyMode ? "Full" : "Waitlist"}</span> : null}
                    </div>
                    <div className="choice-sub">
                      {d.formatLabel} · {d.categoryLabel} · {d.teamSize === 1 ? "Singles entry" : `${d.teamSize}-player team`} · {d.registeredCount} / {d.maxTeams} teams
                      {d.ratingLabel ? ` · ${d.ratingLabel}` : d.skillMin != null || d.skillMax != null ? ` · Skill ${d.skillMin ?? "–"}–${d.skillMax ?? "–"}` : ""}
                    </div>
                  </div>
                  <div className="choice-price">{d.totalFeeCents === 0 ? "Free" : money(d.totalFeeCents)}</div>
                </label>
              );
            })}
          </div>
          {applyFull ? (
            <FullDivisionNote
              className="mt-2"
              style={{ fontSize: 12.5 }}
              registeredCount={selected.registeredCount}
              maxTeams={selected.maxTeams}
              teamSize={selected.teamSize}
              appliedCount={appliedCount}
            />
          ) : null}
          {selected.ratingLabel ? (
            <p className="tiny muted" style={{ marginTop: 8 }}>{rangeHint(selected.ratingLabel, ratingSource)}</p>
          ) : null}
        </div>

        <div>
          <div className="form-section-head">
            <span className="eyebrow">Step 2</span>
            <h3>{applyMode ? "Home club, team & partner" : "Team & partner"}</h3>
            <p>
              {applyMode ? "Your team represents a club you belong to. " : ""}
              {selected.teamSize === 1 ? "This is a singles division, so no partner is needed." : selected.teamSize === 2 ? applyMode ? "Add your partner now, or apply alone and the commissioner can help complete the roster." : "Bring a partner or let the organizer help you find one." : "Register your team as captain. The organizer completes and confirms the full roster before the first session."}
            </p>
          </div>

          {applyMode ? (
            <div className="field mb-2">
              <label className="label" htmlFor="clubId">Home club</label>
              <select className="select" id="clubId" name="clubId" required defaultValue={clubs[0]?.id || ""}>
                {clubs.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <span className="hint">Your team plays for this club and appears on its club dashboard. You can apply for any club you belong to.</span>
            </div>
          ) : null}

          {selected.teamSize === 2 ? (
            <div className="stack">
              <div className="choice-grid" role="radiogroup" aria-label="Partner option">
                <label className={cn("choice-card", partnerMode === "partner" && "selected")}>
                  <input type="radio" name="partnerMode" value="partner" checked={partnerMode === "partner"} onChange={() => setPartnerMode("partner")} />
                  <div className="choice-main">
                    <div className="choice-title">I have a partner</div>
                    <div className="choice-sub">Enter their ThirdShot username or email. They must already have a free account.</div>
                  </div>
                </label>
                <label className={cn("choice-card", partnerMode === "solo" && "selected")}>
                  <input type="radio" name="partnerMode" value="solo" checked={partnerMode === "solo"} onChange={() => setPartnerMode("solo")} />
                  <div className="choice-main">
                    <div className="choice-title">Match me with a partner</div>
                    <div className="choice-sub">Your entry is confirmed and flagged as needing a partner. The organizer can add someone before the draw.</div>
                  </div>
                </label>
              </div>
              {partnerMode === "partner" ? (
                <div className="field">
                  <label className="label" htmlFor="partnerQuery">
                    Partner&apos;s username or email
                  </label>
                  <input className="input" id="partnerQuery" name="partnerQuery" placeholder="@username or partner@example.com" autoComplete="off" />
                  <span className="hint">Ask your partner for the handle shown on their ThirdShot profile, or the email they signed up with.</span>
                </div>
              ) : (
                <input type="hidden" name="partnerQuery" value="" />
              )}
            </div>
          ) : null}

          <div className="field mt-2">
            <label className="label" htmlFor="teamName">
              Team name {kind === "league" ? "" : <span className="opt">Optional — we&apos;ll use player names if blank</span>}
            </label>
            <input className="input" id="teamName" name="teamName" maxLength={60} placeholder={kind === "league" ? "e.g. Riverside Rallies" : "e.g. Kings County Kitchen"} required={kind === "league"} />
            {kind === "league" ? <span className="hint">{applyMode ? "This name appears in the standings, schedule and your club's dashboard." : "This name appears in the standings and schedule."}</span> : null}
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
                <label className="label" htmlFor="waiverName">Type your full name to sign</label>
                <input className="input" id="waiverName" name="waiverName" required minLength={2} maxLength={120} autoComplete="name" placeholder="Your full name" />
              </div>
              {isMinor ? (
                <>
                  <div className="alert alert-info" style={{ fontSize: 12.5 }}>
                    Players under 18 need a parent or guardian to sign with them.
                  </div>
                  <div className="form-grid">
                    <div className="field">
                      <label className="label" htmlFor="guardianName">Parent or guardian name</label>
                      <input className="input" id="guardianName" name="guardianName" required maxLength={120} autoComplete="off" />
                    </div>
                    <div className="field">
                      <label className="label" htmlFor="guardianEmail">Parent or guardian email</label>
                      <input className="input" id="guardianEmail" name="guardianEmail" type="email" required maxLength={160} autoComplete="off" />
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

        {!applyMode ? (
        <div>
          <div className="form-section-head">
            <span className="eyebrow">Discount code</span>
            <h3>Have a code?</h3>
            <p>Enter it and press Apply. The total below updates before you pay.</p>
          </div>
          <div className="row" style={{ alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>
            <div className="field grow" style={{ minWidth: 190 }}>
              <label className="label" htmlFor="discountCodeInput">Discount code</label>
              <input
                className="input"
                id="discountCodeInput"
                value={codeInput}
                onChange={(e) => changeCode(e.target.value)}
                maxLength={24}
                placeholder="e.g. PLAY20"
                autoComplete="off"
                disabled={isFull}
                style={{ textTransform: "uppercase" }}
                aria-invalid={codeError ? true : undefined}
              />
            </div>
            <button
              type="button"
              className="btn btn-outline"
              style={{ marginTop: 23 }}
              onClick={applyCode}
              disabled={isFull || checkingCode}
            >
              {checkingCode ? "Checking…" : "Apply"}
            </button>
            {activeQuote ? (
              <button type="button" className="btn btn-ghost" style={{ marginTop: 23 }} onClick={removeCode}>
                Remove
              </button>
            ) : null}
          </div>
          {codeError ? (
            <div className="alert alert-error mt-2" role="alert" style={{ fontSize: 12.5 }}>
              <CircleAlert size={15} />
              <span>{codeError}</span>
            </div>
          ) : null}
          {activeQuote ? (
            <p className="small mt-2" style={{ color: "var(--green)" }}>
              <Check size={14} style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} />
              Code <strong>{activeQuote.code}</strong> applied: {money(activeQuote.discountCents)} off.
            </p>
          ) : null}
        </div>
        ) : null}

        <label className="check">
          <input type="checkbox" name="agree" required />
          <span>{rulesAcceptanceText(kind, eventName)}</span>
        </label>

        {!applyMode && !isFull ? (
          <div className="stack-sm" style={{ border: "1px solid var(--line)", borderRadius: 12, padding: "12px 14px" }}>
            <div className="row-between small">
              <span className="muted">{kind === "tournament" ? "Entry fee" : "Team fee"}</span>
              <span>{entryShownCents === 0 ? "Free" : money(entryShownCents)}</span>
            </div>
            {activeQuote && activeQuote.discountCents > 0 ? (
              <div className="row-between small" style={{ color: "var(--green)" }}>
                <span>Discount ({activeQuote.code})</span>
                <span>−{money(activeQuote.discountCents)}</span>
              </div>
            ) : null}
            {pricing.passFees || processingShownCents > 0 ? (
              <div className="row-between small">
                <span className="muted">Card processing fee (2.9% + $0.30)</span>
                <span>{money(processingShownCents)}</span>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="register-total">
          <div>
            <div className="eyebrow">Total due today</div>
            <div className="small muted">
              {applyMode
                ? "Nothing is due to apply. The commissioner reviews your team first. If your team is approved and the league has a team fee, the captain gets a checkout link."
                : feeNote}
            </div>
          </div>
          <strong>{applyMode ? "Free" : isFull ? "Nothing due today" : dueTodayCents === 0 ? "Free" : money(dueTodayCents)}</strong>
        </div>

        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={pending} aria-busy={pending}>
          {pending ? <span className="spinner" aria-hidden="true" /> : !applyMode && !isFull && dueTodayCents > 0 ? <CreditCard size={17} /> : <Check size={17} />}
          {pending
            ? applyMode ? "Sending application…" : isFull ? "Joining the waitlist…" : "Saving your entry…"
            : applyMode ? "Submit application" : isFull ? "Join the waitlist" : dueTodayCents > 0 ? `Continue to payment · ${money(dueTodayCents)}` : "Complete registration"}
        </button>
        <p className="tiny muted center">
          <Users size={12} style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} />
          {applyMode
            ? "The commissioner reviews every team application. You get a notice when your team is approved or declined."
            : isFull
              ? "This division is currently full. Your entry will join the waitlist and no payment is due now."
              : "Your spot is held while you complete checkout. Payment is recorded securely in the ThirdShot ledger."}
        </p>
      </div>
    </form>
  );
}
