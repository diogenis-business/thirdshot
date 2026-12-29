import Link from "next/link";
import { ArrowRight, CalendarDays, CreditCard, Search, Star, Trophy, Users } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtDateRangeCompact, fullName, money, teamName } from "@/lib/format";
import { Flash, PageHead, StatusBadge, firstParam } from "@/components/ui";
import { signatureKeys, waiverKey, waiverSignHref } from "@/lib/waivers";
import { PaymentBreakdownLine } from "@/components/app/PaymentBreakdown";

const NOTICES: Record<string, string> = {
  registered: "You're registered. Your entry and team are ready.",
  waitlisted: "That division is full, so you joined the waitlist. No payment is due unless a spot opens.",
  waiver: "Waiver signed. Thanks — your entry is complete.",
};

export default async function MyTournamentsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const user = await requireUser("/my-tournaments");
  const regs = await prisma.tournamentRegistration.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    include: {
      tournament: { include: { club: { select: { name: true, waiver: { select: { id: true, isActive: true, currentVersion: true } } } } } },
      division: true,
      team: { include: { members: { include: { user: true } } } },
      payment: true,
    },
  });
  const [signedKeys, myFeedback] = await Promise.all([
    signatureKeys(user.id, "TOURNAMENT", regs.map((r) => r.tournamentId)),
    prisma.eventFeedback.findMany({ where: { userId: user.id }, select: { tournamentId: true, rating: true } }),
  ]);
  const feedbackByTournament = new Map(myFeedback.map((f) => [f.tournamentId, f.rating]));
  const now = new Date();
  const upcoming = regs.filter((r) => r.status !== "CANCELLED" && r.tournament.endDate >= now);
  const past = regs.filter((r) => r.status !== "CANCELLED" && r.tournament.endDate < now);
  const cancelled = regs.filter((r) => r.status === "CANCELLED");

  function RegistrationCard({ reg, dim }: { reg: (typeof regs)[number]; dim?: boolean }) {
    const pending = reg.status === "PENDING_PAYMENT" && reg.payment?.status === "PENDING";
    const waiver = reg.tournament.club.waiver;
    const waiverNeeded = reg.tournament.waiverRequired && !!waiver && waiver.isActive && waiver.currentVersion > 0;
    const waiverSigned = !waiverNeeded || (!!waiver && signedKeys.has(waiverKey(waiver.id, waiver.currentVersion, reg.tournamentId)));
    return (
      <div className="card card-pad" style={{ opacity: dim ? 0.72 : 1 }}>
        <div className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
          <div className="row" style={{ alignItems: "flex-start" }}>
            <span className="mini-item-icon">
              <Trophy size={16} />
            </span>
            <div>
              <Link href={`/tournaments/${reg.tournament.slug}`} style={{ fontFamily: "var(--font-display)", fontSize: 19, fontWeight: 700, letterSpacing: "-0.02em" }}>
                {reg.tournament.name}
              </Link>
              <div className="small muted mt-1">
                {reg.division.name} · {reg.division.teamSize === 1 ? "Singles" : `${reg.division.teamSize}-player team`} · {fmtDateRangeCompact(reg.tournament.startDate, reg.tournament.endDate)}
              </div>
              <div className="small muted" style={{ marginTop: 3 }}>
                {reg.tournament.venueName || reg.tournament.club.name} · {reg.tournament.city}, {reg.tournament.state}
              </div>
            </div>
          </div>
          <div className="row-wrap">
            <StatusBadge status={reg.status} />
            {waiverNeeded && reg.status !== "CANCELLED" ? (
              waiverSigned ? (
                <span className="badge badge-green">Waiver signed</span>
              ) : (
                <Link href={waiverSignHref("TOURNAMENT", reg.tournamentId, "/my-tournaments")} className="btn btn-primary btn-sm">
                  Sign waiver
                </Link>
              )
            ) : null}
            <Link href={`/tournaments/${reg.tournament.slug}`} className="btn btn-outline btn-sm">
              Event page
            </Link>
            {reg.tournament.status === "IN_PROGRESS" || reg.tournament.status === "COMPLETED" ? (
              <Link href={`/tournaments/${reg.tournament.slug}/brackets`} className="btn btn-outline btn-sm">
                Brackets
              </Link>
            ) : null}
            {reg.tournament.status === "COMPLETED" && reg.status !== "WAITLISTED" ? (
              <Link href={`/tournaments/${reg.tournament.slug}/feedback`} className="btn btn-outline btn-sm">
                <Star size={14} />
                {feedbackByTournament.has(reg.tournamentId) ? `Your feedback: ${feedbackByTournament.get(reg.tournamentId)}/5` : "Leave feedback"}
              </Link>
            ) : null}
          </div>
        </div>
        <div className="divider" />
        <div className="row-wrap" style={{ gap: 18 }}>
          <div className="row" style={{ gap: 7 }}>
            <Users size={14} style={{ color: "var(--muted)" }} />
            <span className="small">
              <strong>{teamName(reg.team)}</strong>{" "}
              {reg.team.members.length > 0 ? `· ${reg.team.members.map((m) => (m.userId === user.id ? `${fullName(m.user)} (you)` : fullName(m.user))).join(" & ")}` : ""}
            </span>
          </div>
          {reg.division.teamSize > 1 && reg.team.members.length === 1 ? (
            <span className="badge badge-amber">Needs partner — organizer will match or add one</span>
          ) : null}
          {reg.notes && reg.team.members.length > 1 && reg.division.teamSize === 2 ? <span className="small muted">Note: {reg.notes}</span> : null}
        </div>
        {pending && reg.payment ? (
          <div className="alert alert-warning mt-3" style={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
            <span className="row" style={{ gap: 8 }}>
              <CreditCard size={16} />
              <span>
                <strong>{money(reg.payment.amountCents)} is still due.</strong> Your spot is held until payment is complete.{" "}
                <PaymentBreakdownLine payment={reg.payment} />
              </span>
            </span>
            <span className="row" style={{ gap: 8 }}>
              <Link href={`/receipts/${reg.payment.id}`} className="btn btn-outline btn-sm">
                Receipt
              </Link>
              <Link href={`/checkout/${reg.payment.id}`} className="btn btn-primary btn-sm">
                Complete payment <ArrowRight size={14} />
              </Link>
            </span>
          </div>
        ) : reg.payment && (reg.payment.status === "PAID" || reg.payment.status === "REFUNDED") ? (
          <p className="tiny muted mt-2">
            {reg.payment.status === "REFUNDED" ? "Refunded" : "Paid"} {money(reg.payment.amountCents)} · Ref {reg.payment.reference} ·{" "}
            {reg.payment.method === "DEMO" ? "Demo card" : reg.payment.method === "MANUAL" ? "recorded offline" : reg.payment.method || "Payment"} ·{" "}
            <PaymentBreakdownLine payment={reg.payment} className="" /> ·{" "}
            <Link href={`/receipts/${reg.payment.id}`} className="link">
              View receipt
            </Link>
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <>
      <PageHead
        eyebrow="My tournaments"
        title="Tournament entries"
        description="Every tournament you have registered for, with payment status and team details."
        actions={
          <Link href="/tournaments" className="btn btn-primary btn-sm">
            <Search size={15} /> Find a tournament
          </Link>
        }
      />
      <Flash notice={NOTICES[firstParam(sp.notice) || ""] || firstParam(sp.notice)} error={firstParam(sp.error)} />

      {regs.length === 0 ? (
        <div className="card card-pad-lg">
          <div className="empty">
            <div className="empty-icon">
              <Trophy size={22} />
            </div>
            <h2>No tournament entries yet</h2>
            <p>Pick a tournament from the public calendar, choose a division, and your entry will show up here.</p>
            <Link href="/tournaments" className="btn btn-primary">
              Browse tournaments
            </Link>
          </div>
        </div>
      ) : (
        <div className="stack-lg">
          <section>
            <div className="section-head" style={{ marginBottom: 12 }}>
              <h2 style={{ fontSize: 22 }}>Active &amp; upcoming <span className="badge badge-neutral">{upcoming.length}</span></h2>
              <p>Entries for tournaments that have not finished yet, including unpaid and waitlisted spots.</p>
            </div>
            {upcoming.length === 0 ? (
              <div className="card card-pad">
                <div className="empty" style={{ padding: "20px 12px" }}>
                  <h3 style={{ fontSize: 17 }}>Nothing on the calendar right now</h3>
                  <p style={{ marginBottom: 12 }}>Your past entries are listed below. Find your next tournament to get back on court.</p>
                  <Link href="/tournaments" className="btn btn-primary btn-sm">
                    Browse open tournaments
                  </Link>
                </div>
              </div>
            ) : (
              <div className="stack">
                {upcoming.map((reg) => (
                  <RegistrationCard key={reg.id} reg={reg} />
                ))}
              </div>
            )}
          </section>

          {past.length > 0 ? (
            <section>
              <div className="section-head" style={{ marginBottom: 12 }}>
                <h2 style={{ fontSize: 22 }}>Past entries <span className="badge badge-neutral">{past.length}</span></h2>
                <p>Completed events you played in. Open the event page for final brackets and results.</p>
              </div>
              <div className="stack">
                {past.map((reg) => (
                  <RegistrationCard key={reg.id} reg={reg} dim />
                ))}
              </div>
            </section>
          ) : null}

          {cancelled.length > 0 ? (
            <section>
              <div className="section-head" style={{ marginBottom: 12 }}>
                <h2 style={{ fontSize: 22 }}>Cancelled entries <span className="badge badge-neutral">{cancelled.length}</span></h2>
                <p>Entries that were cancelled or released after an unpaid checkout.</p>
              </div>
              <div className="stack">
                {cancelled.map((reg) => (
                  <RegistrationCard key={reg.id} reg={reg} dim />
                ))}
              </div>
            </section>
          ) : null}

          <p className="small muted">
            Need to withdraw or change a partner? Contact the host club from the event page. <CalendarDays size={13} style={{ display: "inline", verticalAlign: "-2px" }} /> Registration fees follow each organizer&apos;s refund policy.
          </p>
        </div>
      )}
    </>
  );
}
