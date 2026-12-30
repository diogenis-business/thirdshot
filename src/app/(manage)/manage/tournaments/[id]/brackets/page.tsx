import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, GitBranch, Info, RotateCcw, ShieldAlert } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { label as pretty } from "@/lib/format";
import { requireTournamentManager } from "@/lib/manage";
import { Badge, Flash, InfoNote, PageHead, StatusBadge, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { ConfirmSubmit } from "@/components/client/ConfirmSubmit";
import { TournamentTabs } from "@/components/app/ManageNav";
import { BracketBoard, type BracketLite } from "@/components/site/BracketBoard";
import { FinalStandingsTable } from "@/components/site/FinalStandingsTable";
import { computeFinalStandings, type FinalStandingsPool } from "@/lib/final-standings";
import { generatePoolPlayoffsAction, generateTournamentDrawAction, resetTournamentDrawAction } from "@/app/actions/manage-draws";

export const metadata = { title: "Tournament brackets" };

export default async function TournamentBracketsManagePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/manage/tournaments/${id}/brackets`);
  const tournament = await prisma.tournament.findUnique({
    where: { id },
    include: {
      divisions: {
        orderBy: { sortOrder: "asc" },
        include: {
          teams: { where: { status: "ACTIVE" }, include: { members: { select: { id: true } } } },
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
        },
      },
    },
  });
  if (!tournament) notFound();
  await requireTournamentManager(user, tournament.clubId);

  const divisionFilter = firstParam(sp.division) || "";
  const divisions = tournament.divisions.filter((d) => !divisionFilter || d.id === divisionFilter);
  const draft = ["DRAFT", "CANCELLED"].includes(tournament.status);

  return (
    <>
      <PageHead
        eyebrow={`${tournament.name} · Brackets`}
        title="Draws & brackets"
        description="Generate the draw for each division, unlock playoffs after pool play, and click any match to enter a score."
        actions={
          <>
            <Link href={`/manage/tournaments/${tournament.id}`} className="btn btn-outline btn-sm">
              <ArrowLeft size={14} /> Overview
            </Link>
            <Link href={`/manage/tournaments/${tournament.id}/schedule`} className="btn btn-primary btn-sm">
              Schedule &amp; courts
            </Link>
          </>
        }
      />
      <TournamentTabs id={tournament.id} active="brackets" />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      {draft ? (
        <div className="alert alert-warning mb-3">
          <ShieldAlert size={17} />
          <span>
            {tournament.name} is {tournament.status.toLowerCase()}. Publish it from the{" "}
            <Link href={`/manage/tournaments/${tournament.id}`} className="link">Overview tab</Link> before generating draws.
          </span>
        </div>
      ) : null}

      {divisionFilter ? (
        <p className="small muted mb-2">
          Showing one division. <Link href={`/manage/tournaments/${tournament.id}/brackets`} className="link">Show all divisions</Link>
        </p>
      ) : null}

      {divisions.length === 0 ? (
        <div className="card card-pad-lg center">
          <GitBranch size={28} style={{ margin: "0 auto 10px", color: "var(--muted)" }} />
          <h2 style={{ fontSize: 22 }}>No divisions yet</h2>
          <p className="small muted mt-1" style={{ marginBottom: 14 }}>Add divisions and let teams register before drawing brackets.</p>
          <Link href={`/manage/tournaments/${tournament.id}/divisions`} className="btn btn-primary btn-sm">Add a division</Link>
        </div>
      ) : (
        <div className="stack-lg">
          {divisions.map((division) => {
            const eligible = division.teams.filter((t) => t.members.length >= division.teamSize);
            const allMatches = division.brackets.flatMap((b) => b.matches);
            const playedCount = allMatches.filter((m) => ["IN_PROGRESS", "COMPLETED"].includes(m.status)).length;
            const pools = division.brackets.filter((b) => b.stage === "POOL");
            const playoffs = division.brackets.filter((b) => b.stage === "PLAYOFF");
            const others = division.brackets.filter((b) => b.stage !== "POOL");
            const poolMatches = pools.flatMap((b) => b.matches);
            const poolsDone = poolMatches.length > 0 && poolMatches.every((m) => ["COMPLETED", "CANCELLED"].includes(m.status));
            const top4Ready =
              pools.length > 1 && pools.every((pool) => new Set(pool.matches.flatMap((m) => [m.teamAId, m.teamBId]).filter(Boolean)).size >= 4);
            // How many teams each pool sends to the playoff, read from the playoff bracket.
            const playoffTeams = new Set(playoffs.flatMap((b) => b.matches.flatMap((m) => [m.teamAId, m.teamBId])).filter(Boolean)).size;
            const poolQualifiers: number | "choice" =
              playoffs.length > 0 && playoffTeams > 0
                ? pools.length === 1
                  ? Math.min(4, playoffTeams)
                  : Math.max(1, Math.round(playoffTeams / pools.length))
                : pools.length === 1
                  ? 4
                  : "choice";
            const waitingTeams = division.teams.length - eligible.length;
            // Pool play with a playoff bracket: one table for every team, same as the public page.
            const finalStandings =
              division.format === "POOL_PLAY" && pools.length > 0 && playoffs.length > 0
                ? computeFinalStandings(
                    pools.map((pool): FinalStandingsPool => {
                      const teamMap = new Map<string, NonNullable<(typeof pool.matches)[number]["teamA"]>>();
                      for (const m of pool.matches) {
                        if (m.teamA) teamMap.set(m.teamA.id, m.teamA);
                        if (m.teamB) teamMap.set(m.teamB.id, m.teamB);
                      }
                      return { name: pool.poolName || pool.name, teams: [...teamMap.values()], matches: pool.matches };
                    }),
                    playoffs.flatMap((b) => b.matches),
                  )
                : null;

            return (
              <section key={division.id} id={`division-${division.id}`}>
                <div className="card card-pad">
                  <div className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
                    <div>
                      <div className="row-wrap" style={{ gap: 7 }}>
                        <h2 style={{ fontSize: 24 }}>{division.name}</h2>
                        <StatusBadge status={division.status} />
                        <Badge tone="outline">{pretty(division.format)}</Badge>
                      </div>
                      <p className="small muted mt-1">
                        {eligible.length} complete team{eligible.length === 1 ? "" : "s"} of {division.teams.length} active · {division.teamSize === 1 ? "singles" : `${division.teamSize}-player teams`} · {division.maxTeams} max
                        {waitingTeams > 0 ? ` · ${waitingTeams} team${waitingTeams === 1 ? "" : "s"} need${waitingTeams === 1 ? "s" : ""} players and will be left out of the draw` : ""}
                      </p>
                    </div>
                    <div className="action-row">
                      <Link href={`/manage/tournaments/${tournament.id}/teams?division=${division.id}`} className="btn btn-outline btn-sm">
                        Teams
                      </Link>
                      <Link href={`/manage/tournaments/${tournament.id}/schedule?division=${division.id}`} className="btn btn-outline btn-sm">
                        Schedule
                      </Link>
                    </div>
                  </div>

                  <div className="divider" />

                  {division.brackets.length === 0 ? (
                    <>
                      {eligible.length < 2 ? (
                        <InfoNote tone="warning">
                          At least two complete teams are required to generate a draw. Add players on the{" "}
                          <Link href={`/manage/tournaments/${tournament.id}/teams?division=${division.id}`} className="link">Teams tab</Link>.
                        </InfoNote>
                      ) : null}
                      <ActionForm
                        action={generateTournamentDrawAction}
                        submitLabel={`Generate ${pretty(division.format).toLowerCase()} draw`}
                        pendingText="Building the draw…"
                        submitClassName="btn btn-primary"
                        confirmTitle={`Generate the draw for ${division.name}?`}
                        confirmMessage={`${eligible.length} complete teams will be seeded into a ${pretty(division.format).toLowerCase()} draw. Byes are applied automatically. You can reset the draw until the first match is played.`}
                        confirmLabel="Generate draw"
                      >
                        <input type="hidden" name="divisionId" value={division.id} />
                        {division.format === "POOL_PLAY" ? (
                          <div className="form-grid">
                            <div className="field">
                              <label className="label" htmlFor={`pools-${division.id}`}>Number of pools</label>
                              <select className="select" id={`pools-${division.id}`} name="poolCount" defaultValue={eligible.length >= 6 ? "2" : "1"}>
                                <option value="1">1 pool (top 4 advance)</option>
                                <option value="2">2 pools (top 2 from each advance)</option>
                                <option value="3">3 pools (top 2 from each advance)</option>
                                <option value="4">4 pools (top 2 from each advance)</option>
                              </select>
                              <span className="hint">One pool sends the top four to the playoff. Two to four pools send the top two from each pool. Use at least two teams per pool.</span>
                            </div>
                          </div>
                        ) : null}
                        {division.format === "SINGLE_ELIMINATION" || division.format === "DOUBLE_ELIMINATION" ? (
                          <label className="check">
                            <input type="checkbox" name="bronze" value="on" />
                            <span>
                              {division.format === "DOUBLE_ELIMINATION" ? (
                                <>
                                  <strong>Add a bronze match.</strong> The last two teams out of the losers bracket play for third place. Needs at
                                  least four teams.
                                </>
                              ) : (
                                <>
                                  <strong>Add a bronze match.</strong> The two semifinal losers play for third place. Needs at least four teams.
                                </>
                              )}
                            </span>
                          </label>
                        ) : null}
                      </ActionForm>
                    </>
                  ) : (
                    <>
                      <div className="row-wrap mb-2" style={{ justifyContent: "space-between", alignItems: "center" }}>
                        <span className="small muted">
                          {allMatches.length} match{allMatches.length === 1 ? "" : "es"} · {playedCount} played or live · {division.brackets.length} bracket{division.brackets.length === 1 ? "" : "s"}
                        </span>
                        <div className="row-wrap">
                          {playedCount === 0 ? (
                            <form action={resetTournamentDrawAction}>
                              <input type="hidden" name="tournamentId" value={tournament.id} />
                              <input type="hidden" name="divisionId" value={division.id} />
                              <ConfirmSubmit
                                confirmTitle={`Reset the draw for ${division.name}?`}
                                confirmMessage="The existing brackets and match schedule for this division will be deleted and rebuilt from the current complete teams and seeds. No match has been played yet."
                                confirmLabel="Reset & regenerate draw"
                                className="btn btn-ghost btn-sm"
                              >
                                <RotateCcw size={14} /> Reset draw
                              </ConfirmSubmit>
                            </form>
                          ) : (
                            <span className="tiny muted">Reset is locked because at least one match has started or finished.</span>
                          )}
                        </div>
                      </div>

                      {division.format === "POOL_PLAY" && pools.length > 0 ? (
                        <>
                          {poolsDone && playoffs.length === 0 ? (
                            <div className="card card-pad mb-3" style={{ background: "#f7faef", boxShadow: "none" }}>
                              <ActionForm
                                action={generatePoolPlayoffsAction}
                                submitLabel="Generate playoff bracket"
                                pendingText="Seeding playoffs…"
                                submitClassName="btn btn-primary"
                                confirmTitle={`Generate the playoff for ${division.name}?`}
                                confirmMessage="Pool play is complete. The top teams advance to a single-elimination playoff. The bracket is final once generated."
                                confirmLabel="Generate playoff"
                              >
                                <input type="hidden" name="divisionId" value={division.id} />
                                <p className="small" style={{ lineHeight: 1.5 }}>
                                  <strong>Pool play is complete.</strong> Generate the playoff from the standings:{" "}
                                  {pools.length === 1
                                    ? "the top four teams, seeded 1 vs 4 and 2 vs 3."
                                    : "pick how many teams advance from each pool below."}
                                </p>
                                {pools.length > 1 ? (
                                  <div className="form-grid">
                                    <div className="field">
                                      <label className="label" htmlFor={`advance-${division.id}`}>
                                        Teams advancing from each pool
                                      </label>
                                      <select className="select" id={`advance-${division.id}`} name="advance" defaultValue="2">
                                        <option value="2">Top 2 from each pool ({pools.length * 2} teams)</option>
                                        <option value="4" disabled={!top4Ready}>
                                          Top 4 from each pool ({pools.length * 4} teams)
                                        </option>
                                      </select>
                                      <span className="hint">
                                        {top4Ready
                                          ? "Top 4 from each pool makes a larger playoff bracket. Top 2 is the default."
                                          : "Top 4 needs at least four teams in every pool."}
                                      </span>
                                    </div>
                                  </div>
                                ) : null}
                                <label className="check">
                                  <input type="checkbox" name="bronze" value="on" />
                                  <span>
                                    <strong>Add a bronze match.</strong> The two semifinal losers play for third place.
                                  </span>
                                </label>
                              </ActionForm>
                            </div>
                          ) : !poolsDone && playoffs.length === 0 ? (
                            <InfoNote>
                              Playoffs unlock when every pool match is completed. {poolMatches.filter((m) => ["COMPLETED", "CANCELLED"].includes(m.status)).length} of {poolMatches.length} pool matches are done.
                            </InfoNote>
                          ) : null}
                        </>
                      ) : null}

                      {pools.length > 0 ? (
                        <div className="pool-grid mb-3">
                          {(pools as unknown as BracketLite[]).map((bracket) => (
                            <BracketBoard
                              key={bracket.id}
                              bracket={bracket}
                              manage
                              singles={division.category === "SINGLES"}
                              qualifiers={poolQualifiers}
                              playoffStarted={playoffs.length > 0}
                            />
                          ))}
                        </div>
                      ) : null}
                      <div className={pools.length > 0 ? "stack-lg mt-3" : "stack-lg"}>
                        {(others as unknown as BracketLite[]).map((bracket) => (
                          <BracketBoard key={bracket.id} bracket={bracket} manage singles={division.category === "SINGLES"} />
                        ))}
                      </div>
                      {finalStandings ? (
                        <div className="mt-3">
                          <FinalStandingsTable rows={finalStandings} />
                        </div>
                      ) : null}
                      <p className="tiny muted mt-2">
                        <Info size={12} style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} />
                        Click any match card to open the score page. Winners and losers advance automatically; grand finals create a reset match when needed.
                      </p>
                    </>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
