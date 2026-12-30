import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => {
  const mod = await import("./helpers/fakeDb");
  return { prisma: mod.fakePrisma };
});

vi.mock("@/lib/auth", () => ({
  getCurrentUser: vi.fn(async () => ({ id: "admin_1", role: "PLATFORM_ADMIN", firstName: "Platform", lastName: "Admin", email: "admin@example.com" })),
}));

vi.mock("@/lib/dupr-server", () => ({ checkDuprBasicPlayers: vi.fn(), checkDuprPremiumPlayers: vi.fn() }));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { addSessionSubAction } from "@/app/actions/manage-leagues";
import { checkDuprBasicPlayers } from "@/lib/dupr-server";
import { emptyActionState } from "@/lib/action-state";
import { resetDb, seedRow, tableRows } from "./helpers/fakeDb";

const LEAGUE_ID = "lge_1";
const SESSION_ID = "sess_1";
const TEAM_ID = "team_1";
const SUB_ID = "sub_1";

function seedLeagueSession(duprSubmit: boolean) {
  seedRow("league", { id: LEAGUE_ID, name: "DUPR Test League", duprSubmit, duprPremiumOnly: false });
  seedRow("leagueSession", { id: SESSION_ID, leagueId: LEAGUE_ID, name: "Night 1", date: new Date("2027-01-12T00:00:00Z"), status: "SCHEDULED" });
  seedRow("team", {
    id: TEAM_ID,
    name: "Test Team",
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
  vi.mocked(checkDuprBasicPlayers).mockReset();
});

describe("addSessionSubAction: BASIC_L1 gate for events that send results to DUPR", () => {
  it("blocks a night substitute without BASIC_L1 when the league sends results to DUPR", async () => {
    seedLeagueSession(true);
    vi.mocked(checkDuprBasicPlayers).mockResolvedValueOnce({
      ok: false,
      message: "Sub Player has not connected a DUPR account. Results for this event are sent to DUPR.",
    });

    const res = await addSessionSubAction(emptyActionState, subForm());

    expect(res!.ok).toBe(false);
    expect(res!.message).toBe("Sub Player has not connected a DUPR account. Results for this event are sent to DUPR.");
    expect(checkDuprBasicPlayers).toHaveBeenCalledWith([{ userId: SUB_ID, name: "Sub Player" }]);
    expect(tableRows("leagueSessionSub")).toHaveLength(0);
    expect(tableRows("notification")).toHaveLength(0);
  });

  it("saves a night substitute with BASIC_L1 when the league sends results to DUPR", async () => {
    seedLeagueSession(true);
    vi.mocked(checkDuprBasicPlayers).mockResolvedValueOnce({ ok: true });

    const res = await addSessionSubAction(emptyActionState, subForm());

    expect(res!.ok).toBe(true);
    expect(tableRows("leagueSessionSub")).toHaveLength(1);
  });

  it("does not check BASIC_L1 when the league does not send results to DUPR", async () => {
    seedLeagueSession(false);

    const res = await addSessionSubAction(emptyActionState, subForm());

    expect(res!.ok).toBe(true);
    expect(checkDuprBasicPlayers).not.toHaveBeenCalled();
  });
});
