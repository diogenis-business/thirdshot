import Link from "next/link";
import { ArrowRight, CalendarDays, MapPin, Users } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { fmtDate, fmtDateRangeCompact, leagueFormatLabel, money } from "@/lib/format";
import { formatDistance } from "@/lib/location-search";
import { Badge } from "@/components/ui";

export type PublicTournamentCard = Prisma.TournamentGetPayload<{
  include: {
    club: { select: { name: true; slug: true } };
    divisions: { select: { entryFeeCents: true } };
    _count: { select: { registrations: true } };
  };
}>;

export type PublicLeagueCard = Prisma.LeagueGetPayload<{
  include: {
    club: { select: { name: true; slug: true } };
    divisions: { select: { teamSize: true }; orderBy: { sortOrder: "asc" } };
    _count: { select: { registrations: true } };
  };
}>;

export function tournamentStartingCents(t: { registrationFeeCents: number; divisions: Array<{ entryFeeCents: number }> }) {
  const minEntry = t.divisions.length ? Math.min(...t.divisions.map((d) => d.entryFeeCents)) : 0;
  return t.registrationFeeCents + minEntry;
}

export function PublicEventBadge({ status }: { status: string }) {
  if (status === "PUBLISHED") return <Badge tone="green">Registration open</Badge>;
  if (status === "REGISTRATION_CLOSED") return <Badge tone="blue">Registration closed</Badge>;
  if (status === "IN_PROGRESS") return <Badge tone="amber">Live now</Badge>;
  if (status === "COMPLETED") return <Badge tone="neutral">Final results</Badge>;
  if (status === "CANCELLED") return <Badge tone="red">Cancelled</Badge>;
  return <Badge tone="neutral">Draft</Badge>;
}

export function TournamentCard({ tournament, distanceMiles }: { tournament: PublicTournamentCard; distanceMiles?: number }) {
  const start = new Date(tournament.startDate);
  const price = tournamentStartingCents(tournament);
  const teamCount = tournament._count.registrations;
  return (
    <article className="event-card">
      <div className="event-card-top">
        <div className="date-tile" aria-hidden="true">
          <strong>{start.getUTCDate()}</strong>
          <span>{fmtDate(start, "monthDay").split(" ")[0]}</span>
        </div>
        <PublicEventBadge status={tournament.status} />
      </div>
      <div className="event-card-body">
        <div className="event-card-kicker">
          <MapPin /> {tournament.city}, {tournament.state} · {tournament.club.name}
        </div>
        <h3>
          <Link href={`/tournaments/${tournament.slug}`}>{tournament.name}</Link>
        </h3>
        <p>{tournament.summary || tournament.description || "A tournament hosted by " + tournament.club.name + "."}</p>
        <div className="event-card-meta">
          {typeof distanceMiles === "number" ? (
            <span>
              <MapPin /> {formatDistance(distanceMiles)} away
            </span>
          ) : null}
          <span>
            <CalendarDays /> {fmtDateRangeCompact(tournament.startDate, tournament.endDate)}
          </span>
          <span>
            <Users /> {teamCount} {teamCount === 1 ? "entry" : "entries"}
          </span>
        </div>
      </div>
      <div className="event-card-foot">
        <span className="price">{price === 0 ? "Free entry" : <>From <strong>{money(price)}</strong></>}</span>
        <Link href={`/tournaments/${tournament.slug}`} className="link-arrow">
          View event <ArrowRight size={14} />
        </Link>
      </div>
    </article>
  );
}

export function LeagueCard({ league, distanceMiles }: { league: PublicLeagueCard; distanceMiles?: number }) {
  const format = formatLeague(league.format, league.divisions[0]?.teamSize);
  const singles = format === "Singles league";
  return (
    <article className="event-card">
      <div className="event-card-top">
        <div className="date-tile" aria-hidden="true">
          <strong>{new Date(league.startDate).getUTCDate()}</strong>
          <span>{fmtDate(league.startDate, "monthDay").split(" ")[0]}</span>
        </div>
        <PublicEventBadge status={league.status} />
      </div>
      <div className="event-card-body">
        <div className="event-card-kicker">
          <MapPin /> {league.city}, {league.state} · {league.club.name}
        </div>
        <div className="league-format">
          <CalendarDays /> {format}
          {league.skillLevel ? <span className="dot-sep">{league.skillLevel}</span> : null}
        </div>
        <h3>
          <Link href={`/leagues/${league.slug}`}>{league.name}</Link>
        </h3>
        <p>{league.summary || league.description || "A league season hosted by " + league.club.name + "."}</p>
        <div className="event-card-meta">
          {typeof distanceMiles === "number" ? (
            <span>
              <MapPin /> {formatDistance(distanceMiles)} away
            </span>
          ) : null}
          <span>
            <CalendarDays /> {fmtDateRangeCompact(league.startDate, league.endDate)}
          </span>
          <span>
            <Users /> {league._count.registrations} {singles ? (league._count.registrations === 1 ? "player" : "players") : league._count.registrations === 1 ? "team" : "teams"}
          </span>
        </div>
      </div>
      <div className="event-card-foot">
        <span className="price">{league.feeCents === 0 ? "Free" : <>{singles ? "Player fee" : "Team fee"} <strong>{money(league.feeCents)}</strong></>}</span>
        <Link href={`/leagues/${league.slug}`} className="link-arrow">
          View league <ArrowRight size={14} />
        </Link>
      </div>
    </article>
  );
}

export function formatLeague(format: string, teamSize?: number | null) {
  return leagueFormatLabel(format, teamSize);
}
