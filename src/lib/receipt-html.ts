import { fmtDateTime, fullName, money } from "./format";
import { paymentBreakdown } from "./pricing";
import type { Receipt } from "./receipts";

function esc(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function row(label: string, value: string, opts: { strong?: boolean; green?: boolean } = {}): string {
  const style = [opts.strong ? "font-weight:700" : "", opts.green ? "color:#1a6b3c" : ""].filter(Boolean).join(";");
  return `<tr><td style="${style}">${esc(label)}</td><td style="text-align:right;${style}">${esc(value)}</td></tr>`;
}

/**
 * Standalone, self-contained HTML receipt used by the "Download receipt" link.
 * It opens in any browser and prints or saves as PDF from the browser menu,
 * even where window.print() is blocked (for example inside some in-app browsers).
 */
export function renderReceiptHtml(receipt: NonNullable<Receipt>): string {
  const { payment, kind, clubName, where, title, subtitle, waiver, policy, refund } = receipt;
  const b = paymentBreakdown(payment);
  const isPaid = payment.status === "PAID";
  const isRefunded = payment.status === "REFUNDED";
  const isPending = payment.status === "PENDING";
  const balanceDueCents = isPending ? payment.amountCents : 0;
  const paidCents = isPaid || isRefunded ? payment.amountCents : 0;
  const refundedCents = refund.refundedCents;
  const method =
    payment.method === "DEMO"
      ? "Demo card •••• 4242 (no real charge)"
      : payment.method === "CARD"
        ? "Card"
        : payment.method === "MANUAL"
          ? "Recorded offline"
          : "—";

  const chargeRows: string[] = [];
  if (b.hasBreakdown) {
    chargeRows.push(row(b.discountCents > 0 ? "Entry fee before discount" : "Entry fee", money(b.entryBeforeDiscountCents)));
    if (b.discountCents > 0) chargeRows.push(row(`Discount${b.discountCode ? ` (${b.discountCode})` : ""}`, `−${money(b.discountCents)}`, { green: true }));
    chargeRows.push(row(`Card processing fee${b.passFees ? " (2.9% + $0.30)" : " — covered by the club"}`, money(b.processingFeeCents)));
  } else {
    chargeRows.push(row("Registration / entry", money(b.totalCents)));
  }

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Receipt ${esc(payment.reference)} · ${esc(title)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 28px 16px; background: #f6f6f2; color: #1c2620; font: 14px/1.55 -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
  .sheet { max-width: 760px; margin: 0 auto; background: #fff; border: 1px solid #dcdcd4; border-radius: 12px; padding: 28px 26px; }
  h1 { font-size: 22px; margin: 2px 0 4px; }
  h2 { font-size: 15px; margin: 26px 0 8px; padding-top: 16px; border-top: 1px solid #e6e6df; }
  .eyebrow { text-transform: uppercase; letter-spacing: 0.08em; font-size: 11px; font-weight: 700; color: #66736b; }
  .muted { color: #66736b; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 14px 22px; margin-top: 14px; }
  .grid strong { display: block; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; }
  td { padding: 7px 0; border-bottom: 1px solid #eeeeE8; vertical-align: top; }
  tr:last-child td { border-bottom: 0; }
  .total td { border-top: 2px solid #1c2620; font-weight: 700; padding-top: 9px; }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; background: #eef3ee; font-size: 12px; font-weight: 600; }
  .waiver { margin-top: 8px; padding: 12px 14px; background: #f6f6f2; border-radius: 8px; }
  .tiny { font-size: 12px; }
  @media print {
    body { background: #fff; padding: 0; }
    .sheet { border: 0; border-radius: 0; padding: 0; max-width: none; }
  }
</style>
</head>
<body>
<div class="sheet">
  <div class="eyebrow">ThirdShot receipt</div>
  <h1>${esc(title)}</h1>
  <div class="muted">Reference ${esc(payment.reference)} · <span class="badge">${esc(payment.status)}</span></div>

  <div class="grid">
    <div><span class="eyebrow">Paid by</span><strong>${esc(fullName(payment.user))}</strong>${esc(payment.user.email)}</div>
    <div><span class="eyebrow">For</span><strong>${esc(title)}</strong>${subtitle ? `${esc(subtitle)}<br>` : ""}${esc(clubName)}${where ? ` · ${esc(where)}` : ""}</div>
    <div><span class="eyebrow">Purpose</span><strong>${esc(kind === "tournament" ? "Tournament entry" : kind === "league" ? "League entry" : kind === "clubEvent" ? "Club event" : kind === "subscription" ? "Club subscription" : "Payment")}</strong>${esc(payment.description)}</div>
    <div><span class="eyebrow">Payment method</span><strong>${esc(method)}</strong>${payment.paidAt ? `Paid ${esc(fmtDateTime(payment.paidAt))}` : "Not paid yet"}</div>
  </div>

  <h2>Itemized charges</h2>
  <table>
    ${chargeRows.join("\n    ")}
    ${row("Entry total", money(payment.amountCents), { strong: true })}
    ${row("Amount paid", paidCents > 0 ? money(paidCents) : "—")}
    ${refundedCents > 0 ? row("Refunded", `−${money(refundedCents)}`, { green: true }) : ""}
    ${row("Balance due", balanceDueCents > 0 ? money(balanceDueCents) : "$0.00", { strong: true })}
  </table>
  ${
    isPending
      ? `<p class="tiny">${esc(money(balanceDueCents))} is still due. Complete payment from your ThirdShot account to confirm the spot.</p>`
      : payment.status === "CANCELLED"
        ? `<p class="tiny">This checkout was cancelled. No payment was taken and no balance is due.</p>`
        : refundedCents > 0
          ? `<p class="tiny">${
              refund.isFull
                ? "This payment was refunded in full."
                : `This payment was refunded in part (${esc(money(refundedCents))} of ${esc(money(payment.amountCents))}${
                    refund.percent != null ? `, ${refund.percent}% under the refund rule` : ""
                  }).`
            } No balance is due.</p>`
          : ""
  }

  <h2>Policies &amp; agreements</h2>
  <span class="eyebrow">Event rules and refund policy</span>
  ${
    policy.text
      ? `<p>${esc(policy.text)}</p><p class="tiny muted">${
          policy.acceptedAt ? `Accepted ${esc(fmtDateTime(policy.acceptedAt))} when the entry was registered.` : "Accepted when the entry was registered."
        }${!policy.stored ? " (The exact wording was not saved for this older payment; this is the standard policy text.)" : ""}</p>`
      : `<p class="muted">No event rules agreement applies to this payment.</p>`
  }
  ${
    refund.rulesText
      ? `<span class="eyebrow">Refund rules</span><p>${esc(refund.rulesText)}</p>${
          isRefunded && refundedCents > 0
            ? `<p class="tiny muted">Refund applied: ${refund.percent != null ? `${refund.percent}% of ${esc(money(payment.amountCents))} = ` : ""}${esc(money(refundedCents))}.</p>`
            : ""
        }`
      : ""
  }
  <span class="eyebrow">Waiver</span>
  ${
    waiver
      ? `<div class="waiver"><strong>${esc(waiver.title)} — Version ${waiver.version}</strong><br>Signed as <strong>${esc(waiver.typedName)}</strong> on ${esc(fmtDateTime(waiver.signedAt))}.${
          waiver.guardianName ? `<br>Parent or guardian: <strong>${esc(waiver.guardianName)}</strong>${waiver.guardianEmail ? ` (${esc(waiver.guardianEmail)})` : ""}.` : ""
        }</div>`
      : `<p class="muted">No waiver signature is on file for this entry.</p>`
  }

  <h2>Record details</h2>
  <table>
    ${row("Payment created", fmtDateTime(payment.createdAt))}
    ${payment.paidAt ? row("Paid", fmtDateTime(payment.paidAt)) : ""}
    ${payment.providerPaymentId ? row("Processor reference", payment.providerPaymentId) : ""}
    ${row("Receipt reference", payment.reference)}
  </table>
  <p class="tiny muted" style="margin-top:20px">This receipt is generated from ThirdShot payment records. Keep it for your records.</p>
</div>
</body>
</html>`;
}
