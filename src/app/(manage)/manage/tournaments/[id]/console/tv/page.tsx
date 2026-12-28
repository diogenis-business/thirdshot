import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { requireTournamentManager } from "@/lib/manage";
import { loadTournamentConsole } from "@/lib/match-console-data";
import { TvBoard } from "@/components/app/TvBoard";

export const metadata = { title: "TV mode" };

/** Console TV mode: the same read-only board in full screen. Needs sign-in, no TV key. */
export default async function TournamentConsoleTvPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser(`/manage/tournaments/${id}/console/tv`);
  const data = await loadTournamentConsole(id);
  if (!data) notFound();
  await requireTournamentManager(user, data.tournament.clubId);
  return <TvBoard data={data} now={new Date()} exitHref={`/manage/tournaments/${id}/console`} />;
}
