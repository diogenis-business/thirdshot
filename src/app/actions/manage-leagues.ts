"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { GENDERS, LEAGUE_FORMATS } from "@/lib/constants";
import { duprEnabled } from "@/lib/dupr";
import { checkDuprBasicPlayers, checkDuprPremiumPlayers } from "@/lib/dupr-server";
import { fmtDate, parseDateOnly, parseDateTime, slugify } from "@/lib/format";
import { AppError, assertCanManageLeague, assertClubArea } from "@/lib/rbac";
import { fail, ok, type ActionState } from "@/lib/action-state";
import { RATING_LIMITS, disciplineLabel, disciplineRating, ratingDisciplineForLeague, ratingRangeError, ratingSubject, teamAverageRating } from "@/lib/ratings";
import { rosterPlayers } from "@/lib/roster";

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

async function uniqueLeagueSlug(name: string, ignoreId?: string) {
  const base = slugify(name);
  let slug = base;
  let n = 1;
  while (true) {
    const found = await prisma.league.findUnique({ where: { slug }, select: { id: true } });
    if (!found || found.id === ignoreId) return slug;
    n += 1;
    slug = `${base}-${n}`;
  }
}

export async function saveLeagueAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const leagueId = String(formData.get("leagueId") || "");
  const clubId = String(formData.get("clubId") || "");
  const name = String(formData.get("name") || "").trim().slice(0, 120);
  const summary = String(formData.get("summary") || "").trim().slice(0, 220) || null;
  const description = String(formData.get("description") || "").trim().slice(0, 6000);
  const format = String(formData.get("format") || "");
  const gender = String(formData.get("gender") || "ANY");
  const skillLevel = String(formData.get("skillLevel") || "").trim().slice(0, 40) || null;
  const startDate = parseDateOnly(String(formData.get("startDate") || ""));
  const endDate = parseDateOnly(String(formData.get("endDate") || ""));
  const regClosesRaw = String(formData.get("regClosesAt") || "");
  const regClosesAt = regClosesRaw ? parseDateTime(regClosesRaw) : null;
  const feeCents = centsFromDollars(formData.get("fee"));
  const dropInFeeCents = centsFromDollars(formData.get("dropInFee"));
  const nightSignupEnabled = formData.get("nightSignupEnabled") === "on";
  const bestOf = Number(formData.get("bestOf") || 1);
  const gamesTo = Number(formData.get("gamesTo") || 11);
  const winBy = Number(formData.get("winBy") || 2);
  const capRaw = String(formData.get("pointsCap") || "").trim();
  const pointsCap = capRaw ? Number(capRaw) : null;
  const venueName = String(formData.get("venueName") || "").trim().slice(0, 120) || null;
  const city = String(formData.get("city") || "").trim().slice(0, 60);
  const state = String(formData.get("state") || "").trim().toUpperCase().slice(0, 30);
  const isFeatured = formData.get("isFeatured") === "on";
  const waiverRequired = formData.get("waiverRequired") === "on";
  const passFees = formData.get("passFees") === "on";
  const duprSubmit = formData.get("duprSubmit") === "on";
  const duprMatchType = formData.get("duprMatchType") === "RALLY" ? "RALLY" : "SIDEOUT";
  const duprPremiumOnly = formData.get("duprPremiumOnly") === "on";
  const duprOn = duprEnabled();

  if (name.length < 3) return fail("League name must be at least 3 characters.");
  if (!LEAGUE_FORMATS.some((f) => f.value === format)) return fail("Choose a valid league format.");
  if (!GENDERS.some((g) => g.value === gender)) return fail("Choose a valid gender eligibility.");
  if (!startDate || !endDate) return fail("Enter both a start date and an end date.");
  if (endDate <= startDate) return fail("The season must end after it starts.");
  if (feeCents === null) return fail("Team fee must be zero or more.");
  if (dropInFeeCents === null) return fail("Drop-in fee must be zero or more.");
  if (nightSignupEnabled && format === "INTER_CLUB") return fail("Single-night sign-ups are not available for inter-club leagues.");
  if (![1, 3, 5].includes(bestOf)) return fail("Best-of must be 1, 3 or 5.");
  if (!Number.isInteger(gamesTo) || gamesTo < 5 || gamesTo > 21) return fail("Games to must be between 5 and 21.");
  if (!Number.isInteger(winBy) || winBy < 1 || winBy > 5) return fail("Win by must be between 1 and 5.");
  if (pointsCap !== null && (!Number.isInteger(pointsCap) || pointsCap < gamesTo || pointsCap > 40)) return fail("Points cap must be a whole number at or above the target score, or blank.");
  if (!city || state.length < 2) return fail("City and state are required.");

  const data = {
    name, summary, description, format, gender, skillLevel, startDate, endDate, regClosesAt,
    feeCents, bestOf, gamesTo, winBy, pointsCap, venueName, city, state, waiverRequired, passFees,
    nightSignupEnabled: nightSignupEnabled && format !== "INTER_CLUB", dropInFeeCents,
    ...(duprOn ? { duprSubmit, duprMatchType, duprPremiumOnly } : {}),
  };

  try {
    if (leagueId) {
      const existing = await prisma.league.findUnique({ where: { id: leagueId }, include: { divisions: { select: { teamSize: true } }, _count: { select: { registrations: true } } } });
      if (!existing) return fail("League not found.");
      await assertCanManageLeague(user, existing);
      if (format === "SINGLES" && existing.divisions.some((d) => d.teamSize !== 1)) {
        return fail("This league has divisions with more than one player per team. Change those divisions to 1 player first, or keep the Fixed-team or Inter-club format.");
      }
      if ((format === "FIXED_DOUBLES" || format === "INTER_CLUB") && existing.divisions.some((d) => d.teamSize === 1)) {
        return fail("This league has singles divisions (1-player teams). Change those divisions to 2 or more players first, or choose the Singles league format.");
      }
      if (format === "INTER_CLUB" && existing.format !== "INTER_CLUB" && existing._count.registrations > 0) {
        return fail("This league already has entries, so it cannot change to an inter-club league. Create a new inter-club league instead.");
      }
      await prisma.league.update({
        where: { id: leagueId },
        data: user.role === "PLATFORM_ADMIN" ? { ...data, isFeatured } : data,
      });
      bust();
      return ok("League details saved.");
    }
    if (!clubId) return fail("Choose the host club.");
    await assertClubArea(user, clubId, "leagues");
    const slug = await uniqueLeagueSlug(name);
    const created = await prisma.league.create({
      data: { ...data, clubId, slug, status: "DRAFT", commissionerId: format === "INTER_CLUB" ? user.id : null, isFeatured: user.role === "PLATFORM_ADMIN" ? isFeatured : false },
    });
    bust();
    redirect(`/manage/leagues/${created.id}/divisions?notice=` + encodeURIComponent("League created. Add a division, then publish it."));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) return fail(error.message);
    console.error("saveLeagueAction", error);
    return fail("Could not save the league.");
  }
}

export async function setLeagueStatusAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const leagueId = String(formData.get("leagueId") || "");
  const status = String(formData.get("status") || "");
  const allowed = ["DRAFT", "PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS", "COMPLETED", "CANCELLED"];
  if (!allowed.includes(status)) return fail("Choose a valid status.");
  try {
    const league = await prisma.league.findUnique({
      where: { id: leagueId },
      include: { _count: { select: { divisions: true } } },
    });
    if (!league) return fail("League not found.");
    await assertCanManageLeague(user, league);
    if (status === "PUBLISHED") {
      if (league._count.divisions === 0) return fail("Add at least one division before publishing.");
      if (league.endDate < new Date(new Date().toDateString())) return fail("This season's end date is already in the past.");
    }
    if (status === "DRAFT" && league.status !== "DRAFT") {
      const entries = await prisma.leagueRegistration.count({ where: { leagueId, status: { not: "CANCELLED" } } });
      if (entries > 0) return fail("This league already has entries. Close registration or cancel it instead of returning to draft.");
    }
    const matchCount = await prisma.match.count({ where: { leagueId } });
    if (status === "IN_PROGRESS" && league.status !== "COMPLETED" && matchCount === 0) {
      return fail("Generate at least one division schedule before marking the season in progress.");
    }
    if (status === "COMPLETED") {
      if (matchCount === 0) return fail("Generate and play at least one match before completing the season.");
      const unfinished = await prisma.match.count({ where: { leagueId, status: { in: ["SCHEDULED", "IN_PROGRESS"] } } });
      if (unfinished > 0) return fail(`There are still ${unfinished} unfinished match${unfinished === 1 ? "" : "es"} on the schedule. Complete or cancel them first.`);
    }

    await prisma.league.update({ where: { id: leagueId }, data: { status } });
    if (status === "COMPLETED") {
      await prisma.leagueSession.updateMany({ where: { leagueId, status: { in: ["SCHEDULED", "IN_PROGRESS"] } }, data: { status: "COMPLETED" } });
    }
    if (status === "CANCELLED") {
      await prisma.leagueSession.updateMany({ where: { leagueId, status: { in: ["SCHEDULED", "IN_PROGRESS"] } }, data: { status: "CANCELLED" } });
    }

    const recipients = await prisma.leagueRegistration.findMany({
      where: { leagueId, status: { in: ["CONFIRMED", "WAITLISTED"] } },
      select: { userId: true },
    });
    const messages: Record<string, { title: string; body: string }> = {
      PUBLISHED: { title: `${league.name} is open`, body: "Team registration is now open for the new season." },
      REGISTRATION_CLOSED: { title: "League registration closed", body: `Registration for ${league.name} is closed. Schedules are next.` },
      IN_PROGRESS: { title: `${league.name} has started`, body: "The season is underway. Check the schedule and standings each week." },
      COMPLETED: { title: `${league.name} is final`, body: "The season is complete. Final standings and results are posted." },
      CANCELLED: { title: `${league.name} was cancelled`, body: "The organizer cancelled this season. Contact the club about refunds." },
    };
    if (messages[status] && recipients.length > 0) {
      await prisma.notification.createMany({
        data: [...new Set(recipients.map((r) => r.userId))].map((userId) => ({
          userId, type: "SCHEDULE", title: messages[status].title, body: messages[status].body,
          link: `/leagues/${league.slug}?tab=${status === "IN_PROGRESS" || status === "COMPLETED" ? "standings" : "overview"}`,
        })),
      });
    }
    bust();
    return ok(`Status changed to ${status.replaceAll("_", " ").toLowerCase()}.${recipients.length && messages[status] ? ` ${recipients.length} participant${recipients.length === 1 ? "" : "s"} notified.` : ""}`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("setLeagueStatusAction", error);
    return fail("Could not change the league status.");
  }
}

export async function deleteLeagueAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const leagueId = String(formData.get("leagueId") || "");
  try {
    const league = await prisma.league.findUnique({
      where: { id: leagueId },
      include: { _count: { select: { registrations: true, matches: true } } },
    });
    if (!league) redirect("/manage/leagues?error=League%20not%20found.");
    await assertCanManageLeague(user, league);
    if (!["DRAFT", "CANCELLED"].includes(league.status)) {
      redirect("/manage/leagues?error=" + encodeURIComponent("Only draft or cancelled leagues can be deleted. Cancel it first, or keep it as history."));
    }
    if (league._count.matches > 0) redirect("/manage/leagues?error=" + encodeURIComponent("This league has match history and cannot be deleted."));
    await prisma.league.delete({ where: { id: leagueId } });
    bust();
    redirect("/manage/leagues?notice=" + encodeURIComponent(`Deleted ${league.name}.`));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) redirect("/manage/leagues?error=" + encodeURIComponent(error.message));
    console.error("deleteLeagueAction", error);
    redirect("/manage/leagues?error=" + encodeURIComponent("Could not delete the league."));
  }
}

/* ----------------------------- League divisions --------------------------- */

export async function saveLeagueDivisionAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const leagueId = String(formData.get("leagueId") || "");
  const divisionId = String(formData.get("divisionId") || "");
  const name = String(formData.get("name") || "").trim().slice(0, 80);
  const description = String(formData.get("description") || "").trim().slice(0, 400) || null;
  const teamSize = Number(formData.get("teamSize") || 2);
  const maxTeams = Number(formData.get("maxTeams") || 12);
  const finalsTeams = Number(formData.get("finalsTeams") || 0);
  const bronzeMatch = finalsTeams === 4 && formData.get("bronzeMatch") === "on";
  const tieFormat = String(formData.get("tieFormat") || "STANDARD");
  let tieGames = Number(formData.get("tieGames") || 0);
  const ratingMinRaw = String(formData.get("ratingMin") || "").trim();
  const ratingMaxRaw = String(formData.get("ratingMax") || "").trim();
  const ratingMin = ratingMinRaw === "" ? null : Number(ratingMinRaw);
  const ratingMax = ratingMaxRaw === "" ? null : Number(ratingMaxRaw);
  if (name.length < 2) return fail("Division name must be at least 2 characters.");
  if (![1, 2, 3, 4].includes(teamSize)) return fail("Team size must be between 1 and 4 players.");
  if (!Number.isInteger(maxTeams) || maxTeams < 2 || maxTeams > 64) return fail("Maximum teams must be between 2 and 64.");
  if (![0, 2, 4].includes(finalsTeams)) return fail("Finals must be off, top 2 or top 4.");
  if (finalsTeams > maxTeams) return fail("Maximum teams must be at least the number of finals teams.");
  if (!["STANDARD", "CUSTOM_TEAM", "MILP_V4"].includes(tieFormat)) return fail("Choose a valid match format.");
  if (tieFormat === "CUSTOM_TEAM") {
    if (![1, 3, 5, 7].includes(tieGames)) return fail("A custom team tie needs 1, 3, 5 or 7 games per tie.");
    if (teamSize < 2) return fail("Team ties need at least 2 players per team (two players per side in each game).");
  } else {
    tieGames = 0;
  }
  if (tieFormat === "MILP_V4") {
    if (teamSize !== 4) return fail("MiLP v4 needs 4-player teams. Set team size to 4 (two men and two women).");
  }
  if ((ratingMin !== null && !Number.isFinite(ratingMin)) || (ratingMax !== null && !Number.isFinite(ratingMax))) {
    return fail("Rating limits must be numbers.");
  }
  if (ratingMin !== null && (ratingMin < RATING_LIMITS.min || ratingMin > RATING_LIMITS.max)) {
    return fail(`Minimum team rating must be between ${RATING_LIMITS.min.toFixed(2)} and ${RATING_LIMITS.max.toFixed(2)}.`);
  }
  if (ratingMax !== null && (ratingMax < RATING_LIMITS.min || ratingMax > RATING_LIMITS.max)) {
    return fail(`Maximum team rating must be between ${RATING_LIMITS.min.toFixed(2)} and ${RATING_LIMITS.max.toFixed(2)}.`);
  }
  if (ratingMin !== null && ratingMax !== null && ratingMin > ratingMax) return fail("Minimum team rating cannot be above the maximum team rating.");

  try {
    const league = await prisma.league.findUnique({ where: { id: leagueId } });
    if (!league) return fail("League not found.");
    await assertCanManageLeague(user, league);
    if (league.format === "SINGLES" && teamSize !== 1) return fail("A singles league needs 1-player teams. Change the league format to Fixed-team league or Inter-club league to use larger teams.");
    if ((league.format === "FIXED_DOUBLES" || league.format === "INTER_CLUB") && teamSize === 1) return fail(league.format === "INTER_CLUB" ? "This is an inter-club league. Use 2 to 4 players per team, or change the league format to Singles league." : "This is a fixed-team league. Use 2 to 4 players per team, or change the league format to Singles league.");
    if (divisionId) {
      const division = await prisma.leagueDivision.findUnique({
        where: { id: divisionId },
        include: { _count: { select: { registrations: { where: { status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } } }, teams: true, matches: true } } },
      });
      if (!division || division.leagueId !== leagueId) return fail("Division not found in this league.");
      if (maxTeams < division._count.registrations) return fail(`There are already ${division._count.registrations} active entries, so max teams cannot go lower.`);
      if (division._count.matches > 0 && teamSize !== division.teamSize) return fail("A schedule already exists; reset it before changing team size.");
      if (division._count.teams > 0 && teamSize !== division.teamSize) return fail("Teams already exist in this division, so team size cannot change.");
      if (division._count.matches > 0 && (tieFormat !== division.tieFormat || tieGames !== division.tieGames)) {
        return fail("A schedule already exists; reset it before changing the match format.");
      }
      const playoffBracket = await prisma.bracket.count({ where: { leagueDivisionId: divisionId, stage: "PLAYOFF" } });
      if (playoffBracket > 0 && (finalsTeams !== division.finalsTeams || bronzeMatch !== division.bronzeMatch)) {
        return fail("Playoff matches already exist. Reset the playoffs before changing finals settings.");
      }
      // A rating range must not leave an existing full roster outside it.
      if (ratingMin !== null || ratingMax !== null) {
        const category = ratingDisciplineForLeague(league.format);
        const disc = disciplineLabel(category);
        const teams = await prisma.team.findMany({
          where: { leagueDivisionId: divisionId, status: "ACTIVE" },
          include: {
            members: {
              include: {
                user: {
                  select: {
                    firstName: true,
                    lastName: true,
                    profile: { select: { duprDoubles: true, duprSingles: true } },
                    duprConnection: { select: { doublesRating: true, singlesRating: true } },
                  },
                },
              },
            },
          },
        });
        for (const team of teams) {
          const players = rosterPlayers(team.members);
          if (players.length < division.teamSize) continue;
          const label = team.name || players.map((m) => m.user.lastName).join(" / ") || "Team";
          const average = teamAverageRating(players.map((m) => disciplineRating({ dupr: m.user.duprConnection, profile: m.user.profile }, category)));
          if (average == null) {
            return fail(`${label} has a player without a connected DUPR ${disc} rating. Ask them to connect their DUPR account or remove that team before setting a rating range.`);
          }
          const rangeError = ratingRangeError(average, ratingMin, ratingMax, ratingSubject(division.teamSize));
          if (rangeError) return fail(`${label}: ${rangeError} Change that team or the range first.`);
        }
      }
      await prisma.leagueDivision.update({ where: { id: divisionId }, data: { name, description, teamSize, maxTeams, finalsTeams, bronzeMatch, tieFormat, tieGames, ratingMin, ratingMax } });
      bust();
      return ok("Division saved.");
    }
    const maxSort = await prisma.leagueDivision.aggregate({ where: { leagueId }, _max: { sortOrder: true } });
    await prisma.leagueDivision.create({ data: { leagueId, name, description, teamSize, maxTeams, finalsTeams, bronzeMatch, tieFormat, tieGames, ratingMin, ratingMax, sortOrder: (maxSort._max.sortOrder ?? 0) + 1 } });
    bust();
    return ok("Division added.");
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("saveLeagueDivisionAction", error);
    return fail("Could not save the division.");
  }
}

export async function deleteLeagueDivisionAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const divisionId = String(formData.get("divisionId") || "");
  const leagueId = String(formData.get("leagueId") || "");
  const base = `/manage/leagues/${leagueId}/divisions`;
  try {
    const division = await prisma.leagueDivision.findUnique({
      where: { id: divisionId },
      include: { league: true, _count: { select: { teams: true, matches: true, registrations: true } } },
    });
    if (!division || division.leagueId !== leagueId) redirect(`${base}?error=Division%20not%20found.`);
    await assertCanManageLeague(user, division.league);
    if (division._count.matches > 0) redirect(`${base}?error=` + encodeURIComponent("This division has scheduled matches. Reset the schedule first."));
    if (division._count.teams > 0 || division._count.registrations > 0) {
      redirect(`${base}?error=` + encodeURIComponent("This division still has teams or entries. Withdraw them before deleting it."));
    }
    await prisma.leagueDivision.delete({ where: { id: divisionId } });
    bust();
    redirect(`${base}?notice=` + encodeURIComponent(`Deleted ${division.name}.`));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) redirect(`${base}?error=` + encodeURIComponent(error.message));
    console.error("deleteLeagueDivisionAction", error);
    redirect(`${base}?error=` + encodeURIComponent("Could not delete the division."));
  }
}

/* -------------------------------- Sessions -------------------------------- */

export async function saveSessionAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const leagueId = String(formData.get("leagueId") || "");
  const sessionId = String(formData.get("sessionId") || "");
  const name = String(formData.get("name") || "").trim().slice(0, 80);
  const sessionNumber = Number(formData.get("sessionNumber") || 0);
  const date = parseDateOnly(String(formData.get("date") || ""));
  const startTime = String(formData.get("startTime") || "").trim() || null;
  const endTime = String(formData.get("endTime") || "").trim() || null;
  const venue = String(formData.get("venue") || "").trim().slice(0, 120) || null;
  const notes = String(formData.get("notes") || "").trim().slice(0, 400) || null;
  const status = ["SCHEDULED", "IN_PROGRESS", "COMPLETED", "CANCELLED"].includes(String(formData.get("status"))) ? String(formData.get("status")) : "SCHEDULED";

  if (name.length < 2) return fail("Session name must be at least 2 characters.");
  if (!Number.isInteger(sessionNumber) || sessionNumber < 1 || sessionNumber > 200) return fail("Session number must be a whole number between 1 and 200.");
  if (!date) return fail("Pick a date for the session.");
  const timeRe = /^\d{2}:\d{2}$/;
  if (startTime && !timeRe.test(startTime)) return fail("Start time must look like 18:30.");
  if (endTime && !timeRe.test(endTime)) return fail("End time must look like 21:00.");
  if (startTime && endTime && endTime <= startTime) return fail("The session must end after it starts.");

  try {
    const league = await prisma.league.findUnique({ where: { id: leagueId } });
    if (!league) return fail("League not found.");
    await assertCanManageLeague(user, league);
    const clash = await prisma.leagueSession.findFirst({
      where: { leagueId, sessionNumber, ...(sessionId ? { id: { not: sessionId } } : {}) },
    });
    if (clash) return fail(`Session number ${sessionNumber} is already used by ${clash.name}.`);
    if (sessionId) {
      const session = await prisma.leagueSession.findUnique({ where: { id: sessionId } });
      if (!session || session.leagueId !== leagueId) return fail("Session not found in this league.");
      await prisma.leagueSession.update({
        where: { id: sessionId },
        data: { name, sessionNumber, date, startTime, endTime, venue, notes, status },
      });
    } else {
      await prisma.leagueSession.create({
        data: { leagueId, name, sessionNumber, date, startTime, endTime, venue, notes, status },
      });
    }
    bust();
    return ok(sessionId ? "Session saved." : "Session added.");
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("saveSessionAction", error);
    return fail("Could not save the session.");
  }
}

export async function deleteSessionAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const sessionId = String(formData.get("sessionId") || "");
  const leagueId = String(formData.get("leagueId") || "");
  const base = `/manage/leagues/${leagueId}/sessions`;
  try {
    const session = await prisma.leagueSession.findUnique({
      where: { id: sessionId },
      include: { league: true, _count: { select: { matches: true } } },
    });
    if (!session || session.leagueId !== leagueId) redirect(`${base}?error=Session%20not%20found.`);
    await assertCanManageLeague(user, session.league);
    if (session._count.matches > 0) {
      redirect(`${base}?error=` + encodeURIComponent("This session has matches assigned. Move or delete those matches before deleting the session."));
    }
    await prisma.leagueSession.delete({ where: { id: sessionId } });
    bust();
    redirect(`${base}?notice=` + encodeURIComponent(`Deleted ${session.name}.`));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) redirect(`${base}?error=` + encodeURIComponent(error.message));
    console.error("deleteSessionAction", error);
    redirect(`${base}?error=` + encodeURIComponent("Could not delete the session."));
  }
}

/* --------------------------- Night substitutes --------------------------- */

/** Set the substitute player for one team at one league session (one sub per team per night). */
export async function addSessionSubAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const leagueId = String(formData.get("leagueId") || "");
  const sessionId = String(formData.get("sessionId") || "");
  const teamId = String(formData.get("teamId") || "");
  const playerQuery = String(formData.get("player") || "").trim().toLowerCase().replace(/^@/, "");
  if (!playerQuery) return fail("Enter the substitute's username or email.");

  try {
    const league = await prisma.league.findUnique({ where: { id: leagueId } });
    if (!league) return fail("League not found.");
    await assertCanManageLeague(user, league);
    const session = await prisma.leagueSession.findUnique({ where: { id: sessionId } });
    if (!session || session.leagueId !== leagueId) return fail("Session not found in this league.");
    if (session.status === "CANCELLED") return fail("This session is cancelled. Pick another night.");
    const team = await prisma.team.findUnique({
      where: { id: teamId },
      include: { leagueDivision: { select: { leagueId: true } }, members: { select: { userId: true } } },
    });
    if (!team || team.leagueDivision?.leagueId !== leagueId) return fail("Team not found in this league.");
    const player = await prisma.user.findFirst({
      where: { isActive: true, OR: [{ username: playerQuery }, { email: playerQuery }] },
      select: { id: true, firstName: true, lastName: true },
    });
    if (!player) return fail("We could not find a player with that username or email. Ask them to create a free account first.");
    if (team.members.some((m) => m.userId === player.id)) return fail(`${player.firstName} is already on that team's roster.`);
    // DUPR+ members only: a substitute also plays in the event, so they need PREMIUM_L1.
    if (league.duprPremiumOnly) {
      const gate = await checkDuprPremiumPlayers([{ userId: player.id, name: `${player.firstName} ${player.lastName}`.trim() }]);
      if (!gate.ok) return fail(gate.message);
    }
    // Events that send results to DUPR: a substitute also plays in the event, so they need BASIC_L1.
    if (league.duprSubmit) {
      const gate = await checkDuprBasicPlayers([{ userId: player.id, name: `${player.firstName} ${player.lastName}`.trim() }]);
      if (!gate.ok) return fail(gate.message);
    }
    const existing = await prisma.leagueSessionSub.findUnique({ where: { sessionId_teamId: { sessionId, teamId } } });
    await prisma.leagueSessionSub.upsert({
      where: { sessionId_teamId: { sessionId, teamId } },
      create: { leagueId, sessionId, teamId, userId: player.id, createdById: user.id },
      update: { userId: player.id, createdById: user.id },
    });
    if (!existing || existing.userId !== player.id) {
      await prisma.notification.create({
        data: {
          userId: player.id, type: "SCHEDULE", title: "You're subbing a league night",
          body: `${player.firstName}, you are the substitute for ${team.name || "a team"} in ${league.name} · ${session.name} on ${fmtDate(session.date, "long")}.`,
          link: "/my-leagues",
        },
      });
    }
    bust();
    return ok(existing && existing.userId === player.id ? "Substitute saved." : `Substitute set for ${session.name}.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("addSessionSubAction", error);
    return fail("Could not save the substitute.");
  }
}

export async function removeSessionSubAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const subId = String(formData.get("subId") || "");
  const leagueId = String(formData.get("leagueId") || "");
  const base = `/manage/leagues/${leagueId}/sessions`;
  try {
    const sub = await prisma.leagueSessionSub.findUnique({ where: { id: subId }, include: { league: true, session: { select: { name: true } } } });
    if (!sub || sub.leagueId !== leagueId) redirect(`${base}?error=Substitute%20not%20found.`);
    await assertCanManageLeague(user, sub.league);
    await prisma.leagueSessionSub.delete({ where: { id: subId } });
    bust();
    redirect(`${base}?notice=` + encodeURIComponent(`Removed the substitute for ${sub.session.name}.`));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) redirect(`${base}?error=` + encodeURIComponent(error.message));
    console.error("removeSessionSubAction", error);
    redirect(`${base}?error=` + encodeURIComponent("Could not remove the substitute."));
  }
}
