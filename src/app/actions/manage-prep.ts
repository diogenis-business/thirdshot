"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { AppError, assertCanManageTournament } from "@/lib/rbac";
import { fail, ok, type ActionState } from "@/lib/action-state";
import { maxTeamsError } from "@/lib/prep";
import { prepTimesError } from "@/lib/prep-sim";

/** Save one division's max teams from the Prep Wizard, with the same rules as the division form. */
export async function savePrepMaxTeamsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const tournamentId = String(formData.get("tournamentId") || "");
  const divisionId = String(formData.get("divisionId") || "");
  const maxTeams = Number(formData.get("maxTeams"));
  try {
    const division = await prisma.division.findUnique({
      where: { id: divisionId },
      include: {
        tournament: { select: { clubId: true } },
        _count: { select: { registrations: { where: { status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } } } } },
      },
    });
    if (!division || division.tournamentId !== tournamentId) return fail("Division not found in this tournament.");
    await assertCanManageTournament(user, division.tournament);
    const problem = maxTeamsError(maxTeams, division._count.registrations);
    if (problem) return fail(problem);
    await prisma.division.update({ where: { id: divisionId }, data: { maxTeams } });
    revalidatePath("/", "layout");
    return ok(`${division.name}: max teams set to ${maxTeams}.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("savePrepMaxTeamsAction", error);
    return fail("Could not save max teams.");
  }
}

/**
 * Save the Prep Wizard day start (Tournament.dayStart) and, for each division, its start time
 * (Division.startTime) and minutes per match (Division.matchMinutes). Empty fields store null,
 * which means "use the default".
 */
export async function savePrepTimesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const tournamentId = String(formData.get("tournamentId") || "");
  try {
    const tournament = await prisma.tournament.findUnique({
      where: { id: tournamentId },
      select: { clubId: true, divisions: { select: { id: true, name: true } } },
    });
    if (!tournament) return fail("Tournament not found.");
    await assertCanManageTournament(user, tournament);

    const dayStart = String(formData.get("dayStart") || "").trim();
    const rows = tournament.divisions.map((d) => ({
      id: d.id,
      name: d.name,
      startTime: String(formData.get(`start:${d.id}`) || "").trim(),
      matchMinutes: String(formData.get(`minutes:${d.id}`) || "").trim(),
    }));
    const problem = prepTimesError(dayStart, rows);
    if (problem) return fail(problem);

    await prisma.$transaction([
      prisma.tournament.update({ where: { id: tournamentId }, data: { dayStart: dayStart || null } }),
      ...rows.map((r) =>
        prisma.division.update({
          where: { id: r.id },
          data: {
            startTime: r.startTime || null,
            matchMinutes: r.matchMinutes ? Number(r.matchMinutes) : null,
          },
        }),
      ),
    ]);
    revalidatePath("/", "layout");
    return ok("Times saved.");
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("savePrepTimesAction", error);
    return fail("Could not save the times.");
  }
}
