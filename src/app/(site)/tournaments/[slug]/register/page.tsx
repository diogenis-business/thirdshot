import Link from "next/link";
import { notFound } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { ArrowLeft, CalendarDays, ShieldCheck } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtDate, fmtDateRange, fmtDateTime, fullName, label as pretty, money } from "@/lib/format";
import { activePriceTier, nextPriceTier } from "@/lib/pricing";
import { quoteForEvent } from "@/lib/pricing-server";
import { refundPolicySnapshotText } from "@/lib/refunds";
import { ClubMark, EmptyState, firstParam } from "@/components/ui";
import { RegisterForm, type RegisterDivisionOption } from "@/components/client/RegisterForm";
import { registerTournamentAction } from "@/app/actions/registrations";
import { eventWaiverState, isMinorUser } from "@/lib/waivers";
import { ratingSourceMode } from "@/lib/dupr";

export const metadata = { title: "Register for tournament" };

export default async function TournamentRegisterPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const nextPath = `/tournaments/${slug}/register${firstParam(sp.division) ? `?division=${encodeURIComponent(firstParam(sp.division) as string)}` : ""}`;
  const user = await requireUser(nextPath);
  const ratingSource = ratingSourceMode();

  const tournament = await prisma.tournament.findUnique({
    where: { slug },
    include: {
      club: true,
      priceTiers: { orderBy: { endsAt: "asc" } },
      divisions: {
        orderBy: { sortOrder: "asc" },
        include: {
          _count: {
            select: { registrations: { where: { status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } } } },
          },
        },
      },
    },
  });
  if (!tournament || tournament.status === "DRAFT") notFound();

  const now = new Date();
  const closedReason =
    tournament.status !== "PUBLISHED"
      ? tournament.status === "IN_PROGRESS" || tournament.status === "COMPLETED"
        ? "This tournament has already started or finished, so online registration is closed."
        : "Registration is not open for this tournament."
      : tournament.regOpensAt && now < tournament.regOpensAt
        ? `Registration opens ${fmtDate(tournament.regOpensAt, "long")}.`
        : tournament.regClosesAt && now > tournament.regClosesAt
          ? `Registration closed on ${fmtDate(tournament.regClosesAt, "long")}.`
          : null;

  const base = await quoteForEvent({ kind: "tournament", eventId: tournament.id, now });
  const refundNote = refundPolicySnapshotText(tournament.priceTiers);
  const currentTier = activePriceTier(tournament.priceTiers, now);
  const upcomingTier = nextPriceTier(tournament.priceTiers, now);
  const tierNote = currentTier
    ? `${currentTier.label} price: ${money(currentTier.amountCents)} until ${fmtDateTime(currentTier.endsAt)}${currentTier.amountCents < tournament.registrationFeeCents ? ` (regular ${money(tournament.registrationFeeCents)})` : ""}${upcomingTier ? `, then ${upcomingTier.label} ${money(upcomingTier.amountCents)}` : ""}.`
    : null;
  const openDivisions = tournament.divisions.filter((d) => d.status === "OPEN");
  const options: RegisterDivisionOption[] = openDivisions.map((d) => ({
    id: d.id,
    name: d.name,
    formatLabel: pretty(d.format),
    categoryLabel: pretty(d.category),
    teamSize: d.teamSize,
    totalFeeCents: base.quote.baseFeeCents + d.entryFeeCents,
    maxTeams: d.maxTeams,
    registeredCount: d._count.registrations,
    skillMin: d.skillMin,
    skillMax: d.skillMax,
  }));
  const waiverState = await eventWaiverState({
    clubId: tournament.clubId,
    required: tournament.waiverRequired,
    eventType: "TOURNAMENT",
    eventId: tournament.id,
    userId: user.id,
  });
  const minor = waiverState.waiver && !waiverState.signed ? await isMinorUser(user.id) : false;
  const requested = firstParam(sp.division);
  const defaultDivisionId = options.find((o) => o.id === requested)?.id || options[0]?.id;
  const minEntry = openDivisions.length ? Math.min(...openDivisions.map((d) => d.entryFeeCents)) : 0;

  return (
    <>
      <section className="page-hero">
        <div className="wrap">
          <div className="breadcrumb breadcrumb-light">
            <Link href="/tournaments">Tournaments</Link>
            <span>/</span>
            <Link href={`/tournaments/${tournament.slug}`}>{tournament.name}</Link>
            <span>/</span>
            <span className="current">Register</span>
          </div>
          <span className="eyebrow eyebrow-lime">Tournament entry</span>
          <h1>Register for {tournament.name}.</h1>
          <p>
            {fmtDateRange(tournament.startDate, tournament.endDate)} · {tournament.venueName || tournament.club.name}, {tournament.city}, {tournament.state}
          </p>
        </div>
      </section>

      <div className="wrap overlap-top">
        {closedReason ? (
          <div className="card card-pad-lg">
            <EmptyState
              icon={<CalendarDays />}
              title="Registration is closed"
              action={
                <div className="row-wrap" style={{ justifyContent: "center" }}>
                  <Link href={`/tournaments/${tournament.slug}`} className="btn btn-primary btn-sm">
                    Back to event
                  </Link>
                  <Link href="/tournaments" className="btn btn-outline btn-sm">
                    Find another tournament
                  </Link>
                </div>
              }
            >
              {closedReason}
            </EmptyState>
          </div>
        ) : options.length === 0 ? (
          <div className="card card-pad-lg">
            <EmptyState
              icon={<CalendarDays />}
              title="No divisions are open"
              action={<Link href={`/tournaments/${tournament.slug}`} className="btn btn-primary btn-sm">Back to event</Link>}
            >
              All divisions for this tournament are closed to new entries. Contact the organizer if you have a question about your entry.
            </EmptyState>
          </div>
        ) : (
          <div className="detail-grid">
            <div className="detail-main">
              <div className="card card-pad-lg">
                <div className="row-between mb-3" style={{ flexWrap: "wrap" }}>
                  <div>
                    <span className="eyebrow">Registration form</span>
                    <h2 style={{ fontSize: 25, marginTop: 3 }}>Your entry details</h2>
                    <p className="small muted mt-1">
                      Registering as <strong>{fullName(user)}</strong> (@{user.username}). You can enter another division afterwards from the event page.
                    </p>
                  </div>
                  <Link href={`/tournaments/${tournament.slug}`} className="btn btn-outline btn-sm">
                    <ArrowLeft size={14} /> Event page
                  </Link>
                </div>
                <RegisterForm
                  action={registerTournamentAction}
                  kind="tournament"
                  eventId={tournament.id}
                  eventName={tournament.name}
                  divisions={options}
                  defaultDivisionId={defaultDivisionId}
                  pricing={{ tierNote, passFees: tournament.passFees, refundNote }}
                  waiver={waiverState.waiver}
                  waiverSigned={waiverState.signed}
                  isMinor={minor}
                  ratingSource={ratingSource}
                />
              </div>
            </div>
            <aside className="detail-side">
              <div className="side-box reg-box">
                <span className="eyebrow eyebrow-lime">Entry summary</span>
                <h3 style={{ marginTop: 5 }}>{tournament.name}</h3>
                <p className="side-sub">{fmtDateRange(tournament.startDate, tournament.endDate)}</p>
                <div className="price-row">
                  <span>{currentTier ? `${currentTier.label} registration` : "Tournament registration"}</span>
                  <strong>{money(base.quote.baseFeeCents)}</strong>
                </div>
                <div className="price-row">
                  <span>Division entry fees from</span>
                  <strong>{money(minEntry)}</strong>
                </div>
                <div className="price-row total">
                  <span>Due at checkout</span>
                  <strong>{money(base.quote.baseFeeCents + minEntry)}+</strong>
                </div>
                {currentTier ? (
                  <p className="tiny" style={{ opacity: 0.8, marginTop: 4 }}>
                    {currentTier.label} price ends {fmtDateTime(currentTier.endsAt)}.
                  </p>
                ) : null}
                {tournament.passFees ? (
                  <p className="tiny" style={{ opacity: 0.8, marginTop: 4 }}>
                    Card processing fee (2.9% + $0.30) is added at checkout. Discount codes can be applied on the form.
                  </p>
                ) : null}
                <div className="alert mt-2" style={{ background: "rgba(255,255,255,0.07)", borderColor: "rgba(255,255,255,0.16)", color: "#dbe9df", fontSize: 12.5 }}>
                  <ShieldCheck size={16} />
                  <span>Your place is held while you pay. If your division is full you join the waitlist at no charge.</span>
                </div>
              </div>
              <div className="side-box">
                <span className="eyebrow">Host club</span>
                <div className="row mt-2">
                  <ClubMark club={tournament.club} />
                  <div className="grow">
                    <strong style={{ display: "block", fontSize: 14 }}>{tournament.club.name}</strong>
                    <span className="small muted">{tournament.club.city}, {tournament.club.state}</span>
                  </div>
                </div>
                <div className="stack-sm mt-2 small muted">
                  <span>Registration closes {tournament.regClosesAt ? fmtDate(tournament.regClosesAt, "long") : "when the draw is made"}.</span>
                  {tournament.ball ? <span>Ball: {tournament.ball}</span> : null}
                  <span>Questions? {tournament.contactEmail || tournament.club.email}</span>
                </div>
              </div>
            </aside>
          </div>
        )}
        <div style={{ height: 30 }} />
      </div>
    </>
  );
}
