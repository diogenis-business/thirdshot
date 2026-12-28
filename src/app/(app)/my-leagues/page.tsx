import Link from "next/link";
import { ArrowRight, CalendarDays, CreditCard, ListOrdered, Search, Users } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtDate, fmtDateRangeCompact, fullName, money, teamName } from "@/lib/format";
import { Flash, PageHead, StatusBadge, firstParam } from "@/components/ui";
import { signatureKeys, waiverKey, waiverSignHref } from "@/lib/waivers";
import { PaymentBreakdownLine } from "@/components/app/PaymentBreakdown";
import { rosterPlayers, substituteMembers } from "@/lib/roster";

const NOTICES: Record<string, string> = {
  registered: "You're registered. Your team entry is ready for the season.",
  waitlisted: "That division is full, so your team joined the waitlist. No payment is due unless a spot opens.",
  applied: "Application received. The commissioner will review your team.",
  waiver: "Waiver signed. Thanks — your team entry is complete.",
  nights: "Your single-night sign-ups are confirmed.",
};

export default async function MyLeaguesPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const user = await requireUser("/my-leagues");
  const regs = await prisma.leagueRegistration.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    include: {
      league: { include: { club: { select: { name: true, waiver: { select: { id: true, isActive: true, currentVersion: true } } } }, _count: { select: { sessions: true } } } },
      division: true,
      team: { include: { club: { select: { name: true, slug: true } }, members: { include: { user: true, club: { select: { name: true } } } } } },
      payment: true,
    },
  });
  const signedKeys = await signatureKeys(user.id, "LEAGUE", regs.map((r) => r.leagueId));
  // Season vs. night sign-up: nights the player picked, and substitutes set for their teams.
  const [nightSignups, teamSubs] = await Promise.all([
    prisma.leagueNightSignup.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      include: {
        league: { include: { club: { select: { name: true } } } },
        division: { select: { name: true } },
        picks: { orderBy: { session: { sessionNumber: "asc" } }, include: { session: { select: { name: true, date: true, startTime: true, sessionNumber: true } } } },
        payment: true,
      },
    }),
    regs.length
      ? prisma.leagueSessionSub.findMany({
          where: { teamId: { in: regs.map((r) => r.teamId) } },
          orderBy: { session: { sessionNumber: "asc" } },
          include: {
            team: { select: { id: true } },
            session: { select: { name: true, date: true } },
            user: { select: { firstName: true, lastName: true, username: true } },
          },
        })
      : Promise.resolve([]),
  ]);
  const now = new Date();
  const closedStatuses = ["CANCELLED", "DECLINED"];
  const active = regs.filter((r) => !closedStatuses.includes(r.status) && r.league.endDate >= now);
  const past = regs.filter((r) => !closedStatuses.includes(r.status) && r.league.endDate < now);
  const cancelled = regs.filter((r) => closedStatuses.includes(r.status));

  function LeagueEntry({ reg, dim }: { reg: (typeof regs)[number]; dim?: boolean }) {
    const pending = reg.status === "PENDING_PAYMENT" && reg.payment?.status === "PENDING";
    const waiver = reg.league.club.waiver;
    const waiverNeeded = reg.league.waiverRequired && !!waiver && waiver.isActive && waiver.currentVersion > 0;
    const waiverSigned = !waiverNeeded || (!!waiver && signedKeys.has(waiverKey(waiver.id, waiver.currentVersion, reg.leagueId)));
    const duplicateRegIds = regs.filter((r) => r.divisionId === reg.divisionId && !["CANCELLED", "DECLINED"].includes(r.status) && r.id !== reg.id).map((r) => r.id);
    const rosterPlayersList = rosterPlayers(reg.team.members);
    const subsList = substituteMembers(reg.team.members);
    return (
      <div className="card card-pad" style={{ opacity: dim ? 0.72 : 1 }}>
        <div className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
          <div className="row" style={{ alignItems: "flex-start" }}>
            <span className="mini-item-icon">
              <Users size={16} />
            </span>
            <div>
              <Link href={`/leagues/${reg.league.slug}`} style={{ fontFamily: "var(--font-display)", fontSize: 19, fontWeight: 700, letterSpacing: "-0.02em" }}>
                {reg.league.name}
              </Link>
              <div className="small muted mt-1">
                {reg.division.name} · {fmtDateRangeCompact(reg.league.startDate, reg.league.endDate)} · {reg.league.venueName || reg.league.club.name}
              </div>
              <div className="small muted" style={{ marginTop: 3 }}>
                {reg.league.city}, {reg.league.state} · {reg.league._count.sessions} session{reg.league._count.sessions === 1 ? "" : "s"} season
              </div>
            </div>
          </div>
          <div className="row-wrap">
            <StatusBadge status={reg.status} />
            {waiverNeeded && reg.status !== "CANCELLED" ? (
              waiverSigned ? (
                <span className="badge badge-green">Waiver signed</span>
              ) : (
                <Link href={waiverSignHref("LEAGUE", reg.leagueId, "/my-leagues")} className="btn btn-primary btn-sm">
                  Sign waiver
                </Link>
              )
            ) : null}
            <Link href={`/leagues/${reg.league.slug}`} className="btn btn-outline btn-sm">
              League page
            </Link>
            <Link href={`/leagues/${reg.league.slug}?tab=standings`} className="btn btn-outline btn-sm">
              <ListOrdered size={14} /> Standings
            </Link>
            {reg.league.format === "INTER_CLUB" && reg.team.club ? (
              <Link href={`/leagues/${reg.league.slug}/clubs/${reg.team.club.slug}`} className="btn btn-outline btn-sm">
                Club dashboard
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
              {reg.team.club ? <span className="muted">· {reg.team.club.name} </span> : null}
              {rosterPlayersList.length > 0 ? `· ${rosterPlayersList.map((m) => (m.userId === user.id ? `${fullName(m.user)} (you)` : fullName(m.user))).join(" & ")}` : ""}
              {subsList.length > 0 ? ` · Subs: ${subsList.map((m) => fullName(m.user)).join(", ")}` : ""}
            </span>
          </div>
          {reg.division.teamSize > 1 && rosterPlayersList.length < reg.division.teamSize && !["APPLIED", "DECLINED"].includes(reg.status) ? (
            <span className="badge badge-amber">
              {reg.division.teamSize - rosterPlayersList.length} roster spot{reg.division.teamSize - rosterPlayersList.length === 1 ? "" : "s"} to fill — organizer adds players
            </span>
          ) : null}
          {duplicateRegIds.length > 0 ? <span className="badge badge-neutral">Also on another team in this division</span> : null}
        </div>
        {teamSubs
          .filter((s) => s.teamId === reg.teamId)
          .map((s) => (
            <p key={s.id} className="tiny muted mt-1">
              Substitute for {s.session.name} ({fmtDate(s.session.date, "monthDay")}): {fullName(s.user)} (@{s.user.username})
            </p>
          ))}
        {reg.status === "APPLIED" ? (
          <p className="tiny muted mt-2">
            Waiting for the commissioner to review this application{reg.team.club ? ` (home club: ${reg.team.club.name})` : ""}. You get a notice when your team is approved or declined.
          </p>
        ) : null}
        {pending && reg.payment ? (
          <div className="alert alert-warning mt-3" style={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
            <span className="row" style={{ gap: 8 }}>
              <CreditCard size={16} />
              <span>
                <strong>{money(reg.payment.amountCents)} is still due.</strong> Your team spot is held until payment is complete.{" "}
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
        eyebrow="My leagues"
        title="League entries"
        description="Teams you captain or play on, with season dates, roster status and payments."
        actions={
          <Link href="/leagues" className="btn btn-primary btn-sm">
            <Search size={15} /> Find a league
          </Link>
        }
      />
      <Flash notice={NOTICES[firstParam(sp.notice) || ""] || firstParam(sp.notice)} error={firstParam(sp.error)} />

      {regs.length === 0 ? (
        <div className="card card-pad-lg">
          <div className="empty">
            <div className="empty-icon">
              <Users size={22} />
            </div>
            <h2>No league entries yet</h2>
            <p>Join a seasonal league as a team captain or with a partner. Schedules, standings and your matches appear automatically.</p>
            <Link href="/leagues" className="btn btn-primary">
              Browse leagues
            </Link>
          </div>
        </div>
      ) : (
        <div className="stack-lg">
          <section>
            <div className="section-head" style={{ marginBottom: 12 }}>
              <h2 style={{ fontSize: 22 }}>Active &amp; upcoming <span className="badge badge-neutral">{active.length}</span></h2>
              <p>Seasons that are open for registration or currently in progress.</p>
            </div>
            {active.length === 0 ? (
              <div className="card card-pad">
                <div className="empty" style={{ padding: "20px 12px" }}>
                  <h3 style={{ fontSize: 17 }}>No active league entries</h3>
                  <p style={{ marginBottom: 12 }}>Your completed seasons are listed below.</p>
                  <Link href="/leagues" className="btn btn-primary btn-sm">
                    Browse leagues
                  </Link>
                </div>
              </div>
            ) : (
              <div className="stack">
                {active.map((reg) => (
                  <LeagueEntry key={reg.id} reg={reg} />
                ))}
              </div>
            )}
          </section>

          {nightSignups.length > 0 ? (
            <section>
              <div className="section-head" style={{ marginBottom: 12 }}>
                <h2 style={{ fontSize: 22 }}>Night sign-ups <span className="badge badge-neutral">{nightSignups.length}</span></h2>
                <p>Single nights you picked instead of the whole season.</p>
              </div>
              <div className="stack">
                {nightSignups.map((s) => {
                  const pending = s.status === "PENDING_PAYMENT" && s.payment?.status === "PENDING";
                  return (
                    <div className="card card-pad" key={s.id} style={{ opacity: s.status === "CANCELLED" ? 0.72 : 1 }}>
                      <div className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
                        <div className="row" style={{ alignItems: "flex-start" }}>
                          <span className="mini-item-icon">
                            <CalendarDays size={16} />
                          </span>
                          <div>
                            <Link href={`/leagues/${s.league.slug}`} style={{ fontFamily: "var(--font-display)", fontSize: 19, fontWeight: 700, letterSpacing: "-0.02em" }}>
                              {s.league.name}
                            </Link>
                            <div className="small muted mt-1">
                              {s.division.name} · {s.league.club.name} · {s.picks.length} night{s.picks.length === 1 ? "" : "s"} · {s.totalCents === 0 ? "Free" : money(s.totalCents)}
                            </div>
                          </div>
                        </div>
                        <div className="row-wrap">
                          <StatusBadge status={s.status} />
                          {s.payment ? (
                            <Link href={`/receipts/${s.payment.id}`} className="btn btn-outline btn-sm">
                              Receipt
                            </Link>
                          ) : null}
                        </div>
                      </div>
                      <div className="divider" />
                      <div className="row-wrap" style={{ gap: 8 }}>
                        {s.picks.map((p) => (
                          <span key={p.id} className="badge badge-neutral">
                            {p.session.name} · {fmtDate(p.session.date, "monthDay")}{p.session.startTime ? ` · ${p.session.startTime}` : ""}
                          </span>
                        ))}
                      </div>
                      {pending && s.payment ? (
                        <div className="alert alert-warning mt-3" style={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
                          <span className="row" style={{ gap: 8 }}>
                            <CreditCard size={16} />
                            <span>
                              <strong>{money(s.payment.amountCents)} is still due.</strong> Your nights are held until payment is complete.{" "}
                              <PaymentBreakdownLine payment={s.payment} />
                            </span>
                          </span>
                          <span className="row" style={{ gap: 8 }}>
                            <Link href={`/receipts/${s.payment.id}`} className="btn btn-outline btn-sm">
                              Receipt
                            </Link>
                            <Link href={`/checkout/${s.payment.id}`} className="btn btn-primary btn-sm">
                              Complete payment <ArrowRight size={14} />
                            </Link>
                          </span>
                        </div>
                      ) : s.payment && (s.payment.status === "PAID" || s.payment.status === "REFUNDED") ? (
                        <p className="tiny muted mt-2">
                          {s.payment.status === "REFUNDED" ? "Refunded" : "Paid"} {money(s.payment.amountCents)} · Ref {s.payment.reference} ·{" "}
                          <Link href={`/receipts/${s.payment.id}`} className="link">
                            View receipt
                          </Link>
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          {past.length > 0 ? (
            <section>
              <div className="section-head" style={{ marginBottom: 12 }}>
                <h2 style={{ fontSize: 22 }}>Past seasons <span className="badge badge-neutral">{past.length}</span></h2>
                <p>Finished seasons. Open the league page for final standings and match history.</p>
              </div>
              <div className="stack">
                {past.map((reg) => (
                  <LeagueEntry key={reg.id} reg={reg} dim />
                ))}
              </div>
            </section>
          ) : null}

          {cancelled.length > 0 ? (
            <section>
              <div className="section-head" style={{ marginBottom: 12 }}>
                <h2 style={{ fontSize: 22 }}>Cancelled &amp; declined entries <span className="badge badge-neutral">{cancelled.length}</span></h2>
              </div>
              <div className="stack">
                {cancelled.map((reg) => (
                  <LeagueEntry key={reg.id} reg={reg} dim />
                ))}
              </div>
            </section>
          ) : null}
        </div>
      )}
    </>
  );
}
