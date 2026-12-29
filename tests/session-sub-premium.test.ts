import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => {
  const mod = await import("./helpers/fakeDb");
  return { prisma: mod.fakePrisma };
});

vi.mock("@/lib/auth", () => ({
  getCurrentUser: vi.fn(async () => ({ id: "admin_1", role: "PLATFORM_ADMIN", firstName: "Platform", lastName: "Admin", email: "admin@example.com" })),
}));

vi.mock("@/lib/dupr-server", () => ({ checkDuprPremiumPlayers: vi.fn() }));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { addSessionSubAction } from "@/app/actions/manage-leagues";
import { checkDuprPremiumPlayers } from "@/lib/dupr-server";
import { emptyActionState } from "@/lib/action-state";
import { resetDb, seedRow, tableRows } from "./helpers/fakeDb";

const LEAGUE_ID = "lge_1";
const SESSION_ID = "sess_1";
const TEAM_ID = "team_1";
const SUB_ID = "sub_1";

function seedLeagueSession() {
  seedRow("league", { id: LEAGUE_ID, name: "DUPR UAT Test League", duprPremiumOnly: true });
  seedRow("leagueSession", { id: SESSION_ID, leagueId: LEAGUE_ID, name: "UAT Night 1", date: new Date("2027-01-12T00:00:00Z"), status: "SCHEDULED" });
  seedRow("team", {
    id: TEAM_ID,
    name: "UAT Premium Test Team",
    leagueDivision: { leagueId: LEAGUE_ID },
    members: [{ userId: "captain_1" }],
  });
  seedRow("user", {
    id: SUB_ID,
    isActive: true,
    username: "subplayer",
    email: "sub@example.com",
    firstName: "Sub",
    lastName: "Player",
  });
}

function subForm() {
  const data = new FormData();
  data.set("leagueId", LEAGUE_ID);
  data.set("sessionId", SESSION_ID);
  data.set("teamId", TEAM_ID);
  data.set("player", "sub@example.com");
  return data;
}

beforeEach(() => {
  resetDb();
  vi.mocked(checkDuprPremiumPlayers).mockReset();
  seedLeagueSession();
});

describe("addSessionSubAction: DUPR+ members only", () => {
  it("blocks a night substitute without PREMIUM_L1", async () => {
    vi.mocked(checkDuprPremiumPlayers).mockResolvedValueOnce({
      ok: false,
      message: "Sub Player is not a DUPR+ member. This event is for DUPR+ members only.",
    });

    const res = await addSessionSubAction(emptyActionState, subForm());

    expect(res!.ok).toBe(false);
    expect(res!.message).toBe("Sub Player is not a DUPR+ member. This event is for DUPR+ members only.");
    expect(checkDuprPremiumPlayers).toHaveBeenCalledWith([{ userId: SUB_ID, name: "Sub Player" }]);
    expect(tableRows("leagueSessionSub")).toHaveLength(0);
    expect(tableRows("notification")).toHaveLength(0);
  });

  it("saves a night substitute with PREMIUM_L1", async () => {
    vi.mocked(checkDuprPremiumPlayers).mockResolvedValueOnce({ ok: true });

    const res = await addSessionSubAction(emptyActionState, subForm());

    expect(res!.ok).toBe(true);
    const subs = tableRows("leagueSessionSub");
    expect(subs).toHaveLength(1);
    expect(subs[0].userId).toBe(SUB_ID);
    expect(subs[0].sessionId).toBe(SESSION_ID);
    expect(subs[0].teamId).toBe(TEAM_ID);
    expect(tableRows("notification")).toHaveLength(1);
  });
});
