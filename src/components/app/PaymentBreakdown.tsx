import { money } from "@/lib/format";
import { paymentBreakdown, type PaymentAmounts } from "@/lib/pricing";

/**
 * One compact line describing how a payment adds up, e.g.
 * "Entry $10.00 · Discount (PLAY20) −$2.00 · Card fee $0.53".
 * Older payments without a saved breakdown show nothing (the total alone is shown elsewhere).
 */
export function PaymentBreakdownLine({ payment, className = "tiny muted" }: { payment: PaymentAmounts; className?: string }) {
  const b = paymentBreakdown(payment);
  if (!b.hasBreakdown) return null;
  const parts: string[] = [`Entry ${money(b.entryBeforeDiscountCents)}`];
  if (b.discountCents > 0) parts.push(`Discount${b.discountCode ? ` (${b.discountCode})` : ""} −${money(b.discountCents)}`);
  if (b.processingFeeCents > 0) parts.push(`Card fee ${money(b.processingFeeCents)}`);
  else if (b.passFees) parts.push("Card fee $0.00");
  return <span className={className}>{parts.join(" · ")}</span>;
}

/** Itemized rows for a receipt or summary list. */
export function PaymentBreakdownRows({ payment }: { payment: PaymentAmounts }) {
  const b = paymentBreakdown(payment);
  if (!b.hasBreakdown) {
    return (
      <div className="price-row">
        <span>Registration / entry</span>
        <strong>{money(b.totalCents)}</strong>
      </div>
    );
  }
  return (
    <>
      <div className="price-row">
        <span>{b.discountCents > 0 ? "Entry fee before discount" : "Entry fee"}</span>
        <strong>{money(b.entryBeforeDiscountCents)}</strong>
      </div>
      {b.discountCents > 0 ? (
        <div className="price-row" style={{ color: "var(--green)" }}>
          <span>Discount{b.discountCode ? ` (${b.discountCode})` : ""}</span>
          <strong>−{money(b.discountCents)}</strong>
        </div>
      ) : null}
      <div className="price-row">
        <span>Card processing fee{b.passFees ? " (2.9% + $0.30)" : " — covered by the club"}</span>
        <strong>{money(b.processingFeeCents)}</strong>
      </div>
    </>
  );
}
