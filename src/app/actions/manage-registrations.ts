"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { closeStripeCheckout, createPendingPayment, fulfillPayment, refundPayment } from "@/lib/payments";
import {
  planTeamRemoval,
  promoteNextLeagueWaitlist,
  promoteNextTournamentWaitlist,
  removeTeamFromDrawOrSchedule,
  cancelledEntryMessage,
  paymentOutcomeNote,
  settleCancelledEntryPayment,
  teamRemovalBlockedMessage,
} from "@/lib/registration-admin";
import { AppError, assertCanManageLeague, assertCanManageTournament } from "@/lib/rbac";
import { fail, ok, type ActionState } from "@/lib/action-state";
import { money } from "@/lib/format";
import { buildQuote, refundCentsFor, refundRuleAt } from "@/lib/pricing";
import { nightSignupRefundPercent, nightStartDate } from "@/lib/night-signup";
import { rulesAcceptanceText } from "@/lib/policies";
import { refundPolicySnapshotText } from "@/lib/refunds";
import { disciplineLabel, disciplineRating, ratingDisciplineForLeague, ratingRangeError, ratingSubject, teamAverageRating, type RatingDiscipline } from "@/lib/ratings";
import { checkDuprBasicPlayers, checkDuprPremiumPlayers } from "@/lib/dupr-server";

function bust() {
  revalidatePath("/", "layout");
}

async function findUser(query: string) {
  const value = query.trim().toLowerCase().replace(/^@/, "");
  if (!value) return null;
  return prisma.user.findFirst({
    where: { OR: [{ username: value }, { email: value }] },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      isActive: true,
      username: true,
      profile: { select: { duprDoubles: true, duprSingles: true } },
      duprConnection: { select: { doublesRating: true, singlesRating: true } },
    },
  });
}

/* --------------------------- Tournament entries --------------------------- */

export async function confirmTournamentRegAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const regId = String(formData.get("regId") || "");
  try {
    const reg = await prisma.tournamentRegistration.findUnique({
      where: { id: regId },
      include: { tournament: true, division: true, payment: true, user: true },
    });
    if (!reg) return fail("Registration not found.");
    await assertCanManageTournament(user, reg.tournament);
    if (reg.status === "CANCELLED") return fail("This entry was cancelled. Add a new entry instead.");
    if (reg.status === "CONFIRMED") return fail("This entry is already confirmed.");
    const active = await prisma.tournamentRegistration.count({
      where: { divisionId: reg.divisionId, status: { in: ["CONFIRMED", "PENDING_PAYMENT"] }, id: { not: reg.id } },
    });
    if (active >= reg.division.maxTeams) return fail("The division is full. Raise the maximum teams or cancel an entry first.");

    if (reg.payment && reg.payment.status === "PENDING" && reg.status === "PENDING_PAYMENT") {
      // Close any open card checkout first, so the player cannot also pay by card after this entry is confirmed.
      const closed = await closeStripeCheckout(reg.payment);
      if (closed === "paid") {
        bust();
        return ok(`${reg.user.firstName} ${reg.user.lastName} confirmed. The card payment completed online just now.`);
      }
      await fulfillPayment(reg.payment.id, { provider: "MANUAL", method: "MANUAL" });
      bust();
      return ok(`${reg.user.firstName} ${reg.user.lastName} confirmed. Payment recorded as received offline.`);
    }
    await prisma.$transaction([
      prisma.tournamentRegistration.update({ where: { id: reg.id }, data: { status: "CONFIRMED" } }),
      prisma.team.update({ where: { id: reg.teamId }, data: { status: "ACTIVE" } }),
      prisma.notification.create({
        data: {
          userId: reg.userId, type: "REGISTRATION", title: "Entry confirmed",
          body: `Your place in ${reg.tournament.name} · ${reg.division.name} is confirmed.`,
          link: "/my-tournaments",
        },
      }),
    ]);
    bust();
    return ok(`${reg.user.firstName} ${reg.user.lastName} confirmed.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("confirmTournamentRegAction", error);
    return fail("Could not confirm that entry.");
  }
}

export async function cancelTournamentRegAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const regId = String(formData.get("regId") || "");
  const withRefund = formData.get("refund") === "on";
  try {
    const reg = await prisma.tournamentRegistration.findUnique({
      where: { id: regId },
      include: { tournament: { include: { priceTiers: true } }, division: true, payment: true, user: true },
    });
    if (!reg) return fail("Registration not found.");
    await assertCanManageTournament(user, reg.tournament);
    if (reg.status === "CANCELLED") return fail("This entry is already cancelled.");
    const plan = await planTeamRemoval("tournament", reg.divisionId, reg.teamId);
    if (!plan.ok) return fail(teamRemovalBlockedMessage(plan.reason, "The entry cannot be cancelled."));

    const refundPercent = refundRuleAt(reg.tournament.priceTiers, new Date()).percent;
    const outcome = await settleCancelledEntryPayment(reg.payment, withRefund, refundPercent);
    await prisma.$transaction([
      prisma.tournamentRegistration.update({ where: { id: reg.id }, data: { status: "CANCELLED" } }),
      prisma.team.update({ where: { id: reg.teamId }, data: { status: "WITHDRAWN" } }),
      prisma.notification.create({
        data: {
          userId: reg.userId, type: "REGISTRATION", title: "Entry cancelled",
          body: `${reg.tournament.name} · ${reg.division.name}: your entry was cancelled${paymentOutcomeNote(outcome)}.`,
          link: "/my-tournaments",
        },
      }),
    ]);
    const drawNote = await removeTeamFromDrawOrSchedule("tournament", reg.divisionId, reg.teamId, plan.mode);
    const promotedId = await promoteNextTournamentWaitlist(reg.divisionId);
    bust();
    return ok(`${cancelledEntryMessage("Entry", outcome)}${promotedId ? " The first waitlisted team was offered the spot." : ""}${drawNote}`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("cancelTournamentRegAction", error);
    return fail("Could not cancel that entry. If it was paid through Stripe, check that refunds are configured.");
  }
}

/**
 * Refund the paid entry of a cancelled tournament team whose earlier refund failed (the payment went
 * back to paid), or a payment the organizer chose to keep. Uses the refund share saved when the
 * entry was cancelled, or else the current price tier rule.
 */
export async function refundCancelledTournamentRegAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const regId = String(formData.get("regId") || "");
  try {
    const reg = await prisma.tournamentRegistration.findUnique({
      where: { id: regId },
      include: { tournament: { include: { priceTiers: true } }, division: true, payment: true, user: true },
    });
    if (!reg) return fail("Registration not found.");
    await assertCanManageTournament(user, reg.tournament);
    if (reg.status !== "CANCELLED") return fail("This entry is not cancelled. Cancel the entry to refund its payment.");
    const payment = reg.payment;
    if (!payment) return fail("This entry has no payment to refund.");
    if (payment.status !== "PAID") return fail("This payment is not waiting for a refund.");

    const rule = refundRuleAt(reg.tournament.priceTiers, new Date());
    const percent = payment.refundPercent ?? rule.percent;
    const refundCents = refundCentsFor(payment.amountCents, percent);
    if (refundCents <= 0) return fail(`No refund is due: the ${rule.tierLabel ?? "current"} refund rule gives ${percent}% back.`);

    const done = await refundPayment(payment.id, refundCents, percent);
    const full = done >= payment.amountCents;
    await prisma.notification.create({
      data: {
        userId: reg.userId,
        type: "REGISTRATION",
        title: "Refund sent",
        body: `${reg.tournament.name} · ${reg.division.name}: ${full ? `your payment of ${money(done)} was refunded in full` : `${money(done)} of ${money(payment.amountCents)} was refunded to you`}.`,
        link: "/my-tournaments",
      },
    });
    bust();
    return ok(full ? `Refund complete. ${money(done)} went back to the payer.` : `Part refund complete. ${money(done)} (${percent}% of ${money(payment.amountCents)}) went back to the payer.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("refundCancelledTournamentRegAction", error);
    return fail("Could not refund that payment. Check the Stripe connection and try again.");
  }
}

export async function promoteTournamentWaitlistAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const divisionId = String(formData.get("divisionId") || "");
  try {
    const division = await prisma.division.findUnique({ where: { id: divisionId }, include: { tournament: true } });
    if (!division) return fail("Division not found.");
    await assertCanManageTournament(user, division.tournament);
    const active = await prisma.tournamentRegistration.count({
      where: { divisionId, status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } },
    });
    if (active >= division.maxTeams) return fail("The division is still full. Cancel or withdraw an entry first.");
    const promoted = await promoteNextTournamentWaitlist(divisionId);
    if (!promoted) return fail("There are no waitlisted teams in this division.");
    bust();
    const feeCents = division.tournament.registrationFeeCents + division.entryFeeCents;
    return ok(
      feeCents > 0
        ? "The next waitlisted team was offered the spot and notified."
        : "The next waitlisted team was moved off the waitlist and confirmed.",
    );
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("promoteTournamentWaitlistAction", error);
    return fail("Could not promote a waitlisted team.");
  }
}

export async function addTournamentEntryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const tournamentId = String(formData.get("tournamentId") || "");
  const divisionId = String(formData.get("divisionId") || "");
  const query = String(formData.get("player") || "");
  const partnerQuery = String(formData.get("partner") || "");
  const teamName = String(formData.get("teamName") || "").trim().slice(0, 60) || null;
  try {
    const tournament = await prisma.tournament.findUnique({ where: { id: tournamentId } });
    if (!tournament) return fail("Tournament not found.");
    await assertCanManageTournament(user, tournament);
    const division = await prisma.division.findUnique({ where: { id: divisionId } });
    if (!division || division.tournamentId !== tournamentId) return fail("Choose a division from this tournament.");
    const player = await findUser(query);
    if (!player) return fail("No player account matches that username or email. Ask them to sign up first.");
    if (!player.isActive) return fail("That player account is deactivated.");
    const existing = await prisma.tournamentRegistration.findUnique({
      where: { divisionId_userId: { divisionId, userId: player.id } },
    });
    if (existing) return fail(`${player.firstName} ${player.lastName} already has an entry in this division.`);
    let partner: Awaited<ReturnType<typeof findUser>> = null;
    if (division.teamSize > 1 && partnerQuery.trim()) {
      partner = await findUser(partnerQuery);
      if (!partner) return fail("No player account matches the partner's username or email.");
      if (partner.id === player.id) return fail("A player cannot be their own partner.");
      const partnerReg = await prisma.tournamentRegistration.findUnique({
        where: { divisionId_userId: { divisionId, userId: partner.id } },
      });
      if (partnerReg) return fail(`${partner.firstName} ${partner.lastName} already has an entry in this division.`);
    }
    // DUPR+ members only: the player and partner need PREMIUM_L1 (stale checks refresh first).
    if (tournament.duprPremiumOnly) {
      const gate = await checkDuprPremiumPlayers([
        { userId: player.id, name: `${player.firstName} ${player.lastName}`.trim() },
        ...(partner ? [{ userId: partner.id, name: `${partner.firstName} ${partner.lastName}`.trim() }] : []),
      ]);
      if (!gate.ok) return fail(gate.message);
    }
    // Events that send results to DUPR: the player and partner need BASIC_L1 (checked when DUPR is on).
    if (tournament.duprSubmit) {
      const gate = await checkDuprBasicPlayers([
        { userId: player.id, name: `${player.firstName} ${player.lastName}`.trim() },
        ...(partner ? [{ userId: partner.id, name: `${partner.firstName} ${partner.lastName}`.trim() }] : []),
      ]);
      if (!gate.ok) return fail(gate.message);
    }
    // Skill / rating range for the division, from connected official DUPR ratings. A player with
    // a partner is checked on the team average; a solo player or a player waiting for a partner
    // is checked on their own rating.
    if (division.skillMin != null || division.skillMax != null) {
      const category: RatingDiscipline = division.category === "SINGLES" ? "SINGLES" : "DOUBLES";
      const disc = disciplineLabel(category);
      const playerRating = disciplineRating({ dupr: player.duprConnection, profile: player.profile }, category);
      if (playerRating == null) return fail(`${player.firstName} ${player.lastName} has no connected DUPR ${disc} rating. Ask them to connect their DUPR account, or pick another player.`);
      const partnerRating = partner ? disciplineRating({ dupr: partner.duprConnection, profile: partner.profile }, category) : null;
      if (partner && partnerRating == null) return fail(`${partner.firstName} ${partner.lastName} has no connected DUPR ${disc} rating. Ask them to connect their DUPR account, or pick another partner.`);
      const teamRating = division.teamSize > 1 && partner ? (playerRating + (partnerRating as number)) / 2 : playerRating;
      const rangeError = ratingRangeError(teamRating, division.skillMin, division.skillMax, ratingSubject(division.teamSize));
      if (rangeError) return fail(`${rangeError} Choose another player or division.`);
    }
    const activeCount = await prisma.tournamentRegistration.count({
      where: { divisionId, status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } },
    });
    if (activeCount >= division.maxTeams) return fail("The division is full. Raise max teams or promote from the waitlist instead.");

    const members = [{ userId: player.id, role: "CAPTAIN" }];
    if (partner) members.push({ userId: partner.id, role: "PARTNER" });
    const incomplete = division.teamSize > 1 && !partner;
    const team = await prisma.team.create({
      data: { name: teamName, captainId: player.id, tournamentDivisionId: divisionId, members: { create: members } },
    });
    await prisma.tournamentRegistration.create({
      data: { tournamentId, divisionId, userId: player.id, teamId: team.id, status: "CONFIRMED", notes: incomplete ? "Added by organizer" : null },
    });
    await prisma.notification.create({
      data: {
        userId: player.id, type: "REGISTRATION", title: "You were added to a tournament",
        body: `The organizer entered your team in ${tournament.name} · ${division.name}.`,
        link: "/my-tournaments",
      },
    });
    if (partner) {
      await prisma.notification.create({
        data: {
          userId: partner.id, type: "REGISTRATION", title: "You were added to a tournament team",
          body: `${player.firstName} ${player.lastName} listed you as their partner for ${tournament.name} · ${division.name}.`,
          link: "/my-tournaments",
        },
      });
    }
    bust();
    return ok(`${player.firstName} ${player.lastName} added to ${division.name} as a comped manual entry${incomplete ? " (partner still needed)" : ""}.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("addTournamentEntryAction", error);
    return fail("Could not add that manual entry.");
  }
}

/* ----------------------------- League entries ----------------------------- */

export async function confirmLeagueRegAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const regId = String(formData.get("regId") || "");
  try {
    const reg = await prisma.leagueRegistration.findUnique({
      where: { id: regId },
      include: { league: true, division: true, payment: true, user: true },
    });
    if (!reg) return fail("Registration not found.");
    await assertCanManageLeague(user, reg.league);
    if (reg.status === "CANCELLED") return fail("This entry was cancelled. Add a new entry instead.");
    if (reg.status === "CONFIRMED") return fail("This entry is already confirmed.");
    const active = await prisma.leagueRegistration.count({
      where: { divisionId: reg.divisionId, status: { in: ["CONFIRMED", "PENDING_PAYMENT"] }, id: { not: reg.id } },
    });
    if (active >= reg.division.maxTeams) return fail("The division is full. Raise the maximum teams or cancel an entry first.");

    if (reg.payment && reg.payment.status === "PENDING" && reg.status === "PENDING_PAYMENT") {
      // Close any open card checkout first, so the player cannot also pay by card after this entry is confirmed.
      const closed = await closeStripeCheckout(reg.payment);
      if (closed === "paid") {
        bust();
        return ok(`${reg.user.firstName} ${reg.user.lastName} confirmed. The card payment completed online just now.`);
      }
      await fulfillPayment(reg.payment.id, { provider: "MANUAL", method: "MANUAL" });
      bust();
      return ok(`${reg.user.firstName} ${reg.user.lastName} confirmed. Payment recorded as received offline.`);
    }
    await prisma.$transaction([
      prisma.leagueRegistration.update({ where: { id: reg.id }, data: { status: "CONFIRMED" } }),
      prisma.team.update({ where: { id: reg.teamId }, data: { status: "ACTIVE" } }),
      prisma.notification.create({
        data: {
          userId: reg.userId, type: "REGISTRATION", title: "League spot confirmed",
          body: `Your team is confirmed for ${reg.league.name} · ${reg.division.name}.`,
          link: "/my-leagues",
        },
      }),
    ]);
    bust();
    return ok(`${reg.user.firstName} ${reg.user.lastName} confirmed.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("confirmLeagueRegAction", error);
    return fail("Could not confirm that league entry.");
  }
}

export async function cancelLeagueRegAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const regId = String(formData.get("regId") || "");
  const withRefund = formData.get("refund") === "on";
  try {
    const reg = await prisma.leagueRegistration.findUnique({
      where: { id: regId },
      include: { league: { include: { priceTiers: true } }, division: true, payment: true, user: true },
    });
    if (!reg) return fail("Registration not found.");
    await assertCanManageLeague(user, reg.league);
    if (reg.status === "CANCELLED") return fail("This entry is already cancelled.");
    const plan = await planTeamRemoval("league", reg.divisionId, reg.teamId);
    if (!plan.ok) return fail(teamRemovalBlockedMessage(plan.reason, "The entry cannot be cancelled."));

    const refundPercent = refundRuleAt(reg.league.priceTiers, new Date()).percent;
    const outcome = await settleCancelledEntryPayment(reg.payment, withRefund, refundPercent);
    await prisma.$transaction([
      prisma.leagueRegistration.update({ where: { id: reg.id }, data: { status: "CANCELLED" } }),
      prisma.team.update({ where: { id: reg.teamId }, data: { status: "WITHDRAWN" } }),
      prisma.notification.create({
        data: {
          userId: reg.userId, type: "REGISTRATION", title: "League entry cancelled",
          body: `${reg.league.name} · ${reg.division.name}: your team entry was cancelled${paymentOutcomeNote(outcome)}.`,
          link: "/my-leagues",
        },
      }),
    ]);
    const scheduleNote = await removeTeamFromDrawOrSchedule("league", reg.divisionId, reg.teamId, plan.mode);
    const promotedId = await promoteNextLeagueWaitlist(reg.divisionId);
    bust();
    return ok(`${cancelledEntryMessage("League entry", outcome)}${promotedId ? " The next waitlisted team was offered the spot." : ""}${scheduleNote}`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("cancelLeagueRegAction", error);
    return fail("Could not cancel that league entry.");
  }
}

/** Refund the paid entry of a cancelled league team whose earlier refund failed, or a kept payment. */
export async function refundCancelledLeagueRegAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const regId = String(formData.get("regId") || "");
  try {
    const reg = await prisma.leagueRegistration.findUnique({
      where: { id: regId },
      include: { league: { include: { priceTiers: true } }, division: true, payment: true, user: true },
    });
    if (!reg) return fail("Registration not found.");
    await assertCanManageLeague(user, reg.league);
    if (reg.status !== "CANCELLED") return fail("This entry is not cancelled. Cancel the entry to refund its payment.");
    const payment = reg.payment;
    if (!payment) return fail("This entry has no payment to refund.");
    if (payment.status !== "PAID") return fail("This payment is not waiting for a refund.");

    const rule = refundRuleAt(reg.league.priceTiers, new Date());
    const percent = payment.refundPercent ?? rule.percent;
    const refundCents = refundCentsFor(payment.amountCents, percent);
    if (refundCents <= 0) return fail(`No refund is due: the ${rule.tierLabel ?? "current"} refund rule gives ${percent}% back.`);

    const done = await refundPayment(payment.id, refundCents, percent);
    const full = done >= payment.amountCents;
    await prisma.notification.create({
      data: {
        userId: reg.userId,
        type: "REGISTRATION",
        title: "Refund sent",
        body: `${reg.league.name} · ${reg.division.name}: ${full ? `your payment of ${money(done)} was refunded in full` : `${money(done)} of ${money(payment.amountCents)} was refunded to you`}.`,
        link: "/my-leagues",
      },
    });
    bust();
    return ok(full ? `Refund complete. ${money(done)} went back to the payer.` : `Part refund complete. ${money(done)} (${percent}% of ${money(payment.amountCents)}) went back to the payer.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("refundCancelledLeagueRegAction", error);
    return fail("Could not refund that payment. Check the Stripe connection and try again.");
  }
}

/* --------------------------- League night sign-ups --------------------------- */

/** The first picked night of a single-night sign-up (the earliest session date). */
async function nightSignupWithPicks(signupId: string) {
  return prisma.leagueNightSignup.findUnique({
    where: { id: signupId },
    include: {
      league: true,
      division: true,
      payments: { orderBy: { createdAt: "desc" }, take: 1 },
      user: true,
      picks: { include: { session: { select: { name: true, date: true, startTime: true, sessionNumber: true } } } },
    },
  });
}

function firstNightStart(picks: Array<{ session: { date: Date; startTime: string | null } }>): Date | null {
  const first = [...picks].sort((a, b) => a.session.date.getTime() - b.session.date.getTime())[0];
  return first ? nightStartDate(first.session.date, first.session.startTime) : null;
}

/**
 * Cancel a single-night sign-up. Same refund choice as a team entry: before the first picked
 * night starts the organizer can refund the payment in full (tick the box) or keep it; after that
 * no refund is due. An unpaid checkout is closed and the payment cancelled.
 */
export async function cancelLeagueNightSignupAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const signupId = String(formData.get("signupId") || "");
  const withRefund = formData.get("refund") === "on";
  try {
    const signup = await nightSignupWithPicks(signupId);
    if (!signup) return fail("Sign-up not found.");
    await assertCanManageLeague(user, signup.league);
    if (signup.status === "CANCELLED") return fail("This sign-up is already cancelled.");

    const firstStart = firstNightStart(signup.picks);
    const refundPercent = firstStart ? nightSignupRefundPercent(firstStart, new Date()) : 0;
    const outcome = await settleCancelledEntryPayment(signup.payments[0] ?? null, withRefund, refundPercent);
    const nights = signup.picks.length;
    await prisma.$transaction([
      prisma.leagueNightSignup.update({ where: { id: signup.id }, data: { status: "CANCELLED" } }),
      prisma.notification.create({
        data: {
          userId: signup.userId, type: "REGISTRATION", title: "Night sign-ups cancelled",
          body: `${signup.league.name} · ${signup.division.name}: your ${nights} single night${nights === 1 ? "" : "s"} were cancelled${paymentOutcomeNote(outcome)}.`,
          link: "/my-leagues",
        },
      }),
    ]);
    bust();
    return ok(cancelledEntryMessage("Night sign-up", outcome));
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("cancelLeagueNightSignupAction", error);
    return fail("Could not cancel that night sign-up.");
  }
}

/** Refund the payment of a cancelled night sign-up when the earlier refund failed, or the payment was kept. */
export async function refundCancelledLeagueNightSignupAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const signupId = String(formData.get("signupId") || "");
  try {
    const signup = await nightSignupWithPicks(signupId);
    if (!signup) return fail("Sign-up not found.");
    await assertCanManageLeague(user, signup.league);
    if (signup.status !== "CANCELLED") return fail("This sign-up is not cancelled. Cancel it to refund its payment.");
    const payment = signup.payments[0] ?? null;
    if (!payment) return fail("This sign-up has no payment to refund.");
    if (payment.status !== "PAID") return fail("This payment is not waiting for a refund.");

    const firstStart = firstNightStart(signup.picks);
    const rulePercent = firstStart ? nightSignupRefundPercent(firstStart, new Date()) : 0;
    const percent = payment.refundPercent ?? rulePercent;
    const refundCents = refundCentsFor(payment.amountCents, percent);
    if (refundCents <= 0) return fail("No refund is due: the first night has started, so the payment is kept.");

    const done = await refundPayment(payment.id, refundCents, percent);
    const full = done >= payment.amountCents;
    const nights = signup.picks.length;
    await prisma.notification.create({
      data: {
        userId: signup.userId,
        type: "REGISTRATION",
        title: "Refund sent",
        body: `${signup.league.name} · ${signup.division.name}: ${full ? `your payment of ${money(done)} for ${nights} single night${nights === 1 ? "" : "s"} was refunded in full` : `${money(done)} of ${money(payment.amountCents)} was refunded to you`}.`,
        link: "/my-leagues",
      },
    });
    bust();
    return ok(full ? `Refund complete. ${money(done)} went back to the payer.` : `Part refund complete. ${money(done)} (${percent}% of ${money(payment.amountCents)}) went back to the payer.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("refundCancelledLeagueNightSignupAction", error);
    return fail("Could not refund that payment. Check the Stripe connection and try again.");
  }
}

export async function promoteLeagueWaitlistAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const divisionId = String(formData.get("divisionId") || "");
  try {
    const division = await prisma.leagueDivision.findUnique({ where: { id: divisionId }, include: { league: true } });
    if (!division) return fail("Division not found.");
    await assertCanManageLeague(user, division.league);
    const active = await prisma.leagueRegistration.count({
      where: { divisionId, status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } },
    });
    if (active >= division.maxTeams) return fail("The division is still full. Cancel or withdraw an entry first.");
    const promoted = await promoteNextLeagueWaitlist(divisionId);
    if (!promoted) return fail("There are no waitlisted teams in this division.");
    bust();
    return ok(
      division.league.feeCents > 0
        ? "The next waitlisted team was offered the spot and notified."
        : "The next waitlisted team was moved off the waitlist and confirmed.",
    );
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("promoteLeagueWaitlistAction", error);
    return fail("Could not promote a waitlisted team.");
  }
}

/**
 * Inter-club league application: approve a team entered with its home club. If the league has a
 * team fee, the captain gets a checkout link and the spot is held as pending payment; otherwise
 * the entry is confirmed at once. A full division blocks approval.
 */
export async function approveLeagueApplicationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const regId = String(formData.get("regId") || "");
  try {
    const reg = await prisma.leagueRegistration.findUnique({
      where: { id: regId },
      include: { league: { include: { priceTiers: { orderBy: { endsAt: "asc" } } } }, division: true, team: { include: { club: { select: { name: true } } } }, user: true },
    });
    if (!reg) return fail("Application not found.");
    await assertCanManageLeague(user, reg.league);
    if (reg.league.format !== "INTER_CLUB") return fail("Only inter-club league applications need approval.");
    if (reg.status !== "APPLIED") return fail("This application is not waiting for review.");
    const active = await prisma.leagueRegistration.count({
      where: { divisionId: reg.divisionId, status: { in: ["CONFIRMED", "PENDING_PAYMENT"] }, id: { not: reg.id } },
    });
    if (active >= reg.division.maxTeams) return fail("The division is full. Raise the maximum teams or decline the application first.");

    const teamLabel = reg.team.name || `${reg.user.firstName} ${reg.user.lastName}`;
    const quote = buildQuote({
      regularBaseFeeCents: reg.league.feeCents,
      passFees: reg.league.passFees,
      tiers: reg.league.priceTiers,
    });
    if (quote.totalCents > 0) {
      const payment = await createPendingPayment({
        userId: reg.userId,
        purpose: "LEAGUE_REGISTRATION",
        description: `${reg.league.name} · ${reg.division.name}`,
        amountCents: quote.totalCents,
        subtotalCents: quote.subtotalCents,
        processingFeeCents: quote.processingFeeCents,
        passFees: quote.passFees,
        policyText: rulesAcceptanceText("league", reg.league.name),
        policyAcceptedAt: new Date(),
        refundPolicyText: refundPolicySnapshotText(reg.league.priceTiers),
        leagueRegistrationId: reg.id,
      });
      await prisma.$transaction([
        prisma.leagueRegistration.update({ where: { id: reg.id }, data: { status: "PENDING_PAYMENT", notes: reg.notes } }),
        prisma.team.update({ where: { id: reg.teamId }, data: { status: "ACTIVE" } }),
        prisma.notification.create({
          data: {
            userId: reg.userId, type: "REGISTRATION", title: "Application approved",
            body: `Your team ${teamLabel} was approved for ${reg.league.name} · ${reg.division.name}. Complete payment to lock in your place.`,
            link: `/checkout/${payment.id}`,
          },
        }),
      ]);
      bust();
      return ok(`${teamLabel} approved. The captain was sent a checkout link for ${money(quote.totalCents)}.`);
    }
    await prisma.$transaction([
      prisma.leagueRegistration.update({ where: { id: reg.id }, data: { status: "CONFIRMED", notes: reg.notes } }),
      prisma.team.update({ where: { id: reg.teamId }, data: { status: "ACTIVE" } }),
      prisma.notification.create({
        data: {
          userId: reg.userId, type: "REGISTRATION", title: "Application approved",
          body: `Your team ${teamLabel} is confirmed for ${reg.league.name} · ${reg.division.name}.`,
          link: "/my-leagues",
        },
      }),
    ]);
    bust();
    return ok(`${teamLabel} approved and confirmed. The captain was notified.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("approveLeagueApplicationAction", error);
    return fail("Could not approve that application.");
  }
}

/** Inter-club league application: decline a team. The captain is notified; no payment is involved. */
export async function declineLeagueApplicationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const regId = String(formData.get("regId") || "");
  try {
    const reg = await prisma.leagueRegistration.findUnique({
      where: { id: regId },
      include: { league: true, division: true, team: true, user: true },
    });
    if (!reg) return fail("Application not found.");
    await assertCanManageLeague(user, reg.league);
    if (reg.league.format !== "INTER_CLUB") return fail("Only inter-club league applications can be declined.");
    if (reg.status !== "APPLIED") return fail("This application is not waiting for review.");
    const teamLabel = reg.team.name || `${reg.user.firstName} ${reg.user.lastName}`;
    await prisma.$transaction([
      prisma.leagueRegistration.update({ where: { id: reg.id }, data: { status: "DECLINED" } }),
      prisma.team.update({ where: { id: reg.teamId }, data: { status: "WITHDRAWN" } }),
      prisma.notification.create({
        data: {
          userId: reg.userId, type: "REGISTRATION", title: "Application declined",
          body: `Your application for ${teamLabel} in ${reg.league.name} · ${reg.division.name} was declined by the commissioner.`,
          link: "/my-leagues",
        },
      }),
    ]);
    bust();
    return ok(`${teamLabel}'s application was declined. The captain was notified.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("declineLeagueApplicationAction", error);
    return fail("Could not decline that application.");
  }
}

export async function addLeagueEntryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const leagueId = String(formData.get("leagueId") || "");
  const divisionId = String(formData.get("divisionId") || "");
  const query = String(formData.get("player") || "");
  const partnerQuery = String(formData.get("partner") || "");
  const teamName = String(formData.get("teamName") || "").trim().slice(0, 60);
  try {
    const league = await prisma.league.findUnique({ where: { id: leagueId } });
    if (!league) return fail("League not found.");
    await assertCanManageLeague(user, league);
    const division = await prisma.leagueDivision.findUnique({ where: { id: divisionId } });
    if (!division || division.leagueId !== leagueId) return fail("Choose a division from this league.");
    if (!teamName) return fail("Give the manual team a name.");
    const player = await findUser(query);
    if (!player) return fail("No player account matches that username or email. Ask them to sign up first.");
    if (!player.isActive) return fail("That player account is deactivated.");
    const existing = await prisma.leagueRegistration.findUnique({
      where: { divisionId_userId: { divisionId, userId: player.id } },
    });
    if (existing) return fail(`${player.firstName} ${player.lastName} already has an entry in this division.`);

    let partner: Awaited<ReturnType<typeof findUser>> = null;
    if (division.teamSize === 2 && partnerQuery.trim()) {
      partner = await findUser(partnerQuery);
      if (!partner) return fail("No player account matches the partner's username or email.");
      if (partner.id === player.id) return fail("A player cannot be their own partner.");
      const partnerReg = await prisma.leagueRegistration.findUnique({
        where: { divisionId_userId: { divisionId, userId: partner.id } },
      });
      if (partnerReg) return fail(`${partner.firstName} ${partner.lastName} already has an entry in this division.`);
    }
    // DUPR+ members only: the player and partner need PREMIUM_L1 (stale checks refresh first).
    if (league.duprPremiumOnly) {
      const gate = await checkDuprPremiumPlayers([
        { userId: player.id, name: `${player.firstName} ${player.lastName}`.trim() },
        ...(partner ? [{ userId: partner.id, name: `${partner.firstName} ${partner.lastName}`.trim() }] : []),
      ]);
      if (!gate.ok) return fail(gate.message);
    }
    // Events that send results to DUPR: the player and partner need BASIC_L1 (checked when DUPR is on).
    if (league.duprSubmit) {
      const gate = await checkDuprBasicPlayers([
        { userId: player.id, name: `${player.firstName} ${player.lastName}`.trim() },
        ...(partner ? [{ userId: partner.id, name: `${partner.firstName} ${partner.lastName}`.trim() }] : []),
      ]);
      if (!gate.ok) return fail(gate.message);
    }
    const activeCount = await prisma.leagueRegistration.count({
      where: { divisionId, status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } },
    });
    if (activeCount >= division.maxTeams) return fail("The division is full. Raise max teams or promote from the waitlist instead.");

    // Rating range for the division: a complete roster is checked now; an incomplete one needs each player's rating.
    if (division.ratingMin != null || division.ratingMax != null) {
      const category = ratingDisciplineForLeague(league.format);
      const disc = disciplineLabel(category);
      const playerRating = disciplineRating({ dupr: player.duprConnection, profile: player.profile }, category);
      if (playerRating == null) return fail(`${player.firstName} ${player.lastName} has no connected DUPR ${disc} rating. Ask them to connect their DUPR account, or pick another player.`);
      const partnerRating = partner ? disciplineRating({ dupr: partner.duprConnection, profile: partner.profile }, category) : null;
      if (partner && partnerRating == null) return fail(`${partner.firstName} ${partner.lastName} has no connected DUPR ${disc} rating. Ask them to connect their DUPR account, or pick another partner.`);
      const complete = division.teamSize === 1 || (division.teamSize === 2 && !!partner);
      if (complete) {
        const average = teamAverageRating(partner ? [playerRating, partnerRating] : [playerRating]);
        const rangeError = average == null ? null : ratingRangeError(average, division.ratingMin, division.ratingMax, ratingSubject(division.teamSize));
        if (rangeError) return fail(`${rangeError} Choose another player or division.`);
      }
    }

    const members = [{ userId: player.id, role: "CAPTAIN" }];
    if (partner) members.push({ userId: partner.id, role: "PARTNER" });
    const incomplete = division.teamSize > 1 && !partner;
    const team = await prisma.team.create({
      data: { name: teamName, captainId: player.id, leagueDivisionId: divisionId, members: { create: members } },
    });
    await prisma.leagueRegistration.create({
      data: { leagueId, divisionId, userId: player.id, teamId: team.id, status: "CONFIRMED", notes: incomplete ? "Added by organizer" : null },
    });
    await prisma.notification.create({
      data: {
        userId: player.id, type: "REGISTRATION", title: "You were added to a league",
        body: `The organizer entered ${teamName} in ${league.name} · ${division.name}.`,
        link: "/my-leagues",
      },
    });
    if (partner) {
      await prisma.notification.create({
        data: {
          userId: partner.id, type: "REGISTRATION", title: "You were added to a league team",
          body: `${player.firstName} ${player.lastName} listed you on ${teamName} for ${league.name} · ${division.name}.`,
          link: "/my-leagues",
        },
      });
    }
    bust();
    return ok(`${teamName} added to ${division.name} as a comped manual entry${incomplete ? " (roster still needs players)" : ""}.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("addLeagueEntryAction", error);
    return fail("Could not add that manual league entry.");
  }
}
