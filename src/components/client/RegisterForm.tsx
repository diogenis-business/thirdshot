"use client";

import { useActionState, useState } from "react";
import { Check, CircleAlert, CreditCard, Users } from "lucide-react";
import type { ActionState } from "@/lib/action-state";
import { cn, money } from "@/lib/format";

export type RegisterDivisionOption = {
  id: string;
  name: string;
  formatLabel: string;
  categoryLabel: string;
  teamSize: number;
  totalFeeCents: number;
  maxTeams: number;
  registeredCount: number;
  skillMin: number | null;
  skillMax: number | null;
};

type Props = {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  kind: "tournament" | "league";
  eventId: string;
  eventName: string;
  divisions: RegisterDivisionOption[];
  defaultDivisionId?: string;
  waiver?: { title: string; body: string; version: number } | null;
  waiverSigned?: boolean;
  isMinor?: boolean;
};

export function RegisterForm({ action, kind, eventId, eventName, divisions, defaultDivisionId, waiver, waiverSigned, isMinor }: Props) {
  const needsWaiver = !!waiver && !waiverSigned;
  const [state, formAction, pending] = useActionState(action, null);
  const initial = divisions.find((d) => d.id === defaultDivisionId)?.id || divisions[0]?.id || "";
  const [divisionId, setDivisionId] = useState(initial);
  const [partnerMode, setPartnerMode] = useState<"partner" | "solo">("partner");
  const selected = divisions.find((d) => d.id === divisionId) || divisions[0];

  if (!selected) return null;

  const isFull = selected.registeredCount >= selected.maxTeams;
  const feeNote = isFull
    ? "The division is full, so nothing is due today. If a spot opens, we send you a checkout link."
    : selected.totalFeeCents > 0
      ? kind === "tournament"
        ? "Includes the tournament registration fee plus this division's entry fee."
        : "Team fee for the season. Split it with your partner however you like."
      : "No entry fee is due for this division.";

  return (
    <form action={formAction}>
      <input type="hidden" name={kind === "tournament" ? "tournamentId" : "leagueId"} value={eventId} />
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
          <div className="choice-list" role="radiogroup" aria-label="Division">
            {divisions.map((d) => {
              const isSelected = d.id === divisionId;
              const full = d.registeredCount >= d.maxTeams;
              return (
                <label key={d.id} className={cn("choice-card", isSelected && "selected")}>
                  <input type="radio" name="divisionId" value={d.id} checked={isSelected} onChange={() => setDivisionId(d.id)} />
                  <div className="choice-main">
                    <div className="choice-title">
                      {d.name}
                      {full ? <span className="badge badge-amber">Waitlist</span> : null}
                    </div>
                    <div className="choice-sub">
                      {d.formatLabel} · {d.categoryLabel} · {d.teamSize === 1 ? "Singles entry" : `${d.teamSize}-player team`} · {d.registeredCount} / {d.maxTeams} teams
                      {d.skillMin != null || d.skillMax != null ? ` · Skill ${d.skillMin ?? "–"}–${d.skillMax ?? "–"}` : ""}
                    </div>
                  </div>
                  <div className="choice-price">{d.totalFeeCents === 0 ? "Free" : money(d.totalFeeCents)}</div>
                </label>
              );
            })}
          </div>
        </div>

        <div>
          <div className="form-section-head">
            <span className="eyebrow">Step 2</span>
            <h3>Team & partner</h3>
            <p>{selected.teamSize === 1 ? "This is a singles division, so no partner is needed." : selected.teamSize === 2 ? "Bring a partner or let the organizer help you find one." : "Register your team as captain. The organizer completes and confirms the full roster before the first session."}</p>
          </div>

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
            {kind === "league" ? <span className="hint">This name appears in the standings and schedule.</span> : null}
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

        <label className="check">
          <input type="checkbox" name="agree" required />
          <span>
            I have read the {kind === "tournament" ? "event details and rules" : "league format and scoring rules"} for {eventName}, and I agree to the refund policy. If I cancel a paid entry, the organizer may process a refund to the original payment method.
          </span>
        </label>

        <div className="register-total">
          <div>
            <div className="eyebrow">Total due today</div>
            <div className="small muted">{feeNote}</div>
          </div>
          <strong>{isFull ? "Nothing due today" : selected.totalFeeCents === 0 ? "Free" : money(selected.totalFeeCents)}</strong>
        </div>

        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={pending} aria-busy={pending}>
          {pending ? <span className="spinner" aria-hidden="true" /> : !isFull && selected.totalFeeCents > 0 ? <CreditCard size={17} /> : <Check size={17} />}
          {pending ? (isFull ? "Joining the waitlist…" : "Saving your entry…") : isFull ? "Join the waitlist" : selected.totalFeeCents > 0 ? `Continue to payment · ${money(selected.totalFeeCents)}` : "Complete registration"}
        </button>
        <p className="tiny muted center">
          <Users size={12} style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} />
          {isFull
            ? "This division is currently full. Your entry will join the waitlist and no payment is due now."
            : "Your spot is held while you complete checkout. Payment is recorded securely in the ThirdShot ledger."}
        </p>
      </div>
    </form>
  );
}
