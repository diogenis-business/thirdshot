import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, Trophy } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { label as pretty } from "@/lib/format";
import { requireTournamentManager } from "@/lib/manage";
import { computeEliminationResult, computeStandings } from "@/lib/standings";
import { computeFinalStandings, type FinalStandingsPool } from "@/lib/final-standings";
import { FinalStandingsTable } from "@/components/site/FinalStandingsTable";
import { Badge, EmptyState, Flash, InfoNote, PageHead, StatusBadge, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { TournamentTabs } from "@/components/app/ManageNav";
import { setTournamentStatusAction } from "@/app/actions/manage-tournaments";

export const metadata = { title: "Tournament results" };

function StandingsTable({ rows }: { rows: ReturnType<typeof computeStandings> }) {
  return (
    <div className="table-wrap" style={{ boxShadow: "none" }}>
      <table className="standing-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Team</th>
            <th className="num">Played</th>
            <th className="num">W</th>
            <th className="num">L</th>
            <th className="num" title="Points for">PF</th>
            <th className="num" title="Points against">PA</th>
            <th className="num">Diff</th>
            <th>Form</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.teamId}>
              <td><span className={`rank-num${row.rank <= 2 ? " top" : ""}`}>{row.rank}</span></td>
              <td><strong>{row.teamName}</strong></td>
              <td className="num">{row.played}</td>
              <td className="num">{row.wins}</td>
              <td className="num">{row.losses}</td>
              <td className="num">{row.pointsFor}</td>
              <td className="num">{row.pointsAgainst}</td>
              <td className="num">{row.diff > 0 ? `+${row.diff}` : row.diff}</td>
              <td>
                <span className="row" style={{ gap: 3 }}>
                  {row.form.length === 0 ? <span className="tiny muted">—</span> : row.form.map((f, i) => (
                    <span key={i} className={`badge ${f === "W" ? "badge-green" : "badge-red"}`} style={{ padding: "1px 5px", fontSize: 10 }}>{f}</span>
                  ))}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function TournamentResultsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/manage/tournaments/${id}/results`);
  const tournament = await prisma.tournament.findUnique({
    where: { id },
    include: {
      divisions: {
        orderBy: { sortOrder: "asc" },
        include: {
          teams: { where: { status: "ACTIVE" }, include: { members: { include: { user: { select: { firstName: true, lastName: true } } } } } },
          brackets: { select: { id: true, stage: true, poolName: true, name: true } },
          matches: {
            include: {
              games: { orderBy: { gameNumber: "asc" } },
              teamA: { include: { members: { include: { user: { select: { firstName: true, lastName: true } } } } } },
              teamB: { include: { members: { include: { user: { select: { firstName: true, lastName: true } } } } } },
            },
          },
        },
      },
    },
  });
  if (!tournament) notFound();
  await requireTournamentManager(user, tournament.clubId);

  const completed = tournament.status === "COMPLETED";
  const divisionsWithResults = tournament.divisions.map((division) => {
    const bracketMatches = division.matches.filter((m) => m.bracketId);
    const active = bracketMatches.filter((m) => m.status !== "CANCELLED");
    const done = active.filter((m) => m.status === "COMPLETED").length;
    const finished = active.length > 0 && done === active.length;
    if (division.format === "ROUND_ROBIN") {
      const rows = computeStandings(division.teams, bracketMatches.length > 0 ? bracketMatches : division.matches);
      return { division, kind: "table" as const, rows, done, total: active.length, finished, champion: rows[0] ? { name: rows[0].teamName } : null };
    }
    if (division.format === "POOL_PLAY") {
      const pools = division.brackets.filter((b) => b.stage === "POOL").map((b) => {
        const matches = bracketMatches.filter((m) => m.bracketId === b.id);
        const teamIds = new Set(matches.flatMap((m) => [m.teamAId, m.teamBId]).filter(Boolean));
        const teams = division.teams.filter((t) => teamIds.has(t.id));
        return { id: b.id, name: b.poolName || b.name, rows: computeStandings(teams, matches) };
      });
      const playoffMatches = bracketMatches.filter((m) => m.bracketId && division.brackets.some((b) => b.id === m.bracketId && b.stage === "PLAYOFF"));
      const elim = computeEliminationResult(playoffMatches);
      // Same combined table as the bracket pages, once pools and a playoff exist.
      const finalStandings =
        pools.length > 0 && playoffMatches.length > 0
          ? computeFinalStandings(
              division.brackets
                .filter((b) => b.stage === "POOL")
                .map((b): FinalStandingsPool => {
                  const matches = bracketMatches.filter((m) => m.bracketId === b.id);
                  const teamIds = new Set(matches.flatMap((m) => [m.teamAId, m.teamBId]).filter(Boolean));
                  return {
                    name: b.poolName || b.name,
                    teams: division.teams.filter((t) => teamIds.has(t.id)),
                    matches,
                  };
                }),
              playoffMatches,
            )
          : null;
      return { division, kind: "pools" as const, pools, elim, finalStandings, done, total: active.length, finished, champion: elim.champion ? { name: elim.champion.name || elim.champion.members?.map((m) => m.user?.lastName).join(" / ") || "Champion" } : null };
    }
    const elim = computeEliminationResult(bracketMatches);
    return { division, kind: "elim" as const, elim, done, total: active.length, finished, champion: elim.champion ? { name: elim.champion.name || elim.champion.members?.map((m) => m.user?.lastName).join(" / ") || "Champion" } : null };
  });

  const totalActive = divisionsWithResults.reduce((sum, d) => sum + d.total, 0);
  const totalDone = divisionsWithResults.reduce((sum, d) => sum + d.done, 0);

  return (
    <>
      <PageHead
        eyebrow={`${tournament.name} · Results`}
        title="Results & final standings"
        description="Review every division, then publish final results. Completed tournaments show champions publicly and notify registered players."
        actions={
          <>
            <Link href={`/manage/tournaments/${tournament.id}`} className="btn btn-outline btn-sm">
              <ArrowLeft size={14} /> Overview
            </Link>
            <Link href={`/tournaments/${tournament.slug}/brackets`} className="btn btn-outline btn-sm" target="_blank">
              Public brackets
            </Link>
          </>
        }
      />
      <TournamentTabs id={tournament.id} active="results" />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="card card-pad mb-3">
        <div className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 14 }}>
          <div>
            <div className="row-wrap" style={{ gap: 8 }}>
              <span className="eyebrow">Tournament status</span>
              <StatusBadge status={tournament.status} />
            </div>
            <h3 style={{ marginTop: 5 }}>{completed ? "Final results are published." : totalActive === 0 ? "No bracket matches yet" : totalDone === totalActive ? "All bracket matches are complete — ready to publish." : `${totalDone} of ${totalActive} bracket matches complete`}</h3>
            <p className="small muted mt-1" style={{ lineHeight: 1.5 }}>
              {completed
                ? "Players see final standings and champions on the public bracket page. Reopen the tournament to correct a score, then complete it again."
                : "You can reopen individual matches from their score page as long as no later match has started. Publishing completion sends a notification to every confirmed participant."}
            </p>
          </div>
          <div>
            {completed ? (
              <ActionForm action={setTournamentStatusAction} submitLabel="Reopen tournament" pendingText="Reopening…" submitClassName="btn btn-outline btn-sm" actionsClassName="">
                <input type="hidden" name="tournamentId" value={tournament.id} />
                <input type="hidden" name="status" value="IN_PROGRESS" />
              </ActionForm>
            ) : (
              <ActionForm
                action={setTournamentStatusAction}
                submitLabel="Publish final results"
                pendingText="Publishing…"
                submitClassName="btn btn-primary"
                confirmTitle={`Publish final results for ${tournament.name}?`}
                confirmMessage="The tournament will be marked completed, final standings and champions become official, and every confirmed participant is notified. Reopen it later if you need to correct a result."
                confirmLabel="Publish final results"
                actionsClassName=""
              >
                <input type="hidden" name="tournamentId" value={tournament.id} />
                <input type="hidden" name="status" value="COMPLETED" />
              </ActionForm>
            )}
          </div>
        </div>
      </div>

      {totalActive === 0 ? (
        <div className="card card-pad-lg">
          <EmptyState icon={<Trophy />} title="Nothing to publish yet" action={<Link href={`/manage/tournaments/${tournament.id}/brackets`} className="btn btn-primary btn-sm">Go to draws &amp; brackets</Link>}>
            Generate draws and enter scores first. Final standings and champions are computed automatically from completed matches.
          </EmptyState>
        </div>
      ) : (
        <div className="stack-lg">
          {divisionsWithResults.map(({ division, kind, done, total, finished }) => (
            <section className="card card-pad" key={division.id}>
              <div className="row-between mb-2" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 10 }}>
                <div>
                  <div className="row-wrap" style={{ gap: 7 }}>
                    <h2 style={{ fontSize: 23 }}>{division.name}</h2>
                    <Badge tone="outline">{pretty(division.format)}</Badge>
                    <StatusBadge status={division.status} />
                  </div>
                  <p className="small muted mt-1">
                    {done} of {total} bracket matches complete{finished ? " · Final" : ""}
                  </p>
                </div>
                <Link href={`/manage/tournaments/${tournament.id}/brackets?division=${division.id}`} className="btn btn-outline btn-sm">
                  Open bracket
                </Link>
              </div>

              {total === 0 ? (
                <InfoNote tone="warning">
                  No bracket matches exist for this division yet.{" "}
                  <Link href={`/manage/tournaments/${tournament.id}/brackets?division=${division.id}`} className="link">Generate the draw</Link>.
                </InfoNote>
              ) : kind === "elim" ? (
                <>
                  {division.format === "DOUBLE_ELIMINATION" && divisionsWithResults.find((d) => d.division.id === division.id)?.kind === "elim" ? (
                    <EliminationSummary elim={(divisionsWithResults.find((d) => d.division.id === division.id) as Extract<(typeof divisionsWithResults)[number], { kind: "elim" }>).elim} />
                  ) : (
                    <EliminationSummary elim={(divisionsWithResults.find((d) => d.division.id === division.id) as Extract<(typeof divisionsWithResults)[number], { kind: "elim" }>).elim} />
                  )}
                </>
              ) : kind === "table" ? (
                <>
                  <EliminationPlaceholder finished={finished} />
                  <StandingsTable rows={(divisionsWithResults.find((d) => d.division.id === division.id) as Extract<(typeof divisionsWithResults)[number], { kind: "table" }>).rows} />
                  <p className="tiny muted mt-2">Ranked by wins, then head-to-head, point differential, points for, seed and team name. Only completed matches count.</p>
                </>
              ) : (
                <>
                  {(divisionsWithResults.find((d) => d.division.id === division.id) as Extract<(typeof divisionsWithResults)[number], { kind: "pools" }>).elim.champion ||
                  (divisionsWithResults.find((d) => d.division.id === division.id) as Extract<(typeof divisionsWithResults)[number], { kind: "pools" }>).elim.bronze ? (
                    <EliminationSummary elim={(divisionsWithResults.find((d) => d.division.id === division.id) as Extract<(typeof divisionsWithResults)[number], { kind: "pools" }>).elim} />
                  ) : (
                    <p className="small muted mb-2">Pool tables below. The playoff champion appears once the playoff final is complete.</p>
                  )}
                  <div className="stack-lg">
                    {(divisionsWithResults.find((d) => d.division.id === division.id) as Extract<(typeof divisionsWithResults)[number], { kind: "pools" }>).pools.map((pool) => (
                      <div key={pool.id}>
                        <div className="eyebrow mb-1">{pool.name}</div>
                        <StandingsTable rows={pool.rows} />
                      </div>
                    ))}
                  </div>
                  {(divisionsWithResults.find((d) => d.division.id === division.id) as Extract<(typeof divisionsWithResults)[number], { kind: "pools" }>).finalStandings ? (
                    <div className="mt-3">
                      <FinalStandingsTable
                        rows={(divisionsWithResults.find((d) => d.division.id === division.id) as Extract<(typeof divisionsWithResults)[number], { kind: "pools" }>).finalStandings!}
                      />
                    </div>
                  ) : null}
                </>
              )}
            </section>
          ))}
        </div>
      )}
    </>
  );
}

function EliminationPlaceholder({ finished }: { finished: boolean }) {
  if (!finished) return null;
  return (
    <div className="alert alert-success mb-2" style={{ background: "#eef8f2", borderColor: "#cbe6d6", color: "#155c3c" }}>
      <CheckCircle2 size={17} />
      <span>Division complete. The top team below is the division winner.</span>
    </div>
  );
}

function EliminationSummary({ elim }: { elim: ReturnType<typeof computeEliminationResult> }) {
  if (!elim.champion && !elim.bronze) {
    return <p className="small muted mb-2">Champion is decided when the final is complete. Semifinal and final slots fill automatically from earlier results.</p>;
  }
  const teamLabel = (team: { name: string | null; members?: Array<{ user?: { firstName?: string | null; lastName?: string | null } | null } | null> | null } | null) => {
    if (!team) return "—";
    if (team.name) return team.name;
    return (team.members || []).map((m) => `${m?.user?.firstName || ""} ${m?.user?.lastName || ""}`.trim()).join(" / ") || "Team";
  };
  return (
    <div className="alert alert-success mb-2" style={{ background: "#eef8f2", borderColor: "#cbe6d6", color: "#155c3c", alignItems: "flex-start" }}>
      <Trophy size={18} />
      <div>
        {elim.champion ? <strong>Champion: {teamLabel(elim.champion)}</strong> : <strong>Final still to play.</strong>}
        {elim.runnerUp ? <div className="small">Runner-up: {teamLabel(elim.runnerUp)}</div> : null}
        {elim.bronze ? (
          <div style={{ marginTop: 4 }}>
            <Badge tone="outline">Bronze: {teamLabel(elim.bronze)}</Badge>
          </div>
        ) : null}
        {!elim.bronze && elim.semifinalists.length > 0 ? (
          <div className="small">Semifinalists: {elim.semifinalists.map((s) => teamLabel(s)).join(", ")}</div>
        ) : null}
      </div>
    </div>
  );
}
