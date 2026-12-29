import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { requireLeagueManager } from "@/lib/manage";
import { duprEnabled } from "@/lib/dupr";
import { loadDuprResults } from "@/lib/dupr-server";
import { InfoNote, PageHead } from "@/components/ui";
import { LeagueTabs } from "@/components/app/ManageNav";
import { DuprResultsPanel } from "@/components/app/DuprResultsPanel";

export const metadata = { title: "DUPR results" };

export default async function LeagueDuprPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser(`/manage/leagues/${id}/dupr`);
  const league = await prisma.league.findUnique({ where: { id }, select: { clubId: true } });
  if (!league) notFound();
  await requireLeagueManager(user, league.clubId);

  return (
    <>
      <PageHead
        eyebrow="League manager · DUPR"
        title="DUPR results"
        description="Send completed matches to DUPR, retry failed sends and remove matches from DUPR."
      />
      <LeagueTabs id={id} active="dupr" />
      {duprEnabled() ? (
        <DuprResultsLoader eventId={id} overviewHref={`/manage/leagues/${id}`} />
      ) : (
        <InfoNote>
          DUPR is not turned on for this site. Ask the platform administrator to add the DUPR keys and set{" "}
          <code>DUPR_ENABLED=true</code>.
        </InfoNote>
      )}
    </>
  );
}

async function DuprResultsLoader({ eventId, overviewHref }: { eventId: string; overviewHref: string }) {
  const data = await loadDuprResults("LEAGUE", eventId);
  if (!data) notFound();
  return <DuprResultsPanel kind="LEAGUE" eventId={eventId} data={data} overviewHref={overviewHref} />;
}
