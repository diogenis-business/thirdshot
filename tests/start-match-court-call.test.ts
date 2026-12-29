import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => {
  const mod = await import("./helpers/fakeDb");
  return { prisma: mod.fakePrisma };
});

vi.mock("@/lib/auth", () => ({
  getCurrentUser: vi.fn(async () => ({ id: "admin_1", role: "PLATFORM_ADMIN", firstName: "Platform", lastName: "Admin", email: "admin@example.com" })),
}));

vi.mock("@/lib/court-calls", () => ({ notifyCourtCall: vi.fn() }));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ host: "example.com", "x-forwarded-proto": "https" })),
}));

const redirectState = vi.hoisted(() => ({ calls: [] as string[] }));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    redirectState.calls.push(url);
    const error = new Error("NEXT_REDIRECT") as Error & { digest?: string };
    error.digest = `NEXT_REDIRECT;replace;${url};303;`;
    throw error;
  },
  notFound: () => {
    const error = new Error("NEXT_NOT_FOUND") as Error & { digest?: string };
    error.digest = "NEXT_NOT_FOUND";
    throw error;
  },
}));

import { startMatchAction } from "@/app/actions/manage-matches";
import { notifyCourtCall } from "@/lib/court-calls";
import { emptyActionState } from "@/lib/action-state";
import { resetDb, seedRow, tableRow } from "./helpers/fakeDb";

const TEAM_A = {
  id: "team_a",
  name: "Ace Pair",
  members: [
    { role: "CAPTAIN", user: { id: "u1", firstName: "Ana", lastName: "Silva" } },
    { role: "PARTNER", user: { id: "u2", firstName: "Ben", lastName: "Lee" } },
  ],
};

const TEAM_B = {
  id: "team_b",
  name: "Court Kings",
  members: [
    { role: "CAPTAIN", user: { id: "u3", firstName: "Cara", lastName: "Ng" } },
    { role: "PARTNER", user: { id: "u4", firstName: "Dan", lastName: "Fox" } },
  ],
};

function seedMatch(opts: { courtId: string | null }) {
  seedRow("match", {
    id: "match_1",
    tournamentId: "trn_1",
    leagueId: null,
    divisionId: "div_1",
    leagueDivisionId: null,
    leagueSessionId: null,
    bracketId: "br_1",
    bracketType: "FINAL",
    round: 1,
    matchNumber: 3,
    roundName: "Final",
    poolName: null,
    bestOf: 1,
    courtId: opts.courtId,
    scheduledAt: new Date("2026-12-29T15:00:00Z"),
    startedAt: null,
    queueOrder: null,
    status: "SCHEDULED",
    teamAId: "team_a",
    teamBId: "team_b",
    winnerTeamId: null,
    completedAt: null,
    scoreSource: null,
    scoreEnteredById: null,
    tournament: { id: "trn_1", name: "UAT Match Day", clubId: "club_1", status: "PUBLISHED" },
    league: null,
    court: opts.courtId ? { name: "Court 1" } : null,
    division: { name: "Open Doubles", sortOrder: 0 },
    leagueDivision: null,
    teamA: TEAM_A,
    teamB: TEAM_B,
  });
}

async function runStart() {
  redirectState.calls = [];
  const data = new FormData();
  data.set("matchId", "match_1");
  try {
    const result = await startMatchAction(emptyActionState, data);
    return { result, redirect: null as string | null };
  } catch (error) {
    if ((error as { digest?: string }).digest?.startsWith("NEXT_REDIRECT")) {
      return { result: null, redirect: redirectState.calls[redirectState.calls.length - 1] };
    }
    throw error;
  }
}

/** The notice text carried back to the match page in the redirect link. */
function noticeOf(redirect: string | null) {
  return new URL(redirect ?? "", "https://example.com").searchParams.get("notice");
}

beforeEach(() => {
  resetDb();
  vi.mocked(notifyCourtCall).mockReset();
});

describe("startMatchAction: court call when the match already has a court", () => {
  it("sends the console court call when a court is set", async () => {
    seedMatch({ courtId: "court_1" });
    vi.mocked(notifyCourtCall).mockResolvedValueOnce({
      players: 4,
      emailSent: 2,
      emailFailed: 0,
      emailSkipped: 0,
      emailOff: false,
      failed: false,
    });

    const { result, redirect } = await runStart();

    expect(result).toBeNull();
    expect(redirect).toMatch(/^\/manage\/matches\/match_1\?notice=/);
    expect(noticeOf(redirect)).toBe(
      "Match marked in progress on Court 1. Enter scores when the games finish. 4 players notified. Email: 2 sent, 0 failed, 0 skipped (no email address).",
    );
    expect(notifyCourtCall).toHaveBeenCalledWith(
      expect.objectContaining({
        courtName: "Court 1",
        eventName: "UAT Match Day",
        origin: "https://example.com",
        match: expect.objectContaining({
          id: "match_1",
          divisionName: "Open Doubles",
          matchNumber: 3,
          roundName: "Final",
          status: "IN_PROGRESS",
          teamA: { id: "team_a", name: "Ace Pair", players: [{ id: "u1", name: "Ana Silva" }, { id: "u2", name: "Ben Lee" }] },
          teamB: { id: "team_b", name: "Court Kings", players: [{ id: "u3", name: "Cara Ng" }, { id: "u4", name: "Dan Fox" }] },
        }),
      }),
    );
    const row = tableRow("match", "match_1")!;
    expect(row.status).toBe("IN_PROGRESS");
    expect(row.startedAt).toBeTruthy();
  });

  it("sends no court call when the match has no court", async () => {
    seedMatch({ courtId: null });

    const { result, redirect } = await runStart();

    expect(result).toBeNull();
    expect(noticeOf(redirect)).toBe("Match marked in progress. Enter scores when the games finish.");
    expect(notifyCourtCall).not.toHaveBeenCalled();
    expect(tableRow("match", "match_1")!.status).toBe("IN_PROGRESS");
  });

  it("says when player notices could not be sent", async () => {
    seedMatch({ courtId: "court_1" });
    vi.mocked(notifyCourtCall).mockResolvedValueOnce({
      players: 0,
      emailSent: 0,
      emailFailed: 0,
      emailSkipped: 0,
      emailOff: true,
      failed: true,
    });

    const { result, redirect } = await runStart();

    expect(result).toBeNull();
    expect(noticeOf(redirect)).toBe("Match marked in progress on Court 1. Enter scores when the games finish. Player notices could not be sent.");
  });
});
