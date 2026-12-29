import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { requireTournamentManager } from "@/lib/manage";
import { duprEnabled } from "@/lib/dupr";
import { loadDuprResults } from "@/lib/dupr-server";
import { InfoNote, PageHead } from "@/components/ui";
import { TournamentTabs } from "@/components/app/ManageNav";
import { DuprResultsPanel } from "@/components/app/DuprResultsPanel";

export const metadata = { title: "DUPR results" };

export default async function TournamentDuprPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser(`/manage/tournaments/${id}/dupr`);
  const tournament = await prisma.tournament.findUnique({ where: { id }, select: { clubId: true } });
  if (!tournament) notFound();
  await requireTournamentManager(user, tournament.clubId);

  return (
    <>
      <PageHead
        eyebrow="Tournament manager · DUPR"
        title="DUPR results"
        description="Send completed matches to DUPR, retry failed sends and remove matches from DUPR."
      />
      <TournamentTabs id={id} active="dupr" />
      {duprEnabled() ? (
        <DuprResultsLoader kind="TOURNAMENT" eventId={id} overviewHref={`/manage/tournaments/${id}`} />
      ) : (
        <InfoNote>
          DUPR is not turned on for this site. Ask the platform administrator to add the DUPR keys and set{" "}
          <code>DUPR_ENABLED=true</code>.
        </InfoNote>
      )}
    </>
  );
}

async function DuprResultsLoader({
  kind,
  eventId,
  overviewHref,
}: {
  kind: "TOURNAMENT" | "LEAGUE";
  eventId: string;
  overviewHref: string;
}) {
  const data = await loadDuprResults(kind, eventId);
  if (!data) notFound();
  return <DuprResultsPanel kind={kind} eventId={eventId} data={data} overviewHref={overviewHref} />;
}
