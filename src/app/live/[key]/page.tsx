import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadTournamentConsoleByTvKey } from "@/lib/match-console-data";
import { TvBoard } from "@/components/app/TvBoard";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }): Promise<Metadata> {
  const { key } = await params;
  const data = await loadTournamentConsoleByTvKey(key);
  return {
    title: data ? `${data.tournament.name} · Live courts` : "Live courts",
    robots: { index: false, follow: false },
  };
}

/** Public keyed TV display: read-only court board for one tournament. No sign-in needed. */
export default async function LiveTvPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const data = await loadTournamentConsoleByTvKey(key);
  if (!data) notFound();
  return <TvBoard data={data} now={new Date()} />;
}
