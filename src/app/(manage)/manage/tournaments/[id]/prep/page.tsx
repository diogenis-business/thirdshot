import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { requireTournamentManager } from "@/lib/manage";
import { firstParam } from "@/components/ui";
import { PrepWizard, type PrepRailStep } from "@/components/app/PrepWizard";
import {
  AgePanel,
  FieldPanel,
  IncompletePanel,
  LockedPanel,
  MaxTeamsPanel,
  RatingPanel,
  UnpaidPanel,
  WelcomePanel,
} from "@/components/app/PrepPanels";
import {
  ConflictsPanel,
  SimulatorPanel,
  StartTimesPanel,
  TimelinePanel,
  type PrepSimControlsData,
} from "@/components/app/PrepSchedulePanels";
import { loadClubDayMatches, loadTournamentPrep } from "@/lib/prep-data";
import {
  PREP_STEPS,
  ageIssues,
  fieldSizeRows,
  incompleteTeams,
  prepNextStep,
  prepPrevStep,
  prepStep,
  prepStepBuilt,
  ratingIssues,
  unpaidBalances,
  type PrepStepId,
} from "@/lib/prep";
import {
  parseSimQuery,
  playerConflicts,
  prepDays,
  resolveDayStart,
  resolveDivisionStart,
  resolveMatchMinutes,
  simQueryString,
  simulatePrepDay,
  simulatedPlayerMatches,
  type PrepSimDivisionInput,
} from "@/lib/prep-sim";
import { fmtDate } from "@/lib/format";
import { rosterPlayers } from "@/lib/roster";

export const metadata = { title: "Prep Wizard" };

const SIM_STEP_IDS: PrepStepId[] = ["simulator", "timeline", "conflicts", "start-times"];

export default async function TournamentPrepPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/manage/tournaments/${id}/prep`);
  const data = await loadTournamentPrep(id);
  if (!data) notFound();
  await requireTournamentManager(user, data.tournament.clubId);

  const active = prepStep(firstParam(sp.step)) ?? PREP_STEPS[0]!;
  const unpaid = unpaidBalances(data.registrations);
  const incomplete = incompleteTeams(data.divisions);
  const rating = ratingIssues(data.divisions);
  const age = ageIssues(data.divisions, data.tournament.startDate);
  const field = fieldSizeRows(data.divisions);

  // Simulator state lives in the URL: day, ticked courts and teams per division.
  const dayStart = resolveDayStart(data.tournament.dayStart);
  const days = prepDays(data.tournament.startDate, data.tournament.endDate);
  const simQuery = parseSimQuery(sp, {
    days,
    courts: data.courts.list,
    divisions: data.divisions.map((d) => ({ id: d.id, activeTeams: d.teams.length })),
  });
  const courts = data.courts.list.filter((c) => simQuery.courtIds.includes(c.id));
  const divisionInputs: PrepSimDivisionInput[] = data.divisions.map((d) => {
    const teamCount = simQuery.teamCounts[d.id] ?? d.teams.length;
    const teams = Array.from({ length: teamCount }, (_, i) => {
      const actual = d.teams[i];
      return {
        name: actual?.name ?? `Team ${i + 1}`,
        players: actual
          ? rosterPlayers(actual.members).map((m) => ({ userId: m.player.userId, name: m.player.name }))
          : [],
      };
    });
    return {
      id: d.id,
      name: d.name,
      format: d.format,
      teamCount,
      startMinute: resolveDivisionStart(d.startTime, dayStart),
      matchMinutes: resolveMatchMinutes(d.matchMinutes, d.bestOf),
      teams,
    };
  });
  const sim = simulatePrepDay({ dayStart, courts, divisions: divisionInputs });

  // Player Conflicts looks at the simulated slots and every match on this club's calendar that day.
  const existingMatches = await loadClubDayMatches(data.tournament.clubId, simQuery.day);
  const conflicts = playerConflicts([...simulatedPlayerMatches(sim, divisionInputs), ...existingMatches]);

  const controls: PrepSimControlsData = {
    tournamentId: data.tournament.id,
    step: active.id,
    days: days.map((d) => ({ value: d, label: fmtDate(`${d}T00:00:00.000Z`, "day") })),
    day: simQuery.day,
    courts: data.courts.list,
    courtIds: simQuery.courtIds,
    teamCounts: data.divisions.map((d) => ({
      id: d.id,
      name: d.name,
      teamCount: simQuery.teamCounts[d.id] ?? d.teams.length,
      registered: d.teams.length,
      maxTeams: d.maxTeams,
    })),
  };
  const simQueryText = simQueryString(simQuery, data.divisions.map((d) => d.id));

  const activeTeams = data.divisions.reduce((sum, d) => sum + d.teams.length, 0);
  const entries = data.divisions.reduce((sum, d) => sum + d.activeEntries, 0);
  const openField = field.filter((r) => r.status !== "ok").length;
  const atCapacity = field.filter((r) => r.status === "full").length;
  // Divisions that cannot be simulated (fewer than 2 teams), plus one when no court is ticked.
  const unsimulated = sim.divisions.filter((d) => d.matches === 0).length + (sim.courts.length === 0 ? 1 : 0);

  const issueCounts: Partial<Record<PrepStepId, number>> = {
    unpaid: unpaid.length,
    incomplete: incomplete.length,
    rating: rating.length,
    age: age.length,
    field: openField,
    simulator: unsimulated,
    timeline: unsimulated,
    conflicts: conflicts.length,
    "start-times": unsimulated,
    "max-teams": atCapacity,
  };

  const railSteps: PrepRailStep[] = PREP_STEPS.map((s) => {
    const base = { id: s.id as string, number: s.number, label: s.label };
    if (s.id === active.id) return { ...base, status: "current" };
    if (!prepStepBuilt(s)) return { ...base, status: "locked" };
    const count = issueCounts[s.id] ?? 0;
    if (s.id === "welcome") return { ...base, status: "check" };
    if (s.id === "max-teams") return { ...base, status: count > 0 ? "issues" : "edit", count };
    return { ...base, status: count > 0 ? "issues" : "check", count };
  });

  const prev = prepPrevStep(active.id);
  const next = prepStepBuilt(active) ? prepNextStep(active.id) : null;

  let panel: ReactNode;
  switch (active.id) {
    case "unpaid":
      panel = <UnpaidPanel tournamentId={data.tournament.id} rows={unpaid} />;
      break;
    case "incomplete":
      panel = <IncompletePanel tournamentId={data.tournament.id} rows={incomplete} />;
      break;
    case "rating":
      panel = (
        <RatingPanel
          tournamentId={data.tournament.id}
          rows={rating}
          hasRanges={data.divisions.some((d) => d.skillMin != null || d.skillMax != null)}
        />
      );
      break;
    case "age":
      panel = (
        <AgePanel
          tournamentId={data.tournament.id}
          rows={age}
          on={data.tournament.startDate}
          hasLimits={data.divisions.some((d) => d.ageMin != null || d.ageMax != null)}
        />
      );
      break;
    case "field":
      panel = <FieldPanel tournamentId={data.tournament.id} rows={field} />;
      break;
    case "simulator":
      panel = (
        <SimulatorPanel
          controls={controls}
          sim={sim}
          settings={{
            dayStart: data.tournament.dayStart,
            divisions: data.divisions.map((d) => ({
              id: d.id,
              name: d.name,
              bestOf: d.bestOf,
              startTime: d.startTime,
              matchMinutes: d.matchMinutes,
            })),
          }}
        />
      );
      break;
    case "timeline":
      panel = <TimelinePanel controls={controls} sim={sim} day={simQuery.day} />;
      break;
    case "conflicts":
      panel = (
        <ConflictsPanel controls={controls} sim={sim} conflicts={conflicts} existingCount={existingMatches.length} />
      );
      break;
    case "start-times":
      panel = <StartTimesPanel controls={controls} sim={sim} />;
      break;
    case "max-teams":
      panel = <MaxTeamsPanel tournamentId={data.tournament.id} divisions={data.divisions} />;
      break;
    case "welcome":
      panel = (
        <WelcomePanel
          tournamentId={data.tournament.id}
          startDate={data.tournament.startDate}
          divisions={data.divisions.length}
          activeTeams={activeTeams}
          entries={entries}
          courts={data.courts}
          checks={[
            { stepId: "unpaid", label: "Unpaid Balances", count: unpaid.length, detail: "Entries waiting for payment." },
            { stepId: "incomplete", label: "Incomplete Teams", count: incomplete.length, detail: "Active teams missing players." },
            {
              stepId: "rating",
              label: "Rating Check",
              count: rating.length,
              detail: "Teams outside the range or missing a rating.",
            },
            {
              stepId: "age",
              label: "Age Check",
              count: age.length,
              detail: "Players outside the age limits or missing a birth date.",
            },
            { stepId: "field", label: "Field Size", count: openField, detail: "Divisions that are full or short of teams." },
          ]}
        />
      );
      break;
    default:
      panel = <LockedPanel step={active} />;
      break;
  }

  return (
    <PrepWizard
      tournamentId={data.tournament.id}
      eyebrow={`${data.tournament.clubName} · ${data.tournament.name}`}
      steps={railSteps}
      activeStepId={active.id}
      prevStepId={prev}
      nextStepId={next}
      navQuery={SIM_STEP_IDS.includes(active.id) ? simQueryText : undefined}
    >
      {panel}
    </PrepWizard>
  );
}
