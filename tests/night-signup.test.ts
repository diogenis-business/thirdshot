import { describe, expect, it } from "vitest";
import { nightSignupQuote, seasonSavings, seasonSavingsLabel } from "@/lib/night-signup";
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

  it("never shows a negative saving", () => {
    expect(seasonSavings({ seasonCents: 12000, dropInCents: 1000, nightCount: 8 })).toEqual({ dropInTotalCents: 8000, savingsCents: 0, savingsPercent: 0 });
    expect(seasonSavingsLabel({ seasonCents: 12000, dropInCents: 1000, nightCount: 8 }, money)).toBeNull();
    expect(seasonSavingsLabel({ seasonCents: 12000, dropInCents: 1500, nightCount: 4 }, money)).toBeNull();
  });
});
