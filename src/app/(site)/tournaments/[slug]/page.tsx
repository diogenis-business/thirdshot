import Link from "next/link";
import { notFound } from "next/navigation";
import type { Prisma } from "@prisma/client";
import {
  ArrowRight,
  CalendarDays,
  CircleDollarSign,
  Clock,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Trophy,
  Users,
} from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { getClubPermissions } from "@/lib/rbac";
import { fmtDate, fmtDateRange, fmtDateTime, label as pretty, money } from "@/lib/format";
import { activePriceTier } from "@/lib/pricing";
import { groupPrizesByDivision, placeLabel } from "@/lib/prizes";
import { Badge, ClubMark, EmptyState, Tabs, firstParam } from "@/components/ui";
import { PublicEventBadge } from "@/components/site/EventCards";
import { UnpaidBalance } from "@/components/app/UnpaidBalance";
import { ShareButton } from "@/components/client/ShareButton";
import { ViewBeacon } from "@/components/site/ViewBeacon";

export default async function TournamentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const notice = firstParam(sp.notice);

  const tournament = await prisma.tournament.findUnique({
    where: { slug },
    include: {
      club: true,
      director: { select: { firstName: true, lastName: true, email: true, phone: true } },
      priceTiers: { orderBy: { endsAt: "asc" } },
      divisions: {
        orderBy: { sortOrder: "asc" },
        include: { _count: { select: { registrations: { where: { status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } } }, brackets: true } } },
      },
      prizes: { select: { id: true, divisionId: true, place: true, description: true }, orderBy: { place: "asc" } },
      _count: { select: { registrations: { where: { status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } } }, brackets: true, matches: true } },
    },
  });
  if (!tournament || tournament.status === "DRAFT") notFound();

  const user = await getCurrentUser();
  const perms = user ? await getClubPermissions(user, tournament.clubId) : null;
  const canManage = !!perms?.canManageTournaments;

  const now = new Date();
  const closedByDate = tournament.regClosesAt ? now > tournament.regClosesAt : false;
  const registrationOpen = tournament.status === "PUBLISHED" && !closedByDate;
  const minEntry = tournament.divisions.length ? Math.min(...tournament.divisions.map((d) => d.entryFeeCents)) : 0;
  const currentTier = activePriceTier(tournament.priceTiers, now);
  const currentRegistrationFeeCents = currentTier ? currentTier.amountCents : tournament.registrationFeeCents;
  const lowestTotal = currentRegistrationFeeCents + minEntry;
  const unpaidEntry = user
    ? await prisma.tournamentRegistration.findFirst({
        where: { tournamentId: tournament.id, userId: user.id, status: "PENDING_PAYMENT", payment: { status: "PENDING" } },
        include: { payment: true, division: { select: { name: true } } },
      })
    : null;
  const hasDraw = tournament._count.matches > 0;
  const prizeGroups = groupPrizesByDivision(tournament.divisions, tournament.prizes);
  const hasPrizes = prizeGroups.length > 0 || Boolean(tournament.prizeInfo);
  const paragraphs = tournament.description.split(/\n{2,}/).filter(Boolean);

  return (
    <>
      <section className="page-hero">
        <div className="wrap">
          <div className="hero-top">
            <div className="breadcrumb breadcrumb-light">
              <Link href="/tournaments">Tournaments</Link>
              <span>/</span>
              <span className="current">{tournament.name}</span>
            </div>
            <ShareButton title={tournament.name} />
          </div>
          <div className="pill-row mb-2">
            <PublicEventBadge status={tournament.status} />
            {tournament.isFeatured ? <Badge tone="lime">Featured event</Badge> : null}
            <Badge tone="outline">{tournament.divisions.length} {tournament.divisions.length === 1 ? "division" : "divisions"}</Badge>
          </div>
          <h1>{tournament.name}</h1>
          <p>{tournament.summary || `A tournament hosted by ${tournament.club.name}.`}</p>
          <div className="page-hero-stats">
            <div>
              <strong>{fmtDateRange(tournament.startDate, tournament.endDate)}</strong>
              <span>Event dates</span>
            </div>
            <div>
              <strong>{tournament._count.registrations}</strong>
              <span>Teams registered</span>
            </div>
            <div>
              <strong>{tournament.prizePoolCents > 0 ? money(tournament.prizePoolCents) : "—"}</strong>
              <span>Prize pool</span>
            </div>
          </div>
        </div>
      </section>

      <ViewBeacon type="TOURNAMENT" id={tournament.id} />
      <div className="wrap overlap-top">
        {notice === "registered" ? (
          <div className="alert alert-success mb-3">
            <Trophy size={17} /> Your registration is confirmed. Check <Link className="link" href="/my-tournaments">My tournaments</Link> for your entry and payment details.
          </div>
        ) : null}

        <div className="fact-bar mb-3">
          <div className="fact">
            <div className="fact-label">When</div>
            <div className="fact-value">{fmtDateRange(tournament.startDate, tournament.endDate)}</div>
            <div className="fact-sub">
              {tournament.regClosesAt ? `Register by ${fmtDate(tournament.regClosesAt, "long")}` : "See event details for deadlines"}
            </div>
          </div>
          <div className="fact">
            <div className="fact-label">Where</div>
            <div className="fact-value">{tournament.venueName || tournament.club.name}</div>
            <div className="fact-sub">
              {tournament.address ? `${tournament.address}, ` : ""}
              {tournament.city}, {tournament.state}
            </div>
          </div>
          <div className="fact">
            <div className="fact-label">Contact</div>
            <div className="fact-value">{tournament.contactName || tournament.club.name}</div>
            <div className="fact-sub">{tournament.contactEmail || tournament.club.email}</div>
            {tournament.contactPhone ? <div className="fact-sub">{tournament.contactPhone}</div> : null}
          </div>
          <div className="fact">
            <div className="fact-label">Play</div>
            <div className="fact-value">{tournament.ball || "See division rules"}</div>
            <div className="fact-sub">Rules and formats are listed per division below.</div>
          </div>
        </div>

        <Tabs
          tabs={[
            { href: `/tournaments/${tournament.slug}`, label: "Overview", active: true },
            { href: `/tournaments/${tournament.slug}/players`, label: "Players & teams", count: tournament._count.registrations },
            { href: `/tournaments/${tournament.slug}/brackets`, label: "Brackets & results", count: hasDraw ? tournament._count.matches : undefined },
          ]}
        />

        <div className="detail-grid">
          <div className="detail-main">
            <div className="card card-pad-lg">
              <span className="eyebrow">About this tournament</span>
              <h2 style={{ fontSize: 26, margin: "5px 0 13px" }}>{tournament.name}</h2>
              <div className="prose">
                {paragraphs.map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
                {hasPrizes ? (
                  <>
                    <h3>Prizes &amp; awards</h3>
                    {prizeGroups.length > 0 ? (
                      <div className="prize-list">
                        {prizeGroups.map(({ division, prizes }) => (
                          <div className="prize-division" key={division.id}>
                            <h4>{division.name}</h4>
                            <ul>
                              {prizes.map((prize) => (
                                <li className="prize-row" key={prize.id}>
                                  <span className="prize-place">{placeLabel(prize.place)}</span>
                                  <span>{prize.description}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {tournament.prizeInfo ? <p>{tournament.prizeInfo}</p> : null}
                  </>
                ) : null}
                {tournament.rulesInfo ? (
                  <>
                    <h3>Format & rules</h3>
                    <p>{tournament.rulesInfo}</p>
                  </>
                ) : null}
              </div>
              {tournament.duprSubmit ? (
                <p className="small muted" style={{ marginTop: 12 }}>
                  Results from this tournament are sent to DUPR for players who connected a DUPR account.
                </p>
              ) : null}
              {tournament.duprPremiumOnly ? (
                <p className="small muted" style={{ marginTop: 6 }}>
                  This is a DUPR+ members only tournament. Players need an active DUPR+ membership to register.
                </p>
              ) : null}
            </div>

            <div>
              <div className="row-between mb-2">
                <div>
                  <span className="eyebrow">Divisions</span>
                  <h2 style={{ fontSize: 24, marginTop: 3 }}>{tournament.divisions.length} {tournament.divisions.length === 1 ? "draw" : "draws"} to enter</h2>
                </div>
                <Link href={`/tournaments/${tournament.slug}/players`} className="link-arrow">
                  See who is playing <ArrowRight size={14} />
                </Link>
              </div>
              {tournament.divisions.length === 0 ? (
                <EmptyState icon={<Trophy />} title="Divisions are being finalised">
                  The organizer has not opened any divisions yet. Check back soon.
                </EmptyState>
              ) : (
                tournament.divisions.map((d) => {
                  const full = d._count.registrations >= d.maxTeams;
                  const divisionOpen = registrationOpen && d.status === "OPEN";
                  const rules = `${d.bestOf > 1 ? `Best of ${d.bestOf} games` : "One game"} · first to ${d.gamesTo}${d.winBy > 1 ? `, win by ${d.winBy}` : ""}${d.pointsCap ? ` · cap ${d.pointsCap}` : ""}`;
                  return (
                    <div className="division-card" key={d.id}>
                      <div className="grow" style={{ minWidth: 240 }}>
                        <h3>{d.name}</h3>
                        <div className="division-meta">
                          <Badge tone="neutral">{pretty(d.format)}</Badge>
                          <span>{pretty(d.category)}</span>
                          <span>{pretty(d.gender)}</span>
                          {d.skillMin != null || d.skillMax != null ? (
                            <span>
                              Skill {d.skillMin ?? "–"}–{d.skillMax ?? "–"}
                            </span>
                          ) : null}
                          <span>
                            <Users /> {d._count.registrations} / {d.maxTeams} teams
                          </span>
                        </div>
                        <div className="division-meta mt-1">
                          <span>{d.teamSize === 1 ? "Singles entry" : `${d.teamSize}-player teams`}</span>
                          <span className="dot-sep">{rules}</span>
                          {full ? <span className="dot-sep" style={{ color: "var(--red)" }}>Field full — waitlist available</span> : null}
                        </div>
                      </div>
                      <div className="division-side">
                        <div className="fee">
                          <strong>{d.entryFeeCents === 0 ? "Free entry" : `+ ${money(d.entryFeeCents)}`}</strong>
                          <span>entry fee · {d.status === "COMPLETED" ? "final" : d.status === "CLOSED" ? "closed" : "open"}</span>
                        </div>
                        {d.status === "COMPLETED" ? (
                          <Link href={`/tournaments/${tournament.slug}/brackets`} className="btn btn-outline btn-sm">
                            Results
                          </Link>
                        ) : divisionOpen ? (
                          <Link href={`/tournaments/${tournament.slug}/register?division=${d.id}`} className="btn btn-primary btn-sm">
                            {full ? "Join waitlist" : "Register"} <ArrowRight size={14} />
                          </Link>
                        ) : (
                          <span className="btn btn-outline btn-sm" aria-disabled="true" style={{ opacity: 0.65 }}>
                            {registrationOpen ? "Division closed" : tournament.status === "PUBLISHED" ? "Registration closed" : pretty(tournament.status)}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {hasDraw ? (
              <div className="card-dark card card-pad-lg">
                <div className="row-between" style={{ flexWrap: "wrap", alignItems: "center" }}>
                  <div>
                    <span className="eyebrow eyebrow-lime">Live draw</span>
                    <h2 style={{ fontSize: 25, margin: "4px 0 5px" }}>Follow every match and result.</h2>
                    <p style={{ color: "#b9d0c0", fontSize: 13.5 }}>
                      Brackets, pool tables, court assignments and final standings update as scores are posted.
                    </p>
                  </div>
                  <Link href={`/tournaments/${tournament.slug}/brackets`} className="btn btn-lime">
                    Open brackets <ArrowRight size={15} />
                  </Link>
                </div>
              </div>
            ) : null}
          </div>

          <aside className="detail-side">
            <div className="side-box reg-box">
              {registrationOpen ? (
                <>
                  <span className="eyebrow eyebrow-lime">Registration open</span>
                  <h3 style={{ marginTop: 5 }}>Claim your spot.</h3>
                  <p className="side-sub">
                    {tournament.regClosesAt ? `Closes ${fmtDate(tournament.regClosesAt, "long")}.` : "Register before the draw is made."} Bring a partner or let us help you find one.
                  </p>
                </>
              ) : (
                <>
                  <PublicEventBadge status={tournament.status} />
                  <h3 style={{ marginTop: 9 }}>
                    {tournament.status === "COMPLETED" ? "This event has finished." : tournament.status === "IN_PROGRESS" ? "Play is under way." : "Registration is closed."}
                  </h3>
                  <p className="side-sub">
                    {tournament.status === "COMPLETED"
                      ? "Final brackets, scores and standings are available on the results page."
                      : tournament.status === "IN_PROGRESS"
                        ? "Follow live scores and court assignments from the brackets page."
                        : "The organizer is no longer accepting new entries for this event."}
                  </p>
                </>
              )}
              {unpaidEntry?.payment ? (
                <UnpaidBalance
                  payment={unpaidEntry.payment}
                  note={`Your place in ${unpaidEntry.division.name} is held until payment is complete.`}
                />
              ) : null}
              {tournament.divisions.length > 0 ? (
                <>
                  <div className="price-row">
                    <span>{currentTier ? currentTier.label : "Registration fee"}</span>
                    <strong>{money(currentRegistrationFeeCents)}</strong>
                  </div>
                  <div className="price-row">
                    <span>Entry fees from</span>
                    <strong>{money(minEntry)}</strong>
                  </div>
                  <div className="price-row total">
                    <span>Lowest total</span>
                    <strong>{money(lowestTotal)}</strong>
                  </div>
                  {currentTier && registrationOpen ? (
                    <p className="tiny" style={{ marginTop: 4 }}>
                      {currentTier.label} price ends {fmtDateTime(currentTier.endsAt)}
                      {currentTier.amountCents !== tournament.registrationFeeCents ? `, then ${money(tournament.registrationFeeCents)}` : ""}.
                    </p>
                  ) : null}
                </>
              ) : null}
              {registrationOpen ? (
                <Link href={`/tournaments/${tournament.slug}/register`} className="btn btn-lime btn-block btn-lg mt-2">
                  Register now <ArrowRight size={16} />
                </Link>
              ) : hasDraw ? (
                <Link href={`/tournaments/${tournament.slug}/brackets`} className="btn btn-lime btn-block mt-2">
                  View brackets & results <ArrowRight size={16} />
                </Link>
              ) : null}
              {canManage ? (
                <Link href={`/manage/tournaments/${tournament.id}`} className="btn btn-ghost-light btn-block mt-2">
                  <ShieldCheck size={15} /> Manage this tournament
                </Link>
              ) : null}
              {!registrationOpen && !hasDraw && tournament.status === "PUBLISHED" ? (
                <p className="tiny" style={{ color: "#b9d0c0", marginTop: 10 }}>
                  Online registration closed {tournament.regClosesAt ? fmtDate(tournament.regClosesAt, "long") : "for this event"}. Contact the organizer if you need help.
                </p>
              ) : null}
            </div>

            <div className="side-box">
              <div className="row" style={{ alignItems: "flex-start" }}>
                <ClubMark club={tournament.club} size="lg" />
                <div className="grow">
                  <div className="eyebrow">Host club</div>
                  <h3 style={{ fontSize: 19, marginTop: 3 }}>{tournament.club.name}</h3>
                  <div className="small muted">
                    {tournament.club.city}, {tournament.club.state}
                  </div>
                </div>
              </div>
              <p className="small muted mt-2" style={{ lineHeight: 1.55 }}>{tournament.club.description}</p>
              <Link href={`/clubs/${tournament.club.slug}`} className="btn btn-outline btn-sm btn-block mt-2">
                Visit club page
              </Link>
            </div>

            <div className="side-box">
              <h3 style={{ fontSize: 18 }}>Event details</h3>
              <div className="stack-sm mt-2 small">
                <div className="row">
                  <CalendarDays size={15} className="muted" /> <span>{fmtDateRange(tournament.startDate, tournament.endDate)}</span>
                </div>
                {tournament.ball ? (
                  <div className="row">
                    <Trophy size={15} className="muted" /> <span>Ball: {tournament.ball}</span>
                  </div>
                ) : null}
                <div className="row">
                  <MapPin size={15} className="muted" /> <span>{tournament.venueName || tournament.club.name}, {tournament.city}, {tournament.state}</span>
                </div>
                {tournament.contactEmail ? (
                  <div className="row">
                    <Mail size={15} className="muted" /> <a className="link" href={`mailto:${tournament.contactEmail}`}>{tournament.contactEmail}</a>
                  </div>
                ) : null}
                {tournament.contactPhone ? (
                  <div className="row">
                    <Phone size={15} className="muted" /> <span>{tournament.contactPhone}</span>
                  </div>
                ) : null}
                <div className="row">
                  <CircleDollarSign size={15} className="muted" /> <span>Prizes: {hasPrizes ? "see above" : "none listed"}</span>
                </div>
                <div className="row">
                  <Clock size={15} className="muted" /> <span>Schedule is posted with the draw{hasDraw ? " — open brackets to view" : ""}.</span>
                </div>
              </div>
            </div>
          </aside>
        </div>
        <div style={{ height: 30 }} />
      </div>
    </>
  );
}
