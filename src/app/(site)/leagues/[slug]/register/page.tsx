import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarDays, ShieldCheck } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { cn, fmtDate, fmtDateRange, fmtDateTime, fullName, leagueFormatLabel, money } from "@/lib/format";
import { activePriceTier, nextPriceTier } from "@/lib/pricing";
import { seasonSavingsLabel } from "@/lib/night-signup";
import { quoteForEvent } from "@/lib/pricing-server";
import { refundPolicySnapshotText } from "@/lib/refunds";
import { ClubMark, EmptyState, firstParam } from "@/components/ui";
import { RegisterForm, type RegisterDivisionOption } from "@/components/client/RegisterForm";
import { NightSignupForm, type NightSignupSessionOption } from "@/components/client/NightSignupForm";
import { eventWaiverState, isMinorUser } from "@/lib/waivers";
import { registerLeagueAction, registerLeagueNightsAction } from "@/app/actions/registrations";
import { ratingRangeLabel, ratingSubject } from "@/lib/ratings";
import { appliedCountsByDivision } from "@/lib/interclub-server";
import { ratingSourceMode } from "@/lib/dupr";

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
      commissioner: { select: { firstName: true, lastName: true, username: true } },
      priceTiers: { orderBy: { endsAt: "asc" } },
      _count: { select: { sessions: true } },
      sessions: {
        orderBy: { sessionNumber: "asc" },
        select: { id: true, name: true, date: true, startTime: true, endTime: true, venue: true, status: true },
      },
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
  // Inter-club leagues: applications waiting for review, per division.
  const appliedCounts = league.format === "INTER_CLUB" ? await appliedCountsByDivision(league.id) : new Map<string, number>();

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
  const interClub = league.format === "INTER_CLUB";
  const ratingSource = ratingSourceMode();
  // Inter-club leagues: a team applies on behalf of a club the captain belongs to.
  const clubs = interClub
    ? (
        await prisma.clubMembership.findMany({
          where: { userId: user.id, status: "ACTIVE" },
          select: { club: { select: { id: true, name: true } } },
          orderBy: { club: { name: "asc" } },
        })
      ).map((m) => m.club)
    : [];
  const options: RegisterDivisionOption[] = league.divisions.map((d) => ({
    id: d.id,
    name: d.name,
    formatLabel: leagueFormatLabel(league.format, d.teamSize),
    categoryLabel: d.teamSize === 1 ? "Singles" : d.teamSize === 2 ? "Doubles" : `${d.teamSize}-player teams`,
    teamSize: d.teamSize,
    totalFeeCents: base.quote.baseFeeCents,
    maxTeams: d.maxTeams,
    registeredCount: Math.max(d._count.registrations, d.teams.length),
    appliedCount: interClub ? appliedCounts.get(d.id) ?? 0 : undefined,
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

  // Season vs. night sign-up: single-night drop-ins are available on non-inter-club leagues.
  const nightSignupAllowed = league.nightSignupEnabled && !interClub;
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const nightOptions: NightSignupSessionOption[] = league.sessions
    .filter((s) => s.status !== "CANCELLED" && s.date >= todayStart)
    .map((s) => ({
      id: s.id,
      name: s.name,
      dateLabel: fmtDate(s.date, "long"),
      timeLabel: s.startTime ? `${s.startTime}${s.endTime ? `–${s.endTime}` : ""}` : null,
      venue: s.venue,
    }));
  const nightsMode = nightSignupAllowed && nightOptions.length > 0 && firstParam(sp.mode) === "nights";
  const seasonSavingsNote = nightSignupAllowed
    ? seasonSavingsLabel({ seasonCents: base.quote.baseFeeCents, dropInCents: league.dropInFeeCents, nightCount: league.sessions.filter((s) => s.status !== "CANCELLED").length }, money)
    : null;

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
          <span className="eyebrow eyebrow-lime">{interClub ? "Inter-club application" : "League entry"}</span>
          <h1>{interClub ? `Apply for ${league.name}.` : `Register for ${league.name}.`}</h1>
          <p>
            {fmtDateRange(league.startDate, league.endDate)} · {league.venueName || league.club.name}, {league.city}, {league.state}
            {interClub ? " · Teams apply with their home club; the commissioner reviews each application." : ""}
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
        ) : interClub && clubs.length === 0 ? (
          <div className="card card-pad-lg">
            <EmptyState
              icon={<CalendarDays />}
              title="You need a club to apply"
              action={
                <div className="row-wrap" style={{ justifyContent: "center" }}>
                  <Link href="/clubs" className="btn btn-primary btn-sm">
                    Find a club
                  </Link>
                  <Link href={`/leagues/${league.slug}`} className="btn btn-outline btn-sm">
                    Back to league
                  </Link>
                </div>
              }
            >
              Inter-club league teams apply with their home club. You are not an active member of a club yet. Join a club first, then come back to apply with your team.
            </EmptyState>
          </div>
        ) : (
          <div className="detail-grid">
            <div className="detail-main">
              <div className="card card-pad-lg">
                <div className="row-between mb-3" style={{ flexWrap: "wrap" }}>
                  <div>
                    <span className="eyebrow">{interClub ? "Application form" : "Registration form"}</span>
                    <h2 style={{ fontSize: 25, marginTop: 3 }}>{interClub ? "Your club's team application" : singlesLeague ? "Your player entry" : "Your team entry"}</h2>
                    <p className="small muted mt-1">
                      {interClub ? "Applying as captain with" : "Registering as captain with"} <strong>{fullName(user)}</strong> (@{user.username}).
                      {interClub ? " The commissioner reviews every application." : ""}
                    </p>
                  </div>
                  <Link href={`/leagues/${league.slug}`} className="btn btn-outline btn-sm">
                    <ArrowLeft size={14} /> League page
                  </Link>
                </div>
                {nightSignupAllowed && nightOptions.length > 0 ? (
                  <div className="choice-grid mb-3" role="navigation" aria-label="Sign-up type">
                    <Link href={`/leagues/${league.slug}/register`} className={cn("choice-card", !nightsMode && "selected")} aria-current={!nightsMode ? "true" : undefined}>
                      <div className="choice-main">
                        <div className="choice-title">Whole season</div>
                        <div className="choice-sub">
                          {singlesLeague ? "Your place" : "Your team's place"} for every night · {base.quote.baseFeeCents === 0 ? "Free" : money(base.quote.baseFeeCents)}
                        </div>
                      </div>
                    </Link>
                    <Link href={`/leagues/${league.slug}/register?mode=nights`} className={cn("choice-card", nightsMode && "selected")} aria-current={nightsMode ? "true" : undefined}>
                      <div className="choice-main">
                        <div className="choice-title">Single nights</div>
                        <div className="choice-sub">
                          Pick the nights you can play · {league.dropInFeeCents === 0 ? "Free" : `${money(league.dropInFeeCents)} per night`}
                        </div>
                      </div>
                    </Link>
                  </div>
                ) : null}
                {nightsMode ? (
                  <NightSignupForm
                    action={registerLeagueNightsAction}
                    leagueId={league.id}
                    eventName={league.name}
                    divisions={league.divisions.map((d) => ({ id: d.id, name: d.name, teamSize: d.teamSize, ratingLabel: ratingRangeLabel(d.ratingMin, d.ratingMax, ratingSubject(d.teamSize)) }))}
                    defaultDivisionId={defaultDivisionId}
                    sessions={nightOptions}
                    dropInFeeCents={league.dropInFeeCents}
                    seasonFeeCents={base.quote.baseFeeCents}
                    passFees={league.passFees}
                    waiver={waiverState.waiver}
                    waiverSigned={waiverState.signed}
                    isMinor={minor}
                    ratingSource={ratingSource}
                  />
                ) : (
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
                    applyMode={interClub}
                    clubs={clubs}
                    ratingSource={ratingSource}
                  />
                )}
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
                {interClub && league.commissioner ? (
                  <div className="price-row">
                    <span>Commissioner</span>
                    <strong>{fullName(league.commissioner)}</strong>
                  </div>
                ) : null}
                <div className="price-row">
                  <span>{currentTier ? `${currentTier.label} ${singlesLeague ? "player" : "team"} fee` : singlesLeague ? "Player fee" : "Team fee"}</span>
                  <strong>{base.quote.baseFeeCents === 0 ? "Free" : money(base.quote.baseFeeCents)}</strong>
                </div>
                <div className="price-row total">
                  <span>{interClub ? "Due to apply" : "Due at checkout"}</span>
                  <strong>{interClub ? "Free" : base.quote.baseFeeCents === 0 ? "Free" : money(base.quote.baseFeeCents)}</strong>
                </div>
                {interClub ? (
                  <p className="tiny" style={{ opacity: 0.8, marginTop: 4 }}>
                    If the commissioner approves your team, the team fee ({base.quote.baseFeeCents === 0 ? "free" : money(base.quote.baseFeeCents)}) is due.
                  </p>
                ) : null}
                {currentTier ? (
                  <p className="tiny" style={{ opacity: 0.8, marginTop: 4 }}>
                    {currentTier.label} price ends {fmtDateTime(currentTier.endsAt)}.
                  </p>
                ) : null}
                {nightSignupAllowed ? (
                  <div className="price-row">
                    <span>Single night (drop-in)</span>
                    <strong>{league.dropInFeeCents === 0 ? "Free" : money(league.dropInFeeCents)}</strong>
                  </div>
                ) : null}
                {seasonSavingsNote ? (
                  <p className="tiny" style={{ opacity: 0.85, marginTop: 4 }}>
                    Whole season: {seasonSavingsNote.toLowerCase()}.
                  </p>
                ) : null}
                {league.passFees ? (
                  <p className="tiny" style={{ opacity: 0.8, marginTop: 4 }}>
                    Card processing fee (2.9% + $0.30) is added at checkout. Discount codes can be applied on the form.
                  </p>
                ) : null}
                <div className="alert mt-2" style={{ background: "rgba(255,255,255,0.07)", borderColor: "rgba(255,255,255,0.16)", color: "#dbe9df", fontSize: 12.5 }}>
                  <ShieldCheck size={16} />
                  <span>
                    {interClub
                      ? "Applications are free to submit. The commissioner reviews every team. If your team is approved and the league has a fee, the captain gets a checkout link."
                      : `One fee covers ${singlesLeague ? "your place" : "the team"} for the whole season. Your spot is held while you complete checkout.`}
                  </span>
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
