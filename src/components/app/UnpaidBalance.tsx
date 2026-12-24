import Link from "next/link";
import { ArrowRight, CreditCard } from "lucide-react";
import type { PaymentAmounts } from "@/lib/pricing";
import { money } from "@/lib/format";
import { PaymentBreakdownLine } from "./PaymentBreakdown";

/**
 * "Balance due" block for public event pages (tournament, league, club event).
 * Shown to a signed-in player who has an unpaid entry for that event.
 */
export function UnpaidBalance({ payment, note }: { payment: PaymentAmounts & { id: string }; note?: string }) {
  return (
    <div
      className="alert mt-2"
      style={{ display: "block", background: "rgba(216,243,91,0.12)", borderColor: "rgba(216,243,91,0.3)", color: "#e9f5d0", fontSize: 13 }}
    >
      <div className="row-between" style={{ gap: 8 }}>
        <span className="row" style={{ gap: 6, fontWeight: 700 }}>
          <CreditCard size={15} /> Balance due
        </span>
        <strong>{money(payment.amountCents)}</strong>
      </div>
      <div style={{ marginTop: 3 }}>
        <PaymentBreakdownLine payment={payment} className="tiny" />
      </div>
      {note ? <p className="tiny" style={{ margin: "4px 0 0" }}>{note}</p> : null}
      <Link href={`/checkout/${payment.id}`} className="btn btn-lime btn-block mt-2">
        Pay balance <ArrowRight size={15} />
      </Link>
      <Link href={`/receipts/${payment.id}`} className="btn btn-ghost-light btn-block btn-sm mt-2">
        View receipt
      </Link>
    </div>
  );
}
