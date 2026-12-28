// Pure rules for season vs. night sign-ups on league seasons (no database imports here).

import { cardProcessingFeeCents } from "./pricing";

/** One night picked by a single-night sign-up. */
export type NightPick = { sessionId: string };

/**
 * Price for picking single nights: the drop-in fee per night, plus the card processing fee
 * when the organizer passes it to the player. The total is for the entry (all picked nights).
 */
export function nightSignupQuote(input: {
  dropInFeeCents: number;
  nightCount: number;
  passFees: boolean;
}): { nights: number; entryCents: number; processingFeeCents: number; totalCents: number } {
  const nights = Math.max(0, Math.floor(input.nightCount));
  const entryCents = Math.max(0, Math.round(input.dropInFeeCents)) * nights;
  const processingFeeCents = input.passFees ? cardProcessingFeeCents(entryCents) : 0;
  return { nights, entryCents, processingFeeCents, totalCents: entryCents + processingFeeCents };
}

/**
 * What a player saves by paying for the whole season instead of every night as a drop-in.
 * Never negative; percent is 0 when there is nothing to save.
 */
export function seasonSavings(input: {
  seasonCents: number;
  dropInCents: number;
  nightCount: number;
}): { dropInTotalCents: number; savingsCents: number; savingsPercent: number } {
  const nights = Math.max(0, Math.floor(input.nightCount));
  const dropInTotalCents = Math.max(0, Math.round(input.dropInCents)) * nights;
  const seasonCents = Math.max(0, Math.round(input.seasonCents));
  const savingsCents = Math.max(0, dropInTotalCents - seasonCents);
  const savingsPercent = dropInTotalCents > 0 && savingsCents > 0 ? Math.round((savingsCents / dropInTotalCents) * 100) : 0;
  return { dropInTotalCents, savingsCents, savingsPercent };
}

/**
 * When a picked night starts: the session date plus its start time (HH:MM) as a UTC time.
 * A session with no start time starts at the date's UTC midnight.
 */
export function nightStartDate(day: Date | string, startTime?: string | null): Date {
  const d = typeof day === "string" ? new Date(day) : day;
  const m = /^(\d{2}):(\d{2})$/.exec((startTime || "").trim());
  if (!m) return d;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), Number(m[1]), Number(m[2])));
}

/**
 * Refund share for a cancelled single-night sign-up: 100% before the first picked night starts,
 * 0% once that night has started. The same share is used for a later refund retry.
 */
export function nightSignupRefundPercent(firstNightStart: Date | string, now = new Date()): number {
  const start = typeof firstNightStart === "string" ? new Date(firstNightStart) : firstNightStart;
  if (Number.isNaN(start.getTime())) return 0;
  return start.getTime() > now.getTime() ? 100 : 0;
}

/** One-line savings label, e.g. "Save $30 (25%) vs 10 drop-in nights". Null when there is no saving. */
export function seasonSavingsLabel(input: { seasonCents: number; dropInCents: number; nightCount: number }, fmtMoney: (cents: number) => string): string | null {
  const { savingsCents, savingsPercent } = seasonSavings(input);
  if (savingsCents <= 0) return null;
  const nights = Math.max(0, Math.floor(input.nightCount));
  return `Save ${fmtMoney(savingsCents)} (${savingsPercent}%) vs ${nights} drop-in night${nights === 1 ? "" : "s"}`;
}
