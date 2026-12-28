// Prep Wizard Phase 2 pure rules: clock helpers, slot simulator, start-time estimates and
// player conflicts. No database imports here, so the tests stay fast.

import {
  buildDoubleEliminationPlan,
  buildPoolPlayPlans,
  buildRoundRobinPlan,
  buildSingleEliminationPlan,
  type PlannedBracket,
  type PlannedNode,
} from "./bracket-plans";

export const DEFAULT_DAY_START = "08:00";
export const DEFAULT_DAY_START_MINUTES = 8 * 60;
export const DAY_MINUTES = 24 * 60;

/* ---------------------------------- Clock ---------------------------------- */

/** Minutes after midnight for "HH:MM", or null when the text is not a valid clock time. */
export function parseClock(value: string | null | undefined): number | null {
  if (!value) return null;
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** "HH:MM" for a time input, or "" when there is no valid time. */
export function clockInput(minutes: number | null | undefined): string {
  if (minutes == null || !Number.isFinite(minutes)) return "";
  const m = ((Math.round(minutes) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** "8:00 AM" for a minute count. Times past midnight get " (next day)". */
export function fmtClock(minutes: number): string {
  const days = Math.floor(minutes / DAY_MINUTES);
  const m = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  const h24 = Math.floor(m / 60);
  const suffix = h24 >= 12 ? "PM" : "AM";
  const hour = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${hour}:${String(m % 60).padStart(2, "0")} ${suffix}${days > 0 ? " (next day)" : ""}`;
}

/** "2h 5m", "45m". */
export function fmtLength(minutes: number): string {
  if (minutes <= 0) return "0m";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/* --------------------------------- Defaults -------------------------------- */

/** Minutes per match when a division has none: 25 for best of 1, 40 for best of 3, 55 for best of 5. */
export function defaultMatchMinutes(bestOf: number): number {
  if (bestOf >= 5) return 55;
  if (bestOf >= 3) return 40;
  return 25;
}

export function resolveDayStart(dayStart: string | null | undefined): number {
  return parseClock(dayStart) ?? DEFAULT_DAY_START_MINUTES;
}

/** Start minute for a division: its own start time, or the day start when it has none. */
export function resolveDivisionStart(startTime: string | null | undefined, dayStart: number): number {
  return parseClock(startTime) ?? dayStart;
}

export function resolveMatchMinutes(matchMinutes: number | null | undefined, bestOf: number): number {
  return matchMinutes != null && Number.isInteger(matchMinutes) && matchMinutes > 0
    ? matchMinutes
    : defaultMatchMinutes(bestOf);
}

/** Problem with the saved times, or null when they can be saved. Empty text means "use the default". */
export function prepTimesError(
  dayStart: string,
  divisions: Array<{ name: string; startTime: string; matchMinutes: string }>,
): string | null {
  const day = dayStart.trim();
  if (day && parseClock(day) == null) return "Day start must be a time like 08:00.";
  for (const d of divisions) {
    const t = d.startTime.trim();
    if (t && parseClock(t) == null) return `${d.name}: start time must be a time like 09:00.`;
    const m = d.matchMinutes.trim();
    if (m) {
      const n = Number(m);
      if (!Number.isInteger(n) || n < 5 || n > 240) {
        return `${d.name}: minutes per match must be a whole number between 5 and 240.`;
      }
    }
  }
  return null;
}

/* ---------------------------------- Days ----------------------------------- */

/** "YYYY-MM-DD" for each day from start to end, both included. At most 31 days. */
export function prepDays(startDate: Date, endDate: Date): string[] {
  const days: string[] = [];
  const first = Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate());
  const last = Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), endDate.getUTCDate());
  for (let t = first; t <= last && days.length < 31; t += 24 * 60 * 60 * 1000) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  if (days.length === 0) days.push(startDate.toISOString().slice(0, 10));
  return days;
}

/* -------------------------------- Simulator -------------------------------- */

export type PrepSimPlayer = { userId: string; name: string };
export type PrepSimTeam = { name: string; players: PrepSimPlayer[] };
export type PrepSimCourt = { id: string; name: string };

export type PrepSimDivisionInput = {
  id: string;
  name: string;
  format: string;
  teamCount: number;
  /** Minutes after midnight: never start before this. */
  startMinute: number;
  matchMinutes: number;
  /** One entry per simulated team, in seed order. Placeholder teams have no players. */
  teams: PrepSimTeam[];
};

export type PrepSimSlot = {
  key: string;
  /** Short code for the timeline: "RR1", "A2", "R1-1", "SF-1", "F", "W2-1", "L3-1", "GF". */
  code: string;
  divisionId: string;
  divisionIndex: number;
  divisionName: string;
  round: number;
  courtId: string;
  courtName: string;
  startMinute: number;
  endMinute: number;
  teamAIndex: number | null;
  teamBIndex: number | null;
  teamAName: string;
  teamBName: string;
};

export type PrepSimDivisionResult = {
  divisionId: string;
  divisionName: string;
  divisionIndex: number;
  teamCount: number;
  matches: number;
  rounds: number;
  startMinute: number | null;
  endMinute: number | null;
  matchMinutes: number;
};

export type PrepSimResult = {
  dayStart: number;
  courts: PrepSimCourt[];
  slots: PrepSimSlot[];
  divisions: PrepSimDivisionResult[];
  totalMatches: number;
  startMinute: number | null;
  endMinute: number | null;
};

type PlannedMatch = {
  key: string;
  code: string;
  round: number;
  matchNumber: number;
  bracketType: string;
  teamAIndex: number | null;
  teamBIndex: number | null;
  after: string[];
};

const BRACKET_ORDER: Record<string, number> = { WINNERS: 0, ROUND_ROBIN: 0, POOL: 0, LOSERS: 1, BRONZE: 2, GRAND_FINAL: 3 };

function bracketSortRank(bracketType: string): number {
  return BRACKET_ORDER[bracketType] ?? 1;
}

/** Round-robin plan builder format → bracket plans for a division with `teamCount` teams. */
function planForFormat(format: string, teamCount: number): { plans: PlannedBracket[]; rounds: number } {
  const indexes = Array.from({ length: teamCount }, (_, i) => i);
  switch (format) {
    case "SINGLE_ELIMINATION": {
      const plan = buildSingleEliminationPlan(indexes);
      return { plans: [plan], rounds: Math.log2(plan.size ?? 2) };
    }
    case "DOUBLE_ELIMINATION": {
      const plan = buildDoubleEliminationPlan(indexes);
      return { plans: [plan], rounds: Math.max(...plan.nodes.map((n) => n.round)) };
    }
    case "POOL_PLAY": {
      const plans = buildPoolPlayPlans(teamCount, teamCount >= 6 ? 2 : 1);
      const rounds = Math.max(1, ...plans.flatMap((p) => p.nodes.map((n) => n.round)));
      return { plans, rounds };
    }
    default: {
      const plan = buildRoundRobinPlan(indexes);
      return { plans: [plan], rounds: Math.max(1, ...plan.nodes.map((n) => n.round)) };
    }
  }
}

function shortCode(
  format: string,
  node: PlannedNode,
  totalRounds: number,
  counters: Map<string, number>,
  poolLetters: Map<string, string>,
): string {
  if (format === "SINGLE_ELIMINATION") {
    const parts = node.round === totalRounds ? "F" : node.round === totalRounds - 1 ? "SF" : `R${node.round}`;
    const key = `se-${node.round}`;
    const n = (counters.get(key) ?? 0) + 1;
    counters.set(key, n);
    return parts === "F" ? "F" : `${parts}-${n}`;
  }
  if (format === "DOUBLE_ELIMINATION") {
    if (node.bracketType === "GRAND_FINAL") return "GF";
    if (node.bracketType === "BRONZE") return "3rd";
    if (node.bracketType === "LOSERS") return `L${node.round}-${node.matchNumber}`;
    return `W${node.round}-${node.matchNumber}`;
  }
  if (format === "POOL_PLAY") {
    const pool = node.poolName || "Pool A";
    const letter = poolLetters.get(pool) ?? "A";
    const key = `pool-${pool}`;
    const n = (counters.get(key) ?? 0) + 1;
    counters.set(key, n);
    return `${letter}${n}`;
  }
  const n = (counters.get("rr") ?? 0) + 1;
  counters.set("rr", n);
  return `RR${n}`;
}

/**
 * Playable matches for one division in round order. Round-1 matches that only one team
 * reaches are byes and are left out. Later-round matches depend on the matches that feed
 * them. Every round after the first waits for the round before it.
 */
function divisionMatches(format: string, teamCount: number): { matches: PlannedMatch[]; rounds: number } {
  if (teamCount < 2) return { matches: [], rounds: 0 };
  const { plans, rounds } = planForFormat(format, teamCount);
  const all: Array<{ node: PlannedNode; bye: boolean }> = [];
  for (const plan of plans) {
    for (const node of plan.nodes) {
      const oneSided = node.round === 1 && (node.teamAIndex == null) !== (node.teamBIndex == null);
      const elim = format === "SINGLE_ELIMINATION" || format === "DOUBLE_ELIMINATION";
      all.push({ node, bye: elim && oneSided });
    }
  }
  const playable = all.filter((entry) => !entry.bye).map((entry) => entry.node);
  const playableKeys = new Set(playable.map((node) => node.key));
  const after = new Map<string, Set<string>>();
  for (const node of playable) {
    for (const link of [node.next, node.loserNext]) {
      if (!link || !playableKeys.has(link.key)) continue;
      const set = after.get(link.key) ?? new Set<string>();
      set.add(node.key);
      after.set(link.key, set);
    }
  }
  // Round order: a round after the first also waits for every match of the round before it.
  for (const node of playable) {
    if (node.round <= 1) continue;
    const set = after.get(node.key) ?? new Set<string>();
    for (const other of playable) {
      if (other.round === node.round - 1) set.add(other.key);
    }
    after.set(node.key, set);
  }
  const poolLetters = new Map<string, string>();
  plans.forEach((plan, index) => {
    if (plan.poolName) poolLetters.set(plan.poolName, String.fromCharCode(65 + index));
  });

  const ordered = [...playable].sort(
    (a, b) =>
      a.round - b.round ||
      bracketSortRank(a.bracketType) - bracketSortRank(b.bracketType) ||
      a.matchNumber - b.matchNumber ||
      a.key.localeCompare(b.key),
  );
  const counters = new Map<string, number>();
  const matches: PlannedMatch[] = ordered.map((node) => ({
    key: node.key,
    code: shortCode(format, node, rounds, counters, poolLetters),
    round: node.round,
    matchNumber: node.matchNumber,
    bracketType: node.bracketType,
    teamAIndex: node.teamAIndex ?? null,
    teamBIndex: node.teamBIndex ?? null,
    after: [...(after.get(node.key) ?? [])],
  }));
  return { matches, rounds };
}

/**
 * Slot plan for one tournament day. Divisions run in their list order. Each match takes the
 * earliest free court once its teams are free (or the matches that feed it are done), never
 * before its division's start time, and lasts `matchMinutes` with no changeover gap.
 * Nothing is saved to the draw.
 */
export function simulatePrepDay(input: {
  dayStart: number;
  courts: PrepSimCourt[];
  divisions: PrepSimDivisionInput[];
}): PrepSimResult {
  const freeAt = input.courts.map(() => input.dayStart);
  const slots: PrepSimSlot[] = [];
  const divisionResults: PrepSimDivisionResult[] = [];
  let firstStart: number | null = null;
  let lastEnd: number | null = null;

  input.divisions.forEach((d, divisionIndex) => {
    const plan = divisionMatches(d.format, d.teamCount);
    const ends = new Map<string, number>();
    const teamFree = new Map<number, number>();
    let divStart: number | null = null;
    let divEnd: number | null = null;
    const teamName = (index: number) => d.teams[index]?.name ?? `Team ${index + 1}`;

    for (const m of plan.matches) {
      if (input.courts.length === 0) break;
      let earliest = d.startMinute;
      for (const dep of m.after) {
        const e = ends.get(dep);
        if (e != null && e > earliest) earliest = e;
      }
      for (const index of [m.teamAIndex, m.teamBIndex]) {
        if (index == null) continue;
        const e = teamFree.get(index);
        if (e != null && e > earliest) earliest = e;
      }
      // First court that is free in time; if all are busy, the one that frees up first.
      let courtIndex = freeAt.findIndex((t) => t <= earliest);
      if (courtIndex < 0) {
        courtIndex = freeAt.reduce((best, t, i) => (t < freeAt[best]! ? i : best), 0);
        earliest = freeAt[courtIndex]!;
      }
      const court = input.courts[courtIndex]!;
      const end = earliest + d.matchMinutes;
      freeAt[courtIndex] = end;
      ends.set(m.key, end);
      for (const index of [m.teamAIndex, m.teamBIndex]) {
        if (index != null) teamFree.set(index, end);
      }
      slots.push({
        key: `${d.id}:${m.key}`,
        code: m.code,
        divisionId: d.id,
        divisionIndex,
        divisionName: d.name,
        round: m.round,
        courtId: court.id,
        courtName: court.name,
        startMinute: earliest,
        endMinute: end,
        teamAIndex: m.teamAIndex,
        teamBIndex: m.teamBIndex,
        teamAName: m.teamAIndex != null ? teamName(m.teamAIndex) : "TBD",
        teamBName: m.teamBIndex != null ? teamName(m.teamBIndex) : "TBD",
      });
      divStart = divStart == null ? earliest : Math.min(divStart, earliest);
      divEnd = divEnd == null ? end : Math.max(divEnd, end);
    }

    const divMatches = slots.filter((s) => s.divisionId === d.id).length;
    divisionResults.push({
      divisionId: d.id,
      divisionName: d.name,
      divisionIndex,
      teamCount: d.teamCount,
      matches: divMatches,
      rounds: divMatches > 0 ? plan.rounds : 0,
      startMinute: divStart,
      endMinute: divEnd,
      matchMinutes: d.matchMinutes,
    });
    if (divStart != null && (firstStart == null || divStart < firstStart)) firstStart = divStart;
    if (divEnd != null && (lastEnd == null || divEnd > lastEnd)) lastEnd = divEnd;
  });

  return {
    dayStart: input.dayStart,
    courts: input.courts,
    slots,
    divisions: divisionResults,
    totalMatches: slots.length,
    startMinute: firstStart,
    endMinute: lastEnd,
  };
}

/* ------------------------------ Player conflicts ---------------------------- */

export type PrepPlayerMatch = {
  /** Short source label, for example "Mixed Doubles 4.0 & Under · RR3" or "Brooklyn Winter Open · Court 2". */
  label: string;
  startMinute: number;
  endMinute: number;
  players: PrepSimPlayer[];
};

/** Simulated slots that have real players. Placeholder teams (no players) add nothing. */
export function simulatedPlayerMatches(sim: PrepSimResult, inputs: PrepSimDivisionInput[]): PrepPlayerMatch[] {
  const byId = new Map(inputs.map((d) => [d.id, d]));
  const out: PrepPlayerMatch[] = [];
  for (const slot of sim.slots) {
    const d = byId.get(slot.divisionId);
    if (!d) continue;
    const players: PrepSimPlayer[] = [];
    const seen = new Set<string>();
    for (const index of [slot.teamAIndex, slot.teamBIndex]) {
      if (index == null) continue;
      for (const p of d.teams[index]?.players ?? []) {
        if (seen.has(p.userId)) continue;
        seen.add(p.userId);
        players.push(p);
      }
    }
    if (players.length === 0) continue;
    out.push({
      label: `${slot.divisionName} · ${slot.code}`,
      startMinute: slot.startMinute,
      endMinute: slot.endMinute,
      players,
    });
  }
  return out;
}

export type PrepConflictKind = "overlap" | "back_to_back";

export type PrepConflict = {
  userId: string;
  playerName: string;
  kind: PrepConflictKind;
  first: { label: string; startMinute: number; endMinute: number };
  second: { label: string; startMinute: number; endMinute: number };
};

/**
 * Finds players booked twice. "overlap" = two matches share a moment. "back_to_back" = one
 * match ends at the exact minute the next one starts, so there is no rest slot.
 */
export function playerConflicts(matches: PrepPlayerMatch[]): PrepConflict[] {
  const byPlayer = new Map<string, { name: string; entries: Array<{ label: string; startMinute: number; endMinute: number }> }>();
  for (const m of matches) {
    for (const p of m.players) {
      const entry = byPlayer.get(p.userId) ?? { name: p.name, entries: [] };
      entry.entries.push({ label: m.label, startMinute: m.startMinute, endMinute: m.endMinute });
      byPlayer.set(p.userId, entry);
    }
  }
  const out: PrepConflict[] = [];
  for (const [userId, { name, entries }] of byPlayer) {
    const sorted = [...entries].sort(
      (a, b) => a.startMinute - b.startMinute || a.endMinute - b.endMinute || a.label.localeCompare(b.label),
    );
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i]!;
        const b = sorted[j]!;
        if (b.startMinute < a.endMinute && a.startMinute < b.endMinute) {
          out.push({ userId, playerName: name, kind: "overlap", first: a, second: b });
        } else if (b.startMinute === a.endMinute || a.startMinute === b.endMinute) {
          out.push({ userId, playerName: name, kind: "back_to_back", first: a, second: b });
        }
      }
    }
  }
  return out.sort(
    (x, y) =>
      (x.kind === y.kind ? 0 : x.kind === "overlap" ? -1 : 1) ||
      x.playerName.localeCompare(y.playerName) ||
      x.first.startMinute - y.first.startMinute ||
      x.first.label.localeCompare(y.first.label),
  );
}

/* --------------------------------- Notices --------------------------------- */

export type PrepStartNotice = { userId: string; type: string; title: string; body: string; link: string };

export type PrepNoticeDivision = {
  id: string;
  name: string;
  /** Planned first match of the division, or null when it has no matches. */
  startMinute: number | null;
  matches: number;
  /** Players in the division (roster players and entry holders). Duplicates are fine. */
  playerIds: string[];
};

/**
 * In-app notices for the Notify Participants step: one notice per player per division that
 * has a planned start time. Divisions without matches are skipped. Email and SMS are not sent.
 */
export function startTimeNotices(input: {
  tournamentName: string;
  tournamentSlug: string;
  /** "YYYY-MM-DD" of the simulated day. */
  day: string;
  /** The same day written for people, for example "Sat, January 16, 2027". */
  dayLabel: string;
  divisions: PrepNoticeDivision[];
}): PrepStartNotice[] {
  const notices: PrepStartNotice[] = [];
  const link = `/tournaments/${input.tournamentSlug}`;
  for (const d of input.divisions) {
    if (d.matches === 0 || d.startMinute == null) continue;
    const start = fmtClock(d.startMinute);
    for (const userId of new Set(d.playerIds)) {
      if (!userId) continue;
      notices.push({
        userId,
        type: "SCHEDULE",
        title: `${input.tournamentName} start time`,
        body: `${d.name} starts at ${start} on ${input.dayLabel}. Times are estimates and subject to change.`,
        link,
      });
    }
  }
  return notices;
}

export type PrepNoticeEmail = { userId: string; to: string; subject: string; text: string };

/** A trimmed email address when the text looks like one, otherwise null. */
export function validEmail(value: string | null | undefined): string | null {
  const v = (value || "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : null;
}

/**
 * Email copies of the start-time notices: one email per notice, so one per player per
 * division. A notice whose player has no valid email address is counted as skipped.
 */
export function startTimeEmails(input: {
  notices: PrepStartNotice[];
  /** Email address by user id. Missing, blank or bad text counts as no email. */
  emails: Record<string, string | null | undefined>;
  /** Public app URL, for example "https://thirdshot.app". */
  appUrl: string;
}): { messages: PrepNoticeEmail[]; skipped: number } {
  const messages: PrepNoticeEmail[] = [];
  let skipped = 0;
  const base = input.appUrl.trim().replace(/\/+$/, "");
  for (const n of input.notices) {
    const to = validEmail(input.emails[n.userId]);
    if (!to) {
      skipped++;
      continue;
    }
    messages.push({
      userId: n.userId,
      to,
      subject: n.title,
      text: `${n.body}\n\nSee the tournament page: ${base}${n.link}`,
    });
  }
  return { messages, skipped };
}

/* --------------------------------- Query ----------------------------------- */

export type PrepSimQuery = {
  day: string;
  courtIds: string[];
  teamCounts: Record<string, number>;
};

/**
 * Reads the simulator controls from the URL. Missing values fall back to the defaults:
 * the first day, every active court, and the number of active teams in each division.
 */
export function parseSimQuery(
  sp: Record<string, string | string[] | undefined>,
  opts: { days: string[]; courts: PrepSimCourt[]; divisions: Array<{ id: string; activeTeams: number }> },
): PrepSimQuery {
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const dayParam = first(sp.day);
  const day = dayParam && opts.days.includes(dayParam) ? dayParam : (opts.days[0] ?? "");
  let courtIds = opts.courts.map((c) => c.id);
  if (sp.courts !== undefined) {
    const raw = Array.isArray(sp.courts) ? sp.courts : [sp.courts];
    const wanted = new Set(raw.filter(Boolean));
    courtIds = opts.courts.filter((c) => wanted.has(c.id)).map((c) => c.id);
  }
  const teamCounts: Record<string, number> = {};
  for (const d of opts.divisions) {
    const raw = first(sp[`teams.${d.id}`]);
    const n = raw != null && raw !== "" ? Number(raw) : NaN;
    teamCounts[d.id] =
      Number.isInteger(n) && n >= 0 && n <= 128 ? n : d.activeTeams;
  }
  return { day, courtIds, teamCounts };
}

/** Query text that carries the simulator controls between wizard steps. */
export function simQueryString(q: PrepSimQuery, divisionIds: string[]): string {
  const params = new URLSearchParams();
  params.set("day", q.day);
  // An empty value keeps "no courts ticked" in the link; a missing key would mean "all courts".
  if (q.courtIds.length === 0) params.append("courts", "");
  for (const id of q.courtIds) params.append("courts", id);
  for (const id of divisionIds) params.set(`teams.${id}`, String(q.teamCounts[id] ?? 0));
  return params.toString();
}
