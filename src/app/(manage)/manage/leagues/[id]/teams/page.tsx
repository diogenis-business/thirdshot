import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Users } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fullName } from "@/lib/format";
import { requireLeagueManager } from "@/lib/manage";
import { Flash, PageHead, firstParam } from "@/components/ui";
import { LeagueTabs } from "@/components/app/ManageNav";
import { TeamsManager, type ManagedDivision } from "@/components/app/TeamsManager";
import { refundRuleAt } from "@/lib/pricing";
import { disciplineLabel, disciplineRating, hasRatingRange, ratingDisciplineForLeague, ratingRangeError, ratingRangeLabel, ratingSubject, teamAverageRating } from "@/lib/ratings";
import { rosterPlayers, substituteMembers } from "@/lib/roster";

export const metadata = { title: "League teams" };

export default async function LeagueTeamsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/manage/leagues/${id}/teams`);
  const league = await prisma.league.findUnique({
    where: { id },
    include: {
      priceTiers: { orderBy: { endsAt: "asc" } },
      divisions: {
        orderBy: { sortOrder: "asc" },
        include: {
          teams: {
            orderBy: [{ seed: "asc" }, { createdAt: "asc" }],
            include: {
              club: { select: { name: true, slug: true } },
              members: {
                include: {
                  club: { select: { name: true } },
                  user: {
                    select: {
                      firstName: true,
                      lastName: true,
                      username: true,
                      profile: { select: { duprDoubles: true, duprSingles: true } },
                      duprConnection: { select: { doublesRating: true, singlesRating: true } },
                    },
                  },
                },
              },
              leagueReg: { select: { status: true, notes: true, payment: { select: { status: true, amountCents: true } } } },
            },
          },
        },
      },
    },
  });
  if (!league) notFound();
  await requireLeagueManager(user, league.clubId);
  const refundRate = refundRuleAt(league.priceTiers, new Date());
  const ratingCategory = ratingDisciplineForLeague(league.format);
  const ratingDiscipline = disciplineLabel(ratingCategory);
  const interClub = league.format === "INTER_CLUB";
  const allClubs = interClub ? await prisma.club.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }) : [];

  const divisionFilter = firstParam(sp.division) || "";
  const divisions: ManagedDivision[] = league.divisions
    .filter((d) => !divisionFilter || d.id === divisionFilter)
    .map((d) => ({
      id: d.id,
      name: d.name,
      teamSize: d.teamSize,
      maxTeams: d.maxTeams,
      ratingLabel: ratingRangeLabel(d.ratingMin, d.ratingMax, ratingSubject(d.teamSize)),
      ratingDiscipline,
      teams: d.teams.map((t) => {
        const players = rosterPlayers(t.members);
        const subs = substituteMembers(t.members);
        const average = players.length >= d.teamSize ? teamAverageRating(players.map((m) => disciplineRating({ dupr: m.user.duprConnection, profile: m.user.profile }, ratingCategory))) : null;
        const rangeError = average != null && hasRatingRange(d) ? ratingRangeError(average, d.ratingMin, d.ratingMax, ratingSubject(d.teamSize)) : null;
        return {
          id: t.id,
          name: t.name,
          seed: t.seed,
          status: t.status,
          captainId: t.captainId,
          club: t.club,
          registration: t.leagueReg,
          payment: t.leagueReg?.payment ?? null,
          rating: average,
          ratingStatus: average == null || !hasRatingRange(d) ? null : rangeError ? "out" : "ok",
          players: players.map((m) => ({
            memberId: m.id,
            userId: m.userId,
            name: fullName(m.user),
            username: m.user.username,
            role: m.role,
          })),
          subs: subs.map((m) => ({
            memberId: m.id,
            userId: m.userId,
            name: fullName(m.user),
            username: m.user.username,
            clubName: m.club?.name ?? null,
          })),
        };
      }),
    }));

  return (
    <>
      <PageHead
        eyebrow={`${league.name} · Teams`}
        title="Teams, rosters & seeds"
        description="Rosters must be full before a team is included in the schedule. Captains can add players manually when a roster is short."
        actions={
          <>
            <Link href={`/manage/leagues/${league.id}`} className="btn btn-outline btn-sm">
              <ArrowLeft size={14} /> Overview
            </Link>
            <Link href={`/manage/leagues/${league.id}/registrations`} className="btn btn-primary btn-sm">
              <Users size={14} /> Registrations
            </Link>
          </>
        }
      />
      <LeagueTabs id={league.id} active="teams" />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      {divisionFilter ? (
        <p className="small muted mb-2">
          Showing one division. <Link href={`/manage/leagues/${league.id}/teams`} className="link">Show all divisions</Link>
        </p>
      ) : null}

      <TeamsManager
        divisions={divisions}
        emptyManageHref={`/manage/leagues/${league.id}/divisions`}
        kind="league"
        refundRate={refundRate}
        interClub={interClub}
        allClubs={allClubs}
        clubDashboardBase={`/leagues/${league.slug}/clubs`}
      />
    </>
  );
}
