import { describe, expect, it } from "vitest";
import {
  DEFAULT_DAY_START_MINUTES,
  clockInput,
  defaultMatchMinutes,
  fmtClock,
  fmtLength,
  parseClock,
  parseSimQuery,
  playerConflicts,
  prepDays,
  prepTimesError,
  resolveDayStart,
  resolveDivisionStart,
  resolveMatchMinutes,
  simQueryString,
  simulatePrepDay,
  simulatedPlayerMatches,
  startTimeEmails,
  startTimeNotices,
  type PrepPlayerMatch,
  type PrepSimCourt,
  type PrepSimDivisionInput,
  type PrepSimResult,
} from "@/lib/prep-sim";

function courts(count: number): PrepSimCourt[] {
  return Array.from({ length: count }, (_, i) => ({ id: `c${i + 1}`, name: `Court ${i + 1}` }));
}

function div(over: Partial<PrepSimDivisionInput> & { teamCount?: number } = {}): PrepSimDivisionInput {
  const teamCount = over.teamCount ?? 4;
  const teams = over.teams ?? Array.from({ length: teamCount }, (_, i) => ({ name: `T${i + 1}`, players: [] }));
  return {
    id: "d1",
    name: "Mixed 3.5",
    format: "ROUND_ROBIN",
    startMinute: DEFAULT_DAY_START_MINUTES,
    matchMinutes: 25,
    teamCount,
    teams,
    ...over,
  };
}

function run(divisions: PrepSimDivisionInput[], courtCount = 2, dayStart = DEFAULT_DAY_START_MINUTES): PrepSimResult {
  return simulatePrepDay({ dayStart, courts: courts(courtCount), divisions });
}

/** True when a team plays two matches in the same slot or in overlapping slots. */
function teamOverlap(sim: PrepSimResult): string[] {
  const bad: string[] = [];
  for (let i = 0; i < sim.slots.length; i++) {
    for (let j = i + 1; j < sim.slots.length; j++) {
      const a = sim.slots[i]!;
      const b = sim.slots[j]!;
      if (a.divisionId !== b.divisionId) continue;
      if (b.startMinute >= a.endMinute || a.startMinute >= b.endMinute) continue;
      const aTeams = [a.teamAIndex, a.teamBIndex].filter((x) => x != null);
      const bTeams = [b.teamAIndex, b.teamBIndex].filter((x) => x != null);
      if (aTeams.some((t) => bTeams.includes(t))) bad.push(`${a.code} vs ${b.code}`);
    }
  }
  return bad;
}

describe("clock and defaults", () => {
  it("reads HH:MM text and rejects other text", () => {
    expect(parseClock("08:00")).toBe(480);
    expect(parseClock("18:30")).toBe(1110);
    expect(parseClock("00:05")).toBe(5);
    expect(parseClock("23:59")).toBe(1439);
    expect(parseClock("24:00")).toBeNull();
    expect(parseClock("8:00")).toBeNull();
    expect(parseClock("08:60")).toBeNull();
    expect(parseClock("")).toBeNull();
    expect(parseClock(null)).toBeNull();
  });

  it("formats times and lengths for people", () => {
    expect(fmtClock(480)).toBe("8:00 AM");
    expect(fmtClock(12 * 60)).toBe("12:00 PM");
    expect(fmtClock(12 * 60 + 30)).toBe("12:30 PM");
    expect(fmtClock(18 * 60)).toBe("6:00 PM");
    expect(fmtClock(0)).toBe("12:00 AM");
    expect(fmtClock(24 * 60 + 25)).toBe("12:25 AM (next day)");
    expect(fmtLength(25)).toBe("25m");
    expect(fmtLength(60)).toBe("1h");
    expect(fmtLength(125)).toBe("2h 5m");
    expect(fmtLength(0)).toBe("0m");
    expect(clockInput(480)).toBe("08:00");
    expect(clockInput(1110)).toBe("18:30");
    expect(clockInput(null)).toBe("");
  });

  it("uses the default minutes per match for each best-of", () => {
    expect(defaultMatchMinutes(1)).toBe(25);
    expect(defaultMatchMinutes(3)).toBe(40);
    expect(defaultMatchMinutes(5)).toBe(55);
    expect(resolveMatchMinutes(null, 1)).toBe(25);
    expect(resolveMatchMinutes(null, 3)).toBe(40);
    expect(resolveMatchMinutes(null, 5)).toBe(55);
    expect(resolveMatchMinutes(30, 5)).toBe(30);
    expect(resolveMatchMinutes(0, 3)).toBe(40);
  });

  it("falls back to the day start and to 08:00 when a time is null or bad", () => {
    expect(resolveDayStart(null)).toBe(480);
    expect(resolveDayStart("07:30")).toBe(450);
    expect(resolveDayStart("nope")).toBe(480);
    expect(resolveDivisionStart(null, 480)).toBe(480);
    expect(resolveDivisionStart("18:00", 480)).toBe(1080);
    expect(resolveDivisionStart("bad", 480)).toBe(480);
  });

  it("accepts empty times (use the default) and rejects bad ones", () => {
    expect(prepTimesError("", [{ name: "A", startTime: "", matchMinutes: "" }])).toBeNull();
    expect(prepTimesError("08:30", [{ name: "A", startTime: "18:00", matchMinutes: "30" }])).toBeNull();
    expect(prepTimesError("8am", [{ name: "A", startTime: "", matchMinutes: "" }])).toContain("Day start");
    expect(prepTimesError("08:00", [{ name: "Mixed 3.5", startTime: "25:00", matchMinutes: "" }])).toBe(
      "Mixed 3.5: start time must be a time like 09:00.",
    );
    expect(prepTimesError("08:00", [{ name: "Mixed 3.5", startTime: "", matchMinutes: "4" }])).toContain(
      "between 5 and 240",
    );
    expect(prepTimesError("08:00", [{ name: "Mixed 3.5", startTime: "", matchMinutes: "20.5" }])).toContain(
      "whole number",
    );
  });

  it("lists each day of a multi-day tournament, both ends included", () => {
    expect(prepDays(new Date("2027-01-16T00:00:00.000Z"), new Date("2027-01-18T00:00:00.000Z"))).toEqual([
      "2027-01-16",
      "2027-01-17",
      "2027-01-18",
    ]);
    expect(prepDays(new Date("2027-01-16T15:00:00.000Z"), new Date("2027-01-16T15:00:00.000Z"))).toEqual(["2027-01-16"]);
  });
});

describe("simulator", () => {
  it("runs a 4-team round robin in three rounds on two courts", () => {
    const sim = run([div({ teamCount: 4 })], 2);
    expect(sim.totalMatches).toBe(6);
    expect(sim.divisions[0]).toMatchObject({ matches: 6, rounds: 3, startMinute: 480, endMinute: 555 });
    // Round 1 at 8:00 on both courts, round 2 at 8:25, round 3 at 8:50.
    expect(sim.slots.map((s) => [s.code, s.courtName, s.startMinute, s.endMinute])).toEqual([
      ["RR1", "Court 1", 480, 505],
      ["RR2", "Court 2", 480, 505],
      ["RR3", "Court 1", 505, 530],
      ["RR4", "Court 2", 505, 530],
      ["RR5", "Court 1", 530, 555],
      ["RR6", "Court 2", 530, 555],
    ]);
    // Every pair of teams meets once.
    const pairs = new Set(sim.slots.map((s) => [s.teamAIndex, s.teamBIndex].sort().join("-")));
    expect(pairs.size).toBe(6);
    expect(teamOverlap(sim)).toEqual([]);
  });

  it("never puts a team in two matches at the same time", () => {
    const sim = run([div({ teamCount: 7 })], 2);
    expect(sim.totalMatches).toBe(21);
    expect(sim.divisions[0]!.rounds).toBe(7);
    const pairs = new Set(sim.slots.map((s) => [s.teamAIndex, s.teamBIndex].sort().join("-")));
    expect(pairs.size).toBe(21);
    expect(teamOverlap(sim)).toEqual([]);
  });

  it("uses a single court for round after round and keeps the round order", () => {
    const sim = run([div({ teamCount: 3 })], 1);
    expect(sim.slots.map((s) => [s.code, s.startMinute, s.endMinute])).toEqual([
      ["RR1", 480, 505],
      ["RR2", 505, 530],
      ["RR3", 530, 555],
    ]);
  });

  it("leaves round-1 byes out of single elimination and finishes before the final", () => {
    const six = run([div({ format: "SINGLE_ELIMINATION", teamCount: 6 })], 4);
    expect(six.totalMatches).toBe(5);
    expect(six.slots.map((s) => s.code)).toEqual(["R1-1", "R1-2", "SF-1", "SF-2", "F"]);
    const final = six.slots[six.slots.length - 1]!;
    const semis = six.slots.filter((s) => s.code.startsWith("SF"));
    for (const semi of semis) expect(final.startMinute).toBeGreaterThanOrEqual(semi.endMinute);

    const eight = run([div({ format: "SINGLE_ELIMINATION", teamCount: 8 })], 4);
    expect(eight.totalMatches).toBe(7);
    expect(eight.slots.filter((s) => s.code.startsWith("R1"))).toHaveLength(4);
    expect(eight.slots.filter((s) => s.code.startsWith("SF"))).toHaveLength(2);
    expect(eight.slots.filter((s) => s.code === "F")).toHaveLength(1);
    expect(teamOverlap(eight)).toEqual([]);
  });

  it("builds a double-elimination plan in winners, losers and grand final order", () => {
    const four = run([div({ format: "DOUBLE_ELIMINATION", teamCount: 4 })], 4);
    expect(four.slots.map((s) => s.code)).toEqual(["W1-1", "W1-2", "L1-1", "W2-1", "L2-1", "GF"]);
    const gf = four.slots[four.slots.length - 1]!;
    const lFinal = four.slots.find((s) => s.code === "L2-1")!;
    expect(gf.startMinute).toBeGreaterThanOrEqual(lFinal.endMinute);

    const eight = run([div({ format: "DOUBLE_ELIMINATION", teamCount: 8 })], 8);
    expect(eight.totalMatches).toBe(14);
  });

  it("runs pool play as two pools of four for eight teams", () => {
    const sim = run([div({ format: "POOL_PLAY", teamCount: 8 })], 4);
    expect(sim.totalMatches).toBe(12);
    expect(sim.slots.filter((s) => s.code.startsWith("A"))).toHaveLength(6);
    expect(sim.slots.filter((s) => s.code.startsWith("B"))).toHaveLength(6);
    // Both pools run round by round, so their rounds interleave on the courts.
    expect(sim.slots.map((s) => s.code).slice(0, 6)).toEqual(["A1", "B1", "A2", "B2", "A3", "B3"]);
    expect(teamOverlap(sim)).toEqual([]);
  });

  it("shares courts between divisions by taking the earliest free court", () => {
    const oneCourt = run(
      [
        div({ id: "a", name: "A", teamCount: 2 }),
        div({ id: "b", name: "B", teamCount: 2 }),
      ],
      1,
    );
    expect(oneCourt.slots.map((s) => [s.divisionId, s.startMinute, s.endMinute])).toEqual([
      ["a", 480, 505],
      ["b", 505, 530],
    ]);
    const twoCourts = run(
      [
        div({ id: "a", name: "A", teamCount: 2 }),
        div({ id: "b", name: "B", teamCount: 2 }),
      ],
      2,
    );
    expect(twoCourts.slots.map((s) => [s.divisionId, s.courtName, s.startMinute])).toEqual([
      ["a", "Court 1", 480],
      ["b", "Court 2", 480],
    ]);
  });

  it("keeps a division on the free courts while another division uses the first ones", () => {
    const sim = run(
      [
        div({ id: "a", name: "A", teamCount: 4 }),
        div({ id: "b", name: "B", teamCount: 2 }),
      ],
      3,
    );
    const b = sim.slots.filter((s) => s.divisionId === "b");
    expect(b.map((s) => [s.courtName, s.startMinute])).toEqual([["Court 3", 480]]);
  });

  it("starts a division at its own start time and uses its own minutes per match", () => {
    const sim = run([div({ teamCount: 2, startMinute: 18 * 60, matchMinutes: 40 })], 1);
    expect(sim.slots.map((s) => [s.startMinute, s.endMinute])).toEqual([[1080, 1120]]);
    expect(fmtClock(sim.slots[0]!.startMinute)).toBe("6:00 PM");
    expect(sim.divisions[0]!.matchMinutes).toBe(40);
  });

  it("skips a division with fewer than two teams and reports zero matches", () => {
    const sim = run(
      [
        div({ id: "a", name: "A", teamCount: 1 }),
        div({ id: "b", name: "B", teamCount: 2 }),
      ],
      2,
    );
    expect(sim.divisions[0]).toMatchObject({ divisionId: "a", matches: 0, startMinute: null, endMinute: null });
    expect(sim.divisions[1]).toMatchObject({ divisionId: "b", matches: 1 });
    expect(sim.totalMatches).toBe(1);
  });

  it("returns an empty plan when no court is ticked", () => {
    const sim = run([div({ teamCount: 4 })], 0);
    expect(sim.totalMatches).toBe(0);
    expect(sim.slots).toEqual([]);
    expect(sim.startMinute).toBeNull();
    expect(sim.divisions[0]!.matches).toBe(0);
  });
});

function match(label: string, startMinute: number, endMinute: number, players: Array<[string, string]>): PrepPlayerMatch {
  return { label, startMinute, endMinute, players: players.map(([userId, name]) => ({ userId, name })) };
}

describe("player conflicts", () => {
  it("flags a player in two matches at the same time", () => {
    const rows = playerConflicts([
      match("Men · RR1", 480, 505, [["u1", "Ann Lee"], ["u2", "Bo Kim"]]),
      match("Mixed · A1", 480, 505, [["u1", "Ann Lee"], ["u3", "Cy Park"]]),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: "u1", playerName: "Ann Lee", kind: "overlap" });
    expect(rows[0]!.first.label).toBe("Men · RR1");
    expect(rows[0]!.second.label).toBe("Mixed · A1");
  });

  it("flags two matches back to back when one ends as the next starts", () => {
    const rows = playerConflicts([
      match("Men · RR1", 480, 505, [["u1", "Ann Lee"]]),
      match("Mixed · A1", 505, 530, [["u1", "Ann Lee"]]),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "back_to_back", userId: "u1" });
  });

  it("does not flag a match that starts after a rest slot", () => {
    const rows = playerConflicts([
      match("Men · RR1", 480, 505, [["u1", "Ann Lee"]]),
      match("Mixed · A1", 530, 555, [["u1", "Ann Lee"]]),
    ]);
    expect(rows).toEqual([]);
  });

  it("checks simulated slots with real players and skips placeholder teams", () => {
    const ann = { userId: "u1", name: "Ann Lee" };
    const bo = { userId: "u2", name: "Bo Kim" };
    const cy = { userId: "u3", name: "Cy Park" };
    const inputs = [
      div({
        id: "men",
        name: "Men",
        teamCount: 3,
        teams: [
          { name: "Lee / Kim", players: [ann, bo] },
          { name: "Park / Diaz", players: [cy] },
          { name: "Team 3", players: [] },
        ],
      }),
      div({ id: "mixed", name: "Mixed", teamCount: 2, teams: [{ name: "Lee / Park", players: [ann] }, { name: "Team 2", players: [] }] }),
    ];
    const sim = run(inputs, 1);
    const simulated = simulatedPlayerMatches(sim, inputs);
    // Only matches with at least one real player are kept.
    expect(simulated.every((m) => m.players.length > 0)).toBe(true);
    const existing = [match("Other event · Court 1", 480, 505, [["u2", "Bo Kim"]])];
    const rows = playerConflicts([...simulated, ...existing]);
    // Ann Lee plays two Men matches back to back; Bo Kim's first Men match starts as the
    // existing match on Court 1 ends.
    expect(rows.some((r) => r.playerName === "Ann Lee" && r.kind === "back_to_back")).toBe(true);
    expect(rows.some((r) => r.playerName === "Bo Kim" && r.kind === "back_to_back" && r.first.label.startsWith("Other event"))).toBe(true);
    expect(rows.every((r) => r.playerName !== "Team 3")).toBe(true);
  });
});

describe("simulator query", () => {
  const opts = {
    days: ["2027-01-16", "2027-01-17"],
    courts: courts(3),
    divisions: [
      { id: "a", activeTeams: 7 },
      { id: "b", activeTeams: 6 },
    ],
  };

  it("uses defaults when the URL has no simulator values", () => {
    expect(parseSimQuery({}, opts)).toEqual({ day: "2027-01-16", courtIds: ["c1", "c2", "c3"], teamCounts: { a: 7, b: 6 } });
  });

  it("reads a chosen day, courts and team counts", () => {
    expect(
      parseSimQuery({ day: "2027-01-17", courts: ["c1", "c3"], "teams.a": "4" }, opts),
    ).toEqual({ day: "2027-01-17", courtIds: ["c1", "c3"], teamCounts: { a: 4, b: 6 } });
  });

  it("treats an empty court list as no courts ticked, and ignores bad values", () => {
    expect(parseSimQuery({ courts: "" }, opts).courtIds).toEqual([]);
    expect(parseSimQuery({ courts: ["", "c2"] }, opts).courtIds).toEqual(["c2"]);
    expect(parseSimQuery({ day: "2030-01-01", "teams.a": "-3", "teams.b": "x" }, opts)).toEqual({
      day: "2027-01-16",
      courtIds: ["c1", "c2", "c3"],
      teamCounts: { a: 7, b: 6 },
    });
  });

  it("keeps an empty court list in the query text so the link does not fall back to all courts", () => {
    const q = parseSimQuery({ courts: "" }, opts);
    expect(q.courtIds).toEqual([]);
    const back = new URLSearchParams(simQueryString(q, ["a", "b"]));
    expect(back.getAll("courts")).toEqual([""]);
    expect(parseSimQuery(Object.fromEntries(back), opts).courtIds).toEqual([]);
  });

  it("writes the query text that the wizard links carry", () => {
    const q = parseSimQuery({ day: "2027-01-17", courts: ["c2"], "teams.a": "4" }, opts);
    const text = simQueryString(q, ["a", "b"]);
    const back = new URLSearchParams(text);
    expect(back.get("day")).toBe("2027-01-17");
    expect(back.getAll("courts")).toEqual(["c2"]);
    expect(back.get("teams.a")).toBe("4");
    expect(back.get("teams.b")).toBe("6");
    expect(parseSimQuery(Object.fromEntries(back), opts)).toEqual(q);
  });
});

describe("start-time notices", () => {
  const base = {
    tournamentName: "Brooklyn Winter Open",
    tournamentSlug: "brooklyn-winter-open",
    day: "2027-01-16",
    dayLabel: "Sat, January 16, 2027",
  };

  it("sends one notice per player with the division's planned start time", () => {
    const notices = startTimeNotices({
      ...base,
      divisions: [
        { id: "men", name: "Men's Doubles", startMinute: 480, matches: 3, playerIds: ["u1", "u2", "u1"] },
        { id: "mixed", name: "Mixed Doubles", startMinute: 600, matches: 6, playerIds: ["u2", "u3"] },
      ],
    });
    expect(notices).toEqual([
      {
        userId: "u1",
        type: "SCHEDULE",
        title: "Brooklyn Winter Open start time",
        body: "Men's Doubles starts at 8:00 AM on Sat, January 16, 2027. Times are estimates and subject to change.",
        link: "/tournaments/brooklyn-winter-open",
      },
      {
        userId: "u2",
        type: "SCHEDULE",
        title: "Brooklyn Winter Open start time",
        body: "Men's Doubles starts at 8:00 AM on Sat, January 16, 2027. Times are estimates and subject to change.",
        link: "/tournaments/brooklyn-winter-open",
      },
      {
        userId: "u2",
        type: "SCHEDULE",
        title: "Brooklyn Winter Open start time",
        body: "Mixed Doubles starts at 10:00 AM on Sat, January 16, 2027. Times are estimates and subject to change.",
        link: "/tournaments/brooklyn-winter-open",
      },
      {
        userId: "u3",
        type: "SCHEDULE",
        title: "Brooklyn Winter Open start time",
        body: "Mixed Doubles starts at 10:00 AM on Sat, January 16, 2027. Times are estimates and subject to change.",
        link: "/tournaments/brooklyn-winter-open",
      },
    ]);
  });

  it("skips a division without matches or without a start time, and empty player ids", () => {
    const notices = startTimeNotices({
      ...base,
      divisions: [
        { id: "a", name: "No matches", startMinute: null, matches: 0, playerIds: ["u1"] },
        { id: "b", name: "No start", startMinute: null, matches: 4, playerIds: ["u2"] },
        { id: "c", name: "Nobody", startMinute: 540, matches: 2, playerIds: [""] },
      ],
    });
    expect(notices).toEqual([]);
  });

  it("sends notices from the simulated plan of a day", () => {
    const sim = run([div({ id: "men", name: "Men's Doubles", teamCount: 2, startMinute: 1080 })], 1);
    const notices = startTimeNotices({
      ...base,
      divisions: [
        {
          id: "men",
          name: "Men's Doubles",
          startMinute: sim.divisions[0]!.startMinute,
          matches: sim.divisions[0]!.matches,
          playerIds: ["u1"],
        },
      ],
    });
    expect(notices).toHaveLength(1);
    expect(notices[0]!.body).toContain("starts at 6:00 PM");
  });
});

describe("start-time emails", () => {
  const base = {
    tournamentName: "Brooklyn Winter Open",
    tournamentSlug: "brooklyn-winter-open",
    day: "2027-01-16",
    dayLabel: "Sat, January 16, 2027",
  };
  const notices = startTimeNotices({
    ...base,
    divisions: [
      { id: "men", name: "Men's Doubles", startMinute: 480, matches: 3, playerIds: ["u1", "u2", "u3"] },
      { id: "mixed", name: "Mixed Doubles", startMinute: 600, matches: 6, playerIds: ["u1", "u4"] },
    ],
  });

  it("makes one email per player per division and skips players with no email address", () => {
    const { messages, skipped } = startTimeEmails({
      notices,
      emails: { u1: " ann@example.com ", u2: "", u3: "not-an-email", u4: "bo@example.com" },
      appUrl: "https://thirdshot.app/",
    });
    expect(skipped).toBe(2);
    expect(messages.map((m) => [m.userId, m.to, m.subject])).toEqual([
      ["u1", "ann@example.com", "Brooklyn Winter Open start time"],
      ["u1", "ann@example.com", "Brooklyn Winter Open start time"],
      ["u4", "bo@example.com", "Brooklyn Winter Open start time"],
    ]);
    expect(messages[0]!.text).toBe(
      "Men's Doubles starts at 8:00 AM on Sat, January 16, 2027. Times are estimates and subject to change.\n\nSee the tournament page: https://thirdshot.app/tournaments/brooklyn-winter-open",
    );
    expect(messages[1]!.text).toContain("Mixed Doubles starts at 10:00 AM");
  });

  it("counts every notice as skipped when nobody has an email address", () => {
    const { messages, skipped } = startTimeEmails({ notices, emails: {}, appUrl: "https://thirdshot.app" });
    expect(messages).toEqual([]);
    expect(skipped).toBe(5);
  });
});
