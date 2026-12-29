"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { DIVISION_CATEGORIES, GENDERS } from "@/lib/constants";
import { duprEnabled } from "@/lib/dupr";
import { parseDateOnly, parseDateTime, slugify } from "@/lib/format";
import { AppError, assertCanManageTournament, assertClubArea } from "@/lib/rbac";
import { PRIZE_PLACES, prizeFieldName } from "@/lib/prizes";
import { fail, ok, type ActionState } from "@/lib/action-state";

function isRedirectError(error: unknown) {
  const digest = (error as { digest?: string } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}

function bust() {
  revalidatePath("/", "layout");
}

function centsFromDollars(raw: FormDataEntryValue | null): number | null {
  const text = String(raw ?? "").trim();
  if (!text) return 0;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}

async function uniqueTournamentSlug(name: string, ignoreId?: string) {
  const base = slugify(name);
  let slug = base;
  let n = 1;
  while (true) {
    const found = await prisma.tournament.findUnique({ where: { slug }, select: { id: true } });
    if (!found || found.id === ignoreId) return slug;
    n += 1;
    slug = `${base}-${n}`;
  }
}

const TOURNAMENT_FORMATS = ["SINGLE_ELIMINATION", "DOUBLE_ELIMINATION", "ROUND_ROBIN", "POOL_PLAY"];

export async function saveTournamentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const tournamentId = String(formData.get("tournamentId") || "");
  const clubId = String(formData.get("clubId") || "");
  const name = String(formData.get("name") || "").trim().slice(0, 120);
  const summary = String(formData.get("summary") || "").trim().slice(0, 220) || null;
  const description = String(formData.get("description") || "").trim().slice(0, 6000);
  const prizeInfo = String(formData.get("prizeInfo") || "").trim().slice(0, 1200) || null;
  const rulesInfo = String(formData.get("rulesInfo") || "").trim().slice(0, 2000) || null;
  const startDate = parseDateOnly(String(formData.get("startDate") || ""));
  const endDate = parseDateOnly(String(formData.get("endDate") || ""));
  const regOpensRaw = String(formData.get("regOpensAt") || "");
  const regClosesRaw = String(formData.get("regClosesAt") || "");
  const regOpensAt = regOpensRaw ? parseDateTime(regOpensRaw) : null;
  const regClosesAt = regClosesRaw ? parseDateTime(regClosesRaw) : null;
  const venueName = String(formData.get("venueName") || "").trim().slice(0, 120) || null;
  const address = String(formData.get("address") || "").trim().slice(0, 160) || null;
  const city = String(formData.get("city") || "").trim().slice(0, 60);
  const state = String(formData.get("state") || "").trim().toUpperCase().slice(0, 30);
  const prizePoolCents = centsFromDollars(formData.get("prizePool"));
  const registrationFeeCents = centsFromDollars(formData.get("registrationFee"));
  const ball = String(formData.get("ball") || "").trim().slice(0, 60) || null;
  const contactName = String(formData.get("contactName") || "").trim().slice(0, 80) || null;
  const contactEmail = String(formData.get("contactEmail") || "").trim().toLowerCase().slice(0, 120) || null;
  const contactPhone = String(formData.get("contactPhone") || "").trim().slice(0, 30) || null;
  const directorIdRaw = String(formData.get("directorId") || "");
  const isFeatured = formData.get("isFeatured") === "on";
  const waiverRequired = formData.get("waiverRequired") === "on";
  const passFees = formData.get("passFees") === "on";
  const duprSubmit = formData.get("duprSubmit") === "on";
  const duprMatchType = formData.get("duprMatchType") === "RALLY" ? "RALLY" : "SIDEOUT";
  const duprPremiumOnly = formData.get("duprPremiumOnly") === "on";
  const duprOn = duprEnabled();

  if (name.length < 3) return fail("Tournament name must be at least 3 characters.");
  if (!startDate || !endDate) return fail("Enter both a start date and an end date.");
  if (endDate < startDate) return fail("The end date cannot be before the start date.");
  if (!city || state.length < 2) return fail("City and state are required.");
  if (prizePoolCents === null || registrationFeeCents === null) return fail("Prize pool and registration fee must be zero or more.");
  if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) return fail("Enter a valid contact email or leave it blank.");
  if (regOpensAt && regClosesAt && regClosesAt <= regOpensAt) return fail("Registration must close after it opens.");

  try {
    if (!tournamentId) await assertClubArea(user, clubId, "tournaments");
    let directorId: string | null = null;
    if (directorIdRaw) {
      const director = await prisma.user.findUnique({ where: { id: directorIdRaw }, select: { id: true } });
      if (!director) return fail("The selected director account no longer exists.");
      directorId = director.id;
    }

    const data = {
      name, summary, description, prizeInfo, rulesInfo, startDate, endDate, regOpensAt, regClosesAt,
      venueName, address, city, state, prizePoolCents, registrationFeeCents, ball, contactName, contactEmail, contactPhone,
      directorId, waiverRequired, passFees, isFeatured: user.role === "PLATFORM_ADMIN" ? isFeatured : undefined,
      ...(duprOn ? { duprSubmit, duprMatchType, duprPremiumOnly } : {}),
    };

    if (tournamentId) {
      const existing = await prisma.tournament.findUnique({ where: { id: tournamentId } });
      if (!existing) return fail("Tournament not found.");
      await assertCanManageTournament(user, existing);
      if (existing.isFeatured && !isFeatured && user.role !== "PLATFORM_ADMIN") {
        // Only platform admins can unfeature; keep previous feature flag for club users.
      }
      await prisma.tournament.update({
        where: { id: tournamentId },
        data: user.role === "PLATFORM_ADMIN" ? data : { ...data, isFeatured: existing.isFeatured },
      });
      bust();
      return ok("Tournament details saved.");
    }

    if (!clubId) return fail("Choose the host club.");
    const slug = await uniqueTournamentSlug(name);
    const created = await prisma.tournament.create({
      data: { ...data, clubId, slug, status: "DRAFT", isFeatured: user.role === "PLATFORM_ADMIN" ? isFeatured : false },
    });
    await prisma.notification.create({
      data: {
        userId: user.id,
        type: "CLUB",
        title: "Tournament created",
        body: `${created.name} is saved as a draft. Add divisions, then publish it when entries are ready.`,
        link: `/manage/tournaments/${created.id}/divisions`,
      },
    });
    bust();
    redirect(`/manage/tournaments/${created.id}/divisions?notice=` + encodeURIComponent("Tournament created. Add at least one division, then publish it."));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) return fail(error.message);
    console.error("saveTournamentAction", error);
    return fail("Could not save the tournament.");
  }
}

/* --------------------------------- Prizes --------------------------------- */

export async function savePrizesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const tournamentId = String(formData.get("tournamentId") || "");
  try {
    const tournament = await prisma.tournament.findUnique({
      where: { id: tournamentId },
      include: { divisions: { select: { id: true } } },
    });
    if (!tournament) return fail("Tournament not found.");
    await assertCanManageTournament(user, tournament);
    if (tournament.divisions.length === 0) return fail("Add at least one division before you set prizes.");

    const rows: { tournamentId: string; divisionId: string; place: number; description: string }[] = [];
    for (const division of tournament.divisions) {
      for (const place of PRIZE_PLACES) {
        const description = String(formData.get(prizeFieldName(division.id, place)) || "").trim().slice(0, 160);
        if (description) rows.push({ tournamentId, divisionId: division.id, place, description });
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.tournamentPrize.deleteMany({ where: { tournamentId } });
      if (rows.length > 0) await tx.tournamentPrize.createMany({ data: rows });
    });
    bust();
    revalidatePath(`/tournaments/${tournament.slug}`);
    return ok(rows.length > 0 ? "Prize list saved." : "Prize list cleared.");
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("savePrizesAction", error);
    return fail("Could not save the prize list.");
  }
}

export async function setTournamentStatusAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const tournamentId = String(formData.get("tournamentId") || "");
  const status = String(formData.get("status") || "");
  const allowed = ["DRAFT", "PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS", "COMPLETED", "CANCELLED"];
  if (!allowed.includes(status)) return fail("Choose a valid status.");
  try {
    const tournament = await prisma.tournament.findUnique({
      where: { id: tournamentId },
      include: {
        _count: { select: { divisions: true, registrations: true } },
        divisions: { select: { id: true, name: true, status: true } },
      },
    });
    if (!tournament) return fail("Tournament not found.");
    await assertCanManageTournament(user, tournament);
    if (status === "PUBLISHED") {
      if (tournament.divisions.length === 0) return fail("Add at least one division before publishing.");
      if (tournament.endDate < new Date(new Date().toDateString())) return fail("This tournament's end date is already in the past.");
    }
    if (status === "DRAFT" && tournament.status !== "DRAFT") {
      const confirmed = await prisma.tournamentRegistration.count({ where: { tournamentId, status: { not: "CANCELLED" } } });
      if (confirmed > 0) return fail("This tournament already has registrations. Close registration or cancel it instead of returning to draft.");
    }
    if (status === "IN_PROGRESS" && tournament.status !== "COMPLETED") {
      const matches = await prisma.match.count({ where: { tournamentId, bracketId: { not: null } } });
      if (matches === 0) return fail("Generate at least one division draw before marking the tournament in progress.");
    }
    if (status === "COMPLETED") {
      const unfinished = await prisma.match.count({
        where: { tournamentId, bracketId: { not: null }, status: { in: ["SCHEDULED", "IN_PROGRESS"] } },
      });
      if (unfinished > 0) return fail(`There are still ${unfinished} unfinished bracket match${unfinished === 1 ? "" : "es"}. Complete or cancel them first.`);
    }

    const previous = tournament.status;
    await prisma.$transaction(async (tx) => {
      await tx.tournament.update({ where: { id: tournamentId }, data: { status } });
      if (previous === "COMPLETED" && status === "IN_PROGRESS") {
        await tx.division.updateMany({ where: { tournamentId, status: "COMPLETED" }, data: { status: "OPEN" } });
      }
      if (status === "REGISTRATION_CLOSED" || status === "IN_PROGRESS" || status === "COMPLETED" || status === "CANCELLED") {
        await tx.division.updateMany({ where: { tournamentId, status: "OPEN" }, data: { status: "CLOSED" } });
      }
      if (status === "PUBLISHED") {
        await tx.division.updateMany({ where: { tournamentId, status: "CLOSED" }, data: { status: "OPEN" } });
      }
    });

    const recipients = await prisma.tournamentRegistration.findMany({
      where: { tournamentId, status: { in: ["CONFIRMED", "WAITLISTED"] } },
      select: { userId: true },
    });
    const link = `/tournaments/${tournament.slug}${status === "IN_PROGRESS" || status === "COMPLETED" ? "/brackets" : ""}`;
    const messages: Record<string, { title: string; body: string }> = {
      PUBLISHED: { title: `${tournament.name} is open`, body: "Registration is now open. Share the event page with your players." },
      REGISTRATION_CLOSED: { title: `Registration closed`, body: `Registration for ${tournament.name} is now closed. The draw is next.` },
      IN_PROGRESS: { title: `${tournament.name} is underway`, body: "The tournament has started. Follow live brackets and results." },
      COMPLETED: { title: `${tournament.name} is final`, body: "Final results are posted. Check the brackets for champions and standings." },
      CANCELLED: { title: `${tournament.name} was cancelled`, body: "The organizer cancelled this tournament. Contact the club about refunds." },
    };
    if (messages[status] && recipients.length > 0) {
      await prisma.notification.createMany({
        data: [...new Set(recipients.map((r) => r.userId))].map((userId) => ({
          userId, type: "SCHEDULE", title: messages[status].title, body: messages[status].body, link,
        })),
      });
    }
    bust();
    return ok(`Status changed to ${status.replaceAll("_", " ").toLowerCase()}.${recipients.length && messages[status] ? ` ${recipients.length} participant${recipients.length === 1 ? "" : "s"} notified.` : ""}`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("setTournamentStatusAction", error);
    return fail("Could not change the tournament status.");
  }
}

export async function deleteTournamentAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const tournamentId = String(formData.get("tournamentId") || "");
  try {
    const tournament = await prisma.tournament.findUnique({
      where: { id: tournamentId },
      include: { _count: { select: { registrations: true, matches: true } }, divisions: { select: { id: true } } },
    });
    if (!tournament) redirect("/manage/tournaments?error=Tournament%20not%20found.");
    await assertCanManageTournament(user, tournament);
    if (!["DRAFT", "CANCELLED"].includes(tournament.status)) {
      redirect("/manage/tournaments?error=" + encodeURIComponent("Only draft or cancelled tournaments can be deleted. Cancel it first, or keep it as history."));
    }
    if (tournament._count.matches > 0) {
      redirect("/manage/tournaments?error=" + encodeURIComponent("This tournament has match history and cannot be deleted."));
    }
    await prisma.tournament.delete({ where: { id: tournamentId } });
    bust();
    redirect("/manage/tournaments?notice=" + encodeURIComponent(`Deleted ${tournament.name}.`));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) redirect("/manage/tournaments?error=" + encodeURIComponent(error.message));
    console.error("deleteTournamentAction", error);
    redirect("/manage/tournaments?error=" + encodeURIComponent("Could not delete the tournament."));
  }
}

/* -------------------------------- Divisions ------------------------------- */

export async function saveDivisionAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const tournamentId = String(formData.get("tournamentId") || "");
  const divisionId = String(formData.get("divisionId") || "");
  const name = String(formData.get("name") || "").trim().slice(0, 80);
  const category = String(formData.get("category") || "");
  const format = String(formData.get("format") || "");
  const gender = String(formData.get("gender") || "ANY");
  const teamSize = Number(formData.get("teamSize") || 2);
  const maxTeams = Number(formData.get("maxTeams") || 16);
  const entryFeeCents = centsFromDollars(formData.get("entryFee"));
  const bestOf = Number(formData.get("bestOf") || 1);
  const gamesTo = Number(formData.get("gamesTo") || 11);
  const winBy = Number(formData.get("winBy") || 2);
  const capRaw = String(formData.get("pointsCap") || "").trim();
  const pointsCap = capRaw ? Number(capRaw) : null;
  const skillMinRaw = String(formData.get("skillMin") || "").trim();
  const skillMaxRaw = String(formData.get("skillMax") || "").trim();
  const skillMin = skillMinRaw ? Number(skillMinRaw) : null;
  const skillMax = skillMaxRaw ? Number(skillMaxRaw) : null;
  const ageMinRaw = String(formData.get("ageMin") || "").trim();
  const ageMaxRaw = String(formData.get("ageMax") || "").trim();
  const ageMin = ageMinRaw ? Number(ageMinRaw) : null;
  const ageMax = ageMaxRaw ? Number(ageMaxRaw) : null;

  if (name.length < 2) return fail("Division name must be at least 2 characters.");
  if (!DIVISION_CATEGORIES.some((c) => c.value === category)) return fail("Choose a valid category.");
  if (!TOURNAMENT_FORMATS.includes(format)) return fail("Choose a valid tournament format.");
  if (!GENDERS.some((g) => g.value === gender)) return fail("Choose a valid gender eligibility.");
  if (![1, 2, 4].includes(teamSize)) return fail("Team size must be 1 (singles), 2 (doubles) or 4.");
  if (!Number.isInteger(maxTeams) || maxTeams < 2 || maxTeams > 128) return fail("Maximum teams must be between 2 and 128.");
  if (entryFeeCents === null) return fail("Entry fee must be zero or more.");
  if (![1, 3, 5].includes(bestOf)) return fail("Best-of must be 1, 3 or 5.");
  if (!Number.isInteger(gamesTo) || gamesTo < 5 || gamesTo > 21) return fail("Games to must be between 5 and 21.");
  if (!Number.isInteger(winBy) || winBy < 1 || winBy > 5) return fail("Win by must be between 1 and 5.");
  if (pointsCap !== null && (!Number.isInteger(pointsCap) || pointsCap < gamesTo || pointsCap > 40)) return fail("Points cap must be a whole number at or above the target score, or blank.");
  if ((skillMin !== null && !Number.isFinite(skillMin)) || (skillMax !== null && !Number.isFinite(skillMax))) return fail("Skill limits must be numbers.");
  if (skillMin !== null && skillMax !== null && skillMin > skillMax) return fail("Minimum skill cannot be above maximum skill.");
  if ((ageMin !== null && (!Number.isInteger(ageMin) || ageMin < 5)) || (ageMax !== null && (!Number.isInteger(ageMax) || ageMax > 110))) return fail("Age limits must be whole numbers between 5 and 110.");
  if (ageMin !== null && ageMax !== null && ageMin > ageMax) return fail("Minimum age cannot be above maximum age.");

  try {
    const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId } });
    if (!tournament) return fail("Tournament not found.");
    await assertCanManageTournament(user, tournament);

    const data = {
      name, category, format, gender, teamSize, maxTeams, entryFeeCents, bestOf, gamesTo, winBy, pointsCap,
      skillMin, skillMax, ageMin, ageMax,
    };

    if (divisionId) {
      const division = await prisma.division.findUnique({
        where: { id: divisionId },
        include: { _count: { select: { registrations: { where: { status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } } }, teams: true, matches: true } } },
      });
      if (!division || division.tournamentId !== tournamentId) return fail("Division not found in this tournament.");
      if (maxTeams < division._count.registrations) return fail(`There are already ${division._count.registrations} active entries. Max teams cannot be lower than that.`);
      if (division._count.matches > 0 && (format !== division.format || teamSize !== division.teamSize || bestOf !== division.bestOf)) {
        return fail("A draw already exists. Reset the draw before changing format, team size or match length.");
      }
      if (division._count.teams > 0 && teamSize !== division.teamSize) return fail("Teams already exist in this division, so team size cannot change.");
      await prisma.division.update({ where: { id: divisionId }, data });
      bust();
      return ok("Division saved.");
    }
    const maxSort = await prisma.division.aggregate({ where: { tournamentId }, _max: { sortOrder: true } });
    await prisma.division.create({ data: { ...data, tournamentId, status: "OPEN", sortOrder: (maxSort._max.sortOrder ?? 0) + 1 } });
    bust();
    return ok("Division added.");
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("saveDivisionAction", error);
    return fail("Could not save the division.");
  }
}

export async function setDivisionStatusAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const divisionId = String(formData.get("divisionId") || "");
  const status = String(formData.get("status") || "");
  if (!["OPEN", "CLOSED"].includes(status)) return fail("Invalid division status.");
  try {
    const division = await prisma.division.findUnique({ where: { id: divisionId }, include: { tournament: true } });
    if (!division) return fail("Division not found.");
    await assertCanManageTournament(user, division.tournament);
    await prisma.division.update({ where: { id: divisionId }, data: { status } });
    bust();
    return ok(status === "OPEN" ? "Division reopened for entries." : "Division closed to new entries.");
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("setDivisionStatusAction", error);
    return fail("Could not change the division status.");
  }
}

export async function deleteDivisionAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const divisionId = String(formData.get("divisionId") || "");
  const tournamentId = String(formData.get("tournamentId") || "");
  const base = `/manage/tournaments/${tournamentId}/divisions`;
  try {
    const division = await prisma.division.findUnique({
      where: { id: divisionId },
      include: { tournament: true, _count: { select: { teams: true, matches: true, registrations: true } } },
    });
    if (!division || division.tournamentId !== tournamentId) redirect(`${base}?error=Division%20not%20found.`);
    await assertCanManageTournament(user, division.tournament);
    if (division._count.matches > 0) redirect(`${base}?error=` + encodeURIComponent("This division has matches. Remove the draw first."));
    if (division._count.teams > 0 || division._count.registrations > 0) {
      redirect(`${base}?error=` + encodeURIComponent("This division has teams or entries. Withdraw them before deleting it."));
    }
    await prisma.division.delete({ where: { id: divisionId } });
    bust();
    redirect(`${base}?notice=` + encodeURIComponent(`Deleted ${division.name}.`));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) redirect(`${base}?error=` + encodeURIComponent(error.message));
    console.error("deleteDivisionAction", error);
    redirect(`${base}?error=` + encodeURIComponent("Could not delete the division."));
  }
}
