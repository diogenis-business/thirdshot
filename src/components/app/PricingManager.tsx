import { TicketPercent } from "lucide-react";
import { fmtDateTime, money } from "@/lib/format";
import { nextPriceTier, priceTierLabel } from "@/lib/pricing";
import { ActionForm } from "@/components/client/ActionForm";
import DateField from "@/components/client/DateField";
import {
  deleteDiscountCodeAction,
  deletePriceTierAction,
  saveDiscountCodeAction,
  savePriceTierAction,
  toggleDiscountCodeAction,
} from "@/app/actions/pricing";

type Kind = "tournament" | "league";

type TierRow = { id: string; label: string; amountCents: number; endsAt: Date; refundPercent: number };
type CodeRow = {
  id: string;
  code: string;
  kind: string;
  value: number;
  maxUses: number | null;
  uses: number;
  expiresAt: Date | null;
  isActive: boolean;
};

function codeValueLabel(code: Pick<CodeRow, "kind" | "value">): string {
  return code.kind === "AMOUNT" ? `${money(code.value)} off` : `${code.value}% off`;
}

export function PricingManager({
  kind,
  eventId,
  tiers,
  codes,
  baseFeeCents,
  feeName,
}: {
  kind: Kind;
  eventId: string;
  tiers: TierRow[];
  codes: CodeRow[];
  baseFeeCents: number;
  feeName: string;
}) {
  const now = new Date();
  const currentTier = tiers
    .filter((t) => t.endsAt.getTime() >= now.getTime())
    .sort((a, b) => a.endsAt.getTime() - b.endsAt.getTime())[0];
  const next = nextPriceTier(tiers, now);
  const sortedTiers = [...tiers].sort((a, b) => a.endsAt.getTime() - b.endsAt.getTime());

  return (
    <div className="card card-pad-lg" id="pricing">
      <div className="card-head">
        <div>
          <span className="eyebrow">Registration pricing</span>
          <h3 style={{ marginTop: 3 }}>Price tiers &amp; discount codes</h3>
          <p className="small muted mt-1">
            The current price is the earliest-ending tier that has not ended yet. With no active tier, the {feeName} of{" "}
            {baseFeeCents === 0 ? "Free" : money(baseFeeCents)} applies.
            {currentTier ? (
              <>
                {" "}
                Right now: <strong>{priceTierLabel({ tierLabel: currentTier.label })}</strong> at {money(currentTier.amountCents)} until{" "}
                {fmtDateTime(currentTier.endsAt)}
                {next ? `, then ${next.label} at ${money(next.amountCents)} until ${fmtDateTime(next.endsAt)}` : ""}.
              </>
            ) : (
              " No price tier is active right now."
            )}
          </p>
        </div>
        <span className="stat-icon">
          <TicketPercent size={16} />
        </span>
      </div>

      <div className="divider" />
      <h4 style={{ margin: "0 0 8px" }}>Price tiers</h4>
      {sortedTiers.length === 0 ? (
        <p className="small muted">No price tiers yet. Add one to run an early-bird price that ends at a set time.</p>
      ) : (
        <div className="mini-list">
          {sortedTiers.map((t) => {
            const ended = t.endsAt.getTime() < now.getTime();
            const isCurrent = currentTier?.id === t.id;
            return (
              <div className="mini-item" key={t.id}>
                <div className="mini-item-main">
                  <strong>
                    {t.label} · {money(t.amountCents)}{" "}
                    {ended ? <span className="badge">Ended</span> : isCurrent ? <span className="badge badge-green">Current price</span> : <span className="badge badge-amber">Upcoming</span>}
                  </strong>
                  <span>
                    Ends {fmtDateTime(t.endsAt)} · Refund if a player cancels before it ends: {t.refundPercent}%
                  </span>
                </div>
                <div className="mini-item-side">
                  <ActionForm
                    action={deletePriceTierAction}
                    submitLabel="Remove"
                    pendingText="Removing…"
                    submitClassName="btn btn-ghost btn-sm"
                    hideMessage
                  >
                    <input type="hidden" name="tierId" value={t.id} />
                  </ActionForm>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-3">
        <h5 style={{ margin: "0 0 8px", fontSize: 13.5 }}>Add a price tier</h5>
        <ActionForm
          action={savePriceTierAction}
          submitLabel="Add tier"
          pendingText="Saving…"
          submitClassName="btn btn-primary btn-sm"
        >
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="eventId" value={eventId} />
          <div className="form-grid">
            <div className="field">
              <label className="label" htmlFor="tier-label">Label</label>
              <input className="input" id="tier-label" name="label" required minLength={2} maxLength={40} placeholder="Early bird" />
            </div>
            <div className="field">
              <label className="label" htmlFor="tier-amount">Price (USD)</label>
              <input className="input" id="tier-amount" name="amount" type="number" required min="0" step="0.01" placeholder="0.00" />
              <span className="hint">Replaces the {feeName} while active.</span>
            </div>
            <div className="field">
              <label className="label" htmlFor="tier-ends">Ends</label>
              <DateField id="tier-ends" name="endsAt" variant="input" withTime required />
            </div>
            <div className="field">
              <label className="label" htmlFor="tier-refund">Refund if cancelled (%)</label>
              <input className="input" id="tier-refund" name="refund" type="number" required min="0" max="100" step="1" defaultValue={100} />
              <span className="hint">
                Share of what the player paid that is refunded if their entry is cancelled while this tier is the current price. The last tier&apos;s rule continues after it ends.
              </span>
            </div>
          </div>
        </ActionForm>
      </div>

      <div className="divider" />
      <h4 style={{ margin: "0 0 8px" }}>Discount codes</h4>
      {codes.length === 0 ? (
        <p className="small muted">No discount codes yet. Codes take a percent or a dollar amount off the entry price.</p>
      ) : (
        <div className="mini-list">
          {codes.map((c) => (
            <div className="mini-item" key={c.id}>
              <div className="mini-item-main">
                <strong>
                  <span className="code-chip">{c.code}</span> {codeValueLabel(c)}{" "}
                  {c.isActive ? <span className="badge badge-green">On</span> : <span className="badge">Off</span>}
                </strong>
                <span>
                  Used {c.uses}
                  {c.maxUses != null ? ` of ${c.maxUses}` : " times (no limit)"}
                  {c.expiresAt ? ` · expires ${fmtDateTime(c.expiresAt)}` : " · no end date"}
                </span>
              </div>
              <div className="mini-item-side" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <ActionForm
                  action={toggleDiscountCodeAction}
                  submitLabel={c.isActive ? "Turn off" : "Turn on"}
                  pendingText="Saving…"
                  submitClassName="btn btn-outline btn-sm"
                  hideMessage
                >
                  <input type="hidden" name="codeId" value={c.id} />
                  <input type="hidden" name="active" value={c.isActive ? "0" : "1"} />
                </ActionForm>
                <ActionForm
                  action={deleteDiscountCodeAction}
                  submitLabel="Remove"
                  pendingText="Removing…"
                  submitClassName="btn btn-ghost btn-sm"
                  hideMessage
                >
                  <input type="hidden" name="codeId" value={c.id} />
                </ActionForm>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-3">
        <h5 style={{ margin: "0 0 8px", fontSize: 13.5 }}>Add a discount code</h5>
        <ActionForm
          action={saveDiscountCodeAction}
          submitLabel="Add code"
          pendingText="Saving…"
          submitClassName="btn btn-primary btn-sm"
        >
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="eventId" value={eventId} />
          <div className="form-grid">
            <div className="field">
              <label className="label" htmlFor="dc-code">Code</label>
              <input className="input" id="dc-code" name="code" required minLength={3} maxLength={24} placeholder="PLAY20" autoComplete="off" style={{ textTransform: "uppercase" }} />
              <span className="hint">3–24 letters, numbers, dashes or underscores. Players type it at any case.</span>
            </div>
            <div className="field">
              <label className="label" htmlFor="dc-kind">Type</label>
              <select className="select" id="dc-kind" name="codeKind" defaultValue="PERCENT">
                <option value="PERCENT">Percent off</option>
                <option value="AMOUNT">Dollars off</option>
              </select>
            </div>
            <div className="field">
              <label className="label" htmlFor="dc-value">Value</label>
              <input className="input" id="dc-value" name="value" type="number" required min="0.01" step="0.01" placeholder="20" />
              <span className="hint">Percent (1–100) or dollars. Never more than the entry price.</span>
            </div>
            <div className="field">
              <label className="label" htmlFor="dc-max">Use limit <span className="opt">Optional</span></label>
              <input className="input" id="dc-max" name="maxUses" type="number" min="1" step="1" placeholder="No limit" />
            </div>
            <div className="field span-2">
              <label className="label" htmlFor="dc-exp">Ends <span className="opt">Optional</span></label>
              <DateField id="dc-exp" name="expiresAt" variant="input" withTime />
            </div>
          </div>
        </ActionForm>
      </div>
    </div>
  );
}
