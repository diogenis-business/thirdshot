// Pure pricing rules shared by server code and the registration form (no database imports here).

/** Card processing fee: 2.9% + $0.30, the same shape as the Stripe card rate. */
export const CARD_FEE_BPS = 290;
export const CARD_FEE_FIXED_CENTS = 30;

export function cardProcessingFeeCents(chargeCents: number): number {
  if (chargeCents <= 0) return 0;
  return Math.round((chargeCents * CARD_FEE_BPS) / 10000) + CARD_FEE_FIXED_CENTS;
}

export type TierLike = { label: string; amountCents: number; endsAt: Date | string };

function endsAtMs(tier: { endsAt: Date | string }): number {
  return typeof tier.endsAt === "string" ? new Date(tier.endsAt).getTime() : tier.endsAt.getTime();
}

/** The current base price tier: the earliest-ending tier that has not ended yet. */
export function activePriceTier<T extends { endsAt: Date | string }>(tiers: T[], now = new Date()): T | null {
  return (
    tiers
      .filter((t) => endsAtMs(t) >= now.getTime())
      .sort((a, b) => endsAtMs(a) - endsAtMs(b))[0] ?? null
  );
}

/** The next tier after the active one, if any (for "then $75" hints). */
export function nextPriceTier<T extends { endsAt: Date | string }>(tiers: T[], now = new Date()): T | null {
  return (
    tiers
      .filter((t) => endsAtMs(t) >= now.getTime())
      .sort((a, b) => endsAtMs(a) - endsAtMs(b))[1] ?? null
  );
}

export const DISCOUNT_CODE_PATTERN = /^[A-Z0-9_-]{3,24}$/;

export function normalizeDiscountCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export const DISCOUNT_HINT = "That discount code is not valid for this event.";

export type DiscountCodeLike = {
  id: string;
  code: string;
  kind: string;
  value: number;
  maxUses: number | null;
  uses: number;
  expiresAt: Date | string | null;
  isActive: boolean;
};

function expiresMs(date: Date | string | null): number | null {
  if (!date) return null;
  return typeof date === "string" ? new Date(date).getTime() : date.getTime();
}

/** Returns a player-facing message when the code cannot be used, or null when it can. */
export function discountCodeProblem(code: DiscountCodeLike | null, now = new Date()): string | null {
  if (!code) return DISCOUNT_HINT;
  if (!code.isActive) return "That discount code is not active.";
  const exp = expiresMs(code.expiresAt);
  if (exp != null && exp < now.getTime()) return "That discount code has expired.";
  if (code.maxUses != null && code.uses >= code.maxUses) return "That discount code has been used up.";
  return null;
}

/** Discount in cents for one entry. Never more than the entry price. */
export function discountAmountCents(code: Pick<DiscountCodeLike, "kind" | "value">, entryCents: number): number {
  if (entryCents <= 0) return 0;
  if (code.kind === "AMOUNT") return Math.min(entryCents, Math.max(0, Math.round(code.value)));
  const percent = Math.min(100, Math.max(0, code.value));
  return Math.min(entryCents, Math.round((entryCents * percent) / 100));
}

export type QuoteInput = {
  /** Normal base fee (tournament registration fee, or league team fee). */
  regularBaseFeeCents: number;
  /** Division entry fee for tournaments; 0 for leagues. */
  divisionFeeCents?: number;
  passFees: boolean;
  tiers: TierLike[];
  code?: DiscountCodeLike | null;
  now?: Date;
};

export type RegistrationQuote = {
  regularBaseFeeCents: number;
  baseFeeCents: number;
  tierLabel: string | null;
  tierEndsAt: string | null;
  divisionFeeCents: number;
  /** Base fee plus division entry fee, before any discount. */
  entryCents: number;
  /** What the entry costs after the discount, before the card fee. */
  subtotalCents: number;
  discountCents: number;
  discountCode: string | null;
  discountCodeId: string | null;
  processingFeeCents: number;
  passFees: boolean;
  totalCents: number;
};

/** Build the full price breakdown for one entry. All amounts are integer cents. */
export function buildQuote(input: QuoteInput): RegistrationQuote {
  const now = input.now ?? new Date();
  const tier = activePriceTier(input.tiers, now);
  const divisionFeeCents = Math.max(0, input.divisionFeeCents ?? 0);
  const baseFeeCents = Math.max(0, tier ? tier.amountCents : input.regularBaseFeeCents);
  const entryCents = baseFeeCents + divisionFeeCents;
  const discountCents = input.code ? discountAmountCents(input.code, entryCents) : 0;
  const subtotalCents = Math.max(0, entryCents - discountCents);
  const processingFeeCents = input.passFees ? cardProcessingFeeCents(subtotalCents) : 0;
  const tierEnds = tier ? endsAtMs(tier) : null;
  return {
    regularBaseFeeCents: Math.max(0, input.regularBaseFeeCents),
    baseFeeCents,
    tierLabel: tier ? tier.label : null,
    tierEndsAt: tierEnds ? new Date(tierEnds).toISOString() : null,
    divisionFeeCents,
    entryCents,
    subtotalCents,
    discountCents,
    discountCode: input.code ? input.code.code : null,
    discountCodeId: input.code ? input.code.id : null,
    processingFeeCents,
    passFees: input.passFees,
    totalCents: subtotalCents + processingFeeCents,
  };
}

/** A friendly label for the current price row, e.g. "Early bird entry" or "Entry fee". */
export function priceTierLabel(quote: Pick<RegistrationQuote, "tierLabel">): string {
  return quote.tierLabel ? `${quote.tierLabel} price` : "Standard price";
}

export type PaymentAmounts = {
  amountCents: number;
  subtotalCents: number | null;
  discountCents: number;
  discountCode: string | null;
  processingFeeCents: number;
  passFees: boolean;
};

export type PaymentBreakdown = {
  /** True when the payment stores the itemized pricing fields (newer payments). */
  hasBreakdown: boolean;
  entryBeforeDiscountCents: number;
  entryAfterDiscountCents: number;
  discountCents: number;
  discountCode: string | null;
  processingFeeCents: number;
  passFees: boolean;
  totalCents: number;
};

/** Itemized amounts for a payment record. Older payments without a subtotal show as one amount. */
export function paymentBreakdown(p: PaymentAmounts): PaymentBreakdown {
  if (p.subtotalCents == null) {
    return {
      hasBreakdown: false,
      entryBeforeDiscountCents: p.amountCents,
      entryAfterDiscountCents: p.amountCents,
      discountCents: p.discountCents,
      discountCode: p.discountCode,
      processingFeeCents: p.processingFeeCents,
      passFees: p.passFees,
      totalCents: p.amountCents,
    };
  }
  return {
    hasBreakdown: true,
    entryBeforeDiscountCents: p.subtotalCents + p.discountCents,
    entryAfterDiscountCents: p.subtotalCents,
    discountCents: p.discountCents,
    discountCode: p.discountCode,
    processingFeeCents: p.processingFeeCents,
    passFees: p.passFees,
    totalCents: p.amountCents,
  };
}

/* --------------------------- Organizer input rules --------------------------- */

export const TIER_LABEL_MAX = 40;

export type TierInput = { label: string; amountCents: number; endsAt: Date; refundPercent: number };

export function parseTierInput(input: {
  label: string;
  amount: string;
  endsAt: string;
  /** Refund share for a cancel while this tier is current, 0-100. Blank or missing means 100. */
  refund?: string;
  now?: Date;
  regClosesAt?: Date | null;
}): { ok: true; value: TierInput } | { ok: false; message: string } {
  const now = input.now ?? new Date();
  const label = input.label.trim().replace(/\s+/g, " ").slice(0, TIER_LABEL_MAX);
  if (label.length < 2) return { ok: false, message: "Give the price tier a short label, such as “Early bird”." };
  const amountNumber = Number(String(input.amount).trim());
  if (!String(input.amount).trim() || !Number.isFinite(amountNumber) || amountNumber < 0) {
    return { ok: false, message: "Tier price must be zero or more dollars." };
  }
  const amountCents = Math.round(amountNumber * 100);
  if (amountCents > 10_000_000) return { ok: false, message: "Tier price is too large." };
  const endsAt = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(input.endsAt) ? new Date(input.endsAt) : null;
  if (!endsAt || Number.isNaN(endsAt.getTime())) return { ok: false, message: "Choose the date and time the tier ends." };
  if (endsAt.getTime() <= now.getTime()) return { ok: false, message: "The tier end time must be in the future." };
  if (input.regClosesAt && endsAt.getTime() > input.regClosesAt.getTime()) {
    return { ok: false, message: "The tier must end on or before registration closes." };
  }
  const refundRaw = String(input.refund ?? "").trim();
  const refundPercent = refundRaw === "" ? 100 : Number(refundRaw);
  if (!Number.isInteger(refundPercent) || refundPercent < 0 || refundPercent > 100) {
    return { ok: false, message: "Refund percent must be a whole number from 0 to 100." };
  }
  return { ok: true, value: { label, amountCents, endsAt, refundPercent } };
}

/* --------------------------- Refund rules in tiers --------------------------- */

export type RefundRuleTier = { label: string; endsAt: Date | string; refundPercent: number };

export function clampRefundPercent(percent: number): number {
  if (!Number.isFinite(percent)) return 0;
  return Math.min(100, Math.max(0, Math.round(percent)));
}

/**
 * The refund rule that applies at a point in time:
 * - the current price tier (earliest-ending tier not yet ended), or
 * - the last tier that ended keeps its rule after it ends, or
 * - full refund (100%) when the event has no price tiers.
 */
export function refundRuleAt<T extends RefundRuleTier>(
  tiers: T[],
  now = new Date(),
): { percent: number; tierLabel: string | null; running: boolean } {
  const active = activePriceTier(tiers, now);
  if (active) return { percent: clampRefundPercent(active.refundPercent), tierLabel: active.label, running: true };
  const ended = tiers
    .filter((t) => endsAtMs(t) < now.getTime())
    .sort((a, b) => endsAtMs(b) - endsAtMs(a))[0];
  if (ended) return { percent: clampRefundPercent(ended.refundPercent), tierLabel: ended.label, running: false };
  return { percent: 100, tierLabel: null, running: false };
}

/** Refund amount in cents for a cancel, rounded to the nearest cent and never more than was paid. */
export function refundCentsFor(amountPaidCents: number, percent: number): number {
  const paid = Math.max(0, Math.round(amountPaidCents));
  return Math.min(paid, Math.round((paid * clampRefundPercent(percent)) / 100));
}

export type DiscountInput = { code: string; kind: "PERCENT" | "AMOUNT"; value: number; maxUses: number | null; expiresAt: Date | null };

export function parseDiscountInput(input: {
  code: string;
  kind: string;
  value: string;
  maxUses?: string;
  expiresAt?: string;
  now?: Date;
}): { ok: true; value: DiscountInput } | { ok: false; message: string } {
  const now = input.now ?? new Date();
  const code = normalizeDiscountCode(input.code);
  if (!DISCOUNT_CODE_PATTERN.test(code)) {
    return { ok: false, message: "Code must be 3 to 24 letters, numbers, dashes or underscores." };
  }
  const kind = input.kind === "AMOUNT" ? "AMOUNT" : input.kind === "PERCENT" ? "PERCENT" : null;
  if (!kind) return { ok: false, message: "Choose percent off or dollars off." };
  const rawValue = String(input.value).trim();
  const valueNumber = Number(rawValue);
  if (!rawValue || !Number.isFinite(valueNumber) || valueNumber <= 0) {
    return { ok: false, message: kind === "PERCENT" ? "Percent off must be between 1 and 100." : "Dollars off must be more than zero." };
  }
  let value: number;
  if (kind === "PERCENT") {
    if (!Number.isInteger(valueNumber) || valueNumber < 1 || valueNumber > 100) {
      return { ok: false, message: "Percent off must be a whole number from 1 to 100." };
    }
    value = valueNumber;
  } else {
    value = Math.round(valueNumber * 100);
    if (value < 1 || value > 10_000_000) return { ok: false, message: "Dollars off must be more than zero." };
  }
  let maxUses: number | null = null;
  const rawMax = String(input.maxUses ?? "").trim();
  if (rawMax) {
    const n = Number(rawMax);
    if (!Number.isInteger(n) || n < 1 || n > 100_000) return { ok: false, message: "Use limit must be a whole number of 1 or more, or blank for no limit." };
    maxUses = n;
  }
  let expiresAt: Date | null = null;
  const rawExp = String(input.expiresAt ?? "").trim();
  if (rawExp) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(rawExp)) return { ok: false, message: "Choose a valid end date and time for the code, or leave it blank." };
    const d = new Date(rawExp);
    if (Number.isNaN(d.getTime())) return { ok: false, message: "Choose a valid end date and time for the code, or leave it blank." };
    if (d.getTime() <= now.getTime()) return { ok: false, message: "The code end time must be in the future." };
    expiresAt = d;
  }
  return { ok: true, value: { code, kind, value, maxUses, expiresAt } };
}
