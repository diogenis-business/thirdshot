import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { requireTournamentManager } from "@/lib/manage";
import { PageHead } from "@/components/ui";
import { TimelinePanel, type PrepSimControlsData } from "@/components/app/PrepSchedulePanels";
import { fmtDate } from "@/lib/format";
import { loadPrepDaySetup } from "@/lib/prep-data";

export const metadata = { title: "Timeline · Event Planner" };

/** Full-page timeline: the same day grid as the wizard step, without the step rail. */
export default async function PrepTimelineFullPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/manage/tournaments/${id}/prep/timeline`);
  const setup = await loadPrepDaySetup(id, sp);
  if (!setup) notFound();
  const { data, day, days, courtIds, teamCounts, sim, query } = setup;
  await requireTournamentManager(user, data.tournament.clubId);

  const controls: PrepSimControlsData = {
    tournamentId: data.tournament.id,
    step: "",
    formAction: `/manage/tournaments/${data.tournament.id}/prep/timeline`,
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

  return (
    <>
      <PageHead
        eyebrow={`${data.tournament.clubName} · ${data.tournament.name}`}
        title="Timeline"
        actions={
          <Link href={`/manage/tournaments/${data.tournament.id}/prep?step=timeline&${query}`} className="btn btn-outline btn-sm">
            <ArrowLeft size={14} /> Event Planner
          </Link>
        }
      />
      <TimelinePanel controls={controls} sim={sim} day={day} fullPage />
    </>
  );
}
