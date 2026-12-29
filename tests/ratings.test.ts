import { afterEach, describe, expect, it } from "vitest";
import { disciplineRating, disciplineReliability } from "@/lib/ratings";

const ORIGINAL_DEMO = process.env.DEMO_DATA;

afterEach(() => {
  if (ORIGINAL_DEMO === undefined) delete process.env.DEMO_DATA;
  else process.env.DEMO_DATA = ORIGINAL_DEMO;
});

describe("disciplineRating rating source", () => {
  it("uses the official DUPR rating for the discipline when connected", () => {
    delete process.env.DEMO_DATA;
    const player = { dupr: { doublesRating: 4.1, singlesRating: 3.2 }, profile: { duprDoubles: 5, duprSingles: 5 } };
    expect(disciplineRating(player, "DOUBLES")).toBe(4.1);
    expect(disciplineRating(player, "SINGLES")).toBe(3.2);
  });

  it("falls back to the other official rating when the main one is missing", () => {
    delete process.env.DEMO_DATA;
    expect(disciplineRating({ dupr: { doublesRating: null, singlesRating: 3.2 } }, "DOUBLES")).toBe(3.2);
    expect(disciplineRating({ dupr: { doublesRating: 4.1, singlesRating: null } }, "SINGLES")).toBe(4.1);
  });

  it("ignores manual club ratings on the live site", () => {
    delete process.env.DEMO_DATA;
    const player = { dupr: null, profile: { duprDoubles: 3.5, duprSingles: 3.2 } };
    expect(disciplineRating(player, "DOUBLES")).toBeNull();
    expect(disciplineRating(player, "SINGLES")).toBeNull();
    expect(disciplineRating({ dupr: { doublesRating: null, singlesRating: null }, profile: { duprDoubles: 3.5 } }, "DOUBLES")).toBeNull();
    expect(disciplineRating({ profile: { duprDoubles: 3.5 } }, "DOUBLES")).toBeNull();
  });

  it("uses demo club ratings as a stand-in on the demo site only, after official ratings", () => {
    process.env.DEMO_DATA = "true";
    expect(disciplineRating({ dupr: null, profile: { duprDoubles: 3.5, duprSingles: 3.2 } }, "DOUBLES")).toBe(3.5);
    expect(disciplineRating({ dupr: null, profile: { duprDoubles: 3.5, duprSingles: 3.2 } }, "SINGLES")).toBe(3.2);
    expect(disciplineRating({ dupr: null, profile: { duprDoubles: 3.5, duprSingles: null } }, "SINGLES")).toBe(3.5);
    expect(disciplineRating({ dupr: { doublesRating: 4.4 }, profile: { duprDoubles: 3.5 } }, "DOUBLES")).toBe(4.4);
    expect(disciplineRating({ dupr: null, profile: null }, "DOUBLES")).toBeNull();
  });

  it("reports reliability for the official rating, with a demo fallback only", () => {
    delete process.env.DEMO_DATA;
    expect(disciplineReliability({ dupr: { doublesRating: 4.1, doublesReliability: 0.87, singlesRating: 3.2, singlesReliability: 0.64 } }, "DOUBLES")).toBe(0.87);
    expect(disciplineReliability({ dupr: { doublesRating: 4.1, doublesReliability: 0.87, singlesRating: 3.2, singlesReliability: 0.64 } }, "SINGLES")).toBe(0.64);
    expect(disciplineReliability({ dupr: { doublesRating: null, doublesReliability: 0.9, singlesRating: 3.2, singlesReliability: 0.64 } }, "DOUBLES")).toBe(0.9);
    expect(disciplineReliability({ dupr: null, profile: { duprReliability: 0.8 } }, "DOUBLES")).toBeNull();
    process.env.DEMO_DATA = "true";
    expect(disciplineReliability({ dupr: null, profile: { duprReliability: 0.8 } }, "DOUBLES")).toBe(0.8);
  });
});
