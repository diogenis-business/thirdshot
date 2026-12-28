import { prisma } from "./db";
import { getClubPermissions } from "./rbac";
import type { CurrentUser } from "./auth";
import { rulesAcceptanceText, type PolicyKind } from "./policies";
import { FULL_REFUND_POLICY, refundPolicySnapshotText } from "./refunds";

export type ReceiptKind = "tournament" | "league" | "clubEvent" | "subscription";

export type ReceiptWaiver = {
  title: string;
  version: number;
  typedName: string;
  guardianName: string | null;
  guardianEmail: string | null;
  signedAt: Date;
};

export type Receipt = Awaited<ReturnType<typeof loadReceipt>>;

/** Load everything needed for one receipt: payment, event details, policy text and waiver record. */
export async function loadReceipt(paymentId: string) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: {
      user: { select: { id: true, firstName: true, lastName: true, email: true, username: true } },
      tournamentRegistration: {
        include: {
          tournament: { include: { club: { select: { name: true, city: true, state: true } }, priceTiers: { orderBy: { endsAt: "asc" } } } },
          division: { select: { name: true } },
        },
      },
      leagueRegistration: {
        include: {
          league: { include: { club: { select: { name: true, city: true, state: true } }, priceTiers: { orderBy: { endsAt: "asc" } } } },
          division: { select: { name: true } },
        },
      },
      leagueNightSignup: {
        include: {
          league: { include: { club: { select: { name: true, city: true, state: true } } } },
          division: { select: { name: true } },
          picks: { include: { session: { select: { name: true, date: true, sessionNumber: true } } } },
        },
      },
      clubEventRegistration: {
        include: { event: { include: { club: { select: { name: true, city: true, state: true } } } } },
      },
      subscription: { include: { club: { select: { name: true, city: true, state: true } } } },
    },
  });
  if (!payment) return null;

  let kind: ReceiptKind | null = null;
  let clubId: string | null = null;
  let clubName = "";
  let where = "";
  let title = "";
  let subtitle: string | null = null;
  let link: string | null = null;
  let waiverEventType: "TOURNAMENT" | "LEAGUE" | "CLUB_EVENT" | null = null;
  let waiverEventId: string | null = null;
  let policyKind: PolicyKind | null = null;
  let policyEventName = "";

  if (payment.tournamentRegistration) {
    const reg = payment.tournamentRegistration;
    kind = "tournament";
    clubId = reg.tournament.clubId;
    clubName = reg.tournament.club.name;
    where = `${reg.tournament.city}, ${reg.tournament.state}`;
    title = reg.tournament.name;
    subtitle = reg.division.name;
    link = `/tournaments/${reg.tournament.slug}`;
    waiverEventType = "TOURNAMENT";
    waiverEventId = reg.tournamentId;
    policyKind = "tournament";
    policyEventName = reg.tournament.name;
  } else if (payment.leagueRegistration) {
    const reg = payment.leagueRegistration;
    kind = "league";
    clubId = reg.league.clubId;
    clubName = reg.league.club.name;
    where = `${reg.league.city}, ${reg.league.state}`;
    title = reg.league.name;
    subtitle = reg.division.name;
    link = `/leagues/${reg.league.slug}`;
    waiverEventType = "LEAGUE";
    waiverEventId = reg.leagueId;
    policyKind = "league";
    policyEventName = reg.league.name;
  } else if (payment.leagueNightSignup) {
    const signup = payment.leagueNightSignup;
    kind = "league";
    clubId = signup.league.clubId;
    clubName = signup.league.club.name;
    where = `${signup.league.city}, ${signup.league.state}`;
    title = signup.league.name;
    subtitle = `${signup.division.name} · ${signup.picks.length} single night${signup.picks.length === 1 ? "" : "s"}`;
    link = `/leagues/${signup.league.slug}`;
    waiverEventType = "LEAGUE";
    waiverEventId = signup.leagueId;
    policyKind = "league";
    policyEventName = signup.league.name;
  } else if (payment.clubEventRegistration) {
    const reg = payment.clubEventRegistration;
    kind = "clubEvent";
    clubId = reg.event.clubId;
    clubName = reg.event.club.name;
    where = `${reg.event.club.city}, ${reg.event.club.state}`;
    title = reg.event.title;
    link = `/events/${reg.event.id}`;
    waiverEventType = "CLUB_EVENT";
    waiverEventId = reg.event.id;
  } else if (payment.subscription) {
    kind = "subscription";
    clubId = payment.subscription.clubId;
    clubName = payment.subscription.club.name;
    where = `${payment.subscription.club.city}, ${payment.subscription.club.state}`;
    title = `${clubName} plan`;
    subtitle = payment.subscription.plan;
  }

  let waiver: ReceiptWaiver | null = null;
  if (waiverEventType && waiverEventId) {
    const sig = await prisma.waiverSignature.findFirst({
      where: { userId: payment.userId, eventType: waiverEventType, eventId: waiverEventId },
      orderBy: { createdAt: "desc" },
    });
    if (sig) {
      const version = await prisma.waiverVersion.findUnique({
        where: { waiverId_version: { waiverId: sig.waiverId, version: sig.version } },
      });
      waiver = {
        title: version?.title || "Club liability waiver",
        version: sig.version,
        typedName: sig.typedName,
        guardianName: sig.guardianName,
        guardianEmail: sig.guardianEmail,
        signedAt: sig.createdAt,
      };
    }
  }

  const policy = {
    text: payment.policyText ?? (policyKind ? rulesAcceptanceText(policyKind, policyEventName) : null),
    acceptedAt: payment.policyAcceptedAt,
    stored: !!payment.policyText,
  };

  // Refund rules: the copy saved at payment time, else the event's current tiers (older payments).
  const tierRules = payment.tournamentRegistration
    ? payment.tournamentRegistration.tournament.priceTiers
    : payment.leagueRegistration
      ? payment.leagueRegistration.league.priceTiers
      : null;
  let refundRulesText: string | null = payment.refundPolicyText ?? null;
  if (!refundRulesText) {
    if (tierRules) refundRulesText = refundPolicySnapshotText(tierRules);
    else if (kind === "clubEvent") refundRulesText = FULL_REFUND_POLICY;
  }
  const refundedCents = payment.status === "REFUNDED" ? (payment.refundedCents > 0 ? payment.refundedCents : payment.amountCents) : 0;
  const refund = {
    refundedCents,
    rulesText: refundRulesText,
    rulesStored: !!payment.refundPolicyText,
    percent: payment.refundPercent ?? null,
    isFull: refundedCents >= payment.amountCents,
  };

  return { payment, kind, clubId, clubName, where, title, subtitle, link, waiver, policy, refund };
}

/** Who may open a receipt: the payer, a platform admin, or a manager of the event's club. */
export async function canViewReceipt(user: CurrentUser, receipt: NonNullable<Receipt>): Promise<boolean> {
  if (receipt.payment.userId === user.id) return true;
  if (user.role === "PLATFORM_ADMIN") return true;
  if (!receipt.kind || !receipt.clubId) return false;
  const perms = await getClubPermissions(user, receipt.clubId);
  if (!perms) return false;
  if (receipt.kind === "tournament") return perms.canManageTournaments;
  if (receipt.kind === "league") return perms.canManageLeagues;
  if (receipt.kind === "clubEvent") return perms.canManageEvents;
  return perms.canManageClub;
}
