import { describe, expect, it } from "vitest";
import {
  PREP_STEPS,
  ageIssues,
  fieldSizeRows,
  incompleteTeams,
  maxTeamsError,
  prepNextStep,
  prepPrevStep,
  prepStep,
  prepStepBuilt,
  ratingIssues,
  teamInPrep,
  unpaidBalances,
  type PrepDivision,
  type PrepPlayer,
  type PrepRegistration,
  type PrepTeam,
} from "@/lib/prep";

function player(overrides: Partial<PrepPlayer> = {}): PrepPlayer {
  return {
    userId: "u1",
    name: "Ann Lee",
    username: "ann",
    doublesRating: null,
    singlesRating: null,
    birthDate: null,
    ...overrides,
  };
}

function member(p: PrepPlayer = player(), role = "PLAYER"): PrepTeam["members"][number] {
  return { role, player: p };
}

function team(id: string, members: PrepTeam["members"]): PrepTeam {
  return { id, name: `Team ${id}`, members };
}

function division(overrides: Partial<PrepDivision> = {}): PrepDivision {
  return {
    id: "d1",
    name: "Mixed 3.5",
    format: "ROUND_ROBIN",
    category: "DOUBLES",
    teamSize: 2,
    maxTeams: 8,
    bestOf: 1,
    startTime: null,
    matchMinutes: null,
    skillMin: null,
    skillMax: null,
    ageMin: null,
    ageMax: null,
    activeEntries: 0,
    waitlisted: 0,
    teams: [],
    ...overrides,
  };
}

function reg(overrides: Partial<PrepRegistration> = {}): PrepRegistration {
  return {
    id: "r1",
    status: "PENDING_PAYMENT",
    divisionId: "d1",
    divisionName: "Mixed 3.5",
    userId: "u1",
    playerName: "Ann Lee",
    teamName: "Lee / Kim",
    payment: { status: "PENDING", amountCents: 5000 },
    ...overrides,
  };
}

describe("prep steps", () => {
  it("lists the 12 steps in CourtCut order", () => {
    expect(PREP_STEPS).toHaveLength(12);
    expect(PREP_STEPS.map((s) => s.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(PREP_STEPS.map((s) => s.label)).toEqual([
      "Welcome",
      "Unpaid Balances",
      "Incomplete Teams",
      "Rating Check",
      "Age Check",
      "Field Size",
      "Simulator",
      "Timeline",
      "Player Conflicts",
      "Start Times",
      "Max Teams",
      "Notify Participants",
    ]);
    expect(PREP_STEPS.filter(prepStepBuilt).map((s) => s.id)).toEqual([
      "welcome",
      "unpaid",
      "incomplete",
      "rating",
      "age",
      "field",
      "simulator",
      "timeline",
      "conflicts",
      "start-times",
      "max-teams",
      "notify",
    ]);
    expect(PREP_STEPS.filter((s) => !prepStepBuilt(s))).toEqual([]);
  });

  it("walks all 12 steps in order", () => {
    expect(prepPrevStep("welcome")).toBeNull();
    expect(prepNextStep("welcome")).toBe("unpaid");
    expect(prepNextStep("field")).toBe("simulator");
    expect(prepNextStep("simulator")).toBe("timeline");
    expect(prepNextStep("timeline")).toBe("conflicts");
    expect(prepNextStep("conflicts")).toBe("start-times");
    expect(prepNextStep("start-times")).toBe("max-teams");
    expect(prepNextStep("max-teams")).toBe("notify");
    expect(prepNextStep("notify")).toBeNull();
    expect(prepPrevStep("simulator")).toBe("field");
    expect(prepPrevStep("start-times")).toBe("conflicts");
    expect(prepPrevStep("max-teams")).toBe("start-times");
    expect(prepPrevStep("notify")).toBe("max-teams");
    expect(prepNextStep("notify")).toBeNull();
  });

  it("finds a step by id and ignores unknown ids", () => {
    expect(prepStep("max-teams")?.label).toBe("Max Teams");
    expect(prepStep("nope")).toBeNull();
    expect(prepStep(undefined)).toBeNull();
  });
});

describe("teams in the event", () => {
  it("counts confirmed and pending-payment entries and manual teams with no registration", () => {
    expect(teamInPrep("CONFIRMED")).toBe(true);
    expect(teamInPrep("PENDING_PAYMENT")).toBe(true);
    expect(teamInPrep(null)).toBe(true);
    expect(teamInPrep(undefined)).toBe(true);
  });

  it("leaves out waitlisted and cancelled entries", () => {
    expect(teamInPrep("WAITLISTED")).toBe(false);
    expect(teamInPrep("CANCELLED")).toBe(false);
  });
});

describe("unpaid balances", () => {
  it("lists entries with a pending payment and the full amount due", () => {
    const rows = unpaidBalances([reg()]);
    expect(rows).toEqual([
      {
        registrationId: "r1",
        divisionId: "d1",
        divisionName: "Mixed 3.5",
        playerName: "Ann Lee",
        teamName: "Lee / Kim",
        paymentStatus: "PENDING",
        amountCents: 5000,
      },
    ]);
  });

  it("lists a pending-payment entry with no payment and one with a failed payment", () => {
    const rows = unpaidBalances([
      reg({ id: "r1", payment: null }),
      reg({ id: "r2", payment: { status: "FAILED", amountCents: 4000 } }),
    ]);
    expect(rows.map((r) => [r.registrationId, r.paymentStatus, r.amountCents])).toEqual([
      ["r1", null, null],
      ["r2", "FAILED", 4000],
    ]);
  });

  it("skips confirmed, waitlisted and pending entries that already have a paid payment", () => {
    const rows = unpaidBalances([
      reg({ id: "r1", status: "CONFIRMED" }),
      reg({ id: "r2", status: "WAITLISTED" }),
      reg({ id: "r3", payment: { status: "PAID", amountCents: 5000 } }),
    ]);
    expect(rows).toEqual([]);
  });
});

describe("incomplete teams", () => {
  it("lists active teams below the division team size", () => {
    const rows = incompleteTeams([
      division({
        teams: [
          team("t1", [member(player({ userId: "u1" }))]),
          team("t2", [member(player({ userId: "u2" })), member(player({ userId: "u3" }))]),
        ],
      }),
    ]);
    expect(rows).toEqual([
      { teamId: "t1", teamName: "Team t1", divisionId: "d1", divisionName: "Mixed 3.5", rosterCount: 1, teamSize: 2, missing: 1 },
    ]);
  });

  it("does not count a substitute toward team size", () => {
    const rows = incompleteTeams([
      division({
        teams: [
          team("t1", [
            member(player({ userId: "u1" })),
            member(player({ userId: "u2", name: "Sub Sam" }), "SUB"),
          ]),
        ],
      }),
    ]);
    expect(rows.map((r) => [r.teamId, r.rosterCount, r.missing])).toEqual([["t1", 1, 1]]);
  });

  it("handles singles teams and full rosters", () => {
    const rows = incompleteTeams([
      division({
        id: "d-singles",
        name: "Singles 4.0",
        category: "SINGLES",
        teamSize: 1,
        teams: [team("t1", []), team("t2", [member(player({ userId: "u9" }))])],
      }),
    ]);
    expect(rows.map((r) => [r.teamId, r.rosterCount, r.missing])).toEqual([["t1", 0, 1]]);
  });
});

describe("rating check", () => {
  const range = { skillMin: 3, skillMax: 4 };

  it("passes a full team inside the division range and skips divisions without one", () => {
    const rows = ratingIssues([
      division({
        ...range,
        teams: [
          team("t1", [
            member(player({ userId: "u1", doublesRating: 3.2 })),
            member(player({ userId: "u2", doublesRating: 3.8 })),
          ]),
        ],
      }),
      division({
        id: "d2",
        teams: [team("t2", [member(player({ userId: "u3" })), member(player({ userId: "u4" }))])],
      }),
    ]);
    expect(rows).toEqual([]);
  });

  it("flags a team below or above the range", () => {
    const rows = ratingIssues([
      division({
        ...range,
        teams: [
          team("low", [
            member(player({ userId: "u1", doublesRating: 2.5 })),
            member(player({ userId: "u2", doublesRating: 3.0 })),
          ]),
          team("high", [
            member(player({ userId: "u3", doublesRating: 4.5 })),
            member(player({ userId: "u4", doublesRating: 4.5 })),
          ]),
        ],
      }),
    ]);
    expect(rows.map((r) => [r.teamId, r.kind, r.average])).toEqual([
      ["low", "outside", 2.75],
      ["high", "outside", 4.5],
    ]);
    expect(rows[0]!.message).toContain("below the minimum of 3.00");
    expect(rows[1]!.message).toContain("above the maximum of 4.00");
  });

  it("flags a full team with a player who has no rating", () => {
    const rows = ratingIssues([
      division({
        ...range,
        teams: [
          team("t1", [
            member(player({ userId: "u1", name: "Ann Lee", doublesRating: 3.5 })),
            member(player({ userId: "u2", name: "Bo Kim", doublesRating: null })),
          ]),
        ],
      }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "missing", average: null });
    expect(rows[0]!.message).toBe("Rating missing for Bo Kim.");
  });

  it("ignores an incomplete team and a substitute in the average", () => {
    const rows = ratingIssues([
      division({
        ...range,
        teams: [
          team("half", [member(player({ userId: "u1", doublesRating: 2.0 }))]),
          team("full", [
            member(player({ userId: "u2", doublesRating: 3.5 })),
            member(player({ userId: "u3", doublesRating: 3.5 })),
            member(player({ userId: "u4", doublesRating: 2.0 }), "SUB"),
          ]),
        ],
      }),
    ]);
    expect(rows).toEqual([]);
  });

  it("uses the singles rating for a singles division, with a fallback to the other rating", () => {
    const rows = ratingIssues([
      division({
        ...range,
        category: "SINGLES",
        teamSize: 1,
        teams: [
          team("t1", [member(player({ userId: "u1", singlesRating: 4.2, doublesRating: 3.5 }))]),
          team("t2", [member(player({ userId: "u2", singlesRating: null, doublesRating: 3.5 }))]),
        ],
      }),
    ]);
    expect(rows.map((r) => [r.teamId, r.kind, r.average])).toEqual([["t1", "outside", 4.2]]);
    expect(rows[0]!.message).toContain("Player rating");
  });
});

describe("age check", () => {
  const on = new Date("2028-06-15T00:00:00.000Z");
  const birth = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
  const limits = { ageMin: 18, ageMax: 50 };

  it("passes players inside the limits, including at the exact birthday boundaries", () => {
    const rows = ageIssues(
      [
        division({
          ...limits,
          teamSize: 1,
          teams: [
            team("young-edge", [member(player({ userId: "u1", birthDate: birth("2010-06-15") }))]),
            team("old-edge", [member(player({ userId: "u2", birthDate: birth("1978-06-15") }))]),
          ],
        }),
      ],
      on,
    );
    expect(rows).toEqual([]);
  });

  it("flags players below the minimum, above the maximum and without a birth date", () => {
    const rows = ageIssues(
      [
        division({
          ...limits,
          teamSize: 1,
          teams: [
            team("t-young", [member(player({ userId: "u1", name: "Young", birthDate: birth("2012-06-16") }))]),
            team("t-old", [member(player({ userId: "u2", name: "Old", birthDate: birth("1970-01-01") }))]),
            team("t-unknown", [member(player({ userId: "u3", name: "Unknown", birthDate: null }))]),
          ],
        }),
      ],
      on,
    );
    expect(rows.map((r) => [r.playerName, r.kind, r.age])).toEqual([
      ["Young", "young", 15],
      ["Old", "old", 58],
      ["Unknown", "missing", null],
    ]);
    expect(rows[0]!.message).toBe("Age 15 is below the minimum of 18.");
    expect(rows[1]!.message).toBe("Age 58 is above the maximum of 50.");
    expect(rows[2]!.message).toBe("Birth date missing.");
  });

  it("skips divisions without age limits and players who are substitutes", () => {
    const rows = ageIssues(
      [
        division({
          teamSize: 1,
          teams: [team("t1", [member(player({ userId: "u1", birthDate: birth("2015-01-01") }))])],
        }),
        division({
          id: "d2",
          ...limits,
          teamSize: 1,
          teams: [
            team("t2", [member(player({ userId: "u2", birthDate: birth("2015-01-01") }), "SUB")]),
          ],
        }),
      ],
      on,
    );
    expect(rows).toEqual([]);
  });

  it("checks only the minimum or only the maximum when one limit is set", () => {
    const rows = ageIssues(
      [
        division({
          ageMin: 18,
          ageMax: null,
          teamSize: 1,
          teams: [team("t1", [member(player({ userId: "u1", birthDate: birth("2012-06-15") }))])],
        }),
      ],
      on,
    );
    expect(rows.map((r) => r.kind)).toEqual(["young"]);
  });
});

describe("field size", () => {
  const complete = (id: string) => team(id, [member(player({ userId: `${id}a` })), member(player({ userId: `${id}b` }))]);

  it("marks a healthy division OK", () => {
    const rows = fieldSizeRows([division({ maxTeams: 8, waitlisted: 1, teams: [complete("t1"), complete("t2"), complete("t3")] })]);
    expect(rows[0]).toMatchObject({ activeTeams: 3, completeTeams: 3, maxTeams: 8, waitlisted: 1, status: "ok" });
  });

  it("flags a division with too few teams for a draw", () => {
    const empty = fieldSizeRows([division({ teams: [] })])[0]!;
    const one = fieldSizeRows([division({ teams: [complete("t1")] })])[0]!;
    expect(empty.status).toBe("few");
    expect(one.status).toBe("few");
    expect(one.message).toContain("at least 2 teams");
  });

  it("flags a division at capacity", () => {
    const row = fieldSizeRows([division({ maxTeams: 2, teams: [complete("t1"), complete("t2")] })])[0]!;
    expect(row.status).toBe("full");
    expect(row.message).toContain("At capacity");
  });

  it("flags a division where fewer than two complete teams are ready for the draw", () => {
    const row = fieldSizeRows([
      division({ maxTeams: 8, teams: [complete("t1"), team("t2", [member(player({ userId: "u9" }))])] }),
    ])[0]!;
    expect(row.status).toBe("not_ready");
    expect(row.completeTeams).toBe(1);
    expect(row.message).toContain("at least 2 are needed");
  });
});

describe("max teams", () => {
  it("accepts a value between 2 and 128 that is not below the active entries", () => {
    expect(maxTeamsError(2, 0)).toBeNull();
    expect(maxTeamsError(8, 5)).toBeNull();
    expect(maxTeamsError(5, 5)).toBeNull();
    expect(maxTeamsError(128, 100)).toBeNull();
  });

  it("rejects a value below the active entries", () => {
    expect(maxTeamsError(4, 5)).toBe("There are already 5 active entries. Max teams cannot be lower than that.");
  });

  it("rejects values that are not whole numbers or out of range", () => {
    expect(maxTeamsError(1, 0)).toContain("between 2 and 128");
    expect(maxTeamsError(129, 0)).toContain("between 2 and 128");
    expect(maxTeamsError(4.5, 0)).toContain("whole number");
    expect(maxTeamsError(Number.NaN, 0)).toContain("whole number");
    expect(maxTeamsError(Number.POSITIVE_INFINITY, 0)).toContain("whole number");
  });
});
