"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { generateLeaguePlayoffs, generateLeagueSchedule, generatePoolPlayoffs, generateTournamentDraw, resetLeaguePlayoffs } from "@/lib/draws";
import { AppError, assertCanManageLeague, assertCanManageTournament } from "@/lib/rbac";
import { fail, ok, type ActionState } from "@/lib/action-state";

function isRedirectError(error: unknown) {
  const digest = (error as { digest?: string } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}

function bust() {
  revalidatePath("/", "layout");
}

export async function generateTournamentDrawAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const divisionId = String(formData.get("divisionId") || "");
  const poolRaw = String(formData.get("poolCount") || "").trim();
  const poolCount = poolRaw ? Number(poolRaw) : undefined;
  const bronze = ["on", "1", "true"].includes(String(formData.get("bronze") || ""));
  try {
    const division = await prisma.division.findUnique({ where: { id: divisionId }, include: { tournament: true } });
    if (!division) return fail("Division not found.");
    await assertCanManageTournament(user, division.tournament);
    if (["CANCELLED", "DRAFT"].includes(division.tournament.status)) return fail("Publish the tournament before generating its draw.");
    if (poolCount !== undefined && (!Number.isInteger(poolCount) || poolCount < 1 || poolCount > 4)) return fail("Pool count must be a whole number between 1 and 4.");
    const result = await generateTournamentDraw(divisionId, { poolCount, bronze });
    bust();
    return ok(`Draw generated: ${result.matches} match${result.matches === 1 ? "" : "es"} across ${result.brackets} bracket${result.brackets === 1 ? "" : "s"}. Set court times on the Schedule page.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("generateTournamentDrawAction", error);
    return fail(error instanceof Error ? error.message : "Could not generate the draw.");
  }
}

export async function generatePoolPlayoffsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const divisionId = String(formData.get("divisionId") || "");
  const advance = Number(String(formData.get("advance") || "2"));
  const bronze = ["on", "1", "true"].includes(String(formData.get("bronze") || ""));
  if (advance !== 2 && advance !== 4) return fail("Choose 2 or 4 teams from each pool to advance.");
  try {
    const division = await prisma.division.findUnique({ where: { id: divisionId }, include: { tournament: true } });
    if (!division) return fail("Division not found.");
    await assertCanManageTournament(user, division.tournament);
    const result = await generatePoolPlayoffs(divisionId, { advance, bronze });
    bust();
    return ok(`Playoff bracket created with ${result.matches} match${result.matches === 1 ? "" : "es"} using pool standings${bronze ? ", including a bronze match" : ""}.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("generatePoolPlayoffsAction", error);
    return fail(error instanceof Error ? error.message : "Could not generate the playoff bracket.");
  }
}

export async function generateLeagueScheduleAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const leagueId = String(formData.get("leagueId") || "");
  const divisionId = String(formData.get("divisionId") || "");
  try {
    const league = await prisma.league.findUnique({ where: { id: leagueId } });
    if (!league) return fail("League not found.");
    await assertCanManageLeague(user, league);
    if (["CANCELLED", "DRAFT"].includes(league.status)) return fail("Publish the league before generating its schedule.");
    const result = await generateLeagueSchedule(leagueId, divisionId, { reset: false });
    bust();
    return ok(`Schedule generated: ${result.matches} match${result.matches === 1 ? "" : "es"} over ${result.rounds} round${result.rounds === 1 ? "" : "s"}${result.createdSessions ? `, and ${result.createdSessions} weekly session${result.createdSessions === 1 ? "" : "s"} created` : ""}. Assign courts and times next.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("generateLeagueScheduleAction", error);
    return fail(error instanceof Error ? error.message : "Could not generate the league schedule.");
  }
}

export async function generateLeaguePlayoffsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const leagueId = String(formData.get("leagueId") || "");
  const divisionId = String(formData.get("divisionId") || "");
  try {
    const league = await prisma.league.findUnique({ where: { id: leagueId } });
    if (!league) return fail("League not found.");
    await assertCanManageLeague(user, league);
    if (["CANCELLED", "DRAFT"].includes(league.status)) return fail("Publish the league before generating the finals.");
    const result = await generateLeaguePlayoffs(leagueId, divisionId);
    bust();
    return ok(`Finals generated: ${result.matches} match${result.matches === 1 ? "" : "es"} from the top ${result.seeds} of the table${result.bronze ? ", with a bronze match" : ""}. Set times and courts next, then enter scores.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("generateLeaguePlayoffsAction", error);
    return fail(error instanceof Error ? error.message : "Could not generate the finals.");
  }
}

export async function resetLeaguePlayoffsAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const leagueId = String(formData.get("leagueId") || "");
  const divisionId = String(formData.get("divisionId") || "");
  const base = `/manage/leagues/${leagueId}/schedule`;
  try {
    const league = await prisma.league.findUnique({ where: { id: leagueId } });
    if (!league) redirect(`${base}?error=League%20not%20found.`);
    await assertCanManageLeague(user, league);
    const result = await resetLeaguePlayoffs(leagueId, divisionId);
    bust();
    redirect(`${base}?notice=` + encodeURIComponent(`Playoffs reset: ${result.removed} playoff match${result.removed === 1 ? "" : "es"} removed. The round-robin schedule and results stay.`));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) redirect(`${base}?error=` + encodeURIComponent(error.message));
    console.error("resetLeaguePlayoffsAction", error);
    redirect(`${base}?error=` + encodeURIComponent(error instanceof Error ? error.message : "Could not reset the playoffs."));
  }
}

export async function resetTournamentDrawAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const tournamentId = String(formData.get("tournamentId") || "");
  const divisionId = String(formData.get("divisionId") || "");
  const base = `/manage/tournaments/${tournamentId}/brackets`;
  try {
    const division = await prisma.division.findUnique({ where: { id: divisionId }, include: { tournament: true } });
    if (!division || division.tournamentId !== tournamentId) redirect(`${base}?error=Division%20not%20found.`);
    await assertCanManageTournament(user, division.tournament);
    // A reset keeps the bronze match if the draw had one.
    const hadBronze = await prisma.match.count({ where: { divisionId, bracketType: "BRONZE" } });
    const result = await generateTournamentDraw(divisionId, { reset: true, bronze: hadBronze > 0 });
    bust();
    redirect(`${base}?notice=` + encodeURIComponent(`Draw reset for ${division.name}: ${result.matches} fresh matches created.`));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) redirect(`${base}?error=` + encodeURIComponent(error.message));
    console.error("resetTournamentDrawAction", error);
    redirect(`${base}?error=` + encodeURIComponent(error instanceof Error ? error.message : "Could not reset the draw."));
  }
}

export async function resetLeagueScheduleAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const leagueId = String(formData.get("leagueId") || "");
  const divisionId = String(formData.get("divisionId") || "");
  const base = `/manage/leagues/${leagueId}/schedule`;
  try {
    const league = await prisma.league.findUnique({ where: { id: leagueId } });
    if (!league) redirect(`${base}?error=League%20not%20found.`);
    await assertCanManageLeague(user, league);
    const result = await generateLeagueSchedule(leagueId, divisionId, { reset: true });
    bust();
    redirect(`${base}?notice=` + encodeURIComponent(`Schedule reset: ${result.matches} fresh matches created over ${result.rounds} rounds.`));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) redirect(`${base}?error=` + encodeURIComponent(error.message));
    console.error("resetLeagueScheduleAction", error);
    redirect(`${base}?error=` + encodeURIComponent(error instanceof Error ? error.message : "Could not reset the schedule."));
  }
}
