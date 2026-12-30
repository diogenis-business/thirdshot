/**
 * Database-side DUPR logic: account connections, rating webhook handling, webhook registration,
 * and sending, updating and removing match results. Every function throws only on programmer or
 * setup errors; match sends return a plain result so a DUPR failure never blocks local scoring.
 */
import type { DuprConnection, Prisma } from "@prisma/client";
import { prisma } from "./db";
import * as dupr from "./dupr";

const DAY_MS = 24 * 60 * 60 * 1000;
/** DUPR lets partners cache user entitlements for up to 24 hours. */
export const ENTITLEMENT_MAX_AGE_MS = DAY_MS;
export const DUPR_WEBHOOK_SETTING_KEY = "webhook";

function requireDuprConfig(): dupr.DuprConfig {
  const cfg = dupr.duprConfig();
  if (!cfg) throw new Error("DUPR is not turned on for this site.");
  return cfg;
}

/* --------------------------------- Player accounts --------------------------------- */

export type DuprConnectResult = { duprId: string; name: string | null };

export async function connectDuprAccount(
  userId: string,
  input: { userToken: string; refreshToken: string | null },
): Promise<DuprConnectResult> {
  const cfg = requireDuprConfig();
  const basic = await dupr.getDuprBasicInfo(cfg, input.userToken);

  const already = await prisma.duprConnection.findFirst({
    where: { duprId: basic.duprId, userId: { not: userId } },
    select: { id: true },
  });
  if (already) throw new Error("This DUPR account is already connected to another ThirdShot account. Disconnect it there first.");

  let entitlements: dupr.DuprEntitlements | null = null;
  try {
    entitlements = await dupr.getDuprEntitlements(cfg, input.userToken);
  } catch (error) {
    console.error("DUPR entitlements on connect", dupr.duprErrorMessage(error));
  }

  let info: Awaited<ReturnType<typeof dupr.getDuprUserInfo>> | null = null;
  try {
    info = await dupr.getDuprUserInfo(cfg, basic.duprId);
  } catch (error) {
    console.error("DUPR user info on connect", dupr.duprErrorMessage(error));
  }

  const now = Date.now();
  const data = {
    duprId: basic.duprId,
    duprName: basic.fullName ?? info?.fullName ?? null,
    accessTokenEnc: dupr.encryptDuprToken(input.userToken, cfg.clientSecret),
    refreshTokenEnc: input.refreshToken ? dupr.encryptDuprToken(input.refreshToken, cfg.clientSecret) : null,
    accessTokenExpiresAt: new Date(now + cfg.accessTokenDays * DAY_MS),
    refreshTokenExpiresAt: input.refreshToken ? new Date(now + cfg.refreshTokenDays * DAY_MS) : null,
    doublesRating: info?.ratings.doubles ?? null,
    singlesRating: info?.ratings.singles ?? null,
    doublesReliability: info?.ratings.doublesReliability ?? null,
    singlesReliability: info?.ratings.singlesReliability ?? null,
    entitlementsJson: entitlements ? JSON.stringify(entitlements) : null,
    entitlementsFetchedAt: entitlements ? new Date() : null,
    lastSyncedAt: info ? new Date() : null,
    webhookSubscribed: false,
  };

  await prisma.duprConnection.upsert({
    where: { userId },
    update: data,
    create: { userId, ...data },
  });

  // Subscribe the player to rating updates. DUPR sends a RATING_SEED event with the current rating.
  let subscribed = false;
  try {
    await dupr.subscribeDuprRatings(cfg, [basic.duprId]);
    subscribed = true;
  } catch (error) {
    console.error("DUPR rating subscribe on connect", dupr.duprErrorMessage(error));
  }
  if (subscribed) {
    await prisma.duprConnection.update({ where: { userId }, data: { webhookSubscribed: true } });
  }

  return { duprId: basic.duprId, name: data.duprName };
}

export async function disconnectDuprAccount(userId: string): Promise<void> {
  const conn = await prisma.duprConnection.findUnique({ where: { userId } });
  if (!conn) return;
  const cfg = dupr.duprConfig();
  if (cfg) {
    try {
      await dupr.unsubscribeDuprRatings(cfg, [conn.duprId]);
    } catch (error) {
      console.error("DUPR unsubscribe failed", dupr.duprErrorMessage(error));
    }
  }
  await prisma.duprConnection.deleteMany({ where: { userId } });
}

/** Access token for the player's read-only DUPR calls. Refreshes it (and saves the rotated pair) when it is near expiry. */
async function validAccessToken(cfg: dupr.DuprConfig, conn: DuprConnection): Promise<string> {
  if (conn.accessTokenExpiresAt.getTime() > Date.now() + 60_000) {
    try {
      return dupr.decryptDuprToken(conn.accessTokenEnc, cfg.clientSecret);
    } catch {
      throw new Error("Your saved DUPR sign-in cannot be read. Connect your DUPR account again.");
    }
  }
  if (!conn.refreshTokenEnc) throw new Error("Your DUPR session has ended. Connect your DUPR account again.");
  let refreshToken: string;
  try {
    refreshToken = dupr.decryptDuprToken(conn.refreshTokenEnc, cfg.clientSecret);
  } catch {
    throw new Error("Your saved DUPR sign-in cannot be read. Connect your DUPR account again.");
  }
  let refreshed: { accessToken: string; refreshToken: string };
  try {
    refreshed = await dupr.refreshDuprUserToken(cfg, refreshToken);
  } catch (error) {
    console.error("DUPR token refresh", dupr.duprErrorMessage(error));
    throw new Error("Your DUPR session has ended. Connect your DUPR account again.");
  }
  const now = Date.now();
  await prisma.duprConnection.update({
    where: { id: conn.id },
    data: {
      accessTokenEnc: dupr.encryptDuprToken(refreshed.accessToken, cfg.clientSecret),
      refreshTokenEnc: dupr.encryptDuprToken(refreshed.refreshToken, cfg.clientSecret),
      accessTokenExpiresAt: new Date(now + cfg.accessTokenDays * DAY_MS),
      refreshTokenExpiresAt: new Date(now + cfg.refreshTokenDays * DAY_MS),
    },
  });
  return refreshed.accessToken;
}

/** Player action: fetch the latest rating and entitlements, and ask DUPR for a fresh rating seed. */
export async function syncDuprAccount(userId: string): Promise<void> {
  const cfg = requireDuprConfig();
  const conn = await prisma.duprConnection.findUnique({ where: { userId } });
  if (!conn) throw new Error("Connect your DUPR account first.");
  let accessToken: string;
  let entitlements: dupr.DuprEntitlements;
  try {
    accessToken = await validAccessToken(cfg, conn);
    entitlements = await dupr.getDuprEntitlements(cfg, accessToken);
  } catch (error) {
    if (error instanceof dupr.DuprApiError && (error.status === 401 || error.status === 403)) {
      throw new Error("DUPR did not accept your saved sign-in. Connect your DUPR account again.");
    }
    throw error;
  }
  const info = await dupr.getDuprUserInfo(cfg, conn.duprId);
  await prisma.duprConnection.update({
    where: { id: conn.id },
    data: {
      duprName: info.fullName ?? conn.duprName,
      doublesRating: info.ratings.doubles,
      singlesRating: info.ratings.singles,
      doublesReliability: info.ratings.doublesReliability,
      singlesReliability: info.ratings.singlesReliability,
      entitlementsJson: JSON.stringify(entitlements),
      entitlementsFetchedAt: new Date(),
      lastSyncedAt: new Date(),
    },
  });
  try {
    await dupr.subscribeDuprRatings(cfg, [conn.duprId]);
    await prisma.duprConnection.update({ where: { userId }, data: { webhookSubscribed: true } });
  } catch (error) {
    console.error("DUPR resubscribe failed", dupr.duprErrorMessage(error));
  }
}

/* --------------------------------- Rating webhook --------------------------------- */

/** Applies a RATING or RATING_SEED webhook body. Returns false when the body is not a rating event. */
export async function applyDuprRatingWebhook(body: unknown): Promise<boolean> {
  const event = dupr.parseDuprRatingWebhook(body);
  if (!event) return false;
  const conn = await prisma.duprConnection.findFirst({ where: { duprId: event.duprId }, select: { id: true } });
  if (!conn) return true;
  await prisma.duprConnection.update({
    where: { id: conn.id },
    data: {
      doublesRating: event.ratings.doubles,
      singlesRating: event.ratings.singles,
      doublesReliability: event.ratings.doublesReliability,
      singlesReliability: event.ratings.singlesReliability,
      ...(event.name ? { duprName: event.name } : {}),
      lastSyncedAt: new Date(),
      webhookSubscribed: true,
    },
  });
  return true;
}

/* --------------------------------- Partner setup --------------------------------- */

export type DuprWebhookSetting = { webhookUrl: string; registeredAt: string };

export async function getDuprWebhookSetting(): Promise<DuprWebhookSetting | null> {
  const row = await prisma.duprSetting.findUnique({ where: { key: DUPR_WEBHOOK_SETTING_KEY } });
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.value) as Partial<DuprWebhookSetting>;
    if (typeof parsed.webhookUrl === "string" && typeof parsed.registeredAt === "string") {
      return { webhookUrl: parsed.webhookUrl, registeredAt: parsed.registeredAt };
    }
  } catch {
    // Treat an unreadable setting as not registered.
  }
  return null;
}

/** Platform admin action: register this site's HTTPS webhook URL with DUPR for RATING events. */
export async function registerDuprWebhookNow(): Promise<string> {
  const cfg = requireDuprConfig();
  if (!cfg.webhookUrl) {
    throw new Error("Set APP_URL or DUPR_WEBHOOK_URL first, so DUPR knows where to send rating updates.");
  }
  if (!/^https:\/\//.test(cfg.webhookUrl)) throw new Error("The DUPR webhook URL must start with https://.");
  await dupr.registerDuprWebhook(cfg, cfg.webhookUrl);
  const value = JSON.stringify({ webhookUrl: cfg.webhookUrl, registeredAt: new Date().toISOString() });
  await prisma.duprSetting.upsert({
    where: { key: DUPR_WEBHOOK_SETTING_KEY },
    update: { value },
    create: { key: DUPR_WEBHOOK_SETTING_KEY, value },
  });
  return cfg.webhookUrl;
}

/** Subscribe every connected player to rating updates in chunks of 50. Each subscribe also sends a fresh rating seed. */
export async function subscribeAllConnectedPlayers(): Promise<{ subscribed: number; failed: number }> {
  const cfg = requireDuprConfig();
  const connections = await prisma.duprConnection.findMany({ select: { id: true, duprId: true }, orderBy: { connectedAt: "asc" } });
  let subscribed = 0;
  let failed = 0;
  for (let index = 0; index < connections.length; index += 50) {
    const chunk = connections.slice(index, index + 50);
    try {
      await dupr.subscribeDuprRatings(
        cfg,
        chunk.map((row) => row.duprId),
      );
      await prisma.duprConnection.updateMany({
        where: { id: { in: chunk.map((row) => row.id) } },
        data: { webhookSubscribed: true },
      });
      subscribed += chunk.length;
    } catch (error) {
      console.error("DUPR subscribe all failed", dupr.duprErrorMessage(error));
      failed += chunk.length;
    }
  }
  return { subscribed, failed };
}

/* --------------------------------- Match sending --------------------------------- */

const duprMatchInclude = {
  games: { orderBy: { gameNumber: "asc" } },
  tieGames: { select: { id: true }, take: 1 },
  division: { select: { name: true } },
  leagueDivision: { select: { name: true } },
  tournament: {
    select: {
      id: true,
      name: true,
      duprSubmit: true,
      duprMatchType: true,
      venueName: true,
      city: true,
      state: true,
      club: { select: { name: true } },
    },
  },
  league: {
    select: {
      id: true,
      name: true,
      duprSubmit: true,
      duprMatchType: true,
      venueName: true,
      city: true,
      state: true,
      club: { select: { name: true } },
    },
  },
  teamA: {
    include: {
      members: {
        include: {
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              duprConnection: { select: { duprId: true, entitlementsJson: true, entitlementsFetchedAt: true } },
            },
          },
        },
      },
    },
  },
  teamB: {
    include: {
      members: {
        include: {
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              duprConnection: { select: { duprId: true, entitlementsJson: true, entitlementsFetchedAt: true } },
            },
          },
        },
      },
    },
  },
  duprSubmission: true,
} satisfies Prisma.MatchInclude;

type DuprMatchRow = Prisma.MatchGetPayload<{ include: typeof duprMatchInclude }>;

type MemberWithDupr = {
  userId: string;
  role: string;
  user: {
    firstName: string;
    lastName: string;
    duprConnection: { duprId: string; entitlementsJson: string | null; entitlementsFetchedAt: Date | null } | null;
  };
};

type MatchEvent = {
  kind: "TOURNAMENT" | "LEAGUE";
  id: string;
  name: string;
  duprSubmit: boolean;
  duprMatchType: string;
  venueName: string | null;
  city: string;
  state: string;
  clubName: string;
};

function matchEvent(match: DuprMatchRow): MatchEvent | null {
  if (match.tournament) {
    return {
      kind: "TOURNAMENT",
      id: match.tournament.id,
      name: match.tournament.name,
      duprSubmit: match.tournament.duprSubmit,
      duprMatchType: match.tournament.duprMatchType,
      venueName: match.tournament.venueName,
      city: match.tournament.city,
      state: match.tournament.state,
      clubName: match.tournament.club.name,
    };
  }
  if (match.league) {
    return {
      kind: "LEAGUE",
      id: match.league.id,
      name: match.league.name,
      duprSubmit: match.league.duprSubmit,
      duprMatchType: match.league.duprMatchType,
      venueName: match.league.venueName,
      city: match.league.city,
      state: match.league.state,
      clubName: match.league.club.name,
    };
  }
  return null;
}

function isStale(fetchedAt: Date | null): boolean {
  return !fetchedAt || Date.now() - fetchedAt.getTime() > ENTITLEMENT_MAX_AGE_MS;
}

/** staleAsNull: true means a cached entitlement older than 24 hours counts as "not checked". */
function toPlayerState(member: MemberWithDupr, staleAsNull: boolean): dupr.DuprMatchPlayer {
  const conn = member.user.duprConnection;
  let basicEligible: boolean | null = null;
  if (conn) {
    const entitlements = dupr.readStoredEntitlements(conn.entitlementsJson);
    const stale = isStale(conn.entitlementsFetchedAt);
    basicEligible = entitlements && (!stale || !staleAsNull) ? dupr.hasBasicEntitlement(entitlements) : null;
  }
  return {
    userId: member.userId,
    name: `${member.user.firstName} ${member.user.lastName}`.trim(),
    role: member.role,
    duprId: conn?.duprId ?? null,
    connected: !!conn,
    basicEligible,
  };
}

function checkInput(match: DuprMatchRow, staleAsNull: boolean): dupr.DuprMatchCheckInput {
  const event = matchEvent(match);
  const members = (team: DuprMatchRow["teamA"]) => ((team?.members ?? []) as unknown as MemberWithDupr[]);
  return {
    status: match.status,
    hasTieGames: match.tieGames.length > 0,
    completedAt: match.completedAt,
    event: event ? { kind: event.kind, duprSubmit: event.duprSubmit } : null,
    teamA: match.teamA ? { members: members(match.teamA).map((member) => toPlayerState(member, staleAsNull)) } : null,
    teamB: match.teamB ? { members: members(match.teamB).map((member) => toPlayerState(member, staleAsNull)) } : null,
    games: match.games.map((game) => ({ gameNumber: game.gameNumber, teamAScore: game.teamAScore, teamBScore: game.teamBScore })),
  };
}

async function refreshEntitlementsForUser(userId: string): Promise<void> {
  const cfg = dupr.duprConfig();
  if (!cfg) return;
  const conn = await prisma.duprConnection.findUnique({ where: { userId } });
  if (!conn) return;
  try {
    const accessToken = await validAccessToken(cfg, conn);
    const entitlements = await dupr.getDuprEntitlements(cfg, accessToken);
    await prisma.duprConnection.update({
      where: { id: conn.id },
      data: { entitlementsJson: JSON.stringify(entitlements), entitlementsFetchedAt: new Date() },
    });
  } catch (error) {
    console.error("DUPR entitlement refresh failed for", userId, dupr.duprErrorMessage(error));
  }
}

export type DuprPremiumGate = { ok: true } | { ok: false; message: string };

type DuprEntitlementKind = "basic" | "premium";

/**
 * Check that every player holds an entitlement before they enter an event.
 * "premium": players need PREMIUM_L1 (DUPR+ members only events).
 * "basic": players need BASIC_L1 (events that send results to DUPR); passes when DUPR is off.
 * The saved entitlements are refreshed from DUPR first when they are older than 24 hours.
 */
async function checkDuprEntitlementPlayers(
  players: Array<{ userId: string; name: string }>,
  kind: DuprEntitlementKind,
): Promise<DuprPremiumGate> {
  const cfg = dupr.duprConfig();
  if (!cfg) {
    if (kind === "basic") return { ok: true };
    return { ok: false, message: "DUPR is not turned on for this site, so DUPR+ membership cannot be checked." };
  }
  const hasEntitlement = kind === "premium" ? dupr.hasPremiumEntitlement : dupr.hasBasicEntitlement;
  const blockReason = (name: string, connected: boolean, value: boolean | null) =>
    kind === "premium"
      ? dupr.duprPremiumBlockReason({ name, connected, premium: value })
      : dupr.duprBasicBlockReason({ name, connected, basic: value });
  for (const player of players) {
    const conn = await prisma.duprConnection.findUnique({ where: { userId: player.userId } });
    if (!conn) {
      const reason = blockReason(player.name, false, null);
      return { ok: false, message: reason ?? `${player.name} has not connected a DUPR account.` };
    }
    const stale = isStale(conn.entitlementsFetchedAt);
    const stored = dupr.readStoredEntitlements(conn.entitlementsJson);
    let eligible: boolean | null = stale ? null : stored ? hasEntitlement(stored) : null;
    if (stale) {
      try {
        const accessToken = await validAccessToken(cfg, conn);
        const entitlements = await dupr.getDuprEntitlements(cfg, accessToken);
        await prisma.duprConnection.update({
          where: { id: conn.id },
          data: { entitlementsJson: JSON.stringify(entitlements), entitlementsFetchedAt: new Date() },
        });
        eligible = hasEntitlement(entitlements);
      } catch (error) {
        console.error(`DUPR ${kind} entitlement refresh failed for`, player.userId, dupr.duprErrorMessage(error));
        eligible = null;
      }
    }
    const reason = blockReason(player.name, true, eligible);
    if (reason) return { ok: false, message: reason };
  }
  return { ok: true };
}

/** Check that players can enter a DUPR+ members only event (registration, team entry, substitute). */
export async function checkDuprPremiumPlayers(players: Array<{ userId: string; name: string }>): Promise<DuprPremiumGate> {
  return checkDuprEntitlementPlayers(players, "premium");
}

/** Check that players can enter an event that sends results to DUPR (they need BASIC_L1). Passes when DUPR is off. */
export async function checkDuprBasicPlayers(players: Array<{ userId: string; name: string }>): Promise<DuprPremiumGate> {
  return checkDuprEntitlementPlayers(players, "basic");
}

/**
 * True when a tournament division or a league division has a match that was sent to DUPR and was
 * not removed there. A draw, schedule or finals reset must not delete those local matches.
 */
export async function hasSentDuprMatches(where: { divisionId?: string; leagueDivisionId?: string }): Promise<boolean> {
  const matches = await prisma.match.findMany({ where, select: { id: true } });
  if (matches.length === 0) return false;
  const sent = await prisma.duprMatchSubmission.findFirst({
    where: { matchId: { in: matches.map((match) => match.id) }, matchCode: { not: null }, status: { not: "REMOVED" } },
    select: { id: true },
  });
  return !!sent;
}

function connectedPlayersNeedingRefresh(match: DuprMatchRow): string[] {
  const ids = new Set<string>();
  for (const team of [match.teamA, match.teamB]) {
    for (const member of (team?.members ?? []) as unknown as MemberWithDupr[]) {
      const conn = member.user.duprConnection;
      if (conn && isStale(conn.entitlementsFetchedAt)) ids.add(member.userId);
    }
  }
  return [...ids];
}

/** True when DUPR says the match no longer exists (for example it was deleted at DUPR directly). */
function duprMatchGone(error: unknown): boolean {
  return error instanceof dupr.DuprApiError && (error.status === 410 || /has been deleted/i.test(error.message));
}

export type DuprSendResult = { ok: boolean; message: string; blocked?: boolean };

/**
 * Send, retry or update one match at DUPR.
 * - No saved match code: creates a new DUPR match with a new identifier version.
 * - Saved match code: updates the existing DUPR match.
 * - A DUPR error is saved on the submission row and returned; it never throws.
 */
export async function sendMatchToDupr(matchId: string, actor: { userId: string } | null): Promise<DuprSendResult> {
  const cfg = dupr.duprConfig();
  if (!cfg) return { ok: false, blocked: true, message: "DUPR is not turned on for this site." };

  let match = await prisma.match.findUnique({ where: { id: matchId }, include: duprMatchInclude });
  if (!match) return { ok: false, blocked: true, message: "Match not found." };
  if (actor === null && match.duprSubmission?.status === "REMOVED") {
    return { ok: false, blocked: true, message: "This match was removed from DUPR." };
  }

  // Entitlements may be cached for at most 24 hours. Refresh stale ones before checking eligibility.
  const staleUsers = connectedPlayersNeedingRefresh(match);
  if (staleUsers.length > 0) {
    for (const userId of staleUsers) await refreshEntitlementsForUser(userId);
    match = await prisma.match.findUnique({ where: { id: matchId }, include: duprMatchInclude });
    if (!match) return { ok: false, blocked: true, message: "Match not found." };
  }

  const event = matchEvent(match);
  if (!event) return { ok: false, blocked: true, message: "This match is not part of a tournament or a league." };
  const check = dupr.checkDuprMatch(checkInput(match, true));
  if (!check.ok) return { ok: false, blocked: true, message: check.reason };

  const existing = match.duprSubmission;
  const mode: "CREATE" | "UPDATE" = existing && existing.status !== "REMOVED" && existing.matchCode ? "UPDATE" : "CREATE";
  // Every create (including a retry after a failure or a removal) uses a higher version, so identifiers are never reused.
  const version = mode === "UPDATE" ? (existing as NonNullable<typeof existing>).version : existing ? existing.version + 1 : 1;
  const identifier = mode === "UPDATE" ? (existing as NonNullable<typeof existing>).identifier : dupr.duprIdentifier(matchId, version);

  const payload = dupr.buildDuprMatchPayload({
    identifier,
    eventName: event.name,
    eventKind: event.kind,
    bracket: (match.division ?? match.leagueDivision)?.name || "Main",
    location: [event.venueName || event.clubName, event.city, event.state].filter(Boolean).join(", "),
    matchDate: dupr.duprMatchDate(match.completedAt as Date),
    format: check.format,
    matchType: dupr.normalizeDuprMatchType(event.duprMatchType),
    teamA: { player1: check.teamA[0].duprId, player2: check.teamA[1]?.duprId ?? null },
    teamB: { player1: check.teamB[0].duprId, player2: check.teamB[1]?.duprId ?? null },
    games: match.games.map((game) => ({ teamAScore: game.teamAScore, teamBScore: game.teamBScore })),
  });

  const rowData = {
    identifier,
    version,
    status: "PENDING",
    requestJson: JSON.stringify(payload),
    attempts: (existing?.attempts ?? 0) + 1,
    submittedById: actor?.userId ?? null,
    lastError: null as string | null,
  };
  await prisma.duprMatchSubmission.upsert({
    where: { matchId },
    update: rowData,
    create: { matchId, ...rowData },
  });

  try {
    if (mode === "UPDATE") {
      const savedCode = (existing as NonNullable<typeof existing>).matchCode as string;
      try {
        const result = await dupr.updateDuprMatch(cfg, savedCode, payload);
        await prisma.duprMatchSubmission.update({
          where: { matchId },
          data: {
            status: "SUBMITTED",
            matchCode: result.matchCode,
            hashedMatchCode: result.hashedMatchCode ?? (existing as NonNullable<typeof existing>).hashedMatchCode,
            submittedAt: new Date(),
            lastError: null,
          },
        });
        return { ok: true, message: `Match updated in DUPR (match ${result.matchCode}).` };
      } catch (error) {
        // The saved DUPR match was deleted at DUPR directly. Send it again as a new match with a new identifier.
        if (!duprMatchGone(error)) throw error;
      }
    }
    const createVersion = mode === "UPDATE" ? version + 1 : version;
    const createIdentifier = mode === "UPDATE" ? dupr.duprIdentifier(matchId, createVersion) : identifier;
    const createPayload = createIdentifier === payload.identifier ? payload : { ...payload, identifier: createIdentifier };
    if (mode === "UPDATE") {
      await prisma.duprMatchSubmission.update({
        where: { matchId },
        data: { identifier: createIdentifier, version: createVersion, status: "PENDING", requestJson: JSON.stringify(createPayload), lastError: null },
      });
    }
    const created = await dupr.createDuprMatch(cfg, createPayload);
    await prisma.duprMatchSubmission.update({
      where: { matchId },
      data: {
        status: "SUBMITTED",
        matchCode: created.matchCode,
        hashedMatchCode: created.hashedMatchCode,
        submittedAt: new Date(),
        lastError: null,
      },
    });
    return { ok: true, message: `Match sent to DUPR (match ${created.matchCode}).` };
  } catch (error) {
    const message = dupr.duprErrorMessage(error);
    await prisma.duprMatchSubmission.update({
      where: { matchId },
      data: { status: "FAILED", lastError: message },
    });
    return { ok: false, message: `DUPR did not accept this match: ${message}` };
  }
}

/** Remove a match from DUPR (needs the saved match code and the original identifier). */
export async function removeMatchFromDupr(matchId: string): Promise<DuprSendResult> {
  const cfg = dupr.duprConfig();
  if (!cfg) return { ok: false, blocked: true, message: "DUPR is not turned on for this site." };
  const existing = await prisma.duprMatchSubmission.findUnique({ where: { matchId } });
  if (!existing || existing.status === "REMOVED") return { ok: false, blocked: true, message: "This match has not been sent to DUPR." };
  if (!existing.matchCode) return { ok: false, blocked: true, message: "This match has no DUPR match code. It was never sent." };
  const markRemoved = () =>
    prisma.duprMatchSubmission.update({
      where: { matchId },
      data: { status: "REMOVED", removedAt: new Date(), lastError: null },
    });
  try {
    // A 5xx from DUPR right after a create or update can be transient; try up to 3 times.
    for (let attempt = 0; ; attempt++) {
      try {
        await dupr.deleteDuprMatch(cfg, existing.matchCode, existing.identifier);
        break;
      } catch (error) {
        const transient = error instanceof dupr.DuprApiError && error.status >= 500;
        if (!transient || attempt >= 2) throw error;
        await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
      }
    }
    await markRemoved();
    return { ok: true, message: "Match removed from DUPR. DUPR reverses its rating impact." };
  } catch (error) {
    // The match is already gone at DUPR (for example it was deleted there directly): record it as removed.
    if (duprMatchGone(error)) {
      await markRemoved();
      return { ok: true, message: "Match removed from DUPR. DUPR reverses its rating impact." };
    }
    return { ok: false, message: `DUPR did not remove this match: ${dupr.duprErrorMessage(error)}` };
  }
}

/**
 * Called after a score is saved. Sends or updates the match only when DUPR is on and the event
 * is switched on. It never throws, so a DUPR problem cannot block scoring.
 */
export async function autoSendMatchToDupr(matchId: string): Promise<void> {
  try {
    if (!dupr.duprConfig()) return;
    const submission = await prisma.duprMatchSubmission.findUnique({ where: { matchId }, select: { status: true } });
    if (submission?.status === "REMOVED") return;
    const result = await sendMatchToDupr(matchId, null);
    if (!result.ok && submission) console.warn("DUPR auto-send did not send", matchId, result.message);
  } catch (error) {
    console.error("DUPR auto-send failed", matchId, error);
  }
}

/* --------------------------------- Organizer results view --------------------------------- */

export type DuprEventInfo = {
  kind: "TOURNAMENT" | "LEAGUE";
  id: string;
  name: string;
  duprSubmit: boolean;
  duprMatchType: dupr.DuprMatchType;
};

export type DuprResultRow = {
  matchId: string;
  label: string;
  division: string;
  playedAt: Date | null;
  eligible: boolean;
  reason: string | null;
  format: string | null;
  submission: {
    status: string;
    matchCode: string | null;
    lastError: string | null;
    attempts: number;
    updatedAt: Date;
    identifier: string;
  } | null;
  sendLabel: string | null;
  canRemove: boolean;
};

export type DuprResultsData = {
  event: DuprEventInfo;
  rows: DuprResultRow[];
  counts: { sent: number; failed: number; notSent: number; removed: number };
};

function teamLabel(team: DuprMatchRow["teamA"]): string {
  if (!team) return "TBD";
  if (team.name) return team.name;
  const names = ((team.members ?? []) as unknown as MemberWithDupr[])
    .filter((member) => member.role !== "SUB")
    .map((member) => `${member.user.firstName} ${member.user.lastName}`.trim())
    .filter(Boolean);
  return names.join(" & ") || "Team";
}

function buildResults(event: DuprEventInfo, matches: DuprMatchRow[]): DuprResultsData {
  const rows: DuprResultRow[] = matches.map((match) => {
    const check = dupr.checkDuprMatch(checkInput(match, false));
    const sub = match.duprSubmission;
    const active = !!sub && sub.status !== "REMOVED";
    let sendLabel: string | null = null;
    if (check.ok) {
      if (active && sub?.matchCode) sendLabel = "Update in DUPR";
      else if (sub?.status === "REMOVED") sendLabel = "Send again to DUPR";
      else if (sub?.status === "FAILED") sendLabel = "Retry send";
      else if (sub?.status === "SUBMITTED" && !sub.matchCode) sendLabel = "Send again to DUPR";
      else sendLabel = "Send to DUPR";
    }
    return {
      matchId: match.id,
      label: `${teamLabel(match.teamA)} vs ${teamLabel(match.teamB)}`,
      division: (match.division ?? match.leagueDivision)?.name || "Match",
      playedAt: match.completedAt,
      eligible: check.ok,
      reason: check.ok ? null : check.reason,
      format: check.ok ? check.format : null,
      submission: sub
        ? {
            status: sub.status,
            matchCode: sub.matchCode,
            lastError: sub.lastError,
            attempts: sub.attempts,
            updatedAt: sub.updatedAt,
            identifier: sub.identifier,
          }
        : null,
      sendLabel,
      canRemove: active && !!sub?.matchCode,
    };
  });
  const counts = rows.reduce(
    (acc, row) => {
      const status = row.submission?.status;
      if (status === "SUBMITTED") acc.sent += 1;
      else if (status === "FAILED") acc.failed += 1;
      else if (status === "REMOVED") acc.removed += 1;
      else acc.notSent += 1;
      return acc;
    },
    { sent: 0, failed: 0, notSent: 0, removed: 0 },
  );
  return { event, rows, counts };
}

export async function loadDuprResults(kind: "TOURNAMENT" | "LEAGUE", eventId: string): Promise<DuprResultsData | null> {
  if (kind === "TOURNAMENT") {
    const event = await prisma.tournament.findUnique({
      where: { id: eventId },
      select: { id: true, name: true, duprSubmit: true, duprMatchType: true },
    });
    if (!event) return null;
    const matches = await prisma.match.findMany({
      where: { tournamentId: eventId, status: "COMPLETED" },
      orderBy: [{ completedAt: "desc" }, { matchNumber: "desc" }],
      take: 300,
      include: duprMatchInclude,
    });
    return buildResults({ kind, id: event.id, name: event.name, duprSubmit: event.duprSubmit, duprMatchType: dupr.normalizeDuprMatchType(event.duprMatchType) }, matches);
  }
  const event = await prisma.league.findUnique({
    where: { id: eventId },
    select: { id: true, name: true, duprSubmit: true, duprMatchType: true },
  });
  if (!event) return null;
  const matches = await prisma.match.findMany({
    where: { leagueId: eventId, status: "COMPLETED" },
    orderBy: [{ completedAt: "desc" }, { matchNumber: "desc" }],
    take: 300,
    include: duprMatchInclude,
  });
  return buildResults({ kind, id: event.id, name: event.name, duprSubmit: event.duprSubmit, duprMatchType: dupr.normalizeDuprMatchType(event.duprMatchType) }, matches);
}

/** Send every completed match that has not been sent yet (up to 100). Sent matches are left alone. */
export async function sendAllDuprMatches(
  kind: "TOURNAMENT" | "LEAGUE",
  eventId: string,
  actor: { userId: string },
): Promise<{ sent: number; failed: number; skipped: number }> {
  const matches = await prisma.match.findMany({
    where: kind === "TOURNAMENT" ? { tournamentId: eventId, status: "COMPLETED" } : { leagueId: eventId, status: "COMPLETED" },
    orderBy: { completedAt: "asc" },
    take: 100,
    include: { duprSubmission: { select: { status: true } } },
  });
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  for (const match of matches) {
    if (match.duprSubmission && ["SUBMITTED", "REMOVED"].includes(match.duprSubmission.status)) {
      skipped += 1;
      continue;
    }
    const result = await sendMatchToDupr(match.id, actor);
    if (result.ok) sent += 1;
    else if (result.blocked) skipped += 1;
    else failed += 1;
  }
  return { sent, failed, skipped };
}

/* --------------------------------- Platform admin view --------------------------------- */

export type DuprAdminData = {
  configured: boolean;
  env: dupr.DuprEnv | null;
  configuredWebhookUrl: string;
  webhook: DuprWebhookSetting | null;
  counts: { connected: number; submitted: number; failed: number };
  connections: Array<{
    userId: string;
    name: string;
    username: string;
    duprId: string;
    duprName: string | null;
    doublesRating: number | null;
    singlesRating: number | null;
    webhookSubscribed: boolean;
    lastSyncedAt: Date | null;
    entitlements: dupr.DuprEntitlements | null;
    entitlementsFetchedAt: Date | null;
    connectedAt: Date;
  }>;
};

export async function loadDuprAdminData(): Promise<DuprAdminData> {
  const cfg = dupr.duprConfig();
  const [webhook, connected, submitted, failed, rows] = await Promise.all([
    getDuprWebhookSetting(),
    prisma.duprConnection.count(),
    prisma.duprMatchSubmission.count({ where: { status: "SUBMITTED" } }),
    prisma.duprMatchSubmission.count({ where: { status: "FAILED" } }),
    prisma.duprConnection.findMany({
      orderBy: { connectedAt: "desc" },
      take: 50,
      include: { user: { select: { username: true, firstName: true, lastName: true } } },
    }),
  ]);
  return {
    configured: !!cfg,
    env: cfg?.env ?? null,
    configuredWebhookUrl: cfg?.webhookUrl || "",
    webhook,
    counts: { connected, submitted, failed },
    connections: rows.map((row) => ({
      userId: row.userId,
      name: `${row.user.firstName} ${row.user.lastName}`.trim(),
      username: row.user.username,
      duprId: row.duprId,
      duprName: row.duprName,
      doublesRating: row.doublesRating,
      singlesRating: row.singlesRating,
      webhookSubscribed: row.webhookSubscribed,
      lastSyncedAt: row.lastSyncedAt,
      entitlements: dupr.readStoredEntitlements(row.entitlementsJson),
      entitlementsFetchedAt: row.entitlementsFetchedAt,
      connectedAt: row.connectedAt,
    })),
  };
}
