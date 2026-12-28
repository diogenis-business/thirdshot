import { describe, expect, it } from "vitest";
import { nightSignupQuote, nightSignupRefundPercent, nightStartDate, seasonSavings, seasonSavingsLabel } from "@/lib/night-signup";
import { cardProcessingFeeCents } from "@/lib/pricing";
import { money } from "@/lib/format";

describe("night sign-up pricing", () => {
  it("charges the drop-in fee for each picked night", () => {
    expect(nightSignupQuote({ dropInFeeCents: 1500, nightCount: 3, passFees: false })).toEqual({
      nights: 3,
      entryCents: 4500,
      processingFeeCents: 0,
      totalCents: 4500,
    });
  });

  it("adds the card processing fee when the organizer passes it on", () => {
    const q = nightSignupQuote({ dropInFeeCents: 1500, nightCount: 3, passFees: true });
    expect(q.entryCents).toBe(4500);
    expect(q.processingFeeCents).toBe(cardProcessingFeeCents(4500));
    expect(q.totalCents).toBe(4500 + cardProcessingFeeCents(4500));
  });

  it("returns a free quote for zero nights or a zero fee", () => {
    expect(nightSignupQuote({ dropInFeeCents: 1500, nightCount: 0, passFees: true })).toEqual({ nights: 0, entryCents: 0, processingFeeCents: 0, totalCents: 0 });
    expect(nightSignupQuote({ dropInFeeCents: 0, nightCount: 4, passFees: true })).toEqual({ nights: 4, entryCents: 0, processingFeeCents: 0, totalCents: 0 });
  });

  it("shows the whole-season saving against drop-in nights", () => {
    expect(seasonSavings({ seasonCents: 12000, dropInCents: 1500, nightCount: 10 })).toEqual({ dropInTotalCents: 15000, savingsCents: 3000, savingsPercent: 20 });
    expect(seasonSavingsLabel({ seasonCents: 12000, dropInCents: 1500, nightCount: 10 }, money)).toBe(`Save ${money(3000)} (20%) vs 10 drop-in nights`);
  });

  it("starts a night at its date and start time", () => {
    expect(nightStartDate(new Date("2027-01-06T00:00:00.000Z"), "18:30").toISOString()).toBe("2027-01-06T18:30:00.000Z");
    expect(nightStartDate(new Date("2027-01-06T00:00:00.000Z"), null).toISOString()).toBe("2027-01-06T00:00:00.000Z");
  });

  it("refunds a single-night sign-up in full before the first night starts, then nothing", () => {
    const start = nightStartDate(new Date("2027-01-06T00:00:00.000Z"), "18:30");
    expect(nightSignupRefundPercent(start, new Date("2027-01-06T18:29:00.000Z"))).toBe(100);
    expect(nightSignupRefundPercent(start, new Date("2027-01-06T18:30:00.000Z"))).toBe(0);
    expect(nightSignupRefundPercent(start, new Date("2027-01-07T12:00:00.000Z"))).toBe(0);
  });

  it("never shows a negative saving", () => {
    expect(seasonSavings({ seasonCents: 12000, dropInCents: 1000, nightCount: 8 })).toEqual({ dropInTotalCents: 8000, savingsCents: 0, savingsPercent: 0 });
    expect(seasonSavingsLabel({ seasonCents: 12000, dropInCents: 1000, nightCount: 8 }, money)).toBeNull();
    expect(seasonSavingsLabel({ seasonCents: 12000, dropInCents: 1500, nightCount: 4 }, money)).toBeNull();
  });
});
