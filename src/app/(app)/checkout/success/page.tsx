import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowRight, Check, Clock } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { fmtDateTime, money } from "@/lib/format";
import { syncStripeCheckoutSession } from "@/lib/payments";
import { firstParam } from "@/components/ui";
import { PaymentBreakdownRows } from "@/components/app/PaymentBreakdown";

export const metadata = { title: "Payment complete" };

export default async function CheckoutSuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const paymentId = firstParam(sp.payment) || "";
  const sessionId = firstParam(sp.session_id) || "";
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  if (paymentId && sessionId) {
    try {
      await syncStripeCheckoutSession(paymentId, sessionId);
    } catch (error) {
      console.error("Stripe session sync failed", error);
    }
  }

  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: {
      tournamentRegistration: { include: { tournament: { select: { name: true, slug: true } }, division: { select: { name: true } } } },
      leagueRegistration: { include: { league: { select: { name: true, slug: true } }, division: { select: { name: true } } } },
      leagueNightSignup: { include: { league: { select: { name: true, slug: true } }, division: { select: { name: true } }, picks: true } },
      clubEventRegistration: { include: { event: { select: { title: true, id: true } } } },
      subscription: { include: { club: { select: { name: true } } } },
    },
  });
  if (!payment || (payment.userId !== user.id && user.role !== "PLATFORM_ADMIN")) notFound();

  if (payment.status !== "PAID") {
    return (
      <div className="success-panel">
        <div className="success-icon" style={{ background: "#fdf1d8", color: "#7b5300" }}>
          <Clock size={28} />
        </div>
        <h1>Payment is still processing.</h1>
        <p>
          We have not received final confirmation for reference {payment.reference} yet. If you completed checkout, refresh this page in a moment. Otherwise
          return to the checkout page to try again.
        </p>
        <div className="row-wrap" style={{ justifyContent: "center" }}>
          <Link href={`/checkout/${payment.id}`} className="btn btn-primary">
            Return to checkout
          </Link>
          <Link href="/dashboard" className="btn btn-outline">
            Go to dashboard
          </Link>
        </div>
      </div>
    );
  }

  const reg = payment.tournamentRegistration || payment.leagueRegistration;
  const nextHref = payment.tournamentRegistration
    ? "/my-tournaments"
    : payment.leagueRegistration || payment.leagueNightSignup
      ? "/my-leagues"
      : payment.clubEventRegistration
        ? `/events/${payment.clubEventRegistration.eventId}`
        : payment.subscription
          ? "/manage/club/settings"
          : "/dashboard";
  const nextLabel = payment.tournamentRegistration
    ? "View my tournaments"
    : payment.leagueRegistration || payment.leagueNightSignup
      ? "View my leagues"
      : payment.clubEventRegistration
        ? "View event"
        : payment.subscription
          ? "Manage club plan"
          : "Go to dashboard";

  return (
    <div className="success-panel">
      <div className="success-icon">
        <Check size={30} />
      </div>
      <span className="eyebrow">Payment complete</span>
      <h1 style={{ marginTop: 6 }}>You&apos;re all set.</h1>
      <p>
        {payment.tournamentRegistration
          ? `Your place in ${payment.tournamentRegistration.tournament.name} · ${payment.tournamentRegistration.division.name} is confirmed.`
          : payment.leagueRegistration
            ? `Your team in ${payment.leagueRegistration.league.name} · ${payment.leagueRegistration.division.name} is confirmed.`
            : payment.leagueNightSignup
              ? `Your single nights in ${payment.leagueNightSignup.league.name} · ${payment.leagueNightSignup.division.name} are confirmed.`
              : payment.clubEventRegistration
              ? `Your spot at ${payment.clubEventRegistration.event.title} is confirmed.`
              : payment.subscription
                ? `${payment.subscription.club.name} is now on its new plan.`
                : "Your payment was recorded and your account is updated."}
      </p>
      <div className="order-summary" style={{ textAlign: "left", marginBottom: 20 }}>
        <div className="price-row">
          <span>Reference</span>
          <strong className="code-chip">{payment.reference}</strong>
        </div>
        <div className="price-row">
          <span>Description</span>
          <strong style={{ textAlign: "right", maxWidth: "65%" }}>{payment.description}{reg ? ` · ${"division" in reg ? reg.division.name : ""}` : ""}</strong>
        </div>
        <div className="price-row">
          <span>Paid</span>
          <strong>{payment.paidAt ? fmtDateTime(payment.paidAt) : "Just now"}</strong>
        </div>
        <div className="price-row">
          <span>Method</span>
          <strong>{payment.method === "DEMO" ? "Demo card (no real charge)" : payment.method === "CARD" ? "Card" : payment.method === "MANUAL" ? "Offline payment" : payment.method || "—"}</strong>
        </div>
        <PaymentBreakdownRows payment={payment} />
        <div className="price-row total">
          <span>Amount paid</span>
          <strong>{money(payment.amountCents)}</strong>
        </div>
      </div>
      <div className="row-wrap" style={{ justifyContent: "center" }}>
        <Link href={nextHref} className="btn btn-primary btn-lg">
          {nextLabel} <ArrowRight size={16} />
        </Link>
        <Link href={`/receipts/${payment.id}`} className="btn btn-outline btn-lg">
          View receipt
        </Link>
        <Link href="/dashboard" className="btn btn-outline btn-lg">
          Dashboard
        </Link>
      </div>
      <p className="tiny muted" style={{ marginTop: 26 }}>A confirmation notification is waiting in your account. A real deployment can also send email or SMS from this event.</p>
    </div>
  );
}
