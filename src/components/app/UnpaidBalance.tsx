import Link from "next/link";
import { ArrowRight, CreditCard } from "lucide-react";
import type { PaymentAmounts } from "@/lib/pricing";
import { money } from "@/lib/format";
import { PaymentBreakdownLine } from "./PaymentBreakdown";

/**
 * "Balance due" block for public event pages (tournament, league, club event).
 * Shown to a signed-in player who has an unpaid entry for that event.
 * Styles live in globals.css (.unpaid-balance) so the block reads well on a
 * light page background and inside the dark registration box (.reg-box).
 */
export function UnpaidBalance({ payment, note }: { payment: PaymentAmounts & { id: string }; note?: string }) {
  return (
    <div className="unpaid-balance mt-2">
      <div className="unpaid-head">
        <span className="unpaid-label">
          <CreditCard size={15} /> Balance due
        </span>
        <strong style={{ fontVariantNumeric: "tabular-nums" }}>{money(payment.amountCents)}</strong>
      </div>
      <div className="unpaid-breakdown">
        <PaymentBreakdownLine payment={payment} className="" />
      </div>
      {note ? <p className="unpaid-note">{note}</p> : null}
      <Link href={`/checkout/${payment.id}`} className="btn btn-lime btn-block mt-2">
        Pay balance <ArrowRight size={15} />
      </Link>
      <Link href={`/receipts/${payment.id}`} className="btn btn-outline btn-block btn-sm mt-2">
        View receipt
      </Link>
    </div>
  );
}
