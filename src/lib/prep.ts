// Prep Wizard pure rules: step list, checks and max-teams validation (no database imports here).

import { ageOn } from "./age";
import { disciplineRating, ratingRangeError, ratingSubject, teamAverageRating } from "./ratings";
import { rosterPlayers } from "./roster";

export type PrepPhase = 1 | 2 | 3;

export type PrepStepId =
  | "welcome"
  | "unpaid"
  | "incomplete"
  | "rating"
  | "age"
  | "field"
  | "simulator"
  | "timeline"
  | "conflicts"
  | "start-times"
  | "max-teams"
  | "notify";

export type PrepStep = {
  id: PrepStepId;
  number: number;
  label: string;
  /** 1 = built now with current data, 2 = needs new fields (simulator and times), 3 = notices and exports. */
  phase: PrepPhase;
  /** Why a later step is not built yet. Shown on the locked step panel. */
  note?: string;
};

export const PREP_STEPS: PrepStep[] = [
  { id: "welcome", number: 1, label: "Welcome", phase: 1 },
  { id: "unpaid", number: 2, label: "Unpaid Balances", phase: 1 },
  { id: "incomplete", number: 3, label: "Incomplete Teams", phase: 1 },
  { id: "rating", number: 4, label: "Rating Check", phase: 1 },
  { id: "age", number: 5, label: "Age Check", phase: 1 },
  { id: "field", number: 6, label: "Field Size", phase: 1 },
  {
    id: "simulator",
    number: 7,
    label: "Simulator",
    phase: 2,
    note: "Needs a day start time, a start time per division and minutes per match. Those three fields do not exist yet.",
  },
  {
    id: "timeline",
    number: 8,
    label: "Timeline",
    phase: 2,
    note: "Needs the slot plan from the simulator and the same three new fields.",
  },
  {
    id: "conflicts",
    number: 9,
    label: "Player Conflicts",
    phase: 2,
    note: "Needs the simulator slots to find players booked in two places at the same time.",
  },
  {
    id: "start-times",
    number: 10,
    label: "Start Times",
    phase: 2,
    note: "Needs the simulator output and the same three new fields.",
  },
  { id: "max-teams", number: 11, label: "Max Teams", phase: 1 },
  {
    id: "notify",
    number: 12,
    label: "Notify Participants",
    phase: 3,
    note: "In-app notices come in Phase 3. Email and SMS wait for the email/SMS backlog item.",
  },
];

const READY_STEPS = PREP_STEPS.filter((s) => s.phase === 1);

export function prepStep(id: string | null | undefined): PrepStep | null {
  if (!id) return null;
  return PREP_STEPS.find((s) => s.id === id) ?? null;
}

/** The ready step before this one in the 12-step order. Locked steps are skipped. */
export function prepPrevStep(id: PrepStepId): PrepStepId | null {
  const number = PREP_STEPS.find((s) => s.id === id)?.number ?? 0;
  let prev: PrepStepId | null = null;
  for (const s of READY_STEPS) if (s.number < number) prev = s.id;
  return prev;
}

/** The ready step after this one in the 12-step order. Locked steps are skipped. */
export function prepNextStep(id: PrepStepId): PrepStepId | null {
  const number = PREP_STEPS.find((s) => s.id === id)?.number ?? 0;
  for (const s of READY_STEPS) if (s.number > number) return s.id;
  return null;
}

/* ---------------------------------- Data ---------------------------------- */

export type PrepPlayer = {
  userId: string;
  name: string;
  username: string;
  doublesRating: number | null;
  singlesRating: number | null;
  birthDate: Date | null;
};

export type PrepMember = {
  role: string;
  player: PrepPlayer;
};

export type PrepTeam = {
  id: string;
  name: string;
  /** Teams in the event only: see teamInPrep. */
  members: PrepMember[];
};

/**
 * A team counts for the prep checks when its entry is in the event: confirmed, waiting for
 * payment, or a manual team with no registration. Waitlisted and cancelled entries do not count.
 */
export function teamInPrep(registrationStatus: string | null | undefined): boolean {
  return registrationStatus == null || registrationStatus === "CONFIRMED" || registrationStatus === "PENDING_PAYMENT";
}

export type PrepDivision = {
  id: string;
  name: string;
  format: string;
  category: string;
  teamSize: number;
  maxTeams: number;
  skillMin: number | null;
  skillMax: number | null;
  ageMin: number | null;
  ageMax: number | null;
  /** Active entries (CONFIRMED + PENDING_PAYMENT). */
  activeEntries: number;
  waitlisted: number;
  teams: PrepTeam[];
};

export type PrepRegistration = {
  id: string;
  status: string;
  divisionId: string;
  divisionName: string;
  userId: string;
  playerName: string;
  teamName: string;
  payment: { status: string; amountCents: number } | null;
};

/* --------------------------------- Checks --------------------------------- */

export type PrepUnpaidRow = {
  registrationId: string;
  divisionId: string;
  divisionName: string;
  playerName: string;
  teamName: string;
  paymentStatus: string | null;
  amountCents: number | null;
};

/**
 * Entries that still wait for money. A pending checkout or a failed payment counts as unpaid.
 * There are no part payments, so the balance is the full payment amount or unknown.
 */
export function unpaidBalances(registrations: PrepRegistration[]): PrepUnpaidRow[] {
  const rows: PrepUnpaidRow[] = [];
  for (const r of registrations) {
    if (r.status !== "PENDING_PAYMENT") continue;
    const unpaid = r.payment == null || r.payment.status === "PENDING" || r.payment.status === "FAILED";
    if (!unpaid) continue;
    rows.push({
      registrationId: r.id,
      divisionId: r.divisionId,
      divisionName: r.divisionName,
      playerName: r.playerName,
      teamName: r.teamName,
      paymentStatus: r.payment?.status ?? null,
      amountCents: r.payment?.amountCents ?? null,
    });
  }
  return rows;
}

export type PrepIncompleteRow = {
  teamId: string;
  teamName: string;
  divisionId: string;
  divisionName: string;
  rosterCount: number;
  teamSize: number;
  missing: number;
};

/** Active teams whose roster (substitutes do not count) is smaller than the division needs. */
export function incompleteTeams(divisions: PrepDivision[]): PrepIncompleteRow[] {
  const rows: PrepIncompleteRow[] = [];
  for (const d of divisions) {
    for (const team of d.teams) {
      const rosterCount = rosterPlayers(team.members).length;
      if (rosterCount >= d.teamSize) continue;
      rows.push({
        teamId: team.id,
        teamName: team.name,
        divisionId: d.id,
        divisionName: d.name,
        rosterCount,
        teamSize: d.teamSize,
        missing: d.teamSize - rosterCount,
      });
    }
  }
  return rows;
}

export type PrepRatingIssue = {
  kind: "outside" | "missing";
  teamId: string;
  teamName: string;
  divisionId: string;
  divisionName: string;
  average: number | null;
  min: number | null;
  max: number | null;
  message: string;
};

/**
 * Full active teams whose average rating is outside the division range, or whose average
 * cannot be found because a player has no rating. Divisions without a range are skipped.
 */
export function ratingIssues(divisions: PrepDivision[]): PrepRatingIssue[] {
  const rows: PrepRatingIssue[] = [];
  for (const d of divisions) {
    if (d.skillMin == null && d.skillMax == null) continue;
    const subject = ratingSubject(d.teamSize);
    const discipline = d.category === "SINGLES" ? "SINGLES" : "DOUBLES";
    for (const team of d.teams) {
      const roster = rosterPlayers(team.members);
      if (roster.length < d.teamSize) continue;
      const ratings = roster.map((m) =>
        disciplineRating({ duprDoubles: m.player.doublesRating, duprSingles: m.player.singlesRating }, discipline),
      );
      const average = teamAverageRating(ratings);
      const base = {
        teamId: team.id,
        teamName: team.name,
        divisionId: d.id,
        divisionName: d.name,
        min: d.skillMin,
        max: d.skillMax,
      };
      if (average == null) {
        const missing = roster.filter((_, i) => ratings[i] == null).map((m) => m.player.name);
        rows.push({
          ...base,
          kind: "missing",
          average: null,
          message: `Rating missing for ${missing.join(", ") || "a team player"}.`,
        });
        continue;
      }
      const problem = ratingRangeError(average, d.skillMin, d.skillMax, subject);
      if (problem) rows.push({ ...base, kind: "outside", average, message: problem });
    }
  }
  return rows;
}

export type PrepAgeIssue = {
  kind: "young" | "old" | "missing";
  teamId: string;
  teamName: string;
  divisionId: string;
  divisionName: string;
  userId: string;
  playerName: string;
  age: number | null;
  min: number | null;
  max: number | null;
  message: string;
};

/**
 * Players whose age on the given day is outside the division's age limits, or who have no
 * birth date on file. Divisions without age limits are skipped. Substitutes do not count.
 */
export function ageIssues(divisions: PrepDivision[], on: Date): PrepAgeIssue[] {
  const rows: PrepAgeIssue[] = [];
  for (const d of divisions) {
    if (d.ageMin == null && d.ageMax == null) continue;
    for (const team of d.teams) {
      for (const m of rosterPlayers(team.members)) {
        const age = ageOn(m.player.birthDate, on);
        const base = {
          teamId: team.id,
          teamName: team.name,
          divisionId: d.id,
          divisionName: d.name,
          userId: m.player.userId,
          playerName: m.player.name,
          min: d.ageMin,
          max: d.ageMax,
        };
        if (age == null) {
          rows.push({ ...base, kind: "missing", age: null, message: "Birth date missing." });
        } else if (d.ageMin != null && age < d.ageMin) {
          rows.push({ ...base, kind: "young", age, message: `Age ${age} is below the minimum of ${d.ageMin}.` });
        } else if (d.ageMax != null && age > d.ageMax) {
          rows.push({ ...base, kind: "old", age, message: `Age ${age} is above the maximum of ${d.ageMax}.` });
        }
      }
    }
  }
  return rows;
}

export type PrepFieldStatus = "ok" | "few" | "not_ready" | "full";

export type PrepFieldRow = {
  divisionId: string;
  divisionName: string;
  activeTeams: number;
  completeTeams: number;
  maxTeams: number;
  waitlisted: number;
  status: PrepFieldStatus;
  message: string;
};

/** Team count in each division against max teams and the minimum a draw needs. */
export function fieldSizeRows(divisions: PrepDivision[]): PrepFieldRow[] {
  return divisions.map((d) => {
    const activeTeams = d.teams.length;
    const completeTeams = d.teams.filter((t) => rosterPlayers(t.members).length >= d.teamSize).length;
    const base = {
      divisionId: d.id,
      divisionName: d.name,
      activeTeams,
      completeTeams,
      maxTeams: d.maxTeams,
      waitlisted: d.waitlisted,
    };
    if (activeTeams === 0) {
      return { ...base, status: "few" as const, message: "No teams yet. A draw needs at least 2 teams." };
    }
    if (activeTeams < 2) {
      return { ...base, status: "few" as const, message: "Only 1 team. A draw needs at least 2 teams." };
    }
    if (activeTeams >= d.maxTeams) {
      return {
        ...base,
        status: "full" as const,
        message: `At capacity: ${activeTeams} of ${d.maxTeams} places used. Raise max teams to take more entries.`,
      };
    }
    if (completeTeams < 2) {
      return {
        ...base,
        status: "not_ready" as const,
        message: `Only ${completeTeams} complete team${completeTeams === 1 ? "" : "s"} ready for the draw; at least 2 are needed.`,
      };
    }
    return {
      ...base,
      status: "ok" as const,
      message: `${activeTeams} of ${d.maxTeams} places used. ${completeTeams} team${completeTeams === 1 ? "" : "s"} ready for the draw.`,
    };
  });
}

/** Problem with a new max-teams value, or null when it can be saved. */
export function maxTeamsError(maxTeams: number, activeEntries: number): string | null {
  if (!Number.isInteger(maxTeams)) return "Max teams must be a whole number.";
  if (maxTeams < 2 || maxTeams > 128) return "Max teams must be between 2 and 128.";
  if (maxTeams < activeEntries) {
    return `There are already ${activeEntries} active entries. Max teams cannot be lower than that.`;
  }
  return null;
}
