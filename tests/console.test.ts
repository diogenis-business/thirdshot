import { describe, expect, it } from "vitest";
import { TV_KEY_LENGTH, newTvKey } from "@/lib/tv";
import {
  assignProblem,
  autoAssignPlan,
  autoAssignReport,
  busyPlayers,
  courtCallMessages,
  courtCallReport,
  elapsedMinutes,
  fmtElapsed,
  liveMatchOnCourt,
  nextUp,
  openCourts,
  queueEntries,
  type ConsoleCourt,
  type ConsoleMatch,
  type ConsolePlayer,
  type ConsoleTeam,
} from "@/lib/match-console";

const courts: ConsoleCourt[] = [
  { id: "c1", name: "Court 1", status: "ACTIVE" },
  { id: "c2", name: "Court 2", status: "ACTIVE" },
  { id: "c3", name: "Court 3", status: "MAINTENANCE" },
];

function team(id: string, name: string, players: ConsolePlayer[]): ConsoleTeam {
  return { id, name, players };
}

function match(over: Partial<ConsoleMatch> & { id: string }): ConsoleMatch {
  return {
    divisionId: "d1",
    divisionName: "Men's Doubles",
    divisionSort: 0,
    poolName: null,
    roundName: null,
    round: 1,
    matchNumber: 1,
    status: "SCHEDULED",
    courtId: null,
    scheduledAt: null,
    startedAt: null,
    queueOrder: null,
    teamA: team("a1", "Lee / Kim", [{ id: "pa1", name: "Ann Lee" }, { id: "pa2", name: "Bo Kim" }]),
    teamB: team("b1", "Park / Diaz", [{ id: "pb1", name: "Cy Park" }, { id: "pb2", name: "Dee Diaz" }]),
    ...over,
  };
}

describe("match queue", () => {
  it("lists only scheduled matches with both teams, across divisions and pools", () => {
    const queue = queueEntries(
      [
        match({ id: "done", status: "COMPLETED" }),
        match({ id: "live", status: "IN_PROGRESS", courtId: "c1" }),
        match({ id: "tbd", teamB: null }),
        match({ id: "men", divisionId: "d1", poolName: "Pool A" }),
        match({ id: "mixed", divisionId: "d2", divisionName: "Mixed Doubles", divisionSort: 1, poolName: "Pool B" }),
      ],
      courts,
    );
    expect(queue.map((q) => q.match.id)).toEqual(["men", "mixed"]);
  });

  it("puts ready matches first, then by time (no time last), division, round and match number", () => {
    const live = match({
      id: "live",
      status: "IN_PROGRESS",
      courtId: "c1",
      teamA: team("x1", "Lee / Ito", [{ id: "u1", name: "Ann Lee" }, { id: "u2", name: "Bo Kim" }]),
      teamB: team("x2", "Ju / Kay", [{ id: "u7", name: "Gil Hall" }, { id: "u8", name: "Hal Ju" }]),
    });
    const queue = queueEntries(
      [
        live,
        match({
          id: "waiting",
          matchNumber: 2,
          scheduledAt: new Date("2027-01-16T08:00:00Z"),
          teamA: team("w1", "Lee / Park", [{ id: "u1", name: "Ann Lee" }, { id: "u3", name: "Cy Park" }]),
        }),
        match({ id: "late", matchNumber: 5, scheduledAt: new Date("2027-01-16T10:00:00Z") }),
        match({ id: "early-b", divisionSort: 1, matchNumber: 1, scheduledAt: new Date("2027-01-16T09:00:00Z") }),
        match({ id: "early-a", divisionSort: 0, matchNumber: 3, scheduledAt: new Date("2027-01-16T09:00:00Z") }),
        match({ id: "no-time", matchNumber: 1 }),
      ],
      courts,
    );
    expect(queue.map((q) => q.match.id)).toEqual(["early-a", "early-b", "late", "no-time", "waiting"]);
    expect(queue.find((q) => q.match.id === "waiting")!.waitingOn.map((w) => w.playerName)).toEqual(["Ann Lee"]);
  });

  it("marks a match waiting on players when a player is in a live match on another court", () => {
    const live = match({
      id: "live",
      status: "IN_PROGRESS",
      courtId: "c2",
      teamA: team("x1", "Lee / Fox", [{ id: "u1", name: "Ann Lee" }, { id: "u5", name: "Eve Fox" }]),
      teamB: team("x2", "Gray / Hall", [{ id: "u6", name: "Fay Gray" }, { id: "u9", name: "Ian Moss" }]),
    });
    const next = match({ id: "next", teamA: team("a1", "Lee / Kim", [{ id: "u1", name: "Ann Lee" }, { id: "u2", name: "Bo Kim" }]) });
    const free = match({ id: "free", matchNumber: 2, teamA: team("c1", "Hall / Ito", [{ id: "u7", name: "Gil Hall" }]), teamB: team("c2", "Ju / Kay", [{ id: "u8", name: "Hal Ju" }]) });
    const queue = queueEntries([live, next, free], courts);
    expect(queue.map((q) => [q.match.id, q.waitingOn.map((w) => `${w.playerName}@${w.courtName}`)])).toEqual([
      ["free", []],
      ["next", ["Ann Lee@Court 2"]],
    ]);
  });

  it("ignores an empty live match with no players when checking busy players", () => {
    const live = match({ id: "live", status: "IN_PROGRESS", courtId: "c1", teamA: null, teamB: null });
    expect(busyPlayers([live], courts).size).toBe(0);
  });
});

describe("courts and assignment checks", () => {
  it("shows only active courts with no live match as open", () => {
    const live = match({ id: "live", status: "IN_PROGRESS", courtId: "c1" });
    expect(liveMatchOnCourt([live], "c1")?.id).toBe("live");
    expect(openCourts(courts, [live]).map((c) => c.id)).toEqual(["c2"]);
  });

  it("allows a ready match on an open active court", () => {
    const m = match({ id: "m" });
    const court = courts[0]!;
    expect(assignProblem({ match: m, court, courtBusy: null, busy: new Map() })).toBeNull();
  });

  it("blocks a court that already has a live match", () => {
    const m = match({ id: "m" });
    const live = match({ id: "live", status: "IN_PROGRESS", courtId: "c1", teamA: team("x", "Hall / Ito", []), teamB: team("y", "Ju / Kay", []) });
    const problem = assignProblem({ match: m, court: courts[0]!, courtBusy: live, busy: new Map() });
    expect(problem).toBe("Court 1 already has a live match (Hall / Ito vs Ju / Kay). Finish it or return it to the queue first.");
  });

  it("blocks a player who is still playing in another live match", () => {
    const live = match({ id: "live", status: "IN_PROGRESS", courtId: "c2" });
    const m = match({ id: "m" });
    const busy = busyPlayers([live], courts);
    expect(assignProblem({ match: m, court: courts[0]!, courtBusy: null, busy })).toBe(
      "Ann Lee is still playing on Court 2 (Lee / Kim vs Park / Diaz). Send this match when that one ends.",
    );
  });

  it("blocks a match without both teams, a finished match, a match already live, and a non-active court", () => {
    const court = courts[0]!;
    const busy = new Map();
    expect(assignProblem({ match: match({ id: "a", teamB: null }), court, courtBusy: null, busy })).toBe(
      "This match is still waiting for both teams.",
    );
    expect(assignProblem({ match: match({ id: "b", status: "COMPLETED" }), court, courtBusy: null, busy })).toBe(
      "Only a scheduled match can be sent to a court.",
    );
    expect(assignProblem({ match: match({ id: "c", status: "IN_PROGRESS", courtId: "c1" }), court, courtBusy: null, busy })).toBe(
      "This match is already live on this court.",
    );
    expect(assignProblem({ match: match({ id: "d", status: "IN_PROGRESS", courtId: "c2" }), court, courtBusy: null, busy })).toBe(
      "This match is already live on another court.",
    );
    expect(assignProblem({ match: match({ id: "e" }), court: courts[2]!, courtBusy: null, busy })).toBe(
      "Court 3 is not active. Choose an active court.",
    );
  });
});

describe("court call notices", () => {
  const live = match({
    id: "m1",
    matchNumber: 4,
    poolName: "Pool A",
    roundName: "Round 2",
    teamA: team("a1", "Ashford / Bennett", [{ id: "u1", name: "Ann Lee" }, { id: "u2", name: "Bo Kim" }]),
    teamB: team("b1", "Carter / Diaz", [{ id: "u3", name: "Cy Park" }, { id: "u4", name: "Dee Diaz" }]),
  });

  it("writes one in-app notice and one email per player on both teams", () => {
    const { notices, emails, skipped } = courtCallMessages({
      match: live,
      courtName: "Court 1",
      eventName: "Brooklyn Winter Open",
      appUrl: "https://thirdshot.app/",
      emails: { u1: " ann@example.com ", u2: "bo@example.com", u3: "", u4: "not-an-email" },
    });
    expect(skipped).toBe(2);
    expect(notices.map((n) => [n.userId, n.type, n.title, n.link])).toEqual([
      ["u1", "MATCH", "You're on Court 1 now", "/my-matches"],
      ["u2", "MATCH", "You're on Court 1 now", "/my-matches"],
      ["u3", "MATCH", "You're on Court 1 now", "/my-matches"],
      ["u4", "MATCH", "You're on Court 1 now", "/my-matches"],
    ]);
    expect(notices[0]!.body).toBe(
      "Brooklyn Winter Open · Men's Doubles · Pool A · Round 2 · Match #4: Ashford / Bennett vs Carter / Diaz. Head to Court 1 for your match.",
    );
    expect(emails.map((e) => [e.userId, e.to, e.subject])).toEqual([
      ["u1", "ann@example.com", "Brooklyn Winter Open: go to Court 1 now"],
      ["u2", "bo@example.com", "Brooklyn Winter Open: go to Court 1 now"],
    ]);
    expect(emails[0]!.text).toBe(
      "You're on Court 1 now\n\nBrooklyn Winter Open · Men's Doubles · Pool A · Round 2 · Match #4: Ashford / Bennett vs Carter / Diaz. Head to Court 1 for your match.\n\nSee your matches: https://thirdshot.app/my-matches",
    );
  });

  it("keeps the in-app notice for every player and counts all as skipped when nobody has an email address", () => {
    const { notices, emails, skipped } = courtCallMessages({
      match: live,
      courtName: "Court 2",
      eventName: "Brooklyn Winter Open",
      appUrl: "https://thirdshot.app",
      emails: {},
    });
    expect(notices).toHaveLength(4);
    expect(emails).toEqual([]);
    expect(skipped).toBe(4);
  });

  it("notices a player once and skips empty teams, and falls back to the round when no pool is set", () => {
    const shared = match({
      id: "m2",
      round: 3,
      poolName: null,
      roundName: null,
      teamA: team("a1", "Solo", [{ id: "u1", name: "Ann Lee" }, { id: "u1", name: "Ann Lee" }]),
      teamB: null,
    });
    const { notices, skipped } = courtCallMessages({
      match: shared,
      courtName: "Court 3",
      eventName: "Brooklyn Winter Open",
      appUrl: "https://thirdshot.app",
      emails: { u1: "ann@example.com" },
    });
    expect(notices).toHaveLength(1);
    expect(notices[0]!.body).toContain(" · Round 3 · ");
    expect(notices[0]!.body).toContain("Solo vs TBD");
    expect(skipped).toBe(0);
  });

  it("does not repeat the pool name when the round label is the same", () => {
    const pool = match({ id: "m3", matchNumber: 2, poolName: "Pool A", roundName: "Pool A" });
    const { notices } = courtCallMessages({
      match: pool,
      courtName: "Court 4",
      eventName: "Brooklyn Winter Open",
      appUrl: "https://thirdshot.app",
      emails: {},
    });
    expect(notices[0]!.body).toContain("Men's Doubles · Pool A · Match #2: ");
    expect(notices[0]!.body).not.toContain("Pool A · Pool A");
  });
});

describe("queue order", () => {
  it("keeps the organiser's saved order ahead of the default sort", () => {
    const queue = queueEntries(
      [
        match({ id: "a", matchNumber: 1, queueOrder: 3 }),
        match({ id: "b", matchNumber: 2, queueOrder: 1 }),
        match({ id: "c", matchNumber: 3, queueOrder: 2 }),
        match({ id: "new", matchNumber: 4 }),
      ],
      courts,
    );
    expect(queue.map((q) => q.match.id)).toEqual(["b", "c", "a", "new"]);
  });
});

describe("auto-assign", () => {
  const p = (id: string): ConsolePlayer => ({ id, name: `Player ${id}` });

  it("fills open courts in court order with the first ready queue matches", () => {
    const m1 = match({ id: "m1", queueOrder: 1, teamA: team("a1", "A", [p("1"), p("2")]), teamB: team("b1", "B", [p("3"), p("4")]) });
    const m2 = match({ id: "m2", queueOrder: 2, teamA: team("a2", "C", [p("5"), p("6")]), teamB: team("b2", "D", [p("7"), p("8")]) });
    const m3 = match({ id: "m3", queueOrder: 3, teamA: team("a3", "E", [p("9"), p("10")]), teamB: team("b3", "F", [p("11"), p("12")]) });
    const list = [m1, m2, m3];
    const plan = autoAssignPlan({ courts, openCourts: openCourts(courts, list), queue: queueEntries(list, courts), live: list });
    expect(plan.map((x) => [x.court.id, x.match.id])).toEqual([["c1", "m1"], ["c2", "m2"]]);
  });

  it("skips a match whose player is already on a court, or picked for an earlier court in the same run", () => {
    const live = match({ id: "live", status: "IN_PROGRESS", courtId: "c1", teamA: team("l1", "L", [p("x1"), p("x2")]), teamB: team("l2", "M", [p("x3"), p("x4")]) });
    const m1 = match({ id: "m1", queueOrder: 1, teamA: team("a1", "A", [p("1"), p("2")]), teamB: team("b1", "B", [p("3"), p("4")]) });
    // Shares player 1 with m1: cannot go out at the same time.
    const m2 = match({ id: "m2", queueOrder: 2, teamA: team("a2", "C", [p("1"), p("6")]), teamB: team("b2", "D", [p("7"), p("8")]) });
    // Shares player x1 with the live match: waiting on players.
    const m3 = match({ id: "m3", queueOrder: 3, teamA: team("a3", "E", [p("x1"), p("10")]), teamB: team("b3", "F", [p("11"), p("12")]) });
    const m4 = match({ id: "m4", queueOrder: 4, teamA: team("a4", "G", [p("13"), p("14")]), teamB: team("b4", "H", [p("15"), p("16")]) });
    const list = [live, m1, m2, m3, m4];
    const plan = autoAssignPlan({
      courts,
      openCourts: [{ id: "c2", name: "Court 2", status: "ACTIVE" }, { id: "c4", name: "Court 4", status: "ACTIVE" }],
      queue: queueEntries(list, courts),
      live: list,
    });
    expect(plan.map((x) => [x.court.id, x.match.id])).toEqual([["c2", "m1"], ["c4", "m4"]]);
  });

  it("leaves courts open when no ready match fits, and ignores non-active courts", () => {
    const m1 = match({ id: "m1", teamA: null });
    const plan = autoAssignPlan({
      courts,
      openCourts: [{ id: "c3", name: "Court 3", status: "MAINTENANCE" }, { id: "c1", name: "Court 1", status: "ACTIVE" }],
      queue: queueEntries([m1], courts),
      live: [m1],
    });
    expect(plan).toEqual([]);
  });

  it("reports court calls and auto-assign runs in the banner", () => {
    expect(courtCallReport({ players: 4, emailSent: 4, emailFailed: 0, emailSkipped: 0, emailOff: false })).toBe(
      " 4 players notified. Email: 4 sent, 0 failed, 0 skipped (no email address).",
    );
    expect(courtCallReport({ players: 1, emailSent: 0, emailFailed: 0, emailSkipped: 1, emailOff: true })).toBe(
      " 1 player notified. Email not sent: RESEND_API_KEY is not set. 1 skipped (no email address).",
    );
    const calls = { players: 8, emailSent: 0, emailFailed: 0, emailSkipped: 0, emailOff: true };
    expect(autoAssignReport("Auto-assign is on.", { assigned: [{ label: "A vs B", courtName: "Court 1" }, { label: "C vs D", courtName: "Court 2" }], calls })).toBe(
      "Auto-assign is on. 2 matches sent: Court 1: A vs B; Court 2: C vs D. 8 players notified. Email not sent: RESEND_API_KEY is not set.",
    );
    expect(autoAssignReport("Auto-assign:", { assigned: [], calls })).toBe(
      "Auto-assign: No open court has a ready match right now. The next match goes out when a court frees.",
    );
    expect(autoAssignReport("Auto-assign is on.", { assigned: [{ label: "A vs B", courtName: "Court 1" }], calls, noticeFailed: true })).toBe(
      "Auto-assign is on. 1 match sent: Court 1: A vs B. Player notices could not be sent.",
    );
  });
});

describe("TV display", () => {
  it("shows the next few queue matches in queue order", () => {
    const list = Array.from({ length: 7 }, (_, i) => match({ id: `m${i + 1}`, matchNumber: i + 1, queueOrder: i === 0 ? 7 : i }));
    const queue = queueEntries(list, courts);
    expect(queue.map((q) => q.match.id)).toEqual(["m2", "m3", "m4", "m5", "m6", "m7", "m1"]);
    expect(nextUp(queue).map((q) => q.match.id)).toEqual(["m2", "m3", "m4", "m5", "m6"]);
    expect(nextUp(queue, 2).map((q) => q.match.id)).toEqual(["m2", "m3"]);
    expect(nextUp(queue, 0)).toEqual([]);
  });

  it("marks waiting matches on the TV list with the court that holds their player", () => {
    const live = match({ id: "live", status: "IN_PROGRESS", courtId: "c1", teamA: team("x1", "Lee / Ito", [{ id: "u1", name: "Ann Lee" }, { id: "u2", name: "Bo Kim" }]), teamB: team("x2", "Ju / Kay", [{ id: "u7", name: "Gil Hall" }, { id: "u8", name: "Hal Ju" }]) });
    const waiting = match({ id: "waiting", matchNumber: 2, teamA: team("w1", "Lee / Park", [{ id: "u1", name: "Ann Lee" }, { id: "u3", name: "Cy Park" }]) });
    const up = nextUp(queueEntries([live, waiting], courts), 5);
    expect(up).toHaveLength(1);
    expect(up[0]!.waitingOn.map((w) => w.courtName)).toEqual(["Court 1"]);
  });

  it("makes long random TV keys that are safe in a web address", () => {
    const keys = new Set(Array.from({ length: 50 }, () => newTvKey()));
    expect(keys.size).toBe(50);
    for (const key of keys) {
      expect(key).toHaveLength(TV_KEY_LENGTH);
      expect(key).toMatch(/^[A-Za-z0-9_-]+$/);
    }
  });
});

describe("court timer", () => {
  it("formats elapsed minutes", () => {
    expect(fmtElapsed(0)).toBe("0m");
    expect(fmtElapsed(14)).toBe("14m");
    expect(fmtElapsed(60)).toBe("1h 00m");
    expect(fmtElapsed(83)).toBe("1h 23m");
    expect(fmtElapsed(-5)).toBe("0m");
  });

  it("counts whole minutes since the match went live", () => {
    const start = new Date("2027-01-16T09:00:00Z");
    expect(elapsedMinutes(start, new Date("2027-01-16T09:14:40Z"))).toBe(14);
    expect(elapsedMinutes(start, new Date("2027-01-16T08:59:00Z"))).toBe(0);
    expect(elapsedMinutes(null, new Date("2027-01-16T09:14:40Z"))).toBeNull();
  });
});
