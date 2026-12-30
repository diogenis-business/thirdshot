import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, GitBranch, Trophy } from "lucide-react";
import { prisma } from "@/lib/db";
import { fmtDate, fmtDateRange, label as pretty } from "@/lib/format";
import { Badge, EmptyState, Tabs } from "@/components/ui";
import { PublicEventBadge } from "@/components/site/EventCards";
import { BracketBoard, type BracketLite } from "@/components/site/BracketBoard";
import { FinalStandingsTable } from "@/components/site/FinalStandingsTable";
import { computeFinalStandings, type FinalStandingsPool } from "@/lib/final-standings";
import { PublicPageTools } from "@/components/client/PublicPageTools";

export const metadata = { title: "Brackets & results" };

export default async function TournamentBracketsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const tournament = await prisma.tournament.findUnique({
    where: { slug },
    include: {
      club: { select: { name: true } },
      divisions: {
        orderBy: { sortOrder: "asc" },
        include: {
          brackets: {
            orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
            include: {
              matches: {
                orderBy: [{ round: "asc" }, { matchNumber: "asc" }],
                include: {
                  games: { orderBy: { gameNumber: "asc" } },
                  court: { select: { name: true } },
                  teamA: { include: { members: { include: { user: { select: { firstName: true, lastName: true, duprConnection: { select: { doublesRating: true, singlesRating: true } }, profile: { select: { duprDoubles: true, duprSingles: true } } } } } } } },
                  teamB: { include: { members: { include: { user: { select: { firstName: true, lastName: true, duprConnection: { select: { doublesRating: true, singlesRating: true } }, profile: { select: { duprDoubles: true, duprSingles: true } } } } } } } },
                },
              },
            },
          },
          _count: { select: { registrations: true } },
        },
      },
      _count: { select: { registrations: true, matches: true, brackets: true } },
    },
  });
  if (!tournament || tournament.status === "DRAFT") notFound();

  const divisionsWithDraws = tournament.divisions
    .map((d) => ({ ...d, brackets: d.brackets.filter((b) => b.matches.length > 0) }))
    .filter((d) => d.brackets.length > 0);

  return (
    <>
      <section className="page-hero">
        <div className="wrap">
          <div className="breadcrumb breadcrumb-light">
            <Link href="/tournaments">Tournaments</Link>
            <span>/</span>
            <Link href={`/tournaments/${tournament.slug}`}>{tournament.name}</Link>
            <span>/</span>
            <span className="current">Brackets & results</span>
          </div>
          <div className="pill-row mb-2">
            <PublicEventBadge status={tournament.status} />
            <Badge tone="outline">{fmtDateRange(tournament.startDate, tournament.endDate)}</Badge>
          </div>
          <h1>Brackets & results.</h1>
          <p>
            Every draw for {tournament.name}: pools, round-robin tables, elimination brackets and finals. Scores and standings update the moment the
            director posts a result.
          </p>
        </div>
      </section>

      <div className="wrap overlap-top">
        <Tabs
          tabs={[
            { href: `/tournaments/${tournament.slug}`, label: "Overview" },
            { href: `/tournaments/${tournament.slug}/players`, label: "Players & teams", count: tournament._count.registrations },
            { href: `/tournaments/${tournament.slug}/brackets`, label: "Brackets & results", count: tournament._count.matches || undefined, active: true },
          ]}
        />

        <PublicPageTools live={tournament.status === "IN_PROGRESS"} />

        {divisionsWithDraws.length === 0 ? (
          <EmptyState
            icon={<GitBranch />}
            title="The draw is not published yet"
            action={
              <div className="row-wrap" style={{ justifyContent: "center" }}>
                <Link href={`/tournaments/${tournament.slug}`} className="btn btn-primary btn-sm">
                  Back to event
                </Link>
                <Link href={`/tournaments/${tournament.slug}/players`} className="btn btn-outline btn-sm">
                  See registered teams
                </Link>
              </div>
            }
          >
            {tournament.status === "COMPLETED"
              ? "This event is marked complete, but the organizer has not generated public brackets. Contact the host club for results."
              : "The tournament director will generate and publish the draw once registration closes. Registered teams are already listed on the players page."}
          </EmptyState>
        ) : (
          <div className="stack-lg">
            {divisionsWithDraws.map((division) => {
              const pools = division.brackets.filter((b) => b.stage === "POOL");
              const others = division.brackets.filter((b) => b.stage !== "POOL");
              const playoffBrackets = others.filter((b) => b.stage === "PLAYOFF");
              // How many teams each pool sends to the playoff, read from the playoff bracket.
              const playoffTeams = new Set(playoffBrackets.flatMap((b) => b.matches.flatMap((m) => [m.teamAId, m.teamBId])).filter(Boolean)).size;
              const poolQualifiers: number | "choice" =
                playoffBrackets.length > 0 && playoffTeams > 0
                  ? pools.length === 1
                    ? Math.min(4, playoffTeams)
                    : Math.max(1, Math.round(playoffTeams / pools.length))
                  : pools.length === 1
                    ? 4
                    : "choice";
              // Pool play with a playoff bracket: one table for every team.
              const finalStandings =
                division.format === "POOL_PLAY" && pools.length > 0 && playoffBrackets.length > 0
                  ? computeFinalStandings(
                      pools.map((pool): FinalStandingsPool => {
                        const teamMap = new Map<string, NonNullable<(typeof pool.matches)[number]["teamA"]>>();
                        for (const m of pool.matches) {
                          if (m.teamA) teamMap.set(m.teamA.id, m.teamA);
                          if (m.teamB) teamMap.set(m.teamB.id, m.teamB);
                        }
                        return { name: pool.poolName || pool.name, teams: [...teamMap.values()], matches: pool.matches };
                      }),
                      playoffBrackets.flatMap((b) => b.matches),
                    )
                  : null;
              return (
                <section key={division.id}>
                  <div className="row-between mb-2" style={{ flexWrap: "wrap" }}>
                    <div>
                      <span className="eyebrow">Division</span>
                      <h2 style={{ fontSize: 26, marginTop: 3 }}>{division.name}</h2>
                      <div className="division-meta mt-1">
                        <Badge tone={division.status === "COMPLETED" ? "green" : "amber"}>{division.status === "COMPLETED" ? "Final" : pretty(division.status)}</Badge>
                        <span>{pretty(division.format)}</span>
                        <span>{division._count.registrations} entries</span>
                      </div>
                    </div>
                    {division.status === "COMPLETED" ? (
                      <span className="small muted">
                        <Trophy size={13} style={{ display: "inline", marginRight: 4, verticalAlign: "-2px" }} />
                        Completed {fmtDate(tournament.endDate, "long")}
                      </span>
                    ) : null}
                  </div>
                  {pools.length > 0 ? (
                    <div className="pool-grid">
                      {(pools as unknown as BracketLite[]).map((bracket) => (
                        <BracketBoard
                          key={bracket.id}
                          bracket={bracket}
                          singles={division.category === "SINGLES"}
                          qualifiers={poolQualifiers}
                          playoffStarted={playoffBrackets.length > 0}
                        />
                      ))}
                    </div>
                  ) : null}
                  <div className={pools.length > 0 ? "stack-lg mt-3" : "stack-lg"}>
                    {(others as unknown as BracketLite[]).map((bracket) => (
                      <BracketBoard key={bracket.id} bracket={bracket} singles={division.category === "SINGLES"} />
                    ))}
                  </div>
                  {finalStandings ? (
                    <div className="mt-3">
                      <FinalStandingsTable rows={finalStandings} />
                    </div>
                  ) : null}
                  {division.format === "POOL_PLAY" && pools.length > 0 && others.length === 0 ? (
                    <p className="small muted mt-2">
                      Pool play is in progress. The playoff bracket will be generated by the director once all pool matches are complete.
                    </p>
                  ) : null}
                </section>
              );
            })}
          </div>
        )}

        <div className="row-wrap mt-4">
          <Link href={`/tournaments/${tournament.slug}`} className="btn btn-outline btn-sm">
            <ArrowLeft size={14} /> Back to overview
          </Link>
          <Link href={`/tournaments/${tournament.slug}/players`} className="btn btn-outline btn-sm">
            Players & teams
          </Link>
        </div>
        <div style={{ height: 30 }} />
      </div>
    </>
  );
}
