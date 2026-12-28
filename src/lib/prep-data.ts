import { prisma } from "./db";
import { fullName } from "./format";
import { teamDisplayName } from "./team-utils";
import { teamInPrep, type PrepDivision, type PrepRegistration } from "./prep";

export type TournamentPrepData = {
  tournament: {
    id: string;
    name: string;
    slug: string;
    status: string;
    startDate: Date;
    endDate: Date;
    clubId: string;
    clubName: string;
  };
  divisions: PrepDivision[];
  registrations: PrepRegistration[];
  courts: { active: number; total: number };
};

/** Everything the Prep Wizard needs for one tournament, in plain data. */
export async function loadTournamentPrep(tournamentId: string): Promise<TournamentPrepData | null> {
  const tournament = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      startDate: true,
      endDate: true,
      clubId: true,
      club: { select: { name: true } },
      divisions: {
        orderBy: { sortOrder: "asc" },
        select: {
          id: true,
          name: true,
          format: true,
          category: true,
          teamSize: true,
          maxTeams: true,
          skillMin: true,
          skillMax: true,
          ageMin: true,
          ageMax: true,
          _count: {
            select: { registrations: { where: { status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } } } },
          },
          teams: {
            where: { status: "ACTIVE" },
            orderBy: [{ seed: "asc" }, { name: "asc" }],
            select: {
              id: true,
              name: true,
              tournamentReg: { select: { status: true } },
              members: {
                select: {
                  role: true,
                  user: {
                    select: {
                      id: true,
                      firstName: true,
                      lastName: true,
                      username: true,
                      profile: { select: { duprDoubles: true, duprSingles: true, birthDate: true } },
                    },
                  },
                },
              },
            },
          },
        },
      },
      registrations: {
        where: { status: { in: ["PENDING_PAYMENT", "CONFIRMED", "WAITLISTED"] } },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          status: true,
          divisionId: true,
          division: { select: { name: true } },
          user: { select: { id: true, firstName: true, lastName: true } },
          team: {
            select: {
              name: true,
              members: { select: { user: { select: { firstName: true, lastName: true } } } },
            },
          },
          payment: { select: { status: true, amountCents: true } },
        },
      },
    },
  });
  if (!tournament) return null;

  const courtRows = await prisma.court.findMany({
    where: { clubId: tournament.clubId },
    select: { status: true },
  });

  const registrations: PrepRegistration[] = tournament.registrations.map((r) => ({
    id: r.id,
    status: r.status,
    divisionId: r.divisionId,
    divisionName: r.division.name,
    userId: r.user.id,
    playerName: fullName(r.user),
    teamName: teamDisplayName({ name: r.team.name, members: r.team.members }),
    payment: r.payment ? { status: r.payment.status, amountCents: r.payment.amountCents } : null,
  }));

  const divisions: PrepDivision[] = tournament.divisions.map((d) => ({
    id: d.id,
    name: d.name,
    format: d.format,
    category: d.category,
    teamSize: d.teamSize,
    maxTeams: d.maxTeams,
    skillMin: d.skillMin,
    skillMax: d.skillMax,
    ageMin: d.ageMin,
    ageMax: d.ageMax,
    activeEntries: d._count.registrations,
    waitlisted: registrations.filter((r) => r.divisionId === d.id && r.status === "WAITLISTED").length,
    teams: d.teams
      // Waitlisted and cancelled entries are not in the event, so they do not count in the checks.
      .filter((team) => teamInPrep(team.tournamentReg?.status))
      .map((team) => ({
        id: team.id,
        name: teamDisplayName({ name: team.name, members: team.members }),
        members: team.members.map((m) => ({
          role: m.role,
          player: {
            userId: m.user.id,
            name: fullName(m.user),
            username: m.user.username,
            doublesRating: m.user.profile?.duprDoubles ?? null,
            singlesRating: m.user.profile?.duprSingles ?? null,
            birthDate: m.user.profile?.birthDate ?? null,
          },
        })),
      })),
  }));

  return {
    tournament: {
      id: tournament.id,
      name: tournament.name,
      slug: tournament.slug,
      status: tournament.status,
      startDate: tournament.startDate,
      endDate: tournament.endDate,
      clubId: tournament.clubId,
      clubName: tournament.club.name,
    },
    divisions,
    registrations,
    courts: {
      active: courtRows.filter((c) => c.status === "ACTIVE").length,
      total: courtRows.length,
    },
  };
}
