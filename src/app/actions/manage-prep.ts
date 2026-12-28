"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { AppError, assertCanManageTournament } from "@/lib/rbac";
import { fail, ok, type ActionState } from "@/lib/action-state";
import { maxTeamsError } from "@/lib/prep";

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
