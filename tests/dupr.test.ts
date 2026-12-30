import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DUPR_MAX_GAMES,
  buildDuprMatchPayload,
  checkDuprMatch,
  clearDuprTokenCache,
  createDuprMatch,
  decryptDuprToken,
  deleteDuprMatch,
  duprBasicBlockReason,
  duprConfig,
  duprErrorMessage,
  duprIdentifier,
  duprMatchDate,
  duprPremiumBlockReason,
  duprSsoUrl,
  encryptDuprToken,
  getDuprBasicInfo,
  getDuprEntitlements,
  getDuprPartnerToken,
  hasBasicEntitlement,
  hasPremiumEntitlement,
  parseDuprEntitlements,
  parseDuprRatingWebhook,
  parseDuprRatings,
  readStoredEntitlements,
  refreshDuprUserToken,
  registerDuprWebhook,
  subscribeDuprRatings,
  unsubscribeDuprRatings,
  updateDuprMatch,
  type DuprConfig,
  type DuprMatchCheckInput,
  type DuprMatchPlayer,
} from "@/lib/dupr";

const ENV_KEYS = ["DUPR_ENABLED", "DUPR_ENV", "DUPR_CLIENT_KEY", "DUPR_CLIENT_SECRET", "DUPR_TOKEN_KEY", "DUPR_WEBHOOK_URL", "APP_URL", "VERCEL_URL", "VERCEL_PROJECT_PRODUCTION_URL", "DEMO_DATA"];
const savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
  for (const key of ENV_KEYS) delete process.env[key];
  clearDuprTokenCache();
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  vi.restoreAllMocks();
});

function config(overrides: Partial<DuprConfig> = {}): DuprConfig {
  return {
    env: "uat",
    clientKey: "test-client-key",
    clientSecret: "test-client-secret",
    partnerBase: "https://uat.mydupr.com/api",
    publicBase: "https://api.uat.dupr.gg",
    ssoBase: "https://uat.dupr.gg",
    webhookUrl: "https://thirdshot.test/api/dupr/webhook",
    accessTokenDays: 7,
    refreshTokenDays: 30,
    ...overrides,
  };
}

type FetchCall = { url: string; method: string; headers: Record<string, string>; body: string | undefined };

function fakeFetch(handler: (call: FetchCall) => { status?: number; body: unknown; headers?: Record<string, string> }) {
  const calls: FetchCall[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      headers[key] = value;
    });
    const call: FetchCall = {
      url: String(input),
      method: init?.method || "GET",
      headers,
      body: typeof init?.body === "string" ? init.body : undefined,
    };
    calls.push(call);
    const reply = handler(call);
    const text = typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body);
    return new Response(text, { status: reply.status ?? 200, headers: { "content-type": "application/json", ...(reply.headers || {}) } });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

/* --------------------------------- Configuration --------------------------------- */

describe("DUPR configuration", () => {
  it("is off without DUPR_ENABLED and keys", () => {
    expect(duprConfig()).toBeNull();
    process.env.DUPR_ENABLED = "true";
    expect(duprConfig()).toBeNull();
    process.env.DUPR_CLIENT_KEY = "key";
    process.env.DUPR_CLIENT_SECRET = "secret";
    expect(duprConfig()?.env).toBe("uat");
  });

  it("defaults to UAT and switches to production only with DUPR_ENV=prod", () => {
    process.env.DUPR_ENABLED = "true";
    process.env.DUPR_CLIENT_KEY = "key";
    process.env.DUPR_CLIENT_SECRET = "secret";
    const uat = duprConfig();
    expect(uat).toMatchObject({
      env: "uat",
      partnerBase: "https://uat.mydupr.com/api",
      publicBase: "https://api.uat.dupr.gg",
      ssoBase: "https://uat.dupr.gg",
    });
    process.env.DUPR_ENV = "prod";
    expect(duprConfig()).toMatchObject({
      env: "prod",
      partnerBase: "https://prod.mydupr.com/api",
      publicBase: "https://api.dupr.gg",
      ssoBase: "https://dashboard.dupr.com",
    });
  });

  it("never turns on for the demo site", () => {
    process.env.DUPR_ENABLED = "true";
    process.env.DUPR_CLIENT_KEY = "key";
    process.env.DUPR_CLIENT_SECRET = "secret";
    process.env.DEMO_DATA = "true";
    expect(duprConfig()).toBeNull();
  });

  it("builds the webhook URL from DUPR_WEBHOOK_URL or APP_URL", () => {
    process.env.DUPR_ENABLED = "true";
    process.env.DUPR_CLIENT_KEY = "key";
    process.env.DUPR_CLIENT_SECRET = "secret";
    process.env.APP_URL = "https://thirdshot.app/";
    expect(duprConfig()?.webhookUrl).toBe("https://thirdshot.app/api/dupr/webhook");
    process.env.DUPR_WEBHOOK_URL = "https://hooks.example/dupr";
    expect(duprConfig()?.webhookUrl).toBe("https://hooks.example/dupr");
  });

  it("puts the Base64 client key in the SSO iframe URL and never the secret", () => {
    const url = duprSsoUrl(config());
    expect(url).toBe(`https://uat.dupr.gg/login-external-app/${Buffer.from("test-client-key").toString("base64")}`);
    expect(url).not.toContain("test-client-secret");
  });
});

/* --------------------------------- Token encryption --------------------------------- */

describe("DUPR token encryption", () => {
  const key = "a".repeat(64);

  it("round-trips a token and rejects tampering or another key", () => {
    const encrypted = encryptDuprToken("user-token-123", "secret", key);
    expect(encrypted.startsWith("v1.")).toBe(true);
    expect(encrypted).not.toContain("user-token-123");
    expect(decryptDuprToken(encrypted, "secret", key)).toBe("user-token-123");
    expect(() => decryptDuprToken(encrypted, "secret", "b".repeat(64))).toThrow();
    expect(() => decryptDuprToken(encrypted.replace(/.$/, "A"), "secret", key)).toThrow();
  });

  it("derives a stable key from the client secret when DUPR_TOKEN_KEY is absent", () => {
    const encrypted = encryptDuprToken("token", "secret", undefined);
    expect(decryptDuprToken(encrypted, "secret", undefined)).toBe("token");
    expect(() => decryptDuprToken(encrypted, "other-secret", undefined)).toThrow();
  });
});

/* --------------------------------- Match rules --------------------------------- */

function player(overrides: Partial<DuprMatchPlayer> = {}): DuprMatchPlayer {
  return {
    userId: "u1",
    name: "Alex Player",
    role: "PLAYER",
    duprId: "ABC123",
    connected: true,
    basicEligible: true,
    ...overrides,
  };
}

function matchInput(overrides: Partial<DuprMatchCheckInput> = {}): DuprMatchCheckInput {
  return {
    status: "COMPLETED",
    hasTieGames: false,
    completedAt: new Date(),
    event: { kind: "TOURNAMENT", duprSubmit: true },
    teamA: { members: [player({ userId: "u1", name: "Alex Player", duprId: "AAA111" }), player({ userId: "u2", name: "Blair Player", duprId: "BBB222" })] },
    teamB: { members: [player({ userId: "u3", name: "Casey Player", duprId: "CCC333" }), player({ userId: "u4", name: "Dana Player", duprId: "DDD444" })] },
    games: [
      { gameNumber: 1, teamAScore: 11, teamBScore: 7 },
      { gameNumber: 2, teamAScore: 9, teamBScore: 11 },
      { gameNumber: 3, teamAScore: 11, teamBScore: 5 },
    ],
    ...overrides,
  };
}

describe("DUPR match rules", () => {
  it("accepts a completed doubles match with eligible connected players", () => {
    const check = checkDuprMatch(matchInput());
    expect(check.ok).toBe(true);
    if (check.ok) {
      expect(check.format).toBe("DOUBLES");
      expect(check.teamA.map((p) => p.duprId)).toEqual(["AAA111", "BBB222"]);
    }
  });

  it("accepts a singles match with one player a side", () => {
    const check = checkDuprMatch(
      matchInput({
        teamA: { members: [player({ userId: "u1", duprId: "AAA111" })] },
        teamB: { members: [player({ userId: "u3", duprId: "CCC333" })] },
        games: [{ gameNumber: 1, teamAScore: 11, teamBScore: 8 }],
      }),
    );
    expect(check.ok).toBe(true);
    if (check.ok) expect(check.format).toBe("SINGLES");
  });

  it("ignores substitutes on the roster", () => {
    const check = checkDuprMatch(
      matchInput({
        teamA: {
          members: [
            player({ userId: "u1", duprId: "AAA111" }),
            player({ userId: "u2", duprId: "BBB222" }),
            player({ userId: "u9", role: "SUB", duprId: null, connected: false }),
          ],
        },
      }),
    );
    expect(check.ok).toBe(true);
  });

  it("blocks the match when the event switch is off, the match is incomplete or it is a team tie", () => {
    expect(checkDuprMatch(matchInput({ event: { kind: "TOURNAMENT", duprSubmit: false } }))).toEqual({
      ok: false,
      reason: "Results are not sent to DUPR for this event.",
    });
    expect(checkDuprMatch(matchInput({ status: "IN_PROGRESS" }))).toEqual({
      ok: false,
      reason: "This match is not complete yet.",
    });
    expect(checkDuprMatch(matchInput({ hasTieGames: true }))).toEqual({
      ok: false,
      reason: "Team tie matches are not sent to DUPR.",
    });
    expect(checkDuprMatch(matchInput({ completedAt: null }))).toEqual({
      ok: false,
      reason: "This match has no completion date.",
    });
  });

  it("blocks a team that is not one or two players a side", () => {
    const check = checkDuprMatch(matchInput({ teamB: { members: [player({ userId: "u3", duprId: "CCC333" })] } }));
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.reason).toMatch(/singles \(1 player a side\) and doubles \(2 players a side\)/);

    const three = checkDuprMatch(
      matchInput({
        teamA: {
          members: [
            player({ userId: "u1", duprId: "AAA111" }),
            player({ userId: "u2", duprId: "BBB222" }),
            player({ userId: "u5", duprId: "EEE555" }),
          ],
        },
      }),
    );
    expect(three.ok).toBe(false);
  });

  it("names the player without a connected DUPR account", () => {
    const check = checkDuprMatch(
      matchInput({
        teamA: {
          members: [
            player({ userId: "u1", name: "Alex Player", duprId: "AAA111" }),
            player({ userId: "u2", name: "Blair Player", duprId: null, connected: false }),
          ],
        },
      }),
    );
    expect(check).toEqual({ ok: false, reason: "Blair Player has not connected a DUPR account." });
  });

  it("blocks restricted players and players whose eligibility is not checked", () => {
    const restricted = checkDuprMatch(
      matchInput({
        teamA: {
          members: [
            player({ userId: "u1", name: "Alex Player", duprId: "AAA111" }),
            player({ userId: "u2", name: "Blair Player", duprId: "BBB222", basicEligible: false }),
          ],
        },
      }),
    );
    expect(restricted).toEqual({ ok: false, reason: "Blair Player is not eligible for rated DUPR play (BASIC_L1 is missing)." });

    const unchecked = checkDuprMatch(
      matchInput({
        teamB: {
          members: [
            player({ userId: "u3", name: "Casey Player", duprId: "CCC333", basicEligible: null }),
            player({ userId: "u4", name: "Dana Player", duprId: "DDD444" }),
          ],
        },
      }),
    );
    expect(unchecked.ok).toBe(false);
    if (!unchecked.ok) expect(unchecked.reason).toMatch(/Casey Player/);
  });

  it("blocks duplicate players", () => {
    const check = checkDuprMatch(
      matchInput({
        teamB: {
          members: [
            player({ userId: "u1", duprId: "AAA111" }),
            player({ userId: "u4", duprId: "DDD444" }),
          ],
        },
      }),
    );
    expect(check).toEqual({ ok: false, reason: "A player appears more than once in this match." });
  });

  it("requires game scores with no ties, numbered from 1, at most five games", () => {
    expect(checkDuprMatch(matchInput({ games: [] }))).toEqual({ ok: false, reason: "This match has no game scores." });
    expect(checkDuprMatch(matchInput({ games: [{ gameNumber: 1, teamAScore: 11, teamBScore: 11 }] }))).toEqual({
      ok: false,
      reason: "Every game needs a winner. Tied games cannot go to DUPR.",
    });
    expect(checkDuprMatch(matchInput({ games: [{ gameNumber: 2, teamAScore: 11, teamBScore: 7 }] }))).toEqual({
      ok: false,
      reason: "Game numbers must start at 1 and have no gaps.",
    });
    const six = Array.from({ length: DUPR_MAX_GAMES + 1 }, (_, index) => ({ gameNumber: index + 1, teamAScore: 11, teamBScore: index }));
    expect(checkDuprMatch(matchInput({ games: six }))).toEqual({ ok: false, reason: "DUPR accepts up to 5 games in one match." });
  });
});

/* --------------------------------- Payload --------------------------------- */

describe("DUPR match payload", () => {
  it("builds a PARTNER doubles payload with only played games", () => {
    const payload = buildDuprMatchPayload({
      identifier: "thirdshot-match1-1",
      eventName: "Brooklyn Winter Open",
      eventKind: "TOURNAMENT",
      bracket: "Open Doubles",
      location: "Baseline Athletic Club, Brooklyn, NY",
      matchDate: "2026-12-29",
      format: "DOUBLES",
      matchType: "SIDEOUT",
      teamA: { player1: "AAA111", player2: "BBB222" },
      teamB: { player1: "CCC333", player2: "DDD444" },
      games: [
        { teamAScore: 11, teamBScore: 7 },
        { teamAScore: 9, teamBScore: 11 },
      ],
    });
    expect(payload).toEqual({
      identifier: "thirdshot-match1-1",
      matchDate: "2026-12-29",
      format: "DOUBLES",
      event: "Brooklyn Winter Open",
      matchType: "SIDEOUT",
      matchSource: "PARTNER",
      matchPlayType: "TOURNAMENT",
      bracket: "Open Doubles",
      location: "Baseline Athletic Club, Brooklyn, NY",
      teamA: { player1: "AAA111", player2: "BBB222", game1: 11, game2: 9 },
      teamB: { player1: "CCC333", player2: "DDD444", game1: 7, game2: 11 },
    });
    expect("game3" in payload.teamA).toBe(false);
  });

  it("omits player2 for singles and keeps league play type", () => {
    const payload = buildDuprMatchPayload({
      identifier: "thirdshot-match2-1",
      eventName: "Wednesday Doubles League",
      eventKind: "LEAGUE",
      matchDate: "2026-12-28",
      format: "SINGLES",
      matchType: "RALLY",
      teamA: { player1: "AAA111", player2: null },
      teamB: { player1: "CCC333", player2: null },
      games: [{ teamAScore: 11, teamBScore: 4 }],
    });
    expect(payload.teamA).toEqual({ player1: "AAA111", game1: 11 });
    expect(payload.teamB).toEqual({ player1: "CCC333", game1: 4 });
    expect(payload.matchPlayType).toBe("LEAGUE");
    expect(payload.matchType).toBe("RALLY");
    expect("bracket" in payload).toBe(false);
  });

  it("formats the match date and identifier as DUPR expects", () => {
    expect(duprMatchDate(new Date("2026-12-29T23:30:00.000Z"))).toBe("2026-12-29");
    expect(duprIdentifier("abc123", 1)).toBe("thirdshot-abc123-1");
    expect(duprIdentifier("abc123", 1)).not.toBe(duprIdentifier("abc123", 2));
  });
});

/* --------------------------------- Webhook parsing --------------------------------- */

describe("DUPR rating webhook parsing", () => {
  it("reads a RATING event with text ratings and reliability", () => {
    const event = parseDuprRatingWebhook({
      clientId: "client",
      event: "RATING",
      message: {
        duprId: "ABC123",
        name: "Alex Player",
        timestamp: 1798528800,
        rating: { doubles: "4.125", singles: "3.75", doublesReliability: 0.9, singlesReliability: 0.8, matchId: 42 },
      },
    });
    expect(event).not.toBeNull();
    expect(event).toMatchObject({
      kind: "RATING",
      duprId: "ABC123",
      name: "Alex Player",
      matchId: 42,
      ratings: { doubles: 4.125, singles: 3.75, doublesReliability: 0.9, singlesReliability: 0.8 },
    });
  });

  it("reads a RATING_SEED event with null ratings for a player without a rating", () => {
    const event = parseDuprRatingWebhook({
      event: "RATING_SEED",
      message: { duprId: "NEW123", name: "New Player", timestamp: null, rating: null, metrics: null },
    });
    expect(event?.kind).toBe("RATING_SEED");
    expect(event?.ratings).toEqual({ doubles: null, singles: null, doublesReliability: null, singlesReliability: null });
  });

  it("returns null for the registration handshake and other bodies", () => {
    expect(parseDuprRatingWebhook({ hello: "world" })).toBeNull();
    expect(parseDuprRatingWebhook({ event: "OTHER", message: { duprId: "ABC123" } })).toBeNull();
    expect(parseDuprRatingWebhook({ event: "RATING", message: {} })).toBeNull();
    expect(parseDuprRatingWebhook("ping")).toBeNull();
  });

  it("reads ratings from the partner user info shape", () => {
    expect(parseDuprRatings({ doubles: "3.8", singles: "4.25", doublesReliabilityScore: 2.5 })).toEqual({
      doubles: 3.8,
      singles: 4.25,
      doublesReliability: 2.5,
      singlesReliability: null,
    });
  });
});

/* --------------------------------- Entitlements --------------------------------- */

describe("DUPR entitlements", () => {
  it("collects the union across subscriptions and ignores unknown resources", () => {
    const parsed = parseDuprEntitlements({
      subscriptions: [
        { status: "active", displayName: "DUPR+", entitlements: { tournaments: ["BASIC_L1", "PREMIUM_L1"], merchandise: ["PREMIUM_L1"], future: ["X"] } },
        { status: "active", displayName: "Other", entitlements: { tournaments: ["BASIC_L1", "VERIFIED_L1"] } },
      ],
    });
    expect(parsed.tournaments.sort()).toEqual(["BASIC_L1", "PREMIUM_L1", "VERIFIED_L1"]);
    expect(parsed.merchandise).toEqual(["PREMIUM_L1"]);
    expect(hasBasicEntitlement(parsed)).toBe(true);
    expect(hasPremiumEntitlement(parsed)).toBe(true);
  });

  it("treats a missing BASIC_L1 as restricted", () => {
    const parsed = parseDuprEntitlements({ subscriptions: [{ entitlements: { tournaments: [], merchandise: [] } }] });
    expect(hasBasicEntitlement(parsed)).toBe(false);
    expect(hasBasicEntitlement(null)).toBe(false);
    expect(hasPremiumEntitlement(parsed)).toBe(false);
  });

  it("reads and validates stored entitlements", () => {
    const stored = readStoredEntitlements(JSON.stringify({ tournaments: ["BASIC_L1"], merchandise: [] }));
    expect(stored).toEqual({ tournaments: ["BASIC_L1"], merchandise: [] });
    expect(readStoredEntitlements(null)).toBeNull();
    expect(readStoredEntitlements("{bad")).toBeNull();
    expect(readStoredEntitlements(JSON.stringify({ tournaments: "BASIC_L1" }))).toBeNull();
  });
});

/* --------------------------------- HTTP client --------------------------------- */

describe("DUPR HTTP client", () => {
  it("gets a partner token with Base64 credentials and caches it", async () => {
    const { impl, calls } = fakeFetch(() => ({ body: { status: "SUCCESS", result: { token: "partner-token", expiry: new Date(Date.now() + 3600_000).toISOString() } } }));
    expect(await getDuprPartnerToken(config(), impl)).toBe("partner-token");
    expect(await getDuprPartnerToken(config(), impl)).toBe("partner-token");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://uat.mydupr.com/api/auth/v1.0/token");
    expect(calls[0].method).toBe("POST");
    expect(calls[0].headers["x-authorization"]).toBe(Buffer.from("test-client-key:test-client-secret").toString("base64"));
  });

  it("sends create, update and delete with the partner token and the right bodies", async () => {
    const payload = buildDuprMatchPayload({
      identifier: "thirdshot-m1-1",
      eventName: "Open",
      eventKind: "TOURNAMENT",
      matchDate: "2026-12-29",
      format: "SINGLES",
      matchType: "SIDEOUT",
      teamA: { player1: "AAA111", player2: null },
      teamB: { player1: "CCC333", player2: null },
      games: [{ teamAScore: 11, teamBScore: 5 }],
    });
    const { impl, calls } = fakeFetch((call) => {
      if (call.url.endsWith("/auth/v1.0/token")) return { body: { status: "SUCCESS", result: { token: "partner-token" } } };
      if (call.url.endsWith("/match/v1.0/create")) return { body: { status: "SUCCESS", result: { identifier: "thirdshot-m1-1", matchCode: "0123456789", hashedMatchCode: "HASH" } } };
      if (call.url.endsWith("/match/v1.0/update")) return { body: { status: "SUCCESS", result: { identifier: "thirdshot-m1-1", matchCode: "0123456789", hashedMatchCode: "HASH" } } };
      if (call.url.endsWith("/match/v1.0/delete")) return { body: { status: "SUCCESS", result: {} } };
      throw new Error(`Unexpected call ${call.url}`);
    });
    const cfg = config();
    const created = await createDuprMatch(cfg, payload, impl);
    expect(created).toEqual({ identifier: "thirdshot-m1-1", matchCode: "0123456789", hashedMatchCode: "HASH" });

    const updated = await updateDuprMatch(cfg, "0123456789", payload, impl);
    expect(updated.matchCode).toBe("0123456789");

    await deleteDuprMatch(cfg, "0123456789", "thirdshot-m1-1", impl);

    expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
      "POST /api/auth/v1.0/token",
      "POST /api/match/v1.0/create",
      "POST /api/match/v1.0/update",
      "DELETE /api/match/v1.0/delete",
    ]);
    expect(calls[1].headers.authorization).toBe("Bearer partner-token");
    expect(JSON.parse(calls[1].body as string)).toEqual(payload);
    // DUPR's update endpoint identifies the match by the numeric matchCode in matchId.
    expect(JSON.parse(calls[2].body as string)).toMatchObject({ ...payload, matchId: 123456789 });
    expect(JSON.parse(calls[3].body as string)).toEqual({ matchCode: "0123456789", identifier: "thirdshot-m1-1" });
  });

  it("registers the webhook and subscribes or unsubscribes players", async () => {
    const { impl, calls } = fakeFetch((call) => {
      if (call.url.endsWith("/auth/v1.0/token")) return { body: { status: "SUCCESS", result: { token: "partner-token" } } };
      return { body: { status: "SUCCESS", result: {} } };
    });
    const cfg = config();
    await registerDuprWebhook(cfg, "https://thirdshot.test/api/dupr/webhook", impl);
    await subscribeDuprRatings(cfg, ["AAA111", "AAA111"], impl);
    await unsubscribeDuprRatings(cfg, ["AAA111"], impl);

    const webhookCall = calls.find((c) => c.url.endsWith("/v1.0/webhook"));
    expect(webhookCall?.method).toBe("POST");
    expect(JSON.parse(webhookCall?.body as string)).toEqual({ webhookUrl: "https://thirdshot.test/api/dupr/webhook", topics: ["RATING"] });

    const subscribeCall = calls.find((c) => c.url.endsWith("/subscribe/webhook-event") && c.method === "POST");
    expect(JSON.parse(subscribeCall?.body as string)).toEqual({ duprIds: ["AAA111"], topic: "RATING" });

    const unsubscribeCall = calls.find((c) => c.url.endsWith("/subscribe/webhook-event") && c.method === "DELETE");
    expect(JSON.parse(unsubscribeCall?.body as string)).toEqual({ duprIds: ["AAA111"], topic: "RATING" });
  });

  it("validates a player token with the public user API", async () => {
    const { impl, calls } = fakeFetch((call) => {
      if (call.url.endsWith("/public/user/info")) return { body: { status: "SUCCESS", results: [{ duprId: "ABC123", fullName: "Alex Player" }], errors: [] } };
      if (call.url.endsWith("/subscription/active")) return { body: { subscriptions: [{ status: "active", displayName: "DUPR", entitlements: { tournaments: ["BASIC_L1"], merchandise: [] } }] } };
      if (call.url.endsWith("/auth/v2.0/refresh")) return { body: { status: "SUCCESS", result: { accessToken: "new-access", refreshToken: "new-refresh" } } };
      throw new Error(`Unexpected call ${call.url}`);
    });
    const cfg = config();
    expect(await getDuprBasicInfo(cfg, "user-token", impl)).toEqual({ duprId: "ABC123", fullName: "Alex Player" });
    expect(calls[0].headers.authorization).toBe("Bearer user-token");
    expect(await getDuprEntitlements(cfg, "user-token", impl)).toEqual({ tournaments: ["BASIC_L1"], merchandise: [] });
    expect(await refreshDuprUserToken(cfg, "old-refresh", impl)).toEqual({ accessToken: "new-access", refreshToken: "new-refresh" });
    const refreshCall = calls.find((c) => c.url.endsWith("/auth/v2.0/refresh"));
    expect(refreshCall?.headers["x-refresh-token"]).toBe("old-refresh");
  });

  it("turns a DUPR failure envelope into an error with its request id", async () => {
    const { impl } = fakeFetch(() => ({
      status: 400,
      headers: { "x-request-id": "req-123" },
      body: { status: "FAILURE", message: "Validation failed: matchDate" },
    }));
    await expect(getDuprBasicInfo(config(), "user-token", impl)).rejects.toMatchObject({
      message: "Validation failed: matchDate",
      status: 400,
      requestId: "req-123",
    });
    try {
      await getDuprBasicInfo(config(), "user-token", impl);
    } catch (error) {
      expect(duprErrorMessage(error)).toBe("Validation failed: matchDate (DUPR request req-123)");
    }
  });

  it("retries a rate-limited request once", async () => {
    let calls = 0;
    const { impl } = fakeFetch(() => {
      calls += 1;
      if (calls === 1) return { status: 429, headers: { "retry-after": "1" }, body: { status: "FAILURE", message: "Rate limit exceeded" } };
      return { body: { status: "SUCCESS", results: [{ duprId: "ABC123" }], errors: [] } };
    });
    expect(await getDuprBasicInfo(config(), "user-token", impl)).toEqual({ duprId: "ABC123", fullName: null });
    expect(calls).toBe(2);
  });
});

describe("DUPR+ premium-only gate", () => {
  it("blocks a player who has not connected DUPR", () => {
    expect(duprPremiumBlockReason({ name: "Ana Silva", connected: false, premium: null })).toBe(
      "Ana Silva has not connected a DUPR account. This event is for DUPR+ members only.",
    );
  });

  it("blocks a player without PREMIUM_L1", () => {
    expect(duprPremiumBlockReason({ name: "Ana Silva", connected: true, premium: false })).toBe(
      "Ana Silva is not a DUPR+ member. This event is for DUPR+ members only.",
    );
  });

  it("blocks when eligibility could not be checked", () => {
    expect(duprPremiumBlockReason({ name: "Ana Silva", connected: true, premium: null })).toBe(
      "DUPR+ eligibility for Ana Silva could not be checked. Try again in a moment.",
    );
  });

  it("allows a DUPR+ member", () => {
    expect(duprPremiumBlockReason({ name: "Ana Silva", connected: true, premium: true })).toBeNull();
  });

  it("takes PREMIUM_L1 from the tournaments resource only", () => {
    expect(hasPremiumEntitlement({ tournaments: ["BASIC_L1"], merchandise: ["PREMIUM_L1"] })).toBe(false);
    expect(hasPremiumEntitlement({ tournaments: ["BASIC_L1", "PREMIUM_L1"], merchandise: [] })).toBe(true);
  });
});

describe("BASIC_L1 entry gate for events that send results to DUPR", () => {
  it("blocks a player who has not connected DUPR", () => {
    expect(duprBasicBlockReason({ name: "Ana Silva", connected: false, basic: null })).toBe(
      "Ana Silva has not connected a DUPR account. Results for this event are sent to DUPR.",
    );
  });

  it("blocks a player without BASIC_L1", () => {
    expect(duprBasicBlockReason({ name: "Ana Silva", connected: true, basic: false })).toBe(
      "Ana Silva is not eligible for rated DUPR play (BASIC_L1 is missing).",
    );
  });

  it("blocks when eligibility could not be checked", () => {
    expect(duprBasicBlockReason({ name: "Ana Silva", connected: true, basic: null })).toBe(
      "DUPR eligibility for Ana Silva could not be checked. Try again in a moment.",
    );
  });

  it("allows a player with BASIC_L1", () => {
    expect(duprBasicBlockReason({ name: "Ana Silva", connected: true, basic: true })).toBeNull();
  });

  it("takes BASIC_L1 from the tournaments resource only", () => {
    expect(hasBasicEntitlement({ tournaments: [], merchandise: ["BASIC_L1"] })).toBe(false);
    expect(hasBasicEntitlement({ tournaments: ["BASIC_L1"], merchandise: [] })).toBe(true);
  });
});
