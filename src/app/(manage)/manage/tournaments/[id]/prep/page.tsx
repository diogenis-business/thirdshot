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
import { loadTournamentPrep } from "@/lib/prep-data";
import {
  PREP_STEPS,
  ageIssues,
  fieldSizeRows,
  incompleteTeams,
  prepNextStep,
  prepPrevStep,
  prepStep,
  ratingIssues,
  unpaidBalances,
  type PrepStepId,
} from "@/lib/prep";

export const metadata = { title: "Prep Wizard" };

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

  const activeTeams = data.divisions.reduce((sum, d) => sum + d.teams.length, 0);
  const entries = data.divisions.reduce((sum, d) => sum + d.activeEntries, 0);
  const openField = field.filter((r) => r.status !== "ok").length;
  const atCapacity = field.filter((r) => r.status === "full").length;

  const issueCounts: Partial<Record<PrepStepId, number>> = {
    unpaid: unpaid.length,
    incomplete: incomplete.length,
    rating: rating.length,
    age: age.length,
    field: openField,
    "max-teams": atCapacity,
  };

  const railSteps: PrepRailStep[] = PREP_STEPS.map((s) => {
    const base = { id: s.id as string, number: s.number, label: s.label };
    if (s.id === active.id) return { ...base, status: "current" };
    if (s.phase !== 1) return { ...base, status: "locked" };
    const count = issueCounts[s.id] ?? 0;
    if (s.id === "welcome") return { ...base, status: "check" };
    if (s.id === "max-teams") return { ...base, status: count > 0 ? "issues" : "edit", count };
    return { ...base, status: count > 0 ? "issues" : "check", count };
  });

  const prev = prepPrevStep(active.id);
  const next = active.phase === 1 ? prepNextStep(active.id) : null;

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
    >
      {panel}
    </PrepWizard>
  );
}
