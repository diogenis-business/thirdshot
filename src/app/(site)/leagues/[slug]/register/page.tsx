import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarDays, ShieldCheck } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtDate, fmtDateRange, fmtDateTime, fullName, leagueFormatLabel, money } from "@/lib/format";
import { activePriceTier, nextPriceTier } from "@/lib/pricing";
import { quoteForEvent } from "@/lib/pricing-server";
import { refundPolicySnapshotText } from "@/lib/refunds";
import { ClubMark, EmptyState, firstParam } from "@/components/ui";
import { RegisterForm, type RegisterDivisionOption } from "@/components/client/RegisterForm";
import { eventWaiverState, isMinorUser } from "@/lib/waivers";
import { registerLeagueAction } from "@/app/actions/registrations";
import { ratingRangeLabel, ratingSubject } from "@/lib/ratings";

export const metadata = { title: "Register for league" };

export default async function LeagueRegisterPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/leagues/${slug}/register`);

  const league = await prisma.league.findUnique({
    where: { slug },
    include: {
      club: true,
      priceTiers: { orderBy: { endsAt: "asc" } },
      _count: { select: { sessions: true } },
      divisions: {
        orderBy: { sortOrder: "asc" },
        include: {
          teams: { where: { status: "ACTIVE" }, select: { id: true } },
          _count: { select: { registrations: { where: { status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } } } } },
        },
      },
    },
  });
  if (!league || league.status === "DRAFT") notFound();

  const now = new Date();
  const closedReason =
    league.status !== "PUBLISHED"
      ? league.status === "IN_PROGRESS" || league.status === "COMPLETED"
        ? "This season has already started or finished, so online registration is closed."
        : "Registration is not open for this league."
      : league.regClosesAt && now > league.regClosesAt
        ? `Registration closed on ${fmtDate(league.regClosesAt, "long")}.`
        : null;

  const base = await quoteForEvent({ kind: "league", eventId: league.id, now });
  const refundNote = refundPolicySnapshotText(league.priceTiers);
  const currentTier = activePriceTier(league.priceTiers, now);
  const upcomingTier = nextPriceTier(league.priceTiers, now);
  const tierNote = currentTier
    ? `${currentTier.label} price: ${money(currentTier.amountCents)} until ${fmtDateTime(currentTier.endsAt)}${currentTier.amountCents < league.feeCents ? ` (regular ${money(league.feeCents)})` : ""}${upcomingTier ? `, then ${upcomingTier.label} ${money(upcomingTier.amountCents)}` : ""}.`
    : null;
  const formatLabel = leagueFormatLabel(league.format, league.divisions[0]?.teamSize);
  const singlesLeague = formatLabel === "Singles league";
  const options: RegisterDivisionOption[] = league.divisions.map((d) => ({
    id: d.id,
    name: d.name,
    formatLabel: leagueFormatLabel(league.format, d.teamSize),
    categoryLabel: d.teamSize === 1 ? "Singles" : d.teamSize === 2 ? "Doubles" : `${d.teamSize}-player teams`,
    teamSize: d.teamSize,
    totalFeeCents: base.quote.baseFeeCents,
    maxTeams: d.maxTeams,
    registeredCount: Math.max(d._count.registrations, d.teams.length),
    skillMin: d.ratingMin,
    skillMax: d.ratingMax,
    ratingLabel: ratingRangeLabel(d.ratingMin, d.ratingMax, ratingSubject(d.teamSize)),
  }));
  const waiverState = await eventWaiverState({
    clubId: league.clubId,
    required: league.waiverRequired,
    eventType: "LEAGUE",
    eventId: league.id,
    userId: user.id,
  });
  const minor = waiverState.waiver && !waiverState.signed ? await isMinorUser(user.id) : false;
  const requested = firstParam(sp.division);
  const defaultDivisionId = options.find((o) => o.id === requested)?.id || options[0]?.id;

  return (
    <>
      <section className="page-hero">
        <div className="wrap">
          <div className="breadcrumb breadcrumb-light">
            <Link href="/leagues">Leagues</Link>
            <span>/</span>
            <Link href={`/leagues/${league.slug}`}>{league.name}</Link>
            <span>/</span>
            <span className="current">Register</span>
          </div>
          <span className="eyebrow eyebrow-lime">League entry</span>
          <h1>Register for {league.name}.</h1>
          <p>
            {fmtDateRange(league.startDate, league.endDate)} · {league.venueName || league.club.name}, {league.city}, {league.state}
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
                  <Link href={`/leagues/${league.slug}`} className="btn btn-primary btn-sm">
                    Back to league
                  </Link>
                  <Link href="/leagues" className="btn btn-outline btn-sm">
                    Find another league
                  </Link>
                </div>
              }
            >
              {closedReason}
            </EmptyState>
          </div>
        ) : options.length === 0 ? (
          <div className="card card-pad-lg">
            <EmptyState icon={<CalendarDays />} title="No divisions are open" action={<Link href={`/leagues/${league.slug}`} className="btn btn-primary btn-sm">Back to league</Link>}>
              This league has no open divisions. Contact the club for help.
            </EmptyState>
          </div>
        ) : (
          <div className="detail-grid">
            <div className="detail-main">
              <div className="card card-pad-lg">
                <div className="row-between mb-3" style={{ flexWrap: "wrap" }}>
                  <div>
                    <span className="eyebrow">Registration form</span>
                    <h2 style={{ fontSize: 25, marginTop: 3 }}>{singlesLeague ? "Your player entry" : "Your team entry"}</h2>
                    <p className="small muted mt-1">
                      Registering as captain with <strong>{fullName(user)}</strong> (@{user.username}).
                    </p>
                  </div>
                  <Link href={`/leagues/${league.slug}`} className="btn btn-outline btn-sm">
                    <ArrowLeft size={14} /> League page
                  </Link>
                </div>
                <RegisterForm
                  action={registerLeagueAction}
                  kind="league"
                  eventId={league.id}
                  eventName={league.name}
                  divisions={options}
                  defaultDivisionId={defaultDivisionId}
                  pricing={{ tierNote, passFees: league.passFees, refundNote }}
                  waiver={waiverState.waiver}
                  waiverSigned={waiverState.signed}
                  isMinor={minor}
                />
              </div>
            </div>
            <aside className="detail-side">
              <div className="side-box reg-box">
                <span className="eyebrow eyebrow-lime">Season summary</span>
                <h3 style={{ marginTop: 5 }}>{league.name}</h3>
                <p className="side-sub">{fmtDateRange(league.startDate, league.endDate)}</p>
                <div className="price-row">
                  <span>Format</span>
                  <strong>{formatLabel}</strong>
                </div>
                <div className="price-row">
                  <span>{currentTier ? `${currentTier.label} ${singlesLeague ? "player" : "team"} fee` : singlesLeague ? "Player fee" : "Team fee"}</span>
                  <strong>{base.quote.baseFeeCents === 0 ? "Free" : money(base.quote.baseFeeCents)}</strong>
                </div>
                <div className="price-row total">
                  <span>Due at checkout</span>
                  <strong>{base.quote.baseFeeCents === 0 ? "Free" : money(base.quote.baseFeeCents)}</strong>
                </div>
                {currentTier ? (
                  <p className="tiny" style={{ opacity: 0.8, marginTop: 4 }}>
                    {currentTier.label} price ends {fmtDateTime(currentTier.endsAt)}.
                  </p>
                ) : null}
                {league.passFees ? (
                  <p className="tiny" style={{ opacity: 0.8, marginTop: 4 }}>
                    Card processing fee (2.9% + $0.30) is added at checkout. Discount codes can be applied on the form.
                  </p>
                ) : null}
                <div className="alert mt-2" style={{ background: "rgba(255,255,255,0.07)", borderColor: "rgba(255,255,255,0.16)", color: "#dbe9df", fontSize: 12.5 }}>
                  <ShieldCheck size={16} />
                  <span>One fee covers {singlesLeague ? "your place" : "the team"} for the whole season. Your spot is held while you complete checkout.</span>
                </div>
              </div>
              <div className="side-box">
                <span className="eyebrow">Host club</span>
                <div className="row mt-2">
                  <ClubMark club={league.club} />
                  <div className="grow">
                    <strong style={{ display: "block", fontSize: 14 }}>{league.club.name}</strong>
                    <span className="small muted">{league.club.city}, {league.club.state}</span>
                  </div>
                </div>
                <div className="stack-sm mt-2 small muted">
                  <span>Registration closes {league.regClosesAt ? fmtDate(league.regClosesAt, "long") : "when the season begins"}.</span>
                  <span>{league._count.sessions} session{league._count.sessions === 1 ? "" : "s"} planned.</span>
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
