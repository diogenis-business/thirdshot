"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { fail, ok, zodErrors, type ActionState } from "@/lib/action-state";
import { FEEDBACK_COMMENT_MAX, feedbackProblem } from "@/lib/dashboards";

const schema = z.object({
  tournamentId: z.string().trim().min(1, "Event not found."),
  comment: z
    .string()
    .trim()
    .max(FEEDBACK_COMMENT_MAX, `Keep your comment to ${FEEDBACK_COMMENT_MAX.toLocaleString("en-US")} characters or fewer.`),
});

/**
 * Save or update one player's feedback for a completed tournament.
 * Only players who entered the tournament (captain or team member) can leave feedback.
 */
export async function submitTournamentFeedbackAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in to leave feedback.");

  const parsed = schema.safeParse({
    tournamentId: String(formData.get("tournamentId") ?? ""),
    comment: String(formData.get("comment") ?? ""),
  });
  if (!parsed.success) return zodErrors(parsed.error);

  const ratingRaw = String(formData.get("rating") ?? "").trim();
  const rating = ratingRaw === "" ? Number.NaN : Number(ratingRaw);

  const tournament = await prisma.tournament.findUnique({
    where: { id: parsed.data.tournamentId },
    select: { id: true, slug: true, status: true },
  });
  if (!tournament || tournament.status === "DRAFT") return fail("That event was not found.");

  const registration = await prisma.tournamentRegistration.findFirst({
    where: {
      tournamentId: tournament.id,
      status: { in: ["CONFIRMED", "PENDING_PAYMENT"] },
      OR: [{ userId: user.id }, { team: { members: { some: { userId: user.id } } } }],
    },
    select: { id: true },
  });

  const comment = parsed.data.comment;
  const problem = feedbackProblem({
    rating,
    comment,
    registered: !!registration,
    completed: tournament.status === "COMPLETED",
  });
  if (problem) return fail(problem, Number.isInteger(rating) && rating >= 1 && rating <= 5 ? undefined : { rating: problem });

  try {
    await prisma.eventFeedback.upsert({
      where: { tournamentId_userId: { tournamentId: tournament.id, userId: user.id } },
      create: { tournamentId: tournament.id, userId: user.id, rating, comment },
      update: { rating, comment },
    });
  } catch {
    return fail("We could not save your feedback. Please try again.");
  }

  revalidatePath(`/tournaments/${tournament.slug}/feedback`);
  revalidatePath(`/tournaments/${tournament.slug}`);
  revalidatePath("/my-tournaments");
  revalidatePath("/manage/dashboards/feedback");
  revalidatePath("/manage/dashboards/marketing");
  return ok("Thanks — your feedback is saved and the organizer can read it.");
}
