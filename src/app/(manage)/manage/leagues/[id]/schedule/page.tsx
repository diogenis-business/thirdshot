import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarClock, ListChecks, Plus, RotateCcw, ShieldAlert } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { leagueFormatLabel } from "@/lib/format";
import { requireLeagueManager } from "@/lib/manage";
import { EmptyState, Flash, InfoNote, PageHead, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import DateField from "@/components/client/DateField";
import { ConfirmSubmit } from "@/components/client/ConfirmSubmit";
import { LeagueTabs } from "@/components/app/ManageNav";
import { ScheduleMatchRow } from "@/components/app/ScheduleMatchRow";
import { createLeagueMatchAction } from "@/app/actions/manage-matches";
import { generateLeaguePlayoffsAction, generateLeagueScheduleAction, resetLeaguePlayoffsAction, resetLeagueScheduleAction } from "@/app/actions/manage-draws";
import { finalsSettingLabel, isPlayoffMatch } from "@/lib/league-finals";
import { tieFormatLabel } from "@/lib/team-ties";
import { rosterPlayers } from "@/lib/roster";

export const metadata = { title: "League schedule" };

const matchInclude = {
  teamA: { include: { members: { include: { user: { select: { firstName: true, lastName: true } } } } } },
  teamB: { include: { members: { include: { user: { select: { firstName: true, lastName: true } } } } } },
  games: { orderBy: { gameNumber: "asc" as const } },
  court: { select: { name: true } },
  session: { select: { name: true, date: true, sessionNumber: true } },
} as const;

export default async function LeagueSchedulePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/manage/leagues/${id}/schedule`);
  const league = await prisma.league.findUnique({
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
  if (!league) notFound();
  await requireLeagueManager(user, league.clubId);

  const [courts, sessions, matches] = await Promise.all([
    prisma.court.findMany({ where: { clubId: league.clubId }, orderBy: { name: "asc" }, select: { id: true, name: true, status: true } }),
    prisma.leagueSession.findMany({ where: { leagueId: id }, orderBy: { sessionNumber: "asc" }, select: { id: true, name: true, date: true, sessionNumber: true } }),
    prisma.match.findMany({
      where: { leagueId: id },
      orderBy: [{ round: "asc" }, { matchNumber: "asc" }],
      include: matchInclude,
    }),
  ]);

  const divisionFilter = firstParam(sp.division) || "";
  const grouped = league.divisions
    .filter((d) => !divisionFilter || d.id === divisionFilter)
    .map((d) => ({ division: d, matches: matches.filter((m) => m.leagueDivisionId === d.id) }));
  const activeCourts = courts.filter((c) => c.status === "ACTIVE");
  const draft = ["DRAFT", "CANCELLED"].includes(league.status);

  return (
    <>
      <PageHead
        eyebrow={`${league.name} · Schedule`}
        title="Schedule & court assignments"
        description="Generate the round-robin schedule per division, assign courts and sessions, add manual matches and open any match to enter scores."
        actions={
          <>
            <Link href={`/manage/leagues/${league.id}`} className="btn btn-outline btn-sm">
              <ArrowLeft size={14} /> Overview
            </Link>
            <Link href={`/manage/leagues/${league.id}/standings`} className="btn btn-primary btn-sm">
              <ListChecks size={14} /> Standings
            </Link>
          </>
        }
      />
      <LeagueTabs id={league.id} active="schedule" />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      {draft ? (
        <div className="alert alert-warning mb-3">
          <ShieldAlert size={17} />
          <span>
            {league.name} is {league.status.toLowerCase()}. Publish it from the{" "}
            <Link href={`/manage/leagues/${league.id}`} className="link">Overview tab</Link> before generating the schedule.
          </span>
        </div>
      ) : null}

      {courts.length === 0 ? (
        <div className="alert mb-3" style={{ background: "var(--surface-2)", borderColor: "var(--line)", color: "var(--ink-2)", fontSize: 12.5 }}>
          <CalendarClock size={16} />
          <span>
            This club has no courts yet. You can still assign sessions and times, or{" "}
            <Link href="/manage/club/courts" className="link">add courts in the club workspace</Link>.
          </span>
        </div>
      ) : null}

      {divisionFilter ? (
        <p className="small muted mb-2">
          Showing one division. <Link href={`/manage/leagues/${league.id}/schedule`} className="link">Show all divisions</Link>
        </p>
      ) : null}

      {grouped.length === 0 ? (
        <div className="card card-pad-lg">
          <EmptyState icon={<CalendarClock />} title="No divisions yet" action={<Link href={`/manage/leagues/${league.id}/divisions`} className="btn btn-primary btn-sm">Add a division</Link>}>
            Add a division and let teams register or add manual teams, then generate the round-robin schedule.
          </EmptyState>
        </div>
      ) : (
        <div className="stack-lg">
          {grouped.map(({ division, matches: divisionMatches }) => {
            const eligibleTeams = division.teams.filter((t) => rosterPlayers(t.members).length >= division.teamSize);
            const playoffMatches = divisionMatches
              .filter(isPlayoffMatch)
              .sort((a, b) => a.round - b.round || a.matchNumber - b.matchNumber);
            const regularMatches = divisionMatches.filter((m) => !isPlayoffMatch(m));
            const playedCount = regularMatches.filter((m) => ["IN_PROGRESS", "COMPLETED"].includes(m.status)).length;
            const doneCount = regularMatches.filter((m) => m.status === "COMPLETED").length;
            const unfinishedRegular = regularMatches.filter((m) => ["SCHEDULED", "IN_PROGRESS"].includes(m.status)).length;
            const playoffStarted = playoffMatches.some((m) => ["IN_PROGRESS", "COMPLETED"].includes(m.status));
            const incompleteCount = division.teams.length - eligibleTeams.length;
            return (
              <section key={division.id}>
                <div className="row-between mb-2" style={{ alignItems: "flex-end", flexWrap: "wrap", gap: 10 }}>
                  <div>
                    <span className="eyebrow">Division schedule</span>
                    <h2 style={{ fontSize: 24, marginTop: 3 }}>{division.name}</h2>
                    <p className="small muted mt-1">
                      {eligibleTeams.length} complete team{eligibleTeams.length === 1 ? "" : "s"} · {regularMatches.length} match{regularMatches.length === 1 ? "" : "es"} · {doneCount} completed{playoffMatches.length > 0 ? ` · ${playoffMatches.length} finals match${playoffMatches.length === 1 ? "" : "es"}` : ""} · {leagueFormatLabel(league.format, division.teamSize)}{division.tieFormat !== "STANDARD" ? ` · ${tieFormatLabel(division)}` : ""} · {sessions.length} session{sessions.length === 1 ? "" : "s"}
                      {incompleteCount > 0 ? ` · ${incompleteCount} incomplete team${incompleteCount === 1 ? "" : "s"} will be left out` : ""}
                    </p>
                  </div>
                  <Link href={`/manage/leagues/${league.id}/teams?division=${division.id}`} className="btn btn-outline btn-sm">
                    Teams &amp; rosters
                  </Link>
                </div>

                {regularMatches.length === 0 ? (
                  <div className="card card-pad">
                    {eligibleTeams.length < 2 ? (
                      <InfoNote tone="warning">
                        At least two complete teams are required to generate the schedule. Currently {eligibleTeams.length} complete team{eligibleTeams.length === 1 ? " is" : "s are"} ready —{" "}
                        <Link href={`/manage/leagues/${league.id}/teams?division=${division.id}`} className="link">finish rosters on the Teams tab</Link>.
                      </InfoNote>
                    ) : (
                      <ActionForm
                        action={generateLeagueScheduleAction}
                        submitLabel="Generate round-robin schedule"
                        pendingText="Building the schedule…"
                        submitClassName="btn btn-primary"
                        confirmTitle={`Generate the schedule for ${division.name}?`}
                        confirmMessage={`${eligibleTeams.length} complete teams will each play every other team once (${(eligibleTeams.length * (eligibleTeams.length - 1)) / 2} matches). Rounds are spread across your sessions; weekly sessions are created automatically if none exist yet.`}
                        confirmLabel="Generate schedule"
                      >
                        <input type="hidden" name="leagueId" value={league.id} />
                        <input type="hidden" name="divisionId" value={division.id} />
                        <p className="small muted" style={{ lineHeight: 1.5 }}>
                          {eligibleTeams.length} complete teams will produce {(eligibleTeams.length * (eligibleTeams.length - 1)) / 2} matches. {eligibleTeams.length % 2 === 1 ? "One team sits out each round because the team count is odd. " : ""}
                          Existing sessions are used in number order; if you have fewer sessions than rounds, sessions repeat. If you have none, weekly sessions are created automatically.
                        </p>
                      </ActionForm>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="row-wrap mb-2" style={{ justifyContent: "space-between", alignItems: "center" }}>
                      <span className="small muted">
                        {regularMatches.length} match{regularMatches.length === 1 ? "" : "es"} · {playedCount} played or live
                      </span>
                      {playedCount === 0 && playoffMatches.length === 0 ? (
                        <form action={resetLeagueScheduleAction}>
                          <input type="hidden" name="leagueId" value={league.id} />
                          <input type="hidden" name="divisionId" value={division.id} />
                          <ConfirmSubmit
                            confirmTitle={`Reset the schedule for ${division.name}?`}
                            confirmMessage="All matches currently scheduled for this division will be deleted and rebuilt from the active complete teams. No match has started yet. Sessions are kept."
                            confirmLabel="Reset & regenerate schedule"
                            className="btn btn-ghost btn-sm"
                          >
                            <RotateCcw size={14} /> Reset schedule
                          </ConfirmSubmit>
                        </form>
                      ) : (
                        <span className="tiny muted">{playoffMatches.length > 0 ? "Reset the playoffs before resetting the round-robin schedule." : "Reset is locked because at least one match has started or finished."}</span>
                      )}
                    </div>
                    <div className="stack-sm">
                      {regularMatches.map((m) => (
                        <ScheduleMatchRow key={m.id} match={m} courts={courts} sessions={sessions} showSession nextHref={`/manage/leagues/${league.id}/schedule`} />
                      ))}
                    </div>
                  </>
                )}

                {division.finalsTeams > 0 || playoffMatches.length > 0 ? (
                  <div className="card card-pad mt-3">
                    <div className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 10 }}>
                      <div>
                        <span className="eyebrow">Finals</span>
                        <h3 style={{ marginTop: 3 }}>{finalsSettingLabel(division.finalsTeams, division.bronzeMatch)}</h3>
                        <p className="small muted mt-1">
                          {division.finalsTeams === 4
                            ? "1st plays 4th and 2nd plays 3rd in the semifinals. Winners meet in the final."
                            : "1st plays 2nd in one final."}{" "}
                          Seeds come from the final round-robin table.
                        </p>
                      </div>
                      {playoffMatches.length > 0 ? (
                        !playoffStarted ? (
                          <form action={resetLeaguePlayoffsAction}>
                            <input type="hidden" name="leagueId" value={league.id} />
                            <input type="hidden" name="divisionId" value={division.id} />
                            <ConfirmSubmit
                              confirmTitle={`Reset the playoffs for ${division.name}?`}
                              confirmMessage="The playoff bracket and its matches will be deleted. The round-robin schedule and results stay."
                              confirmLabel="Reset playoffs"
                              className="btn btn-ghost btn-sm"
                            >
                              <RotateCcw size={14} /> Reset playoffs
                            </ConfirmSubmit>
                          </form>
                        ) : (
                          <span className="tiny muted">Reset is locked because a playoff match has started or finished.</span>
                        )
                      ) : null}
                    </div>
                    {playoffMatches.length === 0 ? (
                      regularMatches.length === 0 ? (
                        <div className="mt-3">
                          <InfoNote>Generate the round-robin schedule first. The finals unlock when every round-robin match has a final score.</InfoNote>
                        </div>
                      ) : unfinishedRegular > 0 ? (
                        <div className="mt-3">
                          <InfoNote tone="warning">
                            The finals unlock when every round-robin match has a final score. {unfinishedRegular} match{unfinishedRegular === 1 ? " is" : "es are"} still open.
                          </InfoNote>
                        </div>
                      ) : (
                        <div className="mt-3">
                          <ActionForm
                            action={generateLeaguePlayoffsAction}
                            submitLabel={division.finalsTeams === 4 ? "Generate semifinals & final" : "Generate the final"}
                            pendingText="Seeding the finals…"
                            submitClassName="btn btn-primary"
                            confirmTitle={`Generate the finals for ${division.name}?`}
                            confirmMessage={`The top ${division.finalsTeams} teams in the final table qualify. ${division.finalsTeams === 4 ? `1st plays 4th and 2nd plays 3rd. Winners meet in the final${division.bronzeMatch ? "; semifinal losers meet in the bronze match" : ""}.` : "1st plays 2nd in one final."} Seeds are locked once generated.`}
                            confirmLabel="Generate finals"
                          >
                            <input type="hidden" name="leagueId" value={league.id} />
                            <input type="hidden" name="divisionId" value={division.id} />
                            <p className="small muted" style={{ lineHeight: 1.5 }}>
                              The top {division.finalsTeams} teams in the table qualify:{" "}
                              {division.finalsTeams === 4
                                ? `1st plays 4th and 2nd plays 3rd in the semifinals. Winners meet in the final${division.bronzeMatch ? "; the semifinal losers meet in the bronze match" : ""}.`
                                : "1st plays 2nd in one final."}{" "}
                              Set times and courts after the bracket is made, then enter scores.
                            </p>
                          </ActionForm>
                        </div>
                      )
                    ) : (
                      <div className="stack-sm mt-3">
                        {playoffMatches.map((m) => (
                          <ScheduleMatchRow key={m.id} match={m} courts={courts} showSession={false} nextHref={`/manage/leagues/${league.id}/schedule`} />
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}

                <details className="faq-item mt-3" style={{ background: "var(--surface-2)" }}>
                  <summary style={{ fontSize: 14 }}>
                    <span className="row" style={{ gap: 6 }}><Plus size={15} /> Add a manual match in {division.name}</span>
                  </summary>
                  <div style={{ marginTop: 14 }}>
                    {eligibleTeams.length < 2 ? (
                      <p className="small muted">At least two complete teams are needed before adding a match.</p>
                    ) : (
                      <ActionForm action={createLeagueMatchAction} submitLabel="Create manual match" pendingText="Creating…" submitClassName="btn btn-primary btn-sm">
                        <input type="hidden" name="leagueId" value={league.id} />
                        <input type="hidden" name="divisionId" value={division.id} />
                        <div className="form-grid-3">
                          <div className="field">
                            <label className="label" htmlFor={`lta-${division.id}`}>Team A</label>
                            <select className="select" id={`lta-${division.id}`} name="teamAId" required defaultValue="">
                              <option value="" disabled>Choose team…</option>
                              {eligibleTeams.map((t) => (
                                <option key={t.id} value={t.id}>{t.name || t.members.map((m) => m.user.lastName).join(" / ") || "Team"}</option>
                              ))}
                            </select>
                          </div>
                          <div className="field">
                            <label className="label" htmlFor={`ltb-${division.id}`}>Team B</label>
                            <select className="select" id={`ltb-${division.id}`} name="teamBId" required defaultValue="">
                              <option value="" disabled>Choose team…</option>
                              {eligibleTeams.map((t) => (
                                <option key={t.id} value={t.id}>{t.name || t.members.map((m) => m.user.lastName).join(" / ") || "Team"}</option>
                              ))}
                            </select>
                          </div>
                          <div className="field">
                            <label className="label" htmlFor={`ls-${division.id}`}>Session</label>
                            <select className="select" id={`ls-${division.id}`} name="sessionId" defaultValue="">
                              <option value="">New round (no session)</option>
                              {sessions.map((s) => (
                                <option key={s.id} value={s.id}>{s.name}</option>
                              ))}
                            </select>
                            <span className="hint">Choosing a session sets the round and default date.</span>
                          </div>
                          <div className="field">
                            <label className="label" htmlFor={`lmt-${division.id}`}>Date &amp; time</label>
                            <DateField id={`lmt-${division.id}`} name="scheduledAt" variant="input" withTime />
                          </div>
                          <div className="field">
                            <label className="label" htmlFor={`lmc-${division.id}`}>Court</label>
                            <select className="select" id={`lmc-${division.id}`} name="courtId" defaultValue="">
                              <option value="">No court yet</option>
                              {activeCourts.map((c) => (
                                <option key={c.id} value={c.id}>{c.name}</option>
                              ))}
                            </select>
                          </div>
                          <div className="field">
                            <label className="label" htmlFor={`lmb-${division.id}`}>Match length</label>
                            <select className="select" id={`lmb-${division.id}`} name="bestOf" defaultValue={String(league.bestOf)}>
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
