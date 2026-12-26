import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { isValidGame } from "./scoring";
import { teamDisplayName } from "./team-utils";

/** League division match formats. STANDARD keeps the single match / best-of series. */
export const TIE_FORMATS = [
  {
    value: "STANDARD",
    label: "Standard match",
    hint: "One match is a single game or a best-of series between the two teams.",
  },
  {
    value: "CUSTOM_TEAM",
    label: "Custom team tie",
    hint: "Each team match is a tie of several doubles games. You choose how many games and pick the pair for each game.",
  },
  {
    value: "MILP_V4",
    label: "MiLP v4 preset",
    hint: "Teams of 4 (two men, two women). Women's doubles, men's doubles, two mixed doubles games, then a DreamBreaker if tied 2–2.",
  },
] as const;

export const CUSTOM_TIE_GAME_OPTIONS = [1, 3, 5, 7] as const;

export function isTieFormat(tieFormat: string) {
  return tieFormat === "CUSTOM_TEAM" || tieFormat === "MILP_V4";
}

export function isTieDivision(division: { tieFormat: string }) {
  return isTieFormat(division.tieFormat);
}

export type TieGameTemplate = { gameNumber: number; label: string; kind: "DOUBLES" | "DREAMBREAKER" };

/** The games every tie in this division has. DreamBreaker is only played when the doubles split 2–2. */
export function tieGameTemplates(division: { tieFormat: string; tieGames: number }): TieGameTemplate[] {
  if (division.tieFormat === "MILP_V4") {
    return [
      { gameNumber: 1, label: "Women's doubles", kind: "DOUBLES" },
      { gameNumber: 2, label: "Men's doubles", kind: "DOUBLES" },
      { gameNumber: 3, label: "Mixed doubles 1", kind: "DOUBLES" },
      { gameNumber: 4, label: "Mixed doubles 2", kind: "DOUBLES" },
      { gameNumber: 5, label: "DreamBreaker", kind: "DREAMBREAKER" },
    ];
  }
  const count = (CUSTOM_TIE_GAME_OPTIONS as readonly number[]).includes(division.tieGames) ? division.tieGames : 3;
  return Array.from({ length: count }, (_, i) => ({ gameNumber: i + 1, label: `Game ${i + 1}`, kind: "DOUBLES" as const }));
}

export function tieFormatLabel(division: { tieFormat: string; tieGames: number }) {
  if (division.tieFormat === "MILP_V4") return "MiLP v4 · 4 games + DreamBreaker";
  if (division.tieFormat === "CUSTOM_TEAM") {
    const count = (CUSTOM_TIE_GAME_OPTIONS as readonly number[]).includes(division.tieGames) ? division.tieGames : 3;
    return `Custom team tie · ${count} game${count === 1 ? "" : "s"} per tie`;
  }
  return "Standard match";
}

/** Rules for one doubles game inside a tie. MiLP v4 doubles games use 11, win by 2. */
export function tieDoublesRules(division: { tieFormat: string }, league: { gamesTo: number; winBy: number; pointsCap: number | null }) {
  if (division.tieFormat === "MILP_V4") return { gamesTo: 11, winBy: 2, pointsCap: null as number | null };
  return { gamesTo: league.gamesTo, winBy: league.winBy, pointsCap: league.pointsCap };
}

/** DreamBreaker: singles relay, rally scoring to 21, win by 2. */
export const DREAMBREAKER_RULES = { gamesTo: 21, winBy: 2, pointsCap: null as number | null };

export type TieGameInput = {
  gameNumber: number;
  teamAPlayer1Id?: string | null;
  teamAPlayer2Id?: string | null;
  teamBPlayer1Id?: string | null;
  teamBPlayer2Id?: string | null;
  teamAScore?: number | null;
  teamBScore?: number | null;
};

/** Make sure every tie match has its game rows. Safe to call more than once. */
export async function ensureTieGames(matchId: string, tx: Prisma.TransactionClient | typeof prisma = prisma): Promise<void> {
  const match = await tx.match.findUnique({ where: { id: matchId }, include: { leagueDivision: true } });
  if (!match?.leagueDivision || !isTieDivision(match.leagueDivision)) return;
  const templates = tieGameTemplates(match.leagueDivision);
  await tx.tieGame.createMany({
    data: templates.map((t) => ({ matchId, gameNumber: t.gameNumber, label: t.label, kind: t.kind })),
    skipDuplicates: true,
  });
}

type RosterPlayer = { id: string; name: string; gender: string | null };
type Roster = Map<string, RosterPlayer>;

type Lineup = { a: [string, string]; b: [string, string] };

function buildRoster(
  team: {
    members: Array<{ userId: string; user: { firstName: string; lastName: string; profile: { gender: string | null } | null } }>;
  } | null,
): Roster {
  if (!team) return new Map();
  return new Map(
    team.members.map((m) => [
      m.userId,
      {
        id: m.userId,
        name: `${m.user.firstName} ${m.user.lastName}`.trim(),
        gender: m.user.profile?.gender ?? null,
      },
    ]),
  );
}

function isMale(p: RosterPlayer) {
  return p.gender === "MALE";
}
function isFemale(p: RosterPlayer) {
  return p.gender === "FEMALE";
}

function sortPair(ids: string[]) {
  return [...ids].sort().join("|");
}

/**
 * Validate the four MiLP v4 doubles lineups: gender doubles use two men / two women,
 * each mixed game is one man and one woman, and every roster player plays once in the mixed games.
 */
function validateMilpLineups(lineups: Map<number, Lineup>, rosterA: Roster, rosterB: Roster, teamAName: string, teamBName: string): string | null {
  const get = (n: number) => lineups.get(n);
  const games = [1, 2, 3, 4].map(get);
  if (games.some((g) => !g)) return null;
  const [womens, mens, mixed1, mixed2] = games as Lineup[];
  const sides: Array<{ label: string; roster: Roster; pick: (l: Lineup) => [string, string] }> = [
    { label: teamAName, roster: rosterA, pick: (l) => l.a },
    { label: teamBName, roster: rosterB, pick: (l) => l.b },
  ];
  for (const side of sides) {
    const playersOf = (ids: [string, string]) => ids.map((id) => side.roster.get(id)!);
    const w = playersOf(side.pick(womens));
    const m = playersOf(side.pick(mens));
    const m1 = playersOf(side.pick(mixed1));
    const m2 = playersOf(side.pick(mixed2));
    if (w.some((p) => !isFemale(p))) return `${side.label}: women's doubles needs two women. Set gender on player profiles if it is missing.`;
    if (m.some((p) => !isMale(p))) return `${side.label}: men's doubles needs two men. Set gender on player profiles if it is missing.`;
    for (const [label, pair] of [["Mixed doubles 1", m1], ["Mixed doubles 2", m2]] as const) {
      if (!pair.some(isMale) || !pair.some(isFemale)) return `${side.label}: ${label} needs one man and one woman.`;
    }
    const mixedIds = [...side.pick(mixed1), ...side.pick(mixed2)];
    if (new Set(mixedIds).size !== 4) return `${side.label}: each player must play once in the two mixed doubles games.`;
    const men = [m1, m2].flat().filter(isMale).map((p) => p.id);
    const women = [m1, m2].flat().filter(isFemale).map((p) => p.id);
    if (sortPair(men) !== sortPair(side.pick(mens))) return `${side.label}: the men's doubles pair must be the two men from the mixed games.`;
    if (sortPair(women) !== sortPair(side.pick(womens))) return `${side.label}: the women's doubles pair must be the two women from the mixed games.`;
  }
  return null;
}

export type TieSaveResult =
  | { completed: false }
  | { completed: true; winnerName: string; aWins: number; bWins: number; decidedByDreamBreaker: boolean };

/**
 * Save a team tie. With no scores, only the lineups are saved and the tie stays open.
 * With scores, every doubles game is validated, the tie winner is set, and winners advance.
 */
export async function saveTieResult(
  matchId: string,
  inputs: TieGameInput[],
  opts: { enteredBy?: { userId: string; source: "PLAYER" | "STAFF" } } = {},
): Promise<TieSaveResult> {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    include: {
      league: true,
      leagueDivision: true,
      teamA: { include: { members: { include: { user: { select: { firstName: true, lastName: true, profile: { select: { gender: true } } } } } } } },
      teamB: { include: { members: { include: { user: { select: { firstName: true, lastName: true, profile: { select: { gender: true } } } } } } } },
    },
  });
  if (!match) throw new Error("Match not found.");
  const division = match.leagueDivision;
  const league = match.league;
  if (!division || !league || !isTieDivision(division)) throw new Error("This match is not a team tie.");
  if (!match.teamAId || !match.teamBId) throw new Error("Both teams must be assigned before lineups or scores can be saved.");
  if (match.teamAId === match.teamBId) throw new Error("A team cannot play itself.");
  if (match.status === "COMPLETED") throw new Error("This tie is complete. Reopen it first to change lineups or scores.");
  if (match.status === "CANCELLED") throw new Error("This match is cancelled.");
  if (!["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS"].includes(league.status)) throw new Error("This league is not open for scoring.");

  const templates = tieGameTemplates(division);
  const byNumber = new Map(inputs.map((i) => [i.gameNumber, i]));
  const rosterA = buildRoster(match.teamA);
  const rosterB = buildRoster(match.teamB);
  const teamAName = teamDisplayName(match.teamA);
  const teamBName = teamDisplayName(match.teamB);

  // Lineups for the doubles games.
  const lineups = new Map<number, Lineup>();
  for (const t of templates) {
    if (t.kind !== "DOUBLES") continue;
    const input = byNumber.get(t.gameNumber);
    const ids = [input?.teamAPlayer1Id, input?.teamAPlayer2Id, input?.teamBPlayer1Id, input?.teamBPlayer2Id].map((v) => (v ? String(v) : ""));
    if (!ids.some(Boolean)) continue;
    if (ids.some((v) => !v)) throw new Error(`${t.label}: choose both players for each team, or leave all four blank.`);
    const [a1, a2, b1, b2] = ids;
    if (a1 === a2 || b1 === b2) throw new Error(`${t.label}: a player cannot partner themselves.`);
    if (!rosterA.has(a1) || !rosterA.has(a2)) throw new Error(`${t.label}: choose team A players from the ${teamAName} roster.`);
    if (!rosterB.has(b1) || !rosterB.has(b2)) throw new Error(`${t.label}: choose team B players from the ${teamBName} roster.`);
    lineups.set(t.gameNumber, { a: [a1, a2], b: [b1, b2] });
  }

  // Per-game MiLP gender checks on every game that has a lineup.
  if (division.tieFormat === "MILP_V4") {
    for (const t of templates) {
      const lineup = lineups.get(t.gameNumber);
      if (!lineup) continue;
      const sideCheck = (label: string, players: RosterPlayer[]) => {
        if (t.gameNumber === 1 && players.some((p) => !isFemale(p))) return `${label}: women's doubles needs two women. Set gender on player profiles if it is missing.`;
        if (t.gameNumber === 2 && players.some((p) => !isMale(p))) return `${label}: men's doubles needs two men. Set gender on player profiles if it is missing.`;
        if (t.gameNumber >= 3 && (!players.some(isMale) || !players.some(isFemale))) return `${label}: ${t.label} needs one man and one woman. Check gender on player profiles if it is missing.`;
        return null;
      };
      const err = sideCheck(teamAName, lineup.a.map((id) => rosterA.get(id)!)) || sideCheck(teamBName, lineup.b.map((id) => rosterB.get(id)!));
      if (err) throw new Error(err);
    }
  }

  const hasAnyScore = templates.some((t) => {
    const input = byNumber.get(t.gameNumber);
    return input?.teamAScore != null || input?.teamBScore != null;
  });

  if (!hasAnyScore) {
    // Save lineups only. The tie stays open.
    await prisma.$transaction(async (tx) => {
      await ensureTieGames(matchId, tx);
      const rows = await tx.tieGame.findMany({ where: { matchId } });
      for (const row of rows) {
        const lineup = row.kind === "DOUBLES" ? lineups.get(row.gameNumber) : undefined;
        await tx.tieGame.update({
          where: { id: row.id },
          data: {
            teamAPlayer1Id: lineup?.a[0] ?? null,
            teamAPlayer2Id: lineup?.a[1] ?? null,
            teamBPlayer1Id: lineup?.b[0] ?? null,
            teamBPlayer2Id: lineup?.b[1] ?? null,
            teamAScore: null,
            teamBScore: null,
            status: "SCHEDULED",
          },
        });
      }
    });
    return { completed: false };
  }

  // Score mode: every doubles game needs a full lineup and a valid score.
  for (const t of templates) {
    if (t.kind !== "DOUBLES") continue;
    if (!lineups.has(t.gameNumber)) throw new Error(`${t.label}: choose the two players for each team before saving scores.`);
  }
  if (division.tieFormat === "MILP_V4") {
    const err = validateMilpLineups(lineups, rosterA, rosterB, teamAName, teamBName);
    if (err) throw new Error(err);
  }

  const doublesRules = tieDoublesRules(division, league);
  const completedGames: Array<{ gameNumber: number; teamAScore: number; teamBScore: number }> = [];
  const scored = new Map<number, { teamAScore: number; teamBScore: number; winner: "A" | "B" }>();
  let aWins = 0;
  let bWins = 0;
  for (const t of templates) {
    if (t.kind !== "DOUBLES") continue;
    const input = byNumber.get(t.gameNumber);
    const a = input?.teamAScore;
    const b = input?.teamBScore;
    if (a == null || b == null) throw new Error(`${t.label}: enter both scores.`);
    const check = isValidGame({ teamAScore: a, teamBScore: b }, doublesRules);
    if (!check.valid) throw new Error(`${t.label}: ${check.reason}`);
    scored.set(t.gameNumber, { teamAScore: a, teamBScore: b, winner: check.winner! });
    completedGames.push({ gameNumber: t.gameNumber, teamAScore: a, teamBScore: b });
    if (check.winner === "A") aWins += 1;
    else bWins += 1;
  }

  let decidedByDreamBreaker = false;
  let dreamWinner: "A" | "B" | undefined;
  const dreamTemplate = templates.find((t) => t.kind === "DREAMBREAKER");
  if (division.tieFormat === "MILP_V4" && dreamTemplate) {
    const input = byNumber.get(dreamTemplate.gameNumber);
    const a = input?.teamAScore;
    const b = input?.teamBScore;
    if (aWins === 2 && bWins === 2) {
      if (a == null || b == null) throw new Error("The four doubles games split 2–2. Enter the DreamBreaker score to decide the tie.");
      const check = isValidGame({ teamAScore: a, teamBScore: b }, DREAMBREAKER_RULES);
      if (!check.valid) throw new Error(`DreamBreaker: ${check.reason}`);
      decidedByDreamBreaker = true;
      dreamWinner = check.winner!;
      scored.set(dreamTemplate.gameNumber, { teamAScore: a, teamBScore: b, winner: check.winner! });
      completedGames.push({ gameNumber: dreamTemplate.gameNumber, teamAScore: a, teamBScore: b });
    } else if (a != null || b != null) {
      throw new Error("The DreamBreaker is only played when the four doubles games split 2–2. Leave it blank.");
    }
  }

  if (!decidedByDreamBreaker && aWins === bWins) {
    throw new Error("The tie is level on game wins. Custom ties use an odd number of games so one team wins more games.");
  }
  const winnerSide: "A" | "B" = decidedByDreamBreaker ? (dreamWinner as "A" | "B") : aWins > bWins ? "A" : "B";
  const winnerTeamId = winnerSide === "A" ? match.teamAId : match.teamBId;
  const loserTeamId = winnerSide === "A" ? match.teamBId : match.teamAId;
  const winnerName = winnerSide === "A" ? teamAName : teamBName;

  await prisma.$transaction(async (tx) => {
    await ensureTieGames(matchId, tx);
    const rows = await tx.tieGame.findMany({ where: { matchId } });
    for (const row of rows) {
      const template = templates.find((t) => t.gameNumber === row.gameNumber);
      if (!template) continue;
      if (template.kind === "DREAMBREAKER") {
        const s = scored.get(row.gameNumber);
        await tx.tieGame.update({
          where: { id: row.id },
          data: s
            ? { teamAScore: s.teamAScore, teamBScore: s.teamBScore, status: "COMPLETED" }
            : { teamAScore: null, teamBScore: null, status: "SKIPPED" },
        });
        continue;
      }
      const lineup = lineups.get(row.gameNumber)!;
      const s = scored.get(row.gameNumber)!;
      await tx.tieGame.update({
        where: { id: row.id },
        data: {
          teamAPlayer1Id: lineup.a[0],
          teamAPlayer2Id: lineup.a[1],
          teamBPlayer1Id: lineup.b[0],
          teamBPlayer2Id: lineup.b[1],
          teamAScore: s.teamAScore,
          teamBScore: s.teamBScore,
          status: "COMPLETED",
        },
      });
    }
    await tx.matchGame.deleteMany({ where: { matchId } });
    await tx.matchGame.createMany({
      data: completedGames.map((g) => ({ matchId, gameNumber: g.gameNumber, teamAScore: g.teamAScore, teamBScore: g.teamBScore })),
    });
    await tx.match.update({
      where: { id: matchId },
      data: {
        status: "COMPLETED",
        winnerTeamId,
        completedAt: new Date(),
        scoreSource: opts.enteredBy?.source ?? null,
        scoreEnteredById: opts.enteredBy?.userId ?? null,
      },
    });
    await advanceTieSlot(tx, match.nextMatchId, match.nextMatchSlot, winnerTeamId);
    await advanceTieSlot(tx, match.loserNextMatchId, match.loserNextMatchSlot, loserTeamId);
    await tx.league.updateMany({
      where: { id: league.id, status: { in: ["PUBLISHED", "REGISTRATION_CLOSED"] } },
      data: { status: "IN_PROGRESS" },
    });
  });

  return { completed: true, winnerName, aWins, bWins, decidedByDreamBreaker };
}

async function advanceTieSlot(tx: Prisma.TransactionClient, targetId: string | null | undefined, slot: string | null, teamId: string | null) {
  if (!targetId || !teamId || (slot !== "A" && slot !== "B")) return;
  await tx.match.update({ where: { id: targetId }, data: slot === "A" ? { teamAId: teamId } : { teamBId: teamId } });
}
