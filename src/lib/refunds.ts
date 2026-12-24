import { fmtDateTime } from "./format";
import { clampRefundPercent, type RefundRuleTier } from "./pricing";

/** Used when an event has no price tiers: a cancel refunds the full amount paid. */
export const FULL_REFUND_POLICY = "Refund rules: full refund of what you paid if your entry is cancelled.";

function endsMs(t: RefundRuleTier): number {
  return typeof t.endsAt === "string" ? new Date(t.endsAt).getTime() : t.endsAt.getTime();
}

/**
 * One plain-text description of the refund rules for a set of price tiers.
 * The same wording goes on the registration page, the receipt and the copy saved on the payment.
 */
export function refundPolicySnapshotText(tiers: RefundRuleTier[]): string {
  if (tiers.length === 0) return FULL_REFUND_POLICY;
  const sorted = [...tiers].sort((a, b) => endsMs(a) - endsMs(b));
  const steps = sorted.map(
    (t) => `cancel before ${fmtDateTime(t.endsAt)} (${t.label} tier) — ${clampRefundPercent(t.refundPercent)}% back`,
  );
  const last = sorted[sorted.length - 1];
  return `Refund rules: ${steps.join("; ")}. After ${fmtDateTime(last.endsAt)} — ${clampRefundPercent(last.refundPercent)}% back (the ${last.label} rule continues).`;
}
