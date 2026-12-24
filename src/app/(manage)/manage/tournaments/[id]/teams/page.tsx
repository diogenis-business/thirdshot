import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Users } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fullName } from "@/lib/format";
import { requireTournamentManager } from "@/lib/manage";
import { Flash, PageHead, firstParam } from "@/components/ui";
import { TournamentTabs } from "@/components/app/ManageNav";
import { TeamsManager, type ManagedDivision } from "@/components/app/TeamsManager";
import { refundRuleAt } from "@/lib/pricing";

export const metadata = { title: "Tournament teams" };

export default async function TournamentTeamsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/manage/tournaments/${id}/teams`);
  const tournament = await prisma.tournament.findUnique({
    where: { id },
    include: {
      priceTiers: { orderBy: { endsAt: "asc" } },
      divisions: {
        orderBy: { sortOrder: "asc" },
        include: {
          teams: {
            orderBy: [{ seed: "asc" }, { createdAt: "asc" }],
            include: {
              members: { include: { user: { select: { firstName: true, lastName: true, username: true } } } },
              tournamentReg: { select: { status: true, notes: true, payment: { select: { status: true, amountCents: true } } } },
            },
          },
        },
      },
    },
  });
  if (!tournament) notFound();
  await requireTournamentManager(user, tournament.clubId);
  const refundRate = refundRuleAt(tournament.priceTiers, new Date());

  const divisionFilter = firstParam(sp.division) || "";
  const divisions: ManagedDivision[] = tournament.divisions
    .filter((d) => !divisionFilter || d.id === divisionFilter)
    .map((d) => ({
      id: d.id,
      name: d.name,
      teamSize: d.teamSize,
      maxTeams: d.maxTeams,
      teams: d.teams.map((t) => ({
        id: t.id,
        name: t.name,
        seed: t.seed,
        status: t.status,
        captainId: t.captainId,
        registration: t.tournamentReg,
        payment: t.tournamentReg?.payment ?? null,
        players: t.members.map((m) => ({
          memberId: m.id,
          userId: m.userId,
          name: fullName(m.user),
          username: m.user.username,
          role: m.role,
        })),
      })),
    }));

  return (
    <>
      <PageHead
        eyebrow={`${tournament.name} · Teams`}
        title="Teams, seeds & partners"
        description="Complete every roster, set seeds for the draw, and assign or replace partners. Only complete active teams are drawn."
        actions={
          <>
            <Link href={`/manage/tournaments/${tournament.id}`} className="btn btn-outline btn-sm">
              <ArrowLeft size={14} /> Overview
            </Link>
            <Link href={`/manage/tournaments/${tournament.id}/registrations`} className="btn btn-primary btn-sm">
              <Users size={14} /> Registrations
            </Link>
          </>
        }
      />
      <TournamentTabs id={tournament.id} active="teams" />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      {divisionFilter ? (
        <p className="small muted mb-2">
          Showing one division. <Link href={`/manage/tournaments/${tournament.id}/teams`} className="link">Show all divisions</Link>
        </p>
      ) : null}

      <TeamsManager divisions={divisions} emptyManageHref={`/manage/tournaments/${tournament.id}/divisions`} kind="tournament" refundRate={refundRate} />
    </>
  );
}
