import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CreditCard, FileText, ReceiptText, ShieldCheck } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { fmtDateTime, fullName, money } from "@/lib/format";
import { canViewReceipt, loadReceipt } from "@/lib/receipts";
import { BackLink, StatusBadge } from "@/components/ui";
import { PaymentBreakdownRows } from "@/components/app/PaymentBreakdown";
import { PrintButton } from "@/components/client/PrintButton";

export const metadata = { title: "Receipt" };

const PURPOSE_LABEL: Record<string, string> = {
  TOURNAMENT_REGISTRATION: "Tournament entry",
  LEAGUE_REGISTRATION: "League entry",
  LEAGUE_NIGHT: "League night sign-ups",
  CLUB_EVENT: "Club event",
  SUBSCRIPTION: "Club subscription",
};

const KIND_LABEL: Record<string, string> = {
  tournament: "Tournament",
  league: "League",
  clubEvent: "Club event",
  subscription: "Subscription",
};

function methodLabel(payment: { method: string | null }): string {
  if (payment.method === "DEMO") return "Demo card •••• 4242 (no real charge)";
  if (payment.method === "CARD") return "Card";
  if (payment.method === "MANUAL") return "Recorded offline";
  return "—";
}

export default async function ReceiptPage({ params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/receipts/${paymentId}`)}`);

  const receipt = await loadReceipt(paymentId);
  if (!receipt) notFound();
  if (!(await canViewReceipt(user, receipt))) notFound();

  const { payment, kind, clubName, where, title, subtitle, link, waiver, policy, refund } = receipt;
  const isOwner = payment.userId === user.id;
  const isPaid = payment.status === "PAID";
  const isRefunded = payment.status === "REFUNDED";
  const isPending = payment.status === "PENDING";
  const balanceDueCents = isPending ? payment.amountCents : 0;
  // A refunded payment was paid first, then refunded in full or in part.
  const paidCents = isPaid || isRefunded ? payment.amountCents : 0;
  const refundedCents = refund.refundedCents;
  const backHref = isOwner ? (kind === "tournament" ? "/my-tournaments" : kind === "league" ? "/my-leagues" : kind === "subscription" ? "/manage/club/settings" : "/dashboard") : "/manage";

  return (
    <div className="receipt-page" style={{ maxWidth: 920, margin: "0 auto" }}>
      <div className="no-print">
        <BackLink href={backHref}>{isOwner ? "Back to my account" : "Back to manage"}</BackLink>
      </div>

      <div className="page-head" style={{ marginTop: 12 }}>
        <div>
          <span className="eyebrow">Receipt</span>
          <h1 style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <ReceiptText size={28} /> {title}
          </h1>
          <p>
            Reference <span className="code-chip">{payment.reference}</span> · <StatusBadge status={payment.status} />
          </p>
        </div>
        <div className="no-print">
          <PrintButton downloadHref={`/api/receipts/${payment.id}/download`} pdfHref={`/api/receipts/${payment.id}/pdf`} />
        </div>
      </div>

      <div className="stack-lg">
        <div className="card card-pad-lg">
          <div className="card-head">
            <div>
              <span className="eyebrow">Summary</span>
              <h3 style={{ marginTop: 3 }}>{payment.description}</h3>
            </div>
            <span className="stat-icon">
              <FileText size={16} />
            </span>
          </div>
          <div className="form-grid">
            <div>
              <span className="eyebrow">Paid by</span>
              <p className="small" style={{ marginTop: 4 }}>
                <strong>{fullName(payment.user)}</strong>
                <br />
                {payment.user.email}
              </p>
            </div>
            <div>
              <span className="eyebrow">For</span>
              <p className="small" style={{ marginTop: 4 }}>
                <strong>{title}</strong>
                {subtitle ? (
                  <>
                    <br />
                    {subtitle}
                  </>
                ) : null}
                <br />
                {clubName}
                {where ? ` · ${where}` : ""}
              </p>
            </div>
            <div>
              <span className="eyebrow">Purpose</span>
              <p className="small" style={{ marginTop: 4 }}>
                {KIND_LABEL[kind ?? ""] ?? "Payment"}
                {payment.purpose ? ` · ${PURPOSE_LABEL[payment.purpose] ?? payment.purpose}` : ""}
              </p>
            </div>
            <div>
              <span className="eyebrow">Payment method</span>
              <p className="small" style={{ marginTop: 4 }}>{methodLabel(payment)}</p>
            </div>
          </div>
        </div>

        <div className="card card-pad-lg">
          <div className="card-head">
            <div>
              <span className="eyebrow">Itemized charges</span>
              <h3 style={{ marginTop: 3 }}>What this payment covers</h3>
            </div>
            <span className="stat-icon">
              <CreditCard size={16} />
            </span>
          </div>
          <PaymentBreakdownRows payment={payment} />
          <div className="price-row total">
            <span>Entry total</span>
            <strong>{money(payment.amountCents)}</strong>
          </div>
          <div className="divider" />
          <div className="price-row">
            <span>Amount paid</span>
            <strong>{paidCents > 0 ? money(paidCents) : "—"}</strong>
          </div>
          {refundedCents > 0 ? (
            <div className="price-row" style={{ color: "var(--green)" }}>
              <span>Refunded</span>
              <strong>−{money(refundedCents)}</strong>
            </div>
          ) : null}
          <div className="price-row total">
            <span>Balance due</span>
            <strong>{balanceDueCents > 0 ? money(balanceDueCents) : "$0.00"}</strong>
          </div>

          {isPending ? (
            <div className="alert alert-warning mt-3" style={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
              <span>
                {balanceDueCents > 0 ? (
                  <>
                    <strong>{money(balanceDueCents)} is still due.</strong> {isOwner ? "Your spot is held until payment is complete." : "The player has not paid yet."}
                  </>
                ) : (
                  "This payment is still pending."
                )}
              </span>
              {isOwner ? (
                <Link href={`/checkout/${payment.id}`} className="btn btn-primary btn-sm no-print">
                  Pay balance <CreditCard size={14} />
                </Link>
              ) : null}
            </div>
          ) : isRefunded ? (
            <div className="alert mt-3" style={{ background: "var(--surface-2)", borderColor: "var(--line)", color: "var(--ink-2)", fontSize: 12.5 }}>
              <span>
                {refund.isFull ? (
                  <>
                    <strong>This payment was refunded in full ({money(refundedCents)}).</strong> The entry was cancelled and no balance is due.
                  </>
                ) : (
                  <>
                    <strong>
                      This payment was refunded in part ({money(refundedCents)} of {money(payment.amountCents)}
                      {refund.percent != null ? `, ${refund.percent}% under the refund rule` : ""}).
                    </strong>{" "}
                    The entry was cancelled and no balance is due.
                  </>
                )}
              </span>
            </div>
          ) : payment.status === "CANCELLED" ? (
            <div className="alert mt-3" style={{ background: "var(--surface-2)", borderColor: "var(--line)", color: "var(--ink-2)", fontSize: 12.5 }}>
              <span>This checkout was cancelled. No payment was taken and no balance is due.</span>
            </div>
          ) : null}

          <div className="divider" />
          <div className="stack-sm small">
            <div className="row-between">
              <span className="muted">Payment created</span>
              <span>{fmtDateTime(payment.createdAt)}</span>
            </div>
            {payment.paidAt ? (
              <div className="row-between">
                <span className="muted">Paid</span>
                <span>{fmtDateTime(payment.paidAt)}</span>
              </div>
            ) : null}
            {payment.providerPaymentId ? (
              <div className="row-between">
                <span className="muted">Processor reference</span>
                <span className="code-chip">{payment.providerPaymentId}</span>
              </div>
            ) : null}
            <div className="row-between">
              <span className="muted">Receipt reference</span>
              <span className="code-chip">{payment.reference}</span>
            </div>
          </div>
        </div>

        <div className="card card-pad-lg">
          <div className="card-head">
            <div>
              <span className="eyebrow">Policies &amp; agreements</span>
              <h3 style={{ marginTop: 3 }}>What was accepted</h3>
            </div>
            <span className="stat-icon">
              <ShieldCheck size={16} />
            </span>
          </div>

          <h4 style={{ margin: "0 0 6px", fontSize: 14.5 }}>Event rules and refund policy</h4>
          {policy.text ? (
            <>
              <p className="small" style={{ lineHeight: 1.6 }}>{policy.text}</p>
              <p className="tiny muted">
                {policy.acceptedAt
                  ? `Accepted ${fmtDateTime(policy.acceptedAt)} when the entry was registered.`
                  : "Accepted when the entry was registered."}
                {!policy.stored ? " (The exact wording was not saved for this older payment; this is the standard policy text.)" : ""}
              </p>
            </>
          ) : (
            <p className="small muted">No event rules agreement applies to this payment.</p>
          )}

          {refund.rulesText ? (
            <>
              <h4 style={{ margin: "14px 0 6px", fontSize: 14.5 }}>Refund rules</h4>
              <p className="small" style={{ lineHeight: 1.6, margin: 0 }}>{refund.rulesText}</p>
              {isRefunded && refundedCents > 0 ? (
                <p className="tiny muted" style={{ marginTop: 4 }}>
                  Refund applied: {refund.percent != null ? `${refund.percent}% of ${money(payment.amountCents)} = ` : ""}
                  {money(refundedCents)}.
                </p>
              ) : null}
              {!refund.rulesStored ? (
                <p className="tiny muted" style={{ marginTop: 2 }}>
                  The rules were not saved for this older payment; these are the event&apos;s current rules.
                </p>
              ) : null}
            </>
          ) : null}

          <div className="divider" />
          <h4 style={{ margin: "0 0 6px", fontSize: 14.5 }}>Waiver</h4>
          {waiver ? (
            <div className="waiver-box">
              <strong className="waiver-title">
                {waiver.title} <span className="badge">Version {waiver.version}</span>
              </strong>
              <div className="waiver-text" style={{ marginTop: 6 }}>
                Signed as <strong>{waiver.typedName}</strong> on {fmtDateTime(waiver.signedAt)}.
                {waiver.guardianName ? (
                  <>
                    <br />
                    Parent or guardian: <strong>{waiver.guardianName}</strong>
                    {waiver.guardianEmail ? ` (${waiver.guardianEmail})` : ""}.
                  </>
                ) : null}
              </div>
            </div>
          ) : (
            <p className="small muted">No waiver signature is on file for this entry.</p>
          )}
        </div>

        <p className="tiny muted center">
          This receipt is generated from ThirdShot payment records. Keep it for your records.
          {link ? (
            <>
              {" "}
              <Link href={link} className="link no-print">
                View event page
              </Link>
            </>
          ) : null}
        </p>
        <div className="no-print">
          <Link href={backHref} className="btn btn-ghost btn-sm">
            <ArrowLeft size={14} /> Back
          </Link>
        </div>
      </div>
    </div>
  );
}
