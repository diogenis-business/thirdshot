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
  NotifyPanel,
  SimulatorPanel,
  StartTimesPanel,
  TimelinePanel,
  type PrepNotifyRow,
  type PrepSimControlsData,
} from "@/components/app/PrepSchedulePanels";
import { loadClubDayMatches, loadPrepDaySetup, notifyDivisions } from "@/lib/prep-data";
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
import { playerConflicts, simulatedPlayerMatches } from "@/lib/prep-sim";
import { fmtDate } from "@/lib/format";

export const metadata = { title: "Event Planner" };

// Steps that read the simulator choices (day, courts, teams per division) from the link.
const SIM_STEP_IDS: PrepStepId[] = ["simulator", "timeline", "conflicts", "start-times", "notify"];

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
  const setup = await loadPrepDaySetup(id, sp);
  if (!setup) notFound();
  const { data, day, days, courtIds, teamCounts, inputs: divisionInputs, sim, query: simQueryText } = setup;
  await requireTournamentManager(user, data.tournament.clubId);

  const active = prepStep(firstParam(sp.step)) ?? PREP_STEPS[0]!;
  const unpaid = unpaidBalances(data.registrations);
  const incomplete = incompleteTeams(data.divisions);
  const rating = ratingIssues(data.divisions);
  const age = ageIssues(data.divisions, data.tournament.startDate);
  const field = fieldSizeRows(data.divisions);

  // Player Conflicts looks at the simulated slots and every match on this club's calendar that day.
  const existingMatches = await loadClubDayMatches(data.tournament.clubId, day);
  const conflicts = playerConflicts([...simulatedPlayerMatches(sim, divisionInputs), ...existingMatches]);
  const notifyRows: PrepNotifyRow[] = notifyDivisions(data, sim).map((d) => {
    const result = sim.divisions.find((x) => x.divisionId === d.id);
    return {
      divisionId: d.id,
      divisionName: d.name,
      startMinute: d.startMinute,
      endMinute: result?.endMinute ?? null,
      matches: d.matches,
      players: d.playerIds.length,
    };
  });

  const controls: PrepSimControlsData = {
    tournamentId: data.tournament.id,
    step: active.id,
    days: days.map((d) => ({ value: d, label: fmtDate(`${d}T00:00:00.000Z`, "day") })),
    day,
    courts: data.courts.list,
    courtIds,
    teamCounts: data.divisions.map((d) => ({
      id: d.id,
      name: d.name,
      teamCount: teamCounts[d.id] ?? d.teams.length,
      registered: d.teams.length,
      maxTeams: d.maxTeams,
    })),
  };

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
    notify: unsimulated,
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
      panel = <TimelinePanel controls={controls} sim={sim} day={day} />;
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
    case "notify":
      panel = <NotifyPanel controls={controls} sim={sim} rows={notifyRows} />;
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
