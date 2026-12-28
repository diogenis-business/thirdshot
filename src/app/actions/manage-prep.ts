"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { AppError, assertCanManageTournament } from "@/lib/rbac";
import { fail, ok, type ActionState } from "@/lib/action-state";
import { maxTeamsError } from "@/lib/prep";
import { prepTimesError, startTimeEmails, startTimeNotices } from "@/lib/prep-sim";
import { loadPrepDaySetup, notifyDivisions } from "@/lib/prep-data";
import { deliverEmails, emailAppUrl, isEmailConfigured } from "@/lib/email";
import { fmtDate } from "@/lib/format";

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

/**
 * Notify Participants: send each player an in-app notice with the planned start time of their
 * division, from the slot plan for the day and courts in the form. Players with an email
 * address also get an email copy (Resend). SMS is not sent.
 */
export async function notifyPrepStartTimesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const tournamentId = String(formData.get("tournamentId") || "");
  try {
    // Same query shape as the page link: repeated keys (courts) stay a list.
    const sp: Record<string, string | string[]> = {};
    for (const key of new Set(formData.keys())) {
      const values = formData.getAll(key).map(String);
      sp[key] = values.length > 1 ? values : (values[0] ?? "");
    }
    const setup = await loadPrepDaySetup(tournamentId, sp);
    if (!setup) return fail("Tournament not found.");
    await assertCanManageTournament(user, { clubId: setup.data.tournament.clubId });

    const notices = startTimeNotices({
      tournamentName: setup.data.tournament.name,
      tournamentSlug: setup.data.tournament.slug,
      day: setup.day,
      dayLabel: fmtDate(`${setup.day}T00:00:00.000Z`, "long"),
      divisions: notifyDivisions(setup.data, setup.sim),
    });
    if (notices.length === 0) {
      return fail("No division has a planned start time and players to notify. Run the Simulator and tick at least one court.");
    }
    // In-app notices always go out; email is a copy on top of them.
    const emails = Object.fromEntries(
      (
        await prisma.user.findMany({
          where: { id: { in: [...new Set(notices.map((n) => n.userId))] } },
          select: { id: true, email: true },
        })
      ).map((u) => [u.id, u.email]),
    );
    await prisma.notification.createMany({ data: notices });
    revalidatePath("/", "layout");

    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
    const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
    const { messages, skipped } = startTimeEmails({
      notices,
      emails,
      appUrl: emailAppUrl(host ? `${proto}://${host}` : ""),
    });
    const configured = isEmailConfigured();
    const counts = configured ? await deliverEmails(messages) : { sent: 0, failed: 0 };

    const divisions = new Set(notices.map((n) => n.body)).size;
    let message = `Sent ${notices.length} in-app notice${notices.length === 1 ? "" : "s"} to players in ${divisions} division${divisions === 1 ? "" : "s"}.`;
    if (!configured) {
      message += " Email not sent: RESEND_API_KEY is not set.";
      if (skipped > 0) message += ` ${skipped} skipped (no email address).`;
    } else {
      message += ` Email: ${counts.sent} sent, ${counts.failed} failed, ${skipped} skipped (no email address).`;
    }
    return ok(message);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("notifyPrepStartTimesAction", error);
    return fail("Could not send the notices.");
  }
}
