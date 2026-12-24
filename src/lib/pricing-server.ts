import { prisma } from "./db";
import {
  buildQuote,
  DISCOUNT_CODE_PATTERN,
  discountCodeProblem,
  normalizeDiscountCode,
  type DiscountCodeLike,
  type RegistrationQuote,
} from "./pricing";

type EventKind = "tournament" | "league";

/**
 * Load the event's tiers, pass-fees switch and (optional) discount code, then quote.
 * Tiers and code are read from the database every time; the form never sends prices.
 */
export async function quoteForEvent(opts: {
  kind: EventKind;
  eventId: string;
  divisionFeeCents?: number;
  codeText?: string | null;
  now?: Date;
}): Promise<{ quote: RegistrationQuote; codeProblem: string | null }> {
  const now = opts.now ?? new Date();
  const event =
    opts.kind === "tournament"
      ? await prisma.tournament.findUnique({
          where: { id: opts.eventId },
          select: { registrationFeeCents: true, passFees: true, priceTiers: { orderBy: { endsAt: "asc" } } },
        })
      : await prisma.league.findUnique({
          where: { id: opts.eventId },
          select: { feeCents: true, passFees: true, priceTiers: { orderBy: { endsAt: "asc" } } },
        });
  if (!event) throw new Error("Event not found.");

  const rawCode = normalizeDiscountCode(opts.codeText ?? "");
  let code: DiscountCodeLike | null = null;
  let codeProblem: string | null = null;
  if (rawCode) {
    if (!DISCOUNT_CODE_PATTERN.test(rawCode)) {
      codeProblem = "Enter a valid discount code (3 to 24 letters or numbers).";
    } else {
      code =
        opts.kind === "tournament"
          ? await prisma.discountCode.findUnique({ where: { tournamentId_code: { tournamentId: opts.eventId, code: rawCode } } })
          : await prisma.discountCode.findUnique({ where: { leagueId_code: { leagueId: opts.eventId, code: rawCode } } });
      codeProblem = discountCodeProblem(code, now);
    }
  }

  const regularBaseFeeCents = "registrationFeeCents" in event ? event.registrationFeeCents : event.feeCents;
  const quote = buildQuote({
    regularBaseFeeCents,
    divisionFeeCents: opts.divisionFeeCents,
    passFees: event.passFees,
    tiers: event.priceTiers.map((t) => ({ label: t.label, amountCents: t.amountCents, endsAt: t.endsAt })),
    code: codeProblem ? null : code,
    now,
  });
  return { quote, codeProblem };
}

/**
 * Count one use of a discount code, but only if it is still usable.
 * The conditional UPDATE makes this safe when two players submit at the same time.
 */
export async function claimDiscountCode(codeId: string, now = new Date()): Promise<boolean> {
  const changed = await prisma.$executeRaw`
    UPDATE "DiscountCode"
    SET "uses" = "uses" + 1
    WHERE "id" = ${codeId}
      AND "isActive" = true
      AND ("expiresAt" IS NULL OR "expiresAt" > ${now})
      AND ("maxUses" IS NULL OR "uses" < "maxUses")
  `;
  return changed === 1;
}

/** Give a use back when a pending checkout is cancelled. Never drops below zero. */
export async function releaseDiscountCode(codeId: string): Promise<void> {
  await prisma.$executeRaw`
    UPDATE "DiscountCode" SET "uses" = "uses" - 1 WHERE "id" = ${codeId} AND "uses" > 0
  `;
}
