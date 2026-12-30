import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => {
  const mod = await import("./helpers/fakeDb");
  return { prisma: mod.fakePrisma };
});

import { generateTournamentDraw, resetLeaguePlayoffs } from "@/lib/draws";
import { planTeamRemoval, removeTeamFromDrawOrSchedule, teamRemovalBlockedMessage } from "@/lib/registration-admin";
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
  seedRow("bracket", { id: "brk_old", divisionId: "div_1" });
  seedRow("match", { id: "match_1", divisionId: "div_1", status: "SCHEDULED", bracketId: "brk_old", teamAId: "team_1", teamBId: "team_2" });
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

describe("team removal plan with DUPR matches", () => {
  it("refuses a tournament team removal before any change when the draw has a match sent to DUPR", async () => {
    seedSubmission("SUBMITTED", "1234567890");

    const plan = await planTeamRemoval("tournament", "div_1", "team_2");

    expect(plan).toEqual({ ok: false, reason: "DUPR_SENT" });
    if (!plan.ok) {
      expect(teamRemovalBlockedMessage(plan.reason, "It cannot be withdrawn or disqualified.")).toBe(
        "This draw or schedule has matches sent to DUPR. Remove them on the DUPR tab first. It cannot be withdrawn or disqualified.",
      );
    }
  });

  it("allows a tournament team removal when the sent match was removed on the DUPR tab", async () => {
    seedSubmission("REMOVED", "1234567890");

    expect(await planTeamRemoval("tournament", "div_1", "team_2")).toEqual({ ok: true, mode: "rebuild" });
  });

  it("refuses a league team removal when the schedule has a match sent to DUPR", async () => {
    seedRow("league", { id: "lge_2", name: "Test League 2" });
    seedRow("leagueDivision", { id: "ldiv_2", leagueId: "lge_2", teamSize: 1 });
    seedRow("match", { id: "lm_1", leagueId: "lge_2", leagueDivisionId: "ldiv_2", status: "SCHEDULED", bracketId: null, teamAId: "team_1", teamBId: "team_2" });
    seedRow("duprMatchSubmission", { id: "sub_l", matchId: "lm_1", matchCode: "5555555555", status: "SUBMITTED" });

    expect(await planTeamRemoval("league", "ldiv_2", "team_2")).toEqual({ ok: false, reason: "DUPR_SENT" });
  });

  it("allows a league team removal that only cancels unplayed matches, even with a sent DUPR match", async () => {
    seedRow("league", { id: "lge_2", name: "Test League 2" });
    seedRow("leagueDivision", { id: "ldiv_2", leagueId: "lge_2", teamSize: 1 });
    seedRow("match", { id: "lm_1", leagueId: "lge_2", leagueDivisionId: "ldiv_2", status: "SCHEDULED", bracketId: null, teamAId: "team_1", teamBId: "team_2" });
    seedRow("duprMatchSubmission", { id: "sub_l", matchId: "lm_1", matchCode: "5555555555", status: "SUBMITTED" });
    seedRow("match", { id: "lm_played", leagueId: "lge_2", leagueDivisionId: "ldiv_2", status: "COMPLETED", bracketId: null, teamAId: "team_8", teamBId: "team_9" });
    seedRow("duprMatchSubmission", { id: "sub_p", matchId: "lm_played", matchCode: "7777777777", status: "SUBMITTED" });

    expect(await planTeamRemoval("league", "ldiv_2", "team_2")).toEqual({ ok: true, mode: "cancel" });
  });
});

describe("team removal when fewer than two complete teams remain", () => {
  function seedTeams(divisionField: "tournamentDivisionId" | "leagueDivisionId", divisionId: string, removedStatus: string) {
    seedRow("team", { id: "team_1", [divisionField]: divisionId, status: "ACTIVE", members: [{ userId: "u1", role: "PLAYER" }] });
    seedRow("team", { id: "team_2", [divisionField]: divisionId, status: removedStatus, members: [{ userId: "u2", role: "PLAYER" }] });
  }

  it("does not delete tournament matches sent to DUPR when the draw would be removed", async () => {
    seedTeams("tournamentDivisionId", "div_1", "WITHDRAWN");
    seedSubmission("SUBMITTED", "1234567890");

    await expect(removeTeamFromDrawOrSchedule("tournament", "div_1", "team_2", "rebuild")).rejects.toThrow(
      "This draw has matches sent to DUPR. Remove them on the DUPR tab first, then reset the draw.",
    );
    expect(tableRows("match").some((row) => row.id === "match_1")).toBe(true);
    expect(tableRows("bracket").some((row) => row.id === "brk_old")).toBe(true);
  });

  it("removes the tournament draw when no match was sent to DUPR and fewer than two complete teams remain", async () => {
    seedTeams("tournamentDivisionId", "div_1", "WITHDRAWN");
    seedSubmission("REMOVED", "1234567890");

    const note = await removeTeamFromDrawOrSchedule("tournament", "div_1", "team_2", "rebuild");

    expect(note).toBe(" The draw was removed because fewer than two complete teams remain.");
    expect(tableRows("match").some((row) => row.id === "match_1")).toBe(false);
    expect(tableRows("bracket")).toHaveLength(0);
  });

  it("does not delete league matches sent to DUPR when the schedule would be removed", async () => {
    seedRow("league", { id: "lge_2", name: "Test League 2" });
    seedRow("leagueDivision", { id: "ldiv_2", leagueId: "lge_2", teamSize: 1 });
    seedTeams("leagueDivisionId", "ldiv_2", "WITHDRAWN");
    seedRow("match", { id: "lm_1", leagueId: "lge_2", leagueDivisionId: "ldiv_2", status: "SCHEDULED", bracketId: null });
    seedRow("duprMatchSubmission", { id: "sub_l", matchId: "lm_1", matchCode: "5555555555", status: "SUBMITTED" });

    await expect(removeTeamFromDrawOrSchedule("league", "ldiv_2", "team_2", "rebuild")).rejects.toThrow(
      "This schedule has matches sent to DUPR. Remove them on the DUPR tab first, then reset the schedule.",
    );
    expect(tableRows("match").some((row) => row.id === "lm_1")).toBe(true);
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
