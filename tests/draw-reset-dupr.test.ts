import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => {
  const mod = await import("./helpers/fakeDb");
  return { prisma: mod.fakePrisma };
});

import { generateTournamentDraw, resetLeaguePlayoffs } from "@/lib/draws";
import { resetDb, seedRow, tableRows } from "./helpers/fakeDb";

function seedTournamentDivision() {
  seedRow("tournament", { id: "trn_1", status: "PUBLISHED" });
  seedRow("division", {
    id: "div_1",
    tournamentId: "trn_1",
    teamSize: 1,
    format: "SINGLE_ELIMINATION",
    bestOf: 3,
    teams: [
      { id: "team_1", name: "Team A", seed: 1, status: "ACTIVE", members: [{ userId: "u1", user: { firstName: "Alex", lastName: "Player" } }] },
      { id: "team_2", name: "Team B", seed: 2, status: "ACTIVE", members: [{ userId: "u2", user: { firstName: "Blair", lastName: "Player" } }] },
    ],
  });
  seedRow("match", { id: "match_1", divisionId: "div_1", status: "SCHEDULED", bracketId: "brk_old" });
}

function seedSubmission(status: string, matchCode: string | null) {
  seedRow("duprMatchSubmission", { id: "sub_1", matchId: "match_1", matchCode, status });
}

beforeEach(() => {
  resetDb();
  seedTournamentDivision();
});

describe("tournament draw reset with DUPR matches", () => {
  it("blocks a reset when the draw has a match sent to DUPR", async () => {
    seedSubmission("SUBMITTED", "1234567890");

    await expect(generateTournamentDraw("div_1", { reset: true })).rejects.toThrow(
      "This draw has matches sent to DUPR. Remove them on the DUPR tab first, then reset the draw.",
    );
    expect(tableRows("match").some((row) => row.id === "match_1")).toBe(true);
  });

  it("blocks a reset when a sent match has a failed update at DUPR", async () => {
    seedSubmission("FAILED", "1234567890");

    await expect(generateTournamentDraw("div_1", { reset: true })).rejects.toThrow(
      "This draw has matches sent to DUPR. Remove them on the DUPR tab first, then reset the draw.",
    );
  });

  it("allows a reset after the sent match is removed on the DUPR tab", async () => {
    seedSubmission("REMOVED", "1234567890");

    const result = await generateTournamentDraw("div_1", { reset: true });

    expect(result.matches).toBeGreaterThan(0);
    expect(tableRows("match").some((row) => row.id === "match_1")).toBe(false);
  });

  it("allows a reset when the match was never sent to DUPR", async () => {
    seedSubmission("FAILED", null);

    const result = await generateTournamentDraw("div_1", { reset: true });

    expect(result.matches).toBeGreaterThan(0);
  });
});

describe("league finals reset with DUPR matches", () => {
  beforeEach(() => {
    seedRow("league", { id: "lge_1", name: "Test League" });
    seedRow("bracket", {
      id: "brk_playoff",
      leagueId: "lge_1",
      leagueDivisionId: "ldiv_1",
      stage: "PLAYOFF",
      matches: [{ id: "pm_1", status: "SCHEDULED" }],
    });
    seedRow("match", { id: "pm_1", leagueDivisionId: "ldiv_1", leagueId: "lge_1", status: "SCHEDULED", bracketId: "brk_playoff" });
  });

  it("blocks a finals reset when a finals match was sent to DUPR", async () => {
    seedRow("duprMatchSubmission", { id: "sub_p", matchId: "pm_1", matchCode: "9876543210", status: "SUBMITTED" });

    await expect(resetLeaguePlayoffs("lge_1", "ldiv_1")).rejects.toThrow(
      "These finals have matches sent to DUPR. Remove them on the DUPR tab first, then reset the finals.",
    );
    expect(tableRows("bracket").some((row) => row.id === "brk_playoff")).toBe(true);
  });
});
