import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarClock, GitBranch, Play, Plus } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { money } from "@/lib/format";
import { requireTournamentManager } from "@/lib/manage";
import { EmptyState, Flash, PageHead, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import DateField from "@/components/client/DateField";
import { TournamentTabs } from "@/components/app/ManageNav";
import { ScheduleMatchRow } from "@/components/app/ScheduleMatchRow";
import { createTournamentMatchAction } from "@/app/actions/manage-matches";

export const metadata = { title: "Tournament schedule" };

const matchInclude = {
  teamA: { include: { members: { include: { user: { select: { firstName: true, lastName: true } } } } } },
  teamB: { include: { members: { include: { user: { select: { firstName: true, lastName: true } } } } } },
  games: { orderBy: { gameNumber: "asc" as const } },
  court: { select: { name: true } },
  division: { select: { name: true } },
} as const;

export default async function TournamentSchedulePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/manage/tournaments/${id}/schedule`);
  const tournament = await prisma.tournament.findUnique({
    where: { id },
    include: {
      divisions: {
        orderBy: { sortOrder: "asc" },
        include: {
          teams: {
            where: { status: "ACTIVE" },
            orderBy: [{ seed: "asc" }, { name: "asc" }],
            include: { members: { include: { user: { select: { firstName: true, lastName: true } } } } },
          },
        },
      },
    },
  });
  if (!tournament) notFound();
  await requireTournamentManager(user, tournament.clubId);

  const [courts, matches] = await Promise.all([
    prisma.court.findMany({ where: { clubId: tournament.clubId }, orderBy: { name: "asc" }, select: { id: true, name: true, status: true } }),
    prisma.match.findMany({
      where: { tournamentId: id },
      orderBy: [{ round: "asc" }, { matchNumber: "asc" }],
      include: matchInclude,
    }),
  ]);
  const divisionFilter = firstParam(sp.division) || "";
  const grouped = tournament.divisions
    .filter((d) => !divisionFilter || d.id === divisionFilter)
    .map((d) => ({ division: d, matches: matches.filter((m) => m.divisionId === d.id) }));
  const activeCourts = courts.filter((c) => c.status === "ACTIVE");

  return (
    <>
      <PageHead
        eyebrow={`${tournament.name} · Schedule`}
        title="Schedule & court assignments"
        description="Set courts and start times for every match, add extra manual matches, and open any match to enter scores."
        actions={
          <>
            <Link href={`/manage/tournaments/${tournament.id}`} className="btn btn-outline btn-sm">
              <ArrowLeft size={14} /> Overview
            </Link>
            <Link href={`/manage/tournaments/${tournament.id}/prep`} className="btn btn-outline btn-sm">
              Event Planner
            </Link>
            <Link href={`/manage/tournaments/${tournament.id}/console`} className="btn btn-outline btn-sm">
              <Play size={14} /> Match day console
            </Link>
            <Link href={`/manage/tournaments/${tournament.id}/brackets`} className="btn btn-primary btn-sm">
              <GitBranch size={14} /> Draws &amp; brackets
            </Link>
          </>
        }
      />
      <TournamentTabs id={tournament.id} active="schedule" />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      {courts.length === 0 ? (
        <div className="alert alert-warning mb-3">
          <CalendarClock size={17} />
          <span>
            This club has no courts yet. You can still schedule times without a court, or{" "}
            <Link href="/manage/club/courts" className="link">add courts in the club workspace</Link>.
          </span>
        </div>
      ) : null}

      {divisionFilter ? (
        <p className="small muted mb-2">
          Showing one division. <Link href={`/manage/tournaments/${tournament.id}/schedule`} className="link">Show all divisions</Link>
        </p>
      ) : null}

      {grouped.length === 0 ? (
        <div className="card card-pad-lg">
          <EmptyState icon={<CalendarClock />} title="No divisions yet" action={<Link href={`/manage/tournaments/${tournament.id}/divisions`} className="btn btn-primary btn-sm">Add a division</Link>}>
            Add divisions and publish the tournament, then generate draws to create scheduled matches.
          </EmptyState>
        </div>
      ) : (
        <div className="stack-lg">
          {grouped.map(({ division, matches: divisionMatches }) => {
            const hasBracket = divisionMatches.some((m) => m.bracketId);
            const eligibleTeams = division.teams.filter((t) => t.members.length >= division.teamSize);
            return (
              <section key={division.id}>
                <div className="row-between mb-2" style={{ alignItems: "flex-end", flexWrap: "wrap", gap: 10 }}>
                  <div>
                    <span className="eyebrow">Division schedule</span>
                    <h2 style={{ fontSize: 24, marginTop: 3 }}>{division.name}</h2>
                    <p className="small muted mt-1">
                      {divisionMatches.length} match{divisionMatches.length === 1 ? "" : "es"} · {divisionMatches.filter((m) => m.status === "COMPLETED").length} completed · {divisionMatches.filter((m) => ["SCHEDULED", "IN_PROGRESS"].includes(m.status) && m.teamAId && m.teamBId).length} ready to play · entry {money(tournament.registrationFeeCents + division.entryFeeCents)}
                    </p>
                  </div>
                  <Link href={`/manage/tournaments/${tournament.id}/brackets?division=${division.id}`} className="btn btn-outline btn-sm">
                    <GitBranch size={14} /> {hasBracket ? "View bracket" : "Generate draw"}
                  </Link>
                </div>

                {divisionMatches.length === 0 ? (
                  <div className="card card-pad">
                    <div className="empty" style={{ padding: "18px 10px" }}>
                      <h3 style={{ fontSize: 17 }}>No matches scheduled yet</h3>
                      <p style={{ marginBottom: 12 }}>
                        Generate the {division.format === "POOL_PLAY" ? "pool draw" : `${division.format.replaceAll("_", " ").toLowerCase()} draw`} on the Brackets tab, or add a manual match below.
                      </p>
                      <Link href={`/manage/tournaments/${tournament.id}/brackets?division=${division.id}`} className="btn btn-primary btn-sm">
                        Generate draw
                      </Link>
                    </div>
                  </div>
                ) : (
                  <div className="stack-sm">
                    {divisionMatches.map((m) => (
                      <ScheduleMatchRow key={m.id} match={m} courts={courts} nextHref={`/manage/tournaments/${tournament.id}/schedule`} />
                    ))}
                  </div>
                )}

                <details className="faq-item mt-3" style={{ background: "var(--surface-2)" }}>
                  <summary style={{ fontSize: 14 }}>
                    <span className="row" style={{ gap: 6 }}><Plus size={15} /> Add a manual match in {division.name}</span>
                  </summary>
                  <div style={{ marginTop: 14 }}>
                    {eligibleTeams.length < 2 ? (
                      <p className="small muted">
                        At least two complete teams are needed. Currently {eligibleTeams.length} complete team{eligibleTeams.length === 1 ? " is" : "s are"} ready —{" "}
                        <Link href={`/manage/tournaments/${tournament.id}/teams?division=${division.id}`} className="link">finish rosters on the Teams tab</Link>.
                      </p>
                    ) : (
                      <ActionForm action={createTournamentMatchAction} submitLabel="Create manual match" pendingText="Creating…" submitClassName="btn btn-primary btn-sm">
                        <input type="hidden" name="tournamentId" value={tournament.id} />
                        <input type="hidden" name="divisionId" value={division.id} />
                        <div className="form-grid-3">
                          <div className="field">
                            <label className="label" htmlFor={`ta-${division.id}`}>Team A</label>
                            <select className="select" id={`ta-${division.id}`} name="teamAId" required defaultValue="">
                              <option value="" disabled>Choose team…</option>
                              {eligibleTeams.map((t) => (
                                <option key={t.id} value={t.id}>{t.name || t.members.map((m) => m.user.lastName).join(" / ") || "Team"}</option>
                              ))}
                            </select>
                          </div>
                          <div className="field">
                            <label className="label" htmlFor={`tb-${division.id}`}>Team B</label>
                            <select className="select" id={`tb-${division.id}`} name="teamBId" required defaultValue="">
                              <option value="" disabled>Choose team…</option>
                              {eligibleTeams.map((t) => (
                                <option key={t.id} value={t.id}>{t.name || t.members.map((m) => m.user.lastName).join(" / ") || "Team"}</option>
                              ))}
                            </select>
                          </div>
                          <div className="field">
                            <label className="label" htmlFor={`rn-${division.id}`}>Round label</label>
                            <input className="input" id={`rn-${division.id}`} name="roundName" maxLength={60} defaultValue="Manual match" />
                          </div>
                          <div className="field">
                            <label className="label" htmlFor={`rd-${division.id}`}>Round number</label>
                            <input className="input" id={`rd-${division.id}`} name="round" type="number" min={1} max={99} step={1} defaultValue={1} />
                          </div>
                          <div className="field">
                            <label className="label" htmlFor={`mt-${division.id}`}>Date &amp; time</label>
                            <DateField id={`mt-${division.id}`} name="scheduledAt" variant="input" withTime />
                          </div>
                          <div className="field">
                            <label className="label" htmlFor={`mc-${division.id}`}>Court</label>
                            <select className="select" id={`mc-${division.id}`} name="courtId" defaultValue="">
                              <option value="">No court yet</option>
                              {activeCourts.map((c) => (
                                <option key={c.id} value={c.id}>{c.name}</option>
                              ))}
                            </select>
                          </div>
                          <div className="field">
                            <label className="label" htmlFor={`mb-${division.id}`}>Match length</label>
                            <select className="select" id={`mb-${division.id}`} name="bestOf" defaultValue={String(division.bestOf)}>
                              <option value="1">Single game</option>
                              <option value="3">Best of 3</option>
                              <option value="5">Best of 5</option>
                            </select>
                          </div>
                        </div>
                      </ActionForm>
                    )}
                  </div>
                </details>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
