import { prisma } from "./db";
import { generateLeagueSchedule, generateTournamentDraw } from "./draws";
import { createPendingPayment, closeStripeCheckout, isCancelledEntryPayment, refundPayment } from "./payments";
import { releaseDiscountCode } from "./pricing-server";
import { buildQuote, refundCentsFor } from "./pricing";
import { rulesAcceptanceText } from "./policies";
import { money } from "./format";
import { refundPolicySnapshotText } from "./refunds";
import { rosterPlayers } from "./roster";
import { hasSentDuprMatches } from "./dupr-server";
import { AppError } from "./rbac";

export type EntryKind = "tournament" | "league";

export type TeamRemovalPlan =
  | { ok: false; reason: "TEAM_PLAYED" | "DIVISION_STARTED" | "DUPR_SENT" }
  | { ok: true; mode: "none" | "rebuild" | "cancel" };

/**
 * Check whether a team can leave its draw or schedule (cancel entry, withdraw or disqualify).
 * - TEAM_PLAYED: the team has started or finished matches and must stay in the draw or schedule.
 * - DIVISION_STARTED: a tournament team has unplayed matches, but other matches in the division
 *   have started, so the draw cannot be rebuilt without it.
 * - DUPR_SENT: the draw or schedule would be rebuilt or deleted, but the division has a match
 *   sent to DUPR that was not removed there, so the removal is refused before any change.
 * - mode "none": the team has no unplayed matches.
 * - mode "rebuild": no match in the division has started, so rebuild the draw or schedule without the team.
 * - mode "cancel": league only; other matches have started, so cancel this team's unplayed matches.
 */
export async function planTeamRemoval(kind: EntryKind, divisionId: string, teamId: string): Promise<TeamRemovalPlan> {
  const teamMatchWhere = { OR: [{ teamAId: teamId }, { teamBId: teamId }] };
  const played = await prisma.match.count({
    where: { status: { in: ["IN_PROGRESS", "COMPLETED"] }, ...teamMatchWhere },
  });
  if (played > 0) return { ok: false, reason: "TEAM_PLAYED" };
  const scheduled = await prisma.match.count({ where: { status: "SCHEDULED", ...teamMatchWhere } });
  if (scheduled === 0) return { ok: true, mode: "none" };
  const playedWhere = { status: { in: ["IN_PROGRESS", "COMPLETED"] } };
  const divisionPlayed = await prisma.match.count({
    where: kind === "tournament" ? { divisionId, ...playedWhere } : { leagueDivisionId: divisionId, ...playedWhere },
  });
  if (divisionPlayed === 0) {
    const sent =
      kind === "tournament"
        ? await hasSentDuprMatches({ divisionId })
        : await hasSentDuprMatches({ leagueDivisionId: divisionId });
    if (sent) return { ok: false, reason: "DUPR_SENT" };
    return { ok: true, mode: "rebuild" };
  }
  return kind === "tournament" ? { ok: false, reason: "DIVISION_STARTED" } : { ok: true, mode: "cancel" };
}

async function countCompleteTeams(where: { tournamentDivisionId: string } | { leagueDivisionId: string }, teamSize: number) {
  const active = await prisma.team.findMany({
    where: { ...where, status: "ACTIVE" },
    select: { members: { select: { role: true } } },
  });
  return active.filter((t) => rosterPlayers(t.members).length >= teamSize).length;
}

/**
 * Remove a team's matches after the team left the division (team is no longer ACTIVE and
 * its entry is cancelled). Call planTeamRemoval first and pass its mode.
 * Returns a sentence to append to the action message.
 */
export async function removeTeamFromDrawOrSchedule(
  kind: EntryKind,
  divisionId: string,
  teamId: string,
  mode: "none" | "rebuild" | "cancel",
): Promise<string> {
  if (mode === "none") return "";
  if (kind === "tournament") {
    const division = await prisma.division.findUnique({ where: { id: divisionId }, select: { teamSize: true } });
    if (!division) return "";
    if (await hasSentDuprMatches({ divisionId })) {
      throw new AppError("This draw has matches sent to DUPR. Remove them on the DUPR tab first, then reset the draw.");
    }
    if ((await countCompleteTeams({ tournamentDivisionId: divisionId }, division.teamSize)) >= 2) {
      const rebuilt = await generateTournamentDraw(divisionId, { reset: true });
      return ` The draw was rebuilt without them (${rebuilt.matches} match${rebuilt.matches === 1 ? "" : "es"}).`;
    }
    await prisma.match.deleteMany({ where: { divisionId } });
    await prisma.bracket.deleteMany({ where: { divisionId } });
    return " The draw was removed because fewer than two complete teams remain.";
  }
  if (mode === "cancel") {
    await prisma.match.updateMany({
      where: { status: "SCHEDULED", OR: [{ teamAId: teamId }, { teamBId: teamId }] },
      data: { status: "CANCELLED" },
    });
    return " Unplayed matches for this team were cancelled.";
  }
  const division = await prisma.leagueDivision.findUnique({ where: { id: divisionId }, select: { teamSize: true, leagueId: true } });
  if (!division) return "";
  if (await hasSentDuprMatches({ leagueDivisionId: divisionId })) {
    throw new AppError("This schedule has matches sent to DUPR. Remove them on the DUPR tab first, then reset the schedule.");
  }
  if ((await countCompleteTeams({ leagueDivisionId: divisionId }, division.teamSize)) >= 2) {
    const rebuilt = await generateLeagueSchedule(division.leagueId, divisionId, { reset: true });
    return ` The schedule was rebuilt without them (${rebuilt.matches} match${rebuilt.matches === 1 ? "" : "es"}).`;
  }
  await prisma.match.deleteMany({ where: { leagueDivisionId: divisionId } });
  return " The schedule was removed because fewer than two complete teams remain.";
}

export type EntryPaymentOutcome = {
  /** Some or all of the payment went back to the payer. */
  refunded: boolean;
  refundedCents: number;
  /** True when the whole amount paid was refunded. */
  fullRefund: boolean;
  keptPaid: boolean;
  cancelledPending: boolean;
};

/** Error text when a team cannot leave its draw or schedule. Pass the last sentence for the action. */
export function teamRemovalBlockedMessage(reason: "TEAM_PLAYED" | "DIVISION_STARTED" | "DUPR_SENT", nextStep: string): string {
  if (reason === "DUPR_SENT") {
    return `This draw or schedule has matches sent to DUPR. Remove them on the DUPR tab first. ${nextStep}`;
  }
  return reason === "TEAM_PLAYED"
    ? `This team has already started or finished matches. ${nextStep}`
    : `Other matches in this division have already started or finished, so the draw cannot be rebuilt without this team. ${nextStep}`;
}

/** End of a cancellation notification, based on the payment outcome. */
export function paymentOutcomeNote(outcome: EntryPaymentOutcome | null): string {
  if (outcome?.refunded) return outcome.fullRefund ? " and your payment was refunded" : ` and ${money(outcome.refundedCents)} was refunded to you`;
  if (outcome?.keptPaid) return ". Contact the club about your payment";
  return "";
}

/** Alert sentence after an entry is cancelled, based on the payment outcome. */
export function cancelledEntryMessage(entryLabel: "Entry" | "League entry" | "Night sign-up", outcome: EntryPaymentOutcome | null): string {
  if (outcome?.refunded) return outcome.fullRefund ? `${entryLabel} cancelled and refunded.` : `${entryLabel} cancelled and ${money(outcome.refundedCents)} refunded.`;
  if (outcome?.keptPaid) return `${entryLabel} cancelled. Payment was kept (not refunded).`;
  if (outcome?.cancelledPending) return `${entryLabel} cancelled and unpaid checkout cancelled.`;
  return `${entryLabel} cancelled.`;
}

/**
 * Cancel an unpaid payment that will not be paid: mark it cancelled with its pending registration
 * and team, give its discount code use back, and offer the freed spot to the waitlist.
 * Only a still-pending payment is cancelled; one that just completed keeps its paid state.
 */
export async function cancelPendingPaymentAndRelease(payment: {
  id: string;
  status: string;
  discountCodeId: string | null;
  tournamentRegistrationId: string | null;
  leagueRegistrationId: string | null;
  leagueNightSignupId?: string | null;
  clubEventRegistrationId: string | null;
}): Promise<{ cancelled: boolean; released: boolean; promoted: boolean }> {
  let freedTournamentDivisionId: string | null = null;
  let freedLeagueDivisionId: string | null = null;
  let released = false;
  const discountCodeId = payment.discountCodeId;
  const cancelled = await prisma.$transaction(async (tx) => {
    const changed = await tx.payment.updateMany({ where: { id: payment.id, status: "PENDING" }, data: { status: "CANCELLED" } });
    if (changed.count === 0) return false;
    if (payment.tournamentRegistrationId) {
      const reg = await tx.tournamentRegistration.findUnique({ where: { id: payment.tournamentRegistrationId } });
      if (reg && reg.status === "PENDING_PAYMENT") {
        await tx.tournamentRegistration.update({ where: { id: reg.id }, data: { status: "CANCELLED" } });
        await tx.team.update({ where: { id: reg.teamId }, data: { status: "WITHDRAWN" } }).catch(() => null);
        freedTournamentDivisionId = reg.divisionId;
        released = true;
      }
    }
    if (payment.leagueRegistrationId) {
      const reg = await tx.leagueRegistration.findUnique({ where: { id: payment.leagueRegistrationId } });
      if (reg && reg.status === "PENDING_PAYMENT") {
        await tx.leagueRegistration.update({ where: { id: reg.id }, data: { status: "CANCELLED" } });
        await tx.team.update({ where: { id: reg.teamId }, data: { status: "WITHDRAWN" } }).catch(() => null);
        freedLeagueDivisionId = reg.divisionId;
        released = true;
      }
    }
    if (payment.leagueNightSignupId) {
      const signup = await tx.leagueNightSignup.findUnique({
        where: { id: payment.leagueNightSignupId },
        include: { payments: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true } } },
      });
      // Only the newest payment of the sign-up can cancel it; an older one belongs to a past attempt.
      if (signup && signup.status === "PENDING_PAYMENT" && signup.payments[0]?.id === payment.id) {
        await tx.leagueNightSignup.update({ where: { id: signup.id }, data: { status: "CANCELLED" } });
      }
    }
    if (payment.clubEventRegistrationId) {
      const reg = await tx.clubEventRegistration.findUnique({ where: { id: payment.clubEventRegistrationId } });
      if (reg && reg.status === "PENDING_PAYMENT") {
        await tx.clubEventRegistration.update({ where: { id: reg.id }, data: { status: "CANCELLED" } });
      }
    }
    return true;
  });
  if (!cancelled) return { cancelled: false, released: false, promoted: false };

  // A cancelled checkout gives its discount code use back to the pool.
  if (discountCodeId) {
    try {
      await releaseDiscountCode(discountCodeId);
    } catch (error) {
      console.error("cancelPendingPaymentAndRelease discount release", error);
    }
  }
  // The released spot goes to the first team on the waitlist for that division.
  let promoted = false;
  try {
    if (freedTournamentDivisionId) {
      promoted = (await promoteNextTournamentWaitlist(freedTournamentDivisionId)) !== null;
    } else if (freedLeagueDivisionId) {
      promoted = (await promoteNextLeagueWaitlist(freedLeagueDivisionId)) !== null;
    }
  } catch (error) {
    console.error("cancelPendingPaymentAndRelease promote", error);
  }
  return { cancelled: true, released, promoted };
}

/**
 * A Stripe Checkout Session expired or its delayed payment failed: the pending payment can no longer
 * be paid on that page, so cancel it and free its spot. Ignores stale sessions and settled payments.
 */
export async function releaseAbandonedStripeCheckout(session: { id: string; metadata?: { paymentId?: string } | null }): Promise<boolean> {
  const paymentId = session.metadata?.paymentId;
  if (!paymentId) return false;
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment || payment.status !== "PENDING" || payment.provider !== "STRIPE") return false;
  if (payment.providerSessionId && payment.providerSessionId !== session.id) return false;
  return (await cancelPendingPaymentAndRelease(payment)).cancelled;
}

export type CancelledEntryCheckoutOutcome = {
  /** Stripe showed the card payment was already complete; the payment record is now PAID. */
  paid: boolean;
  cancelled: boolean;
  promoted: boolean;
};

/**
 * Close the checkout of a pending payment whose entry was already cancelled, the same way the
 * "Cancel checkout" button does: expire any open Stripe Checkout page first, then cancel the
 * payment, give back its discount code use and offer the freed spot to the waitlist.
 */
export async function closeCancelledEntryCheckout(payment: {
  id: string;
  status: string;
  discountCodeId: string | null;
  tournamentRegistrationId: string | null;
  leagueRegistrationId: string | null;
  leagueNightSignupId?: string | null;
  clubEventRegistrationId: string | null;
  provider: string;
  providerSessionId: string | null;
}): Promise<CancelledEntryCheckoutOutcome> {
  const closed = await closeStripeCheckout(payment);
  if (closed === "paid") return { paid: true, cancelled: false, promoted: false };
  const outcome = await cancelPendingPaymentAndRelease(payment);
  return { paid: false, cancelled: outcome.cancelled, promoted: outcome.promoted };
}

/**
 * Settle the payment of an entry that is cancelled, using the same rules as the
 * registrations page: refund a paid entry when asked, cancel an unpaid checkout, or keep the payment.
 * An open Stripe Checkout page is closed first.
 */
export async function settleCancelledEntryPayment(
  payment: { id: string; status: string; amountCents: number; provider?: string; providerSessionId?: string | null } | null | undefined,
  withRefund: boolean,
  /** Refund share from the current price tier rule (0-100). Defaults to a full refund. */
  refundPercent = 100,
): Promise<EntryPaymentOutcome> {
  let current = payment ?? null;
  // Close an open Stripe Checkout page first, so the card cannot be charged after the entry is cancelled.
  if (current?.status === "PENDING") {
    const closed = await closeStripeCheckout({
      id: current.id,
      status: current.status,
      provider: current.provider ?? "",
      providerSessionId: current.providerSessionId ?? null,
    });
    if (closed === "paid") current = await prisma.payment.findUnique({ where: { id: current.id } });
  }
  // A paid entry is refunded only when asked; an unpaid checkout is cancelled. Other states stay as they are.
  if (current?.status === "PAID" && withRefund) {
    const refundCents = refundCentsFor(current.amountCents, refundPercent);
    if (refundCents > 0) {
      const done = await refundPayment(current.id, refundCents, refundPercent);
      return { refunded: true, refundedCents: done, fullRefund: done >= current.amountCents, keptPaid: false, cancelledPending: false };
    }
    return { refunded: false, refundedCents: 0, fullRefund: false, keptPaid: true, cancelledPending: false };
  }
  if (current?.status === "PENDING") {
    await prisma.payment.update({ where: { id: current.id }, data: { status: "CANCELLED" } });
    return { refunded: false, refundedCents: 0, fullRefund: false, keptPaid: false, cancelledPending: true };
  }
  return { refunded: false, refundedCents: 0, fullRefund: false, keptPaid: current?.status === "PAID", cancelledPending: false };
}

/**
 * Offer a freed tournament division spot to the first team on the waitlist.
 * Creates a pending payment (or confirms immediately for free divisions) and
 * notifies the captain. Returns the promoted registration id, if any.
 */
export async function promoteNextTournamentWaitlist(divisionId: string): Promise<string | null> {
  const division = await prisma.division.findUnique({
    where: { id: divisionId },
    include: { tournament: { include: { priceTiers: true } } },
  });
  if (!division) return null;
  const activeCount = await prisma.tournamentRegistration.count({
    where: { divisionId, status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } },
  });
  if (activeCount >= division.maxTeams) return null;

  const next = await prisma.tournamentRegistration.findFirst({
    where: { divisionId, status: "WAITLISTED" },
    orderBy: { createdAt: "asc" },
  });
  if (!next) return null;

  const quote = buildQuote({
    regularBaseFeeCents: division.tournament.registrationFeeCents,
    divisionFeeCents: division.entryFeeCents,
    passFees: division.tournament.passFees,
    tiers: division.tournament.priceTiers,
  });
  if (quote.totalCents > 0) {
    const payment = await createPendingPayment({
      userId: next.userId,
      purpose: "TOURNAMENT_REGISTRATION",
      description: `${division.tournament.name} · ${division.name}`,
      amountCents: quote.totalCents,
      subtotalCents: quote.subtotalCents,
      processingFeeCents: quote.processingFeeCents,
      passFees: quote.passFees,
      policyText: rulesAcceptanceText("tournament", division.tournament.name),
      policyAcceptedAt: next.createdAt,
      refundPolicyText: refundPolicySnapshotText(division.tournament.priceTiers),
      tournamentRegistrationId: next.id,
    });
    await prisma.$transaction([
      prisma.team.update({ where: { id: next.teamId }, data: { status: "ACTIVE" } }),
      prisma.tournamentRegistration.update({ where: { id: next.id }, data: { status: "PENDING_PAYMENT" } }),
      prisma.notification.create({
        data: {
          userId: next.userId,
          type: "REGISTRATION",
          title: "A spot opened up!",
          body: `You are off the waitlist for ${division.tournament.name} · ${division.name}. Complete payment to lock in your place.`,
          link: `/checkout/${payment.id}`,
        },
      }),
    ]);
  } else {
    await prisma.$transaction([
      prisma.team.update({ where: { id: next.teamId }, data: { status: "ACTIVE" } }),
      prisma.tournamentRegistration.update({ where: { id: next.id }, data: { status: "CONFIRMED" } }),
      prisma.notification.create({
        data: {
          userId: next.userId,
          type: "REGISTRATION",
          title: "You're off the waitlist",
          body: `A spot opened in ${division.tournament.name} · ${division.name}. Your entry is confirmed.`,
          link: "/my-tournaments",
        },
      }),
    ]);
  }
  return next.id;
}

/** Offer a freed league division spot to the first team on the waitlist. */
export async function promoteNextLeagueWaitlist(divisionId: string): Promise<string | null> {
  const division = await prisma.leagueDivision.findUnique({
    where: { id: divisionId },
    include: { league: { include: { priceTiers: true } } },
  });
  if (!division) return null;
  const activeCount = await prisma.leagueRegistration.count({
    where: { divisionId, status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } },
  });
  if (activeCount >= division.maxTeams) return null;

  const next = await prisma.leagueRegistration.findFirst({
    where: { divisionId, status: "WAITLISTED" },
    orderBy: { createdAt: "asc" },
  });
  if (!next) return null;

  const quote = buildQuote({
    regularBaseFeeCents: division.league.feeCents,
    passFees: division.league.passFees,
    tiers: division.league.priceTiers,
  });
  if (quote.totalCents > 0) {
    const payment = await createPendingPayment({
      userId: next.userId,
      purpose: "LEAGUE_REGISTRATION",
      description: `${division.league.name} · ${division.name}`,
      amountCents: quote.totalCents,
      subtotalCents: quote.subtotalCents,
      processingFeeCents: quote.processingFeeCents,
      passFees: quote.passFees,
      policyText: rulesAcceptanceText("league", division.league.name),
      policyAcceptedAt: next.createdAt,
      refundPolicyText: refundPolicySnapshotText(division.league.priceTiers),
      leagueRegistrationId: next.id,
    });
    await prisma.$transaction([
      prisma.team.update({ where: { id: next.teamId }, data: { status: "ACTIVE" } }),
      prisma.leagueRegistration.update({ where: { id: next.id }, data: { status: "PENDING_PAYMENT" } }),
      prisma.notification.create({
        data: {
          userId: next.userId,
          type: "REGISTRATION",
          title: "A team spot opened up!",
          body: `Your team is off the waitlist for ${division.league.name} · ${division.name}. Complete payment to lock in your place.`,
          link: `/checkout/${payment.id}`,
        },
      }),
    ]);
  } else {
    await prisma.$transaction([
      prisma.team.update({ where: { id: next.teamId }, data: { status: "ACTIVE" } }),
      prisma.leagueRegistration.update({ where: { id: next.id }, data: { status: "CONFIRMED" } }),
      prisma.notification.create({
        data: {
          userId: next.userId,
          type: "REGISTRATION",
          title: "You're off the waitlist",
          body: `A team spot opened in ${division.league.name} · ${division.name}. Your entry is confirmed.`,
          link: "/my-leagues",
        },
      }),
    ]);
  }
  return next.id;
}
