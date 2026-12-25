import { seedRow, tableRow, type Row } from "./fakeDb";
import { fakeStripe } from "./fakeStripe";

export const USER = { id: "user_1", email: "payer@example.com", firstName: "Alex", lastName: "Rivera" };

export function seedUser(overrides: Row = {}) {
  const user = { ...USER, ...overrides };
  seedRow("user", user);
  return user;
}

export function seedPayment(overrides: Row = {}) {
  const payment: Row = {
    id: "pay_1",
    reference: "TRN-TEST-1",
    userId: USER.id,
    purpose: "TOURNAMENT_REGISTRATION",
    description: "Spring Open · Mixed doubles",
    amountCents: 5500,
    subtotalCents: 5500,
    discountCents: 0,
    discountCode: null,
    discountCodeId: null,
    processingFeeCents: 0,
    passFees: false,
    policyText: null,
    policyAcceptedAt: null,
    refundPolicyText: null,
    refundPercent: null,
    refundedCents: 0,
    refundAttempt: 0,
    platformFeeCents: 0,
    status: "PENDING",
    method: null,
    provider: "DEMO",
    providerSessionId: null,
    providerPaymentId: null,
    tournamentRegistrationId: null,
    leagueRegistrationId: null,
    clubEventRegistrationId: null,
    subscriptionId: null,
    metadata: null,
    paidAt: null,
    createdAt: new Date("2026-12-01T10:00:00Z"),
    // The payment queries include the payer for the Checkout email.
    user: { ...USER },
    ...overrides,
  };
  seedRow("payment", payment);
  return payment;
}

/** A pending tournament entry: payment, registration and team, with the nested data the payment code includes. */
export function seedTournamentEntry(opts: { regStatus?: string; teamStatus?: string; payment?: Row } = {}) {
  const tournament = { id: "trn_1", name: "Spring Open", slug: "spring-open" };
  const division = { id: "div_1", name: "Mixed doubles", tournamentId: tournament.id };
  const team = {
    id: "team_1",
    name: "Ace Pair",
    status: opts.teamStatus ?? "PENDING",
    captainId: USER.id,
    tournamentDivisionId: division.id,
  };
  const reg = {
    id: "reg_1",
    tournamentId: tournament.id,
    divisionId: division.id,
    userId: USER.id,
    teamId: team.id,
    status: opts.regStatus ?? "PENDING_PAYMENT",
    notes: null,
  };
  seedRow("team", team);
  seedRow("tournamentRegistration", { ...reg, tournament, division });
  const payment = seedPayment({
    purpose: "TOURNAMENT_REGISTRATION",
    tournamentRegistrationId: reg.id,
    description: `${tournament.name} · ${division.name}`,
    tournamentRegistration: { ...reg, tournament, division },
    ...opts.payment,
  });
  return { payment, reg, team, tournament, division };
}

/** A paid card payment with its PaymentIntent charge at Stripe. */
export function seedPaidCardPayment(overrides: Row = {}) {
  const payment = seedPayment({
    status: "PAID",
    provider: "STRIPE",
    method: "CARD",
    providerPaymentId: "pi_test_1",
    paidAt: new Date("2026-12-10T15:20:00Z"),
    ...overrides,
  });
  if (payment.provider === "STRIPE" && payment.providerPaymentId) {
    fakeStripe.addCharge(payment.providerPaymentId, payment.amountCents);
  }
  return payment;
}

export function paymentAfter(id = "pay_1"): any {
  return tableRow("payment", id)!;
}
