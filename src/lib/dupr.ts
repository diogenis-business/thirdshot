/**
 * DUPR partner helpers: configuration, SSO URL, token encryption, the HTTP client,
 * match payload rules and webhook parsing. No database access lives here.
 *
 * UAT base URLs: partner API https://uat.mydupr.com/api, user API https://api.uat.dupr.gg, SSO https://uat.dupr.gg
 * Production:    partner API https://prod.mydupr.com/api, user API https://api.dupr.gg, SSO https://dashboard.dupr.com
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export type DuprEnv = "uat" | "prod";

export type DuprConfig = {
  env: DuprEnv;
  clientKey: string;
  clientSecret: string;
  partnerBase: string;
  publicBase: string;
  ssoBase: string;
  webhookUrl: string;
  accessTokenDays: number;
  refreshTokenDays: number;
};

const UAT = {
  partnerBase: "https://uat.mydupr.com/api",
  publicBase: "https://api.uat.dupr.gg",
  ssoBase: "https://uat.dupr.gg",
  accessTokenDays: 7,
  refreshTokenDays: 30,
} as const;

const PROD = {
  partnerBase: "https://prod.mydupr.com/api",
  publicBase: "https://api.dupr.gg",
  ssoBase: "https://dashboard.dupr.com",
  accessTokenDays: 30,
  refreshTokenDays: 90,
} as const;

/**
 * DUPR is on only when DUPR_ENABLED=true and the client key and secret are set.
 * The demo site (DEMO_DATA=true) never calls DUPR.
 */
export function duprConfig(): DuprConfig | null {
  if (process.env.DUPR_ENABLED !== "true") return null;
  if (process.env.DEMO_DATA === "true") return null;
  const clientKey = process.env.DUPR_CLIENT_KEY?.trim() || "";
  const clientSecret = process.env.DUPR_CLIENT_SECRET?.trim() || "";
  if (!clientKey || !clientSecret) return null;
  const env: DuprEnv = process.env.DUPR_ENV === "prod" ? "prod" : "uat";
  const base = env === "prod" ? PROD : UAT;
  const appUrl = process.env.APP_URL?.trim().replace(/\/+$/, "") || "";
  const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim().replace(/\/+$/, "") || process.env.VERCEL_URL?.trim().replace(/\/+$/, "") || "";
  const webhookUrl =
    process.env.DUPR_WEBHOOK_URL?.trim() ||
    (appUrl ? `${appUrl}/api/dupr/webhook` : vercelUrl ? `https://${vercelUrl}/api/dupr/webhook` : "");
  return { env, clientKey, clientSecret, ...base, webhookUrl };
}

export function duprEnabled(): boolean {
  return duprConfig() !== null;
}

export type RatingSourceMode = "dupr" | "demo" | "off";

/** Which rating source the rating checks and hints describe: official DUPR, demo club ratings, or DUPR off. */
export function ratingSourceMode(): RatingSourceMode {
  if (duprEnabled()) return "dupr";
  return process.env.DEMO_DATA === "true" ? "demo" : "off";
}

/** The DUPR sign-in page for the iframe. The client key is Base64 encoded; the secret is never part of this URL. */
export function duprSsoUrl(cfg: Pick<DuprConfig, "ssoBase" | "clientKey">): string {
  return `${cfg.ssoBase}/login-external-app/${Buffer.from(cfg.clientKey, "utf8").toString("base64")}`;
}

/** Values that are safe to send to the browser (no client secret). */
export function duprClientSetup(): { ssoUrl: string; allowedOrigins: string[] } | null {
  const cfg = duprConfig();
  if (!cfg) return null;
  const origins = new Set<string>();
  for (const value of [cfg.ssoBase, cfg.partnerBase, cfg.publicBase]) {
    try {
      origins.add(new URL(value).origin);
    } catch {
      // Ignore an unreadable base URL.
    }
  }
  return { ssoUrl: duprSsoUrl(cfg), allowedOrigins: [...origins] };
}

/* --------------------------------- Token encryption --------------------------------- */

export const DUPR_TOKEN_PREFIX = "v1";

/**
 * 32-byte key for AES-256-GCM. Uses DUPR_TOKEN_KEY when set (64 hex characters, Base64 of 32 bytes,
 * or any text hashed with SHA-256). Without it, a key is derived from the client secret.
 * Changing the key makes saved user tokens unreadable; players then connect again.
 */
export function duprTokenKey(clientSecret: string, keyMaterial: string | undefined = process.env.DUPR_TOKEN_KEY): Buffer {
  const raw = keyMaterial?.trim();
  if (raw) {
    if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, "hex");
    const base64 = Buffer.from(raw, "base64");
    if (base64.length === 32) return base64;
    return createHash("sha256").update(raw).digest();
  }
  return createHash("sha256").update(`thirdshot-dupr-token:${clientSecret}`).digest();
}

export function encryptDuprToken(plain: string, clientSecret: string, keyMaterial?: string): string {
  const key = duprTokenKey(clientSecret, keyMaterial);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${DUPR_TOKEN_PREFIX}.${iv.toString("base64")}.${tag.toString("base64")}.${ciphertext.toString("base64")}`;
}

export function decryptDuprToken(encoded: string, clientSecret: string, keyMaterial?: string): string {
  const parts = encoded.split(".");
  if (parts.length !== 4 || parts[0] !== DUPR_TOKEN_PREFIX) throw new Error("Saved DUPR token has an unknown format.");
  const key = duprTokenKey(clientSecret, keyMaterial);
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(parts[1], "base64"));
  decipher.setAuthTag(Buffer.from(parts[2], "base64"));
  return Buffer.concat([decipher.update(Buffer.from(parts[3], "base64")), decipher.final()]).toString("utf8");
}

/* --------------------------------- HTTP client --------------------------------- */

export type DuprFetch = typeof fetch;

export class DuprApiError extends Error {
  status: number;
  requestId: string | null;
  constructor(message: string, opts: { status?: number; requestId?: string | null } = {}) {
    super(message);
    this.name = "DuprApiError";
    this.status = opts.status ?? 0;
    this.requestId = opts.requestId ?? null;
  }
}

/** Plain message for a person, with the DUPR request ID when there is one. */
export function duprErrorMessage(error: unknown): string {
  if (error instanceof DuprApiError) {
    return error.requestId ? `${error.message} (DUPR request ${error.requestId})` : error.message;
  }
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") return "DUPR did not answer in time. Try again.";
    if (/fetch failed/i.test(error.message)) return "Could not reach DUPR. Try again.";
    if (error.message) return error.message;
  }
  return "Something went wrong with DUPR.";
}

type Envelope = { status?: unknown; message?: unknown; result?: unknown };

async function duprRequest<T = Envelope>(
  fetchImpl: DuprFetch,
  method: string,
  url: string,
  opts: { headers?: Record<string, string>; body?: string; retries?: number } = {},
): Promise<T> {
  const retries = opts.retries ?? 1;
  for (let attempt = 0; ; attempt++) {
    const headers: Record<string, string> = { Accept: "application/json", ...(opts.headers || {}) };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetchImpl(url, {
      method,
      headers,
      body: opts.body,
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    const requestId = response.headers.get("x-request-id");
    const text = await response.text();
    let json: unknown = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    if (response.status === 429 && attempt < retries) {
      const retryAfter = Number(response.headers.get("retry-after") || "1");
      const waitMs = Math.min(Math.max(Number.isFinite(retryAfter) ? retryAfter : 1, 1), 2) * 250 * (attempt + 1);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      continue;
    }
    const envelope = (json && typeof json === "object" ? json : null) as Envelope | null;
    const failureStatus =
      !!envelope && typeof envelope.status === "string" && !["SUCCESS", "PARTIAL", "REDIRECT"].includes(envelope.status);
    if (!response.ok || failureStatus) {
      const message =
        envelope && typeof envelope.message === "string" && envelope.message.trim()
          ? envelope.message.trim()
          : `DUPR request failed with status ${response.status}.`;
      throw new DuprApiError(message, { status: response.status, requestId });
    }
    return json as T;
  }
}

const partnerTokens = new Map<string, { token: string; expiresAt: number }>();

/** Clear the cached partner token. Used by tests and on a 401. */
export function clearDuprTokenCache() {
  partnerTokens.clear();
}

/** Partner access token (valid for 1 hour; cached until 60 seconds before it expires). */
export async function getDuprPartnerToken(cfg: DuprConfig, fetchImpl: DuprFetch = fetch): Promise<string> {
  const cacheKey = `${cfg.env}:${cfg.clientKey}`;
  const cached = partnerTokens.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  const credentials = Buffer.from(`${cfg.clientKey}:${cfg.clientSecret}`, "utf8").toString("base64");
  const json = await duprRequest<{ result?: { token?: string; expiry?: string } }>(
    fetchImpl,
    "POST",
    `${cfg.partnerBase}/auth/v1.0/token`,
    { headers: { "x-authorization": credentials } },
  );
  const token = json?.result?.token;
  if (typeof token !== "string" || !token) throw new DuprApiError("DUPR did not return an access token.");
  const expiry = typeof json.result?.expiry === "string" ? Date.parse(json.result.expiry) : NaN;
  partnerTokens.set(cacheKey, {
    token,
    expiresAt: Number.isFinite(expiry) ? expiry : Date.now() + 55 * 60 * 1000,
  });
  return token;
}

async function duprPartnerRequest<T = Envelope>(
  cfg: DuprConfig,
  fetchImpl: DuprFetch,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const call = async () => {
    const token = await getDuprPartnerToken(cfg, fetchImpl);
    return duprRequest<T>(fetchImpl, method, `${cfg.partnerBase}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  };
  try {
    return await call();
  } catch (error) {
    if (error instanceof DuprApiError && error.status === 401) {
      partnerTokens.delete(`${cfg.env}:${cfg.clientKey}`);
      return call();
    }
    throw error;
  }
}

/* --------------------------------- Partner API calls --------------------------------- */

export async function registerDuprWebhook(cfg: DuprConfig, webhookUrl: string, fetchImpl: DuprFetch = fetch): Promise<void> {
  await duprPartnerRequest(cfg, fetchImpl, "POST", "/v1.0/webhook", { webhookUrl, topics: ["RATING"] });
}

export async function subscribeDuprRatings(cfg: DuprConfig, duprIds: string[], fetchImpl: DuprFetch = fetch): Promise<void> {
  const ids = [...new Set(duprIds.filter(Boolean))];
  if (ids.length === 0) return;
  await duprPartnerRequest(cfg, fetchImpl, "POST", "/user/v1.0/subscribe/webhook-event", { duprIds: ids, topic: "RATING" });
}

export async function unsubscribeDuprRatings(cfg: DuprConfig, duprIds: string[], fetchImpl: DuprFetch = fetch): Promise<void> {
  const ids = [...new Set(duprIds.filter(Boolean))];
  if (ids.length === 0) return;
  await duprPartnerRequest(cfg, fetchImpl, "DELETE", "/user/v1.0/subscribe/webhook-event", { duprIds: ids, topic: "RATING" });
}

export type DuprRatings = {
  doubles: number | null;
  singles: number | null;
  doublesReliability: number | null;
  singlesReliability: number | null;
};

function numberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/** Reads ratings from either the user info response (ratings.doubles) or a webhook (rating.doubles as text). */
export function parseDuprRatings(raw: unknown): DuprRatings {
  const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    doubles: numberOrNull(source.doubles),
    singles: numberOrNull(source.singles),
    doublesReliability: numberOrNull(source.doublesReliability ?? source.doublesReliabilityScore),
    singlesReliability: numberOrNull(source.singlesReliability ?? source.singlesReliabilityScore),
  };
}

/** Player details from the partner API (ratings, reliability, full name). Allowed after the player completes SSO. */
export async function getDuprUserInfo(
  cfg: DuprConfig,
  duprId: string,
  fetchImpl: DuprFetch = fetch,
): Promise<{ duprId: string; fullName: string | null; ratings: DuprRatings }> {
  const json = await duprPartnerRequest<{ result?: { id?: string; fullName?: string; ratings?: unknown } }>(
    cfg,
    fetchImpl,
    "GET",
    `/user/v1.0/${encodeURIComponent(duprId)}`,
  );
  const result = json?.result;
  if (!result) throw new DuprApiError("DUPR did not return player details.");
  return {
    duprId: String(result.id ?? duprId),
    fullName: typeof result.fullName === "string" ? result.fullName : null,
    ratings: parseDuprRatings(result.ratings),
  };
}

export type DuprMatchCreation = { identifier: string; matchCode: string; hashedMatchCode: string | null };

function readCreation(json: unknown): DuprMatchCreation {
  const result = (json as { result?: { identifier?: unknown; matchCode?: unknown; hashedMatchCode?: unknown } } | null)?.result;
  const matchCode = typeof result?.matchCode === "string" || typeof result?.matchCode === "number" ? String(result.matchCode) : "";
  if (!result || !matchCode) throw new DuprApiError("DUPR did not return a match code. Try sending the match again.");
  return {
    identifier: typeof result.identifier === "string" ? result.identifier : "",
    matchCode,
    hashedMatchCode: typeof result.hashedMatchCode === "string" ? result.hashedMatchCode : null,
  };
}

export async function createDuprMatch(cfg: DuprConfig, payload: DuprMatchPayload, fetchImpl: DuprFetch = fetch): Promise<DuprMatchCreation> {
  const json = await duprPartnerRequest(cfg, fetchImpl, "POST", "/match/v1.0/create", payload);
  const creation = readCreation(json);
  if (!creation.identifier) creation.identifier = payload.identifier;
  return creation;
}

/**
 * Update a match that was already sent. DUPR identifies the match by the numeric matchCode
 * from the create response: the request field is `matchId` and takes that number.
 */
export async function updateDuprMatch(
  cfg: DuprConfig,
  matchCode: string,
  payload: DuprMatchPayload,
  fetchImpl: DuprFetch = fetch,
): Promise<{ matchCode: string; hashedMatchCode: string | null }> {
  const numericCode = Number(matchCode);
  if (!Number.isFinite(numericCode) || numericCode <= 0) {
    throw new DuprApiError("The saved DUPR match code is not valid. Remove the match and send it again.");
  }
  const json = await duprPartnerRequest<{ result?: { matchCode?: unknown; hashedMatchCode?: unknown } }>(
    cfg,
    fetchImpl,
    "POST",
    "/match/v1.0/update",
    { ...payload, matchId: numericCode },
  );
  const result = json?.result;
  return {
    matchCode: result && (typeof result.matchCode === "string" || typeof result.matchCode === "number") ? String(result.matchCode) : matchCode,
    hashedMatchCode: typeof result?.hashedMatchCode === "string" ? result.hashedMatchCode : null,
  };
}

/** Delete a match at DUPR. Both the match code and the original identifier are required. */
export async function deleteDuprMatch(
  cfg: DuprConfig,
  matchCode: string,
  identifier: string,
  fetchImpl: DuprFetch = fetch,
): Promise<void> {
  await duprPartnerRequest(cfg, fetchImpl, "DELETE", "/match/v1.0/delete", { matchCode, identifier });
}

/* --------------------------------- User API calls (SSO tokens) --------------------------------- */

export async function getDuprBasicInfo(
  cfg: DuprConfig,
  userToken: string,
  fetchImpl: DuprFetch = fetch,
): Promise<{ duprId: string; fullName: string | null }> {
  const json = await duprRequest<{ status?: string; message?: string; results?: Array<{ duprId?: unknown; fullName?: unknown }> }>(
    fetchImpl,
    "GET",
    `${cfg.publicBase}/public/user/info`,
    { headers: { Authorization: `Bearer ${userToken}` } },
  );
  const info = Array.isArray(json?.results) ? json.results[0] : undefined;
  if (!info || typeof info.duprId !== "string" || !info.duprId.trim()) {
    throw new DuprApiError("DUPR did not return a DUPR ID for this account. Allow ThirdShot to see your DUPR ID, then try again.");
  }
  return { duprId: info.duprId.trim(), fullName: typeof info.fullName === "string" ? info.fullName : null };
}

export type DuprEntitlements = { tournaments: string[]; merchandise: string[] };

/** Union of the entitlements in every active subscription. Unknown resource keys are ignored. */
export function parseDuprEntitlements(raw: unknown): DuprEntitlements {
  const tournaments = new Set<string>();
  const merchandise = new Set<string>();
  const source = (raw && typeof raw === "object" ? raw : {}) as { subscriptions?: unknown };
  const subscriptions = Array.isArray(source.subscriptions) ? source.subscriptions : [];
  for (const subscription of subscriptions) {
    const entitlements = (subscription as { entitlements?: unknown } | null)?.entitlements;
    if (!entitlements || typeof entitlements !== "object") continue;
    for (const [resource, values] of Object.entries(entitlements as Record<string, unknown>)) {
      const target = resource === "tournaments" ? tournaments : resource === "merchandise" ? merchandise : null;
      if (!target || !Array.isArray(values)) continue;
      for (const value of values) if (typeof value === "string") target.add(value);
    }
  }
  return { tournaments: [...tournaments], merchandise: [...merchandise] };
}

export function hasBasicEntitlement(entitlements: DuprEntitlements | null | undefined): boolean {
  return !!entitlements?.tournaments?.includes("BASIC_L1");
}

export function hasPremiumEntitlement(entitlements: DuprEntitlements | null | undefined): boolean {
  return !!entitlements?.tournaments?.includes("PREMIUM_L1");
}

/** Why a player cannot enter a DUPR+ (premium-only) event, or null when they can. */
export function duprPremiumBlockReason(player: { name: string; connected: boolean; premium: boolean | null }): string | null {
  if (!player.connected) return `${player.name} has not connected a DUPR account. This event is for DUPR+ members only.`;
  if (player.premium == null) return `DUPR+ eligibility for ${player.name} could not be checked. Try again in a moment.`;
  if (!player.premium) return `${player.name} is not a DUPR+ member. This event is for DUPR+ members only.`;
  return null;
}

/** Why a player cannot enter an event that sends results to DUPR, or null when they can. */
export function duprBasicBlockReason(player: { name: string; connected: boolean; basic: boolean | null }): string | null {
  if (!player.connected) return `${player.name} has not connected a DUPR account. Results for this event are sent to DUPR.`;
  if (player.basic == null) return `DUPR eligibility for ${player.name} could not be checked. Try again in a moment.`;
  if (!player.basic) return `${player.name} is not eligible for rated DUPR play (BASIC_L1 is missing).`;
  return null;
}

export function readStoredEntitlements(json: string | null | undefined): DuprEntitlements | null {
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as { tournaments?: unknown; merchandise?: unknown };
    if (!parsed || !Array.isArray(parsed.tournaments) || !Array.isArray(parsed.merchandise)) return null;
    return {
      tournaments: parsed.tournaments.filter((value): value is string => typeof value === "string"),
      merchandise: parsed.merchandise.filter((value): value is string => typeof value === "string"),
    };
  } catch {
    return null;
  }
}

export async function getDuprEntitlements(cfg: DuprConfig, userToken: string, fetchImpl: DuprFetch = fetch): Promise<DuprEntitlements> {
  const json = await duprRequest(fetchImpl, "POST", `${cfg.publicBase}/subscription/active`, {
    headers: { Authorization: `Bearer ${userToken}` },
    body: "{}",
  });
  return parseDuprEntitlements(json);
}

/** Refresh the player's read-only access token. DUPR rotates the refresh token on each use. */
export async function refreshDuprUserToken(
  cfg: DuprConfig,
  refreshToken: string,
  fetchImpl: DuprFetch = fetch,
): Promise<{ accessToken: string; refreshToken: string }> {
  const json = await duprRequest<{ result?: { accessToken?: unknown; refreshToken?: unknown } }>(
    fetchImpl,
    "GET",
    `${cfg.publicBase}/auth/v2.0/refresh`,
    { headers: { "x-refresh-token": refreshToken } },
  );
  const accessToken = json?.result?.accessToken;
  if (typeof accessToken !== "string" || !accessToken) {
    throw new DuprApiError("Your DUPR session has ended. Connect your DUPR account again.");
  }
  return {
    accessToken,
    refreshToken: typeof json.result?.refreshToken === "string" && json.result.refreshToken ? json.result.refreshToken : refreshToken,
  };
}

/* --------------------------------- Webhook parsing --------------------------------- */

export type DuprRatingEvent = {
  kind: "RATING" | "RATING_SEED";
  duprId: string;
  name: string | null;
  ratings: DuprRatings;
  timestamp: Date | null;
  matchId: number | null;
};

/** Reads a RATING or RATING_SEED webhook body. Returns null for any other body (including the registration handshake). */
export function parseDuprRatingWebhook(body: unknown): DuprRatingEvent | null {
  if (!body || typeof body !== "object") return null;
  const envelope = body as { event?: unknown; message?: unknown };
  if (envelope.event !== "RATING" && envelope.event !== "RATING_SEED") return null;
  const message = envelope.message;
  if (!message || typeof message !== "object") return null;
  const payload = message as { duprId?: unknown; name?: unknown; timestamp?: unknown; rating?: unknown };
  const duprId = typeof payload.duprId === "string" ? payload.duprId.trim() : "";
  if (!duprId) return null;
  const timestamp = typeof payload.timestamp === "number" && Number.isFinite(payload.timestamp) ? new Date(payload.timestamp) : null;
  const rating = (payload.rating && typeof payload.rating === "object" ? payload.rating : {}) as { matchId?: unknown };
  return {
    kind: envelope.event,
    duprId,
    name: typeof payload.name === "string" ? payload.name : null,
    ratings: parseDuprRatings(payload.rating),
    timestamp,
    matchId: typeof rating.matchId === "number" ? rating.matchId : null,
  };
}

/* --------------------------------- Match rules and payload --------------------------------- */

export const DUPR_MAX_GAMES = 5;
export const DUPR_MATCH_TYPES = ["SIDEOUT", "RALLY"] as const;
export type DuprMatchType = (typeof DUPR_MATCH_TYPES)[number];

export function normalizeDuprMatchType(value: string | null | undefined): DuprMatchType {
  return value === "RALLY" ? "RALLY" : "SIDEOUT";
}

/** Match date in the format DUPR requires: YYYY-MM-DD. Uses the UTC date of the completion time. */
export function duprMatchDate(completedAt: Date): string {
  return completedAt.toISOString().slice(0, 10);
}

/**
 * Unique identifier for a new DUPR match. A new send always uses a higher version, so an
 * identifier is never reused, even after a delete or a failed attempt.
 */
export function duprIdentifier(matchId: string, version: number): string {
  return `thirdshot-${matchId}-${version}`;
}

export type DuprMatchPlayer = {
  userId: string;
  name: string;
  role: string;
  duprId: string | null;
  connected: boolean;
  /** true = BASIC_L1 present, false = missing, null = not checked (or checked more than 24 hours ago). */
  basicEligible: boolean | null;
};

export type DuprTeamCheck = { members: DuprMatchPlayer[] } | null;
export type DuprCheckedPlayer = DuprMatchPlayer & { duprId: string };

export type DuprMatchCheckInput = {
  status: string;
  hasTieGames: boolean;
  completedAt: Date | null;
  event: { kind: "TOURNAMENT" | "LEAGUE"; duprSubmit: boolean } | null;
  teamA: DuprTeamCheck;
  teamB: DuprTeamCheck;
  games: Array<{ gameNumber: number; teamAScore: number; teamBScore: number }>;
};

export type DuprMatchCheck =
  | { ok: true; format: "SINGLES" | "DOUBLES"; teamA: DuprCheckedPlayer[]; teamB: DuprCheckedPlayer[] }
  | { ok: false; reason: string };

/** Checks every DUPR rule we can check before a match is sent. Returns the first reason it cannot go. */
export function checkDuprMatch(input: DuprMatchCheckInput): DuprMatchCheck {
  if (!input.event) return { ok: false, reason: "This match is not part of a tournament or a league." };
  if (!input.event.duprSubmit) return { ok: false, reason: "Results are not sent to DUPR for this event." };
  if (input.status !== "COMPLETED") return { ok: false, reason: "This match is not complete yet." };
  if (input.hasTieGames) return { ok: false, reason: "Team tie matches are not sent to DUPR." };
  if (!input.completedAt) return { ok: false, reason: "This match has no completion date." };

  const roster = (team: DuprTeamCheck) => (team?.members || []).filter((member) => member.role !== "SUB");
  const teamA = roster(input.teamA);
  const teamB = roster(input.teamB);
  if (teamA.length === 0 || teamB.length === 0) return { ok: false, reason: "Both teams need players before this match can go to DUPR." };
  if (teamA.length > 2 || teamB.length > 2 || teamA.length !== teamB.length) {
    return { ok: false, reason: "DUPR takes singles (1 player a side) and doubles (2 players a side) only." };
  }
  const format = teamA.length === 1 ? "SINGLES" : "DOUBLES";

  const players = [...teamA, ...teamB];
  for (const player of players) {
    const name = player.name || "A player";
    if (!player.connected || !player.duprId) return { ok: false, reason: `${name} has not connected a DUPR account.` };
    if (player.basicEligible === false) return { ok: false, reason: `${name} is not eligible for rated DUPR play (BASIC_L1 is missing).` };
    if (player.basicEligible === null) return { ok: false, reason: `DUPR eligibility for ${name} has not been checked. Try again in a moment.` };
  }
  const duprIds = players.map((player) => player.duprId as string);
  if (new Set(duprIds).size !== duprIds.length) return { ok: false, reason: "A player appears more than once in this match." };

  const games = input.games
    .filter((game) => Number.isInteger(game.gameNumber) && game.gameNumber >= 1)
    .sort((a, b) => a.gameNumber - b.gameNumber);
  if (games.length === 0) return { ok: false, reason: "This match has no game scores." };
  if (games.length > DUPR_MAX_GAMES) return { ok: false, reason: `DUPR accepts up to ${DUPR_MAX_GAMES} games in one match.` };
  for (let index = 0; index < games.length; index++) {
    const game = games[index];
    if (game.gameNumber !== index + 1) return { ok: false, reason: "Game numbers must start at 1 and have no gaps." };
    if (!Number.isInteger(game.teamAScore) || !Number.isInteger(game.teamBScore) || game.teamAScore < 0 || game.teamBScore < 0) {
      return { ok: false, reason: "Every game needs whole-number scores." };
    }
    if (game.teamAScore === game.teamBScore) return { ok: false, reason: "Every game needs a winner. Tied games cannot go to DUPR." };
  }
  if (input.completedAt.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
    return { ok: false, reason: "The match date is in the future." };
  }

  return {
    ok: true,
    format,
    teamA: teamA.map((player) => ({ ...player, duprId: player.duprId as string })),
    teamB: teamB.map((player) => ({ ...player, duprId: player.duprId as string })),
  };
}

export type DuprPayloadInput = {
  identifier: string;
  eventName: string;
  eventKind: "TOURNAMENT" | "LEAGUE";
  bracket?: string | null;
  location?: string | null;
  matchDate: string;
  format: "SINGLES" | "DOUBLES";
  matchType: DuprMatchType;
  teamA: { player1: string; player2: string | null };
  teamB: { player1: string; player2: string | null };
  games: Array<{ teamAScore: number; teamBScore: number }>;
};

export type DuprMatchPayload = {
  identifier: string;
  matchDate: string;
  format: "SINGLES" | "DOUBLES";
  event: string;
  matchType: DuprMatchType;
  matchSource: "PARTNER";
  matchPlayType: "TOURNAMENT" | "LEAGUE";
  teamA: Record<string, string | number>;
  teamB: Record<string, string | number>;
  bracket?: string;
  location?: string;
};

/** Builds the create-match body for DUPR. Only played games are included, in order. */
export function buildDuprMatchPayload(input: DuprPayloadInput): DuprMatchPayload {
  const team = (players: { player1: string; player2: string | null }, scores: number[]) => {
    const result: Record<string, string | number> = { player1: players.player1 };
    if (input.format === "DOUBLES" && players.player2) result.player2 = players.player2;
    scores.forEach((score, index) => {
      result[`game${index + 1}`] = score;
    });
    return result;
  };
  const payload: DuprMatchPayload = {
    identifier: input.identifier,
    matchDate: input.matchDate,
    format: input.format,
    event: input.eventName,
    matchType: input.matchType,
    matchSource: "PARTNER",
    matchPlayType: input.eventKind,
    teamA: team(input.teamA, input.games.map((game) => game.teamAScore)),
    teamB: team(input.teamB, input.games.map((game) => game.teamBScore)),
  };
  const bracket = input.bracket?.trim();
  if (bracket) payload.bracket = bracket;
  const location = input.location?.trim();
  if (location) payload.location = location;
  return payload;
}
