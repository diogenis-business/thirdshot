import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Check, CreditCard, LockKeyhole, ShieldCheck } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { money } from "@/lib/format";
import { isCancelledEntryPayment, paymentMode } from "@/lib/payments";
import { closeCancelledEntryCheckout } from "@/lib/registration-admin";
import { BackLink, InfoNote, StatusBadge, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { SubmitButton } from "@/components/client/SubmitButton";
import { cancelPendingPaymentAction, payDemoAction, startStripeAction } from "@/app/actions/checkout";

export const metadata = { title: "Checkout" };

export default async function CheckoutPage({
  params,
  searchParams,
}: {
  params: Promise<{ paymentId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { paymentId } = await params;
  const sp = await searchParams;
  const error = firstParam(sp.error);
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/checkout/${paymentId}`)}`);

  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: {
      user: { select: { firstName: true, lastName: true, email: true } },
      tournamentRegistration: { include: { tournament: true, division: true } },
      leagueRegistration: { include: { league: true, division: true } },
      leagueNightSignup: { include: { league: true, division: true, picks: true } },
      clubEventRegistration: { include: { event: true } },
      subscription: { include: { club: true } },
    },
  });
  if (!payment) notFound();
  if (payment.userId !== user.id && user.role !== "PLATFORM_ADMIN") notFound();
  if (payment.status === "PAID") redirect(`/checkout/success?payment=${payment.id}`);
  // A pending payment on a cancelled entry cannot be paid here. Close it the same way a cancel does.
  if (payment.status === "PENDING" && isCancelledEntryPayment(payment)) {
    const outcome = await closeCancelledEntryCheckout(payment);
    if (outcome.paid) redirect(`/checkout/success?payment=${payment.id}`);
    redirect(`/checkout/${payment.id}`);
  }

  const mode = paymentMode();
  const isPending = payment.status === "PENDING";

  return (
    <div style={{ maxWidth: 980, margin: "0 auto" }}>
      <BackLink href="/dashboard">Back to dashboard</BackLink>
      <div className="page-head" style={{ marginTop: 12 }}>
        <div>
          <span className="eyebrow">Secure checkout</span>
          <h1>Complete your payment.</h1>
          <p>Your spot is held while this payment is pending. Once paid, your registration is confirmed and appears in your account immediately.</p>
        </div>
        <StatusBadge status={payment.status} className="badge-lg" />
      </div>

      {error ? <div className="alert alert-error mb-3">{error}</div> : null}
      {!isPending ? (
        <InfoNote tone="warning">
          This payment is {payment.status.toLowerCase()} and can no longer be completed online. Return to your{" "}
          <Link href="/dashboard" className="link">dashboard</Link> to review your registrations or contact the club.
        </InfoNote>
      ) : (
        <div className="checkout-grid">
          <div className="card card-pad-lg">
            <div className="row-between mb-3">
              <div>
                <span className="eyebrow">Payment method</span>
                <h2 style={{ fontSize: 23, marginTop: 4 }}>{mode === "stripe" ? "Pay by card with Stripe" : "Demo card checkout"}</h2>
              </div>
              <span className="stat-icon">
                <CreditCard size={16} />
              </span>
            </div>

            {mode === "stripe" ? (
              <>
                <p className="small muted mb-3" style={{ lineHeight: 1.6 }}>
                  You will be redirected to a secure Stripe Checkout page to pay with a card or wallet. ThirdShot does not see or store your card details.
                </p>
                <form action={startStripeAction}>
                  <input type="hidden" name="paymentId" value={payment.id} />
                  <SubmitButton className="btn btn-primary btn-lg btn-block" pendingText="Opening Stripe…">
                    <LockKeyhole size={16} /> Continue to Stripe · {money(payment.amountCents)}
                  </SubmitButton>
                </form>
              </>
            ) : (
              <>
                <div className="demo-pay-note">
                  <ShieldCheck size={16} />
                  <span>
                    <strong>Demo payment mode.</strong> No card is charged and no card details are needed. Clicking pay records a paid demo payment and confirms your spot instantly.
                    To take real card payments, set PAYMENT_MODE=stripe with your Stripe keys.
                  </span>
                </div>
                <div className="card card-pad" style={{ display: "flex", alignItems: "center", gap: 13, background: "var(--surface-2)", boxShadow: "none", marginBottom: 16 }}>
                  <span className="stat-icon">
                    <CreditCard size={16} />
                  </span>
                  <div className="grow">
                    <strong style={{ display: "block", fontSize: 14 }}>Demo card •••• 4242</strong>
                    <span className="small muted">Test payment · No charge</span>
                  </div>
                  <Check size={18} style={{ color: "var(--green)" }} />
                </div>
                <ActionForm
                  action={payDemoAction}
                  submitLabel={`Pay ${money(payment.amountCents)} — demo checkout`}
                  submitClassName="btn btn-primary btn-lg btn-block"
                  pendingText="Recording payment…"
                  hideMessage
                >
                  <input type="hidden" name="paymentId" value={payment.id} />
                  <input type="hidden" name="card" value="demo" />
                </ActionForm>
              </>
            )}

            <div className="divider" />
            <div className="row-between" style={{ flexWrap: "wrap" }}>
              <span className="small muted">
                <LockKeyhole size={13} style={{ display: "inline", verticalAlign: "-2px", marginRight: 5 }} />
                Payment reference {payment.reference}
              </span>
              <form action={cancelPendingPaymentAction}>
                <input type="hidden" name="paymentId" value={payment.id} />
                <SubmitButton className="btn btn-ghost btn-sm" pendingText="Cancelling…">
                  Cancel checkout
                </SubmitButton>
              </form>
            </div>
            <p className="tiny muted mt-2">
              Cancelling releases your unpaid spot immediately. If you already paid, manage your entry from My tournaments or My leagues.
            </p>
          </div>

          <aside className="order-summary">
            <span className="eyebrow">Order summary</span>
            <h3 style={{ marginTop: 4 }}>{payment.description}</h3>
            {payment.subtotalCents != null ? (
              <>
                <div className="price-row">
                  <span>{payment.discountCents > 0 ? "Entry fee before discount" : "Entry fee"}</span>
                  <strong>{money(payment.subtotalCents + payment.discountCents)}</strong>
                </div>
                {payment.discountCents > 0 ? (
                  <div className="price-row" style={{ color: "var(--green)" }}>
                    <span>Discount{payment.discountCode ? ` (${payment.discountCode})` : ""}</span>
                    <strong>−{money(payment.discountCents)}</strong>
                  </div>
                ) : null}
                <div className="price-row">
                  <span>
                    Card processing fee{payment.passFees ? " (2.9% + $0.30)" : " — covered by the club"}
                  </span>
                  <strong>{money(payment.processingFeeCents)}</strong>
                </div>
              </>
            ) : (
              <>
                <div className="price-row">
                  <span>Registration / entry</span>
                  <strong>{money(payment.amountCents)}</strong>
                </div>
                <div className="price-row">
                  <span>Processing fee</span>
                  <strong>$0</strong>
                </div>
              </>
            )}
            <div className="price-row total">
              <span>Total due</span>
              <strong>{money(payment.amountCents)}</strong>
            </div>
            <div className="divider" />
            <div className="stack-sm small">
              <div className="row-between">
                <span className="muted">Paying as</span>
                <strong>{payment.user.firstName} {payment.user.lastName}</strong>
              </div>
              <div className="row-between">
                <span className="muted">Email</span>
                <span>{payment.user.email}</span>
              </div>
              <div className="row-between">
                <span className="muted">Reference</span>
                <span className="code-chip">{payment.reference}</span>
              </div>
              <div className="row-between">
                <span className="muted">Purpose</span>
                <span>{payment.purpose === "TOURNAMENT_REGISTRATION" ? "Tournament entry" : payment.purpose === "LEAGUE_REGISTRATION" ? "League entry" : payment.purpose === "LEAGUE_NIGHT" ? "League night sign-ups" : payment.purpose === "CLUB_EVENT" ? "Club event" : "Club subscription"}</span>
              </div>
            </div>
            {payment.tournamentRegistration ? (
              <Link href={`/tournaments/${payment.tournamentRegistration.tournament.slug}`} className="btn btn-outline btn-sm btn-block mt-3">
                View event page
              </Link>
            ) : payment.leagueRegistration ? (
              <Link href={`/leagues/${payment.leagueRegistration.league.slug}`} className="btn btn-outline btn-sm btn-block mt-3">
                View league page
              </Link>
            ) : payment.leagueNightSignup ? (
              <Link href={`/leagues/${payment.leagueNightSignup.league.slug}`} className="btn btn-outline btn-sm btn-block mt-3">
                View league page
              </Link>
            ) : payment.clubEventRegistration ? (
              <Link href={`/events/${payment.clubEventRegistration.eventId}`} className="btn btn-outline btn-sm btn-block mt-3">
                View event page
              </Link>
            ) : null}
          </aside>
        </div>
      )}
    </div>
  );
}
