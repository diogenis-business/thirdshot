"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { completeMatch, rulesForMatch, syncLeagueSessionStatus } from "@/lib/matches";
import { parseScoreGames } from "@/lib/score-input";
import { AppError } from "@/lib/rbac";
import { fail, type ActionState } from "@/lib/action-state";

const SCORING_OPEN = ["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS"];

function isRedirectError(error: unknown) {
  const digest = (error as { digest?: string } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}

/**
 * A player enters the final score for a match on one of their own teams.
 * The form shows the player's team on the left, so swap the games back to
 * team A / team B when the player is on team B.
 */
export async function submitPlayerScoreAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const matchId = String(formData.get("matchId") || "");
  try {
    const match = await prisma.match.findUnique({
      where: { id: matchId },
      include: {
        division: { select: { gamesTo: true, winBy: true, pointsCap: true } },
        league: { select: { status: true, slug: true, gamesTo: true, winBy: true, pointsCap: true } },
        tournament: { select: { status: true, slug: true } },
        teamA: { include: { members: { select: { userId: true } } } },
        teamB: { include: { members: { select: { userId: true } } } },
      },
    });
    if (!match) return fail("Match not found.");
    if (!match.tournament && !match.league) return fail("This match is not linked to a tournament or league.");

    const playerInA = match.teamA?.members.some((m) => m.userId === user.id) ?? false;
    const playerInB = match.teamB?.members.some((m) => m.userId === user.id) ?? false;
    if (!playerInA && !playerInB) return fail("You can only enter the score for a match you play in.");

    if (match.status === "COMPLETED") return fail("This match already has a final score. Ask the organizer to change it.");
    if (match.status === "CANCELLED") return fail("This match is cancelled.");
    if (!match.teamAId || !match.teamBId) return fail("Both teams must be assigned before entering a score.");

    const eventStatus = match.tournament?.status ?? match.league?.status ?? "";
    if (!SCORING_OPEN.includes(eventStatus)) return fail("This event is not open for scoring. Ask the organizer.");

    const rules = rulesForMatch(match);
    const parsed = parseScoreGames(formData, rules.bestOf);
    if (!parsed.ok) return fail(parsed.error);

    // Form order: player's team first. Map back to team A / team B.
    const games = playerInA
      ? parsed.games
      : parsed.games.map((g) => ({ teamAScore: g.teamBScore, teamBScore: g.teamAScore }));

    const result = await completeMatch(matchId, games, {
      notify: true,
      enteredBy: { userId: user.id, source: "PLAYER" },
    });
    await syncLeagueSessionStatus(match.leagueSessionId);
    revalidatePath("/", "layout");
    // Show the scores in the same order the player entered them: their team first.
    const scoreText = parsed.games.map((g) => `${g.teamAScore}–${g.teamBScore}`).join(", ");
    redirect(`/my-matches?notice=${encodeURIComponent(`${result.winnerName} wins ${scoreText}. Score sent. The organizer can correct it if needed.`)}`);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) return fail(error.message);
    console.error("submitPlayerScoreAction", error);
    return fail(error instanceof Error ? error.message : "Could not save the score.");
  }
}
