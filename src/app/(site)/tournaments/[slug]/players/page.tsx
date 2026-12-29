import Link from "next/link";
import { notFound } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { ArrowLeft, Users } from "lucide-react";
import { prisma } from "@/lib/db";
import { fmtDateRange, fullName, label as pretty, teamName } from "@/lib/format";
import { disciplineRating, type RatingDiscipline } from "@/lib/ratings";
import { Avatar, Badge, EmptyState, StatusBadge, Tabs } from "@/components/ui";
import { PublicEventBadge } from "@/components/site/EventCards";

export const metadata = { title: "Players & teams" };

export default async function TournamentPlayersPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const tournament = await prisma.tournament.findUnique({
    where: { slug },
    include: {
      club: { select: { name: true } },
      divisions: {
        orderBy: { sortOrder: "asc" },
        include: {
          registrations: {
            where: { status: { in: ["CONFIRMED", "PENDING_PAYMENT", "WAITLISTED"] } },
            orderBy: [{ createdAt: "asc" }],
            include: {
              user: { select: { firstName: true, lastName: true, username: true, profile: { select: { avatarUrl: true, duprDoubles: true, duprSingles: true } }, duprConnection: { select: { doublesRating: true, singlesRating: true } } } },
              team: { include: { members: { include: { user: { select: { firstName: true, lastName: true, username: true, profile: { select: { avatarUrl: true, duprDoubles: true, duprSingles: true } }, duprConnection: { select: { doublesRating: true, singlesRating: true } } } } } } } },
            },
          },
        },
      },
      _count: { select: { registrations: true, matches: true, brackets: true } },
    },
  });
  if (!tournament || tournament.status === "DRAFT") notFound();

  const open = tournament.status === "PUBLISHED";
  const totalEntries = tournament.divisions.reduce((sum, d) => sum + d.registrations.length, 0);

  return (
    <>
      <section className="page-hero">
        <div className="wrap">
          <div className="breadcrumb breadcrumb-light">
            <Link href="/tournaments">Tournaments</Link>
            <span>/</span>
            <Link href={`/tournaments/${tournament.slug}`}>{tournament.name}</Link>
            <span>/</span>
            <span className="current">Players</span>
          </div>
          <div className="pill-row mb-2">
            <PublicEventBadge status={tournament.status} />
            <Badge tone="outline">{fmtDateRange(tournament.startDate, tournament.endDate)}</Badge>
          </div>
          <h1>Players & teams.</h1>
          <p>Every registered entry for {tournament.name}, grouped by division. Entries waiting for payment and teams on the waitlist are shown so teams know the field.</p>
        </div>
      </section>

      <div className="wrap overlap-top">
        <Tabs
          tabs={[
            { href: `/tournaments/${tournament.slug}`, label: "Overview" },
            { href: `/tournaments/${tournament.slug}/players`, label: "Players & teams", count: totalEntries, active: true },
            { href: `/tournaments/${tournament.slug}/brackets`, label: "Brackets & results", count: tournament._count.matches || undefined },
          ]}
        />

        {totalEntries === 0 ? (
          <EmptyState
            icon={<Users />}
            title="No entries yet"
            action={
              open ? (
                <Link href={`/tournaments/${tournament.slug}/register`} className="btn btn-primary btn-sm">
                  Be the first to register
                </Link>
              ) : (
                <Link href={`/tournaments/${tournament.slug}`} className="btn btn-primary btn-sm">
                  Back to event
                </Link>
              )
            }
          >
            Registered players and teams will appear here as soon as the first entry is confirmed.
          </EmptyState>
        ) : (
          <div className="stack-lg">
            {tournament.divisions.map((division) => {
              const discipline: RatingDiscipline = division.category === "SINGLES" ? "SINGLES" : "DOUBLES";
              return (
                <div key={division.id}>
                  <div className="row-between mb-2" style={{ flexWrap: "wrap" }}>
                    <div>
                      <h2 style={{ fontSize: 23 }}>{division.name}</h2>
                      <div className="division-meta mt-1">
                        <Badge tone="neutral">{pretty(division.format)}</Badge>
                        <span>{division.registrations.filter((r) => r.status !== "WAITLISTED").length} / {division.maxTeams} teams</span>
                        {division.registrations.some((r) => r.status === "WAITLISTED") ? <span>{division.registrations.filter((r) => r.status === "WAITLISTED").length} on waitlist</span> : null}
                        {division.skillMin != null || division.skillMax != null ? (
                          <span>Skill {division.skillMin ?? "–"}–{division.skillMax ?? "–"}</span>
                        ) : null}
                      </div>
                    </div>
                    {division.status === "CLOSED" ? <Badge tone="blue">Division closed</Badge> : null}
                  </div>
                  {division.registrations.length === 0 ? (
                    <div className="card card-pad small muted">No teams registered in this division yet.</div>
                  ) : (
                    <div className="table-wrap">
                      <table className="table">
                        <thead>
                          <tr>
                            <th style={{ width: 56 }}>Seed</th>
                            <th>Team</th>
                            <th>Players</th>
                            <th className="num">Avg rating</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {division.registrations.map((reg) => {
                            const members = reg.team.members;
                            const ratings = members
                              .map((m) => disciplineRating({ dupr: m.user.duprConnection, profile: m.user.profile }, discipline))
                              .filter((v): v is number => typeof v === "number");
                            const avg = ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null;
                            return (
                              <tr key={reg.id}>
                                <td>
                                  {reg.team.seed ? <span className="rank-num">{reg.team.seed}</span> : <span className="muted">—</span>}
                                </td>
                                <td>
                                  <strong>{teamName(reg.team)}</strong>
                                  {members.length < division.teamSize ? <div className="tiny" style={{ color: "var(--clay)" }}>Needs partner</div> : null}
                                </td>
                                <td>
                                  <div className="row-wrap" style={{ gap: "6px 12px" }}>
                                    {members.map((m) => (
                                      <Link href={`/players/${m.user.username}`} key={m.userId} className="row" style={{ gap: 6 }}>
                                        <Avatar person={m.user} size="sm" />
                                        <span className="small strong">{fullName(m.user)}</span>
                                      </Link>
                                    ))}
                                  </div>
                                </td>
                                <td className="num">{avg != null ? avg.toFixed(2) : "—"}</td>
                                <td>
                                  <StatusBadge status={reg.status} />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <div className="row-wrap mt-4">
          <Link href={`/tournaments/${tournament.slug}`} className="btn btn-outline btn-sm">
            <ArrowLeft size={14} /> Back to overview
          </Link>
          {open ? (
            <Link href={`/tournaments/${tournament.slug}/register`} className="btn btn-primary btn-sm">
              Register for this event
            </Link>
          ) : null}
        </div>
        <div style={{ height: 30 }} />
      </div>
    </>
  );
}
