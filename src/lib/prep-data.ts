import { prisma } from "./db";
import { fullName } from "./format";
import { teamDisplayName } from "./team-utils";
import { rosterPlayers } from "./roster";
import { teamInPrep, type PrepDivision, type PrepRegistration } from "./prep";
import { disciplineRating } from "./ratings";
import {
  parseSimQuery,
  prepDays,
  resolveDayStart,
  resolveDivisionStart,
  resolveMatchMinutes,
  simQueryString,
  simulatePrepDay,
  type PrepNoticeDivision,
  type PrepPlayerMatch,
  type PrepSimCourt,
  type PrepSimDivisionInput,
  type PrepSimResult,
} from "./prep-sim";

export type TournamentPrepData = {
  tournament: {
    id: string;
    name: string;
    slug: string;
    status: string;
    startDate: Date;
    endDate: Date;
    /** "HH:MM" day start, or null for 08:00. */
    dayStart: string | null;
    clubId: string;
    clubName: string;
  };
  divisions: PrepDivision[];
  registrations: PrepRegistration[];
  /** `list` holds the active courts, in name order, for the simulator. */
  courts: { active: number; total: number; list: Array<{ id: string; name: string }> };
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
      dayStart: true,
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
          bestOf: true,
          startTime: true,
          matchMinutes: true,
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
                      duprConnection: { select: { doublesRating: true, singlesRating: true } },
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
    orderBy: { name: "asc" },
    select: { id: true, name: true, status: true },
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
    bestOf: d.bestOf,
    startTime: d.startTime,
    matchMinutes: d.matchMinutes,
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
            doublesRating: disciplineRating({ dupr: m.user.duprConnection, profile: m.user.profile }, "DOUBLES"),
            singlesRating: disciplineRating({ dupr: m.user.duprConnection, profile: m.user.profile }, "SINGLES"),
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
      dayStart: tournament.dayStart,
      clubId: tournament.clubId,
      clubName: tournament.club.name,
    },
    divisions,
    registrations,
    courts: {
      active: courtRows.filter((c) => c.status === "ACTIVE").length,
      total: courtRows.length,
      list: courtRows.filter((c) => c.status === "ACTIVE").map((c) => ({ id: c.id, name: c.name })),
    },
  };
}

/**
 * Everything the simulator steps need for one day: the tournament data, the day and courts
 * chosen in the URL, the simulated team counts, the slot plan and the query text that
 * carries those choices. Shared by the wizard, the full-page timeline and the PDF export.
 */
export type PrepDaySetup = {
  data: TournamentPrepData;
  day: string;
  days: string[];
  dayStart: number;
  courtIds: string[];
  teamCounts: Record<string, number>;
  inputs: PrepSimDivisionInput[];
  sim: PrepSimResult;
  query: string;
};

export async function loadPrepDaySetup(
  tournamentId: string,
  sp: Record<string, string | string[] | undefined>,
): Promise<PrepDaySetup | null> {
  const data = await loadTournamentPrep(tournamentId);
  if (!data) return null;
  const dayStart = resolveDayStart(data.tournament.dayStart);
  const days = prepDays(data.tournament.startDate, data.tournament.endDate);
  const q = parseSimQuery(sp, {
    days,
    courts: data.courts.list,
    divisions: data.divisions.map((d) => ({ id: d.id, activeTeams: d.teams.length })),
  });
  const courts: PrepSimCourt[] = data.courts.list.filter((c) => q.courtIds.includes(c.id));
  const inputs: PrepSimDivisionInput[] = data.divisions.map((d) => {
    const teamCount = q.teamCounts[d.id] ?? d.teams.length;
    const teams = Array.from({ length: teamCount }, (_, i) => {
      const actual = d.teams[i];
      return {
        name: actual?.name ?? `Team ${i + 1}`,
        players: actual
          ? rosterPlayers(actual.members).map((m) => ({ userId: m.player.userId, name: m.player.name }))
          : [],
      };
    });
    return {
      id: d.id,
      name: d.name,
      format: d.format,
      teamCount,
      startMinute: resolveDivisionStart(d.startTime, dayStart),
      matchMinutes: resolveMatchMinutes(d.matchMinutes, d.bestOf),
      teams,
    };
  });
  const sim = simulatePrepDay({ dayStart, courts, divisions: inputs });
  const query = simQueryString(q, data.divisions.map((d) => d.id));
  return { data, day: q.day, days, dayStart, courtIds: q.courtIds, teamCounts: q.teamCounts, inputs, sim, query };
}

/**
 * Players to notify per simulated division: roster players of the teams in the event, plus the
 * confirmed and pending-payment entry holders (a captain who is not on the roster).
 */
export function notifyDivisions(data: TournamentPrepData, sim: PrepSimResult): PrepNoticeDivision[] {
  return sim.divisions.map((d) => {
    const division = data.divisions.find((x) => x.id === d.divisionId);
    const ids = new Set<string>();
    for (const team of division?.teams ?? []) {
      for (const m of rosterPlayers(team.members)) ids.add(m.player.userId);
    }
    for (const r of data.registrations) {
      if (r.divisionId === d.divisionId && (r.status === "CONFIRMED" || r.status === "PENDING_PAYMENT")) ids.add(r.userId);
    }
    return { id: d.divisionId, name: d.divisionName, startMinute: d.startMinute, matches: d.matches, playerIds: [...ids] };
  });
}

/**
 * Matches already on the calendar for this club on one day ("YYYY-MM-DD", UTC wall clock,
 * the same rule as scheduledAt): tournament and league matches, not cancelled. Player
 * Conflicts compares these with the simulated slots.
 */
export async function loadClubDayMatches(clubId: string, day: string): Promise<PrepPlayerMatch[]> {
  const start = new Date(`${day}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime())) return [];
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const rows = await prisma.match.findMany({
    where: {
      scheduledAt: { gte: start, lt: end },
      status: { not: "CANCELLED" },
      OR: [{ tournament: { clubId } }, { league: { clubId } }],
    },
    orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      scheduledAt: true,
      bestOf: true,
      court: { select: { name: true } },
      tournament: { select: { name: true } },
      league: { select: { name: true } },
      division: { select: { name: true } },
      leagueDivision: { select: { name: true } },
      teamA: {
        select: {
          members: {
            select: { role: true, user: { select: { id: true, firstName: true, lastName: true } } },
          },
        },
      },
      teamB: {
        select: {
          members: {
            select: { role: true, user: { select: { id: true, firstName: true, lastName: true } } },
          },
        },
      },
    },
  });

  const out: PrepPlayerMatch[] = [];
  for (const m of rows) {
    if (!m.scheduledAt) continue;
    const eventName = m.tournament?.name ?? m.league?.name ?? "Club event";
    const divisionName = m.division?.name ?? m.leagueDivision?.name ?? null;
    const part = divisionName ? `${eventName} · ${divisionName}` : eventName;
    const label = m.court?.name ? `${part} · ${m.court.name}` : part;
    const startMinute = m.scheduledAt.getUTCHours() * 60 + m.scheduledAt.getUTCMinutes();
    const endMinute = startMinute + resolveMatchMinutes(null, m.bestOf);
    const players: PrepPlayerMatch["players"] = [];
    const seen = new Set<string>();
    for (const team of [m.teamA, m.teamB]) {
      if (!team) continue;
      for (const member of rosterPlayers(team.members)) {
        if (seen.has(member.user.id)) continue;
        seen.add(member.user.id);
        players.push({ userId: member.user.id, name: fullName(member.user) });
      }
    }
    if (players.length === 0) continue;
    out.push({ label, startMinute, endMinute, players });
  }
  return out;
}
