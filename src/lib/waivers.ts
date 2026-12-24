import { prisma } from "@/lib/db";
import { AppError } from "@/lib/rbac";

export type WaiverEventType = "TOURNAMENT" | "LEAGUE" | "CLUB_EVENT";

export type WaiverInfo = {
  id: string;
  version: number;
  title: string;
  body: string;
};

export function isWaiverEventType(value: unknown): value is WaiverEventType {
  return value === "TOURNAMENT" || value === "LEAGUE" || value === "CLUB_EVENT";
}

/** Age in whole years on the given day, or null when no birth date is stored. */
export function ageOn(birthDate: Date | null | undefined, on: Date = new Date()): number | null {
  if (!birthDate) return null;
  let age = on.getFullYear() - birthDate.getFullYear();
  const month = on.getMonth() - birthDate.getMonth();
  if (month < 0 || (month === 0 && on.getDate() < birthDate.getDate())) age -= 1;
  return age;
}

export async function isMinorUser(userId: string, on: Date = new Date()): Promise<boolean> {
  const profile = await prisma.playerProfile.findUnique({ where: { userId }, select: { birthDate: true } });
  const age = ageOn(profile?.birthDate, on);
  return age != null && age < 18;
}

/** The waiver a club currently asks players to sign, or null when none is active. */
export async function activeWaiverForClub(clubId: string): Promise<WaiverInfo | null> {
  const waiver = await prisma.waiver.findUnique({ where: { clubId } });
  if (!waiver || !waiver.isActive || waiver.currentVersion < 1) return null;
  const version = await prisma.waiverVersion.findUnique({
    where: { waiverId_version: { waiverId: waiver.id, version: waiver.currentVersion } },
  });
  if (!version) return null;
  return { id: waiver.id, version: version.version, title: version.title, body: version.body };
}

export type EventWaiverState = {
  waiver: WaiverInfo | null;
  signed: boolean;
};

/** Waiver state for one player on one event. Returns no waiver when the event does not require one. */
export async function eventWaiverState(opts: {
  clubId: string;
  required: boolean;
  eventType: WaiverEventType;
  eventId: string;
  userId: string | null | undefined;
}): Promise<EventWaiverState> {
  if (!opts.required) return { waiver: null, signed: true };
  const waiver = await activeWaiverForClub(opts.clubId);
  if (!waiver) return { waiver: null, signed: true };
  if (!opts.userId) return { waiver, signed: false };
  const sig = await prisma.waiverSignature.findUnique({
    where: {
      waiverId_version_userId_eventType_eventId: {
        waiverId: waiver.id,
        version: waiver.version,
        userId: opts.userId,
        eventType: opts.eventType,
        eventId: opts.eventId,
      },
    },
    select: { id: true },
  });
  return { waiver, signed: !!sig };
}

export async function hasSigned(opts: {
  waiverId: string;
  version: number;
  userId: string;
  eventType: WaiverEventType;
  eventId: string;
}): Promise<boolean> {
  const sig = await prisma.waiverSignature.findUnique({
    where: {
      waiverId_version_userId_eventType_eventId: {
        waiverId: opts.waiverId,
        version: opts.version,
        userId: opts.userId,
        eventType: opts.eventType,
        eventId: opts.eventId,
      },
    },
    select: { id: true },
  });
  return !!sig;
}

export type Acceptance = { typedName: string; guardianName: string | null; guardianEmail: string | null };

/** Read and check the waiver fields from a form. Throws AppError with a player-friendly message. */
export function readAcceptance(formData: FormData, minor: boolean, nameField = "waiverName", agreeField = "waiverAgree"): Acceptance {
  const typedName = String(formData.get(nameField) || "").trim().slice(0, 120);
  const agreed = formData.get(agreeField) === "on";
  if (!agreed) throw new AppError("Tick the box to confirm you have read and agree to the waiver.");
  if (typedName.length < 2) throw new AppError("Type your full name to sign the waiver.");
  const guardianName = String(formData.get("guardianName") || "").trim().slice(0, 120) || null;
  const guardianEmail = String(formData.get("guardianEmail") || "").trim().toLowerCase().slice(0, 160) || null;
  if (minor) {
    if (!guardianName) throw new AppError("A parent or guardian must add their name to the waiver.");
    if (!guardianEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guardianEmail)) {
      throw new AppError("Enter a valid parent or guardian email on the waiver.");
    }
  }
  return { typedName, guardianName: minor ? guardianName : null, guardianEmail: minor ? guardianEmail : null };
}

/** Save a signature. Returns false when this player already signed this version for this event. */
export async function recordSignature(opts: {
  waiver: WaiverInfo;
  userId: string;
  eventType: WaiverEventType;
  eventId: string;
  acceptance: Acceptance;
  ipAddress?: string | null;
}): Promise<boolean> {
  const existing = await hasSigned({
    waiverId: opts.waiver.id,
    version: opts.waiver.version,
    userId: opts.userId,
    eventType: opts.eventType,
    eventId: opts.eventId,
  });
  if (existing) return false;
  try {
    await prisma.waiverSignature.create({
      data: {
        waiverId: opts.waiver.id,
        version: opts.waiver.version,
        userId: opts.userId,
        typedName: opts.acceptance.typedName,
        guardianName: opts.acceptance.guardianName,
        guardianEmail: opts.acceptance.guardianEmail,
        ipAddress: opts.ipAddress?.slice(0, 80) || null,
        eventType: opts.eventType,
        eventId: opts.eventId,
      },
    });
    return true;
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (code === "P2002") return false;
    throw error;
  }
}

/** Sign link used in notifications and buttons. */
export function waiverSignHref(eventType: WaiverEventType, eventId: string, next?: string) {
  const params = new URLSearchParams({ type: eventType, id: eventId });
  if (next) params.set("next", next);
  return `/waivers/sign?${params.toString()}`;
}

/** All signatures a player has for the given events, keyed by `${waiverId}:${version}:${eventId}`. */
export async function signatureKeys(userId: string, eventType: WaiverEventType, eventIds: string[]): Promise<Set<string>> {
  if (eventIds.length === 0) return new Set();
  const rows = await prisma.waiverSignature.findMany({
    where: { userId, eventType, eventId: { in: eventIds } },
    select: { waiverId: true, version: true, eventId: true },
  });
  return new Set(rows.map((r) => `${r.waiverId}:${r.version}:${r.eventId}`));
}

/** User ids that have signed the given waiver version for one event. */
export async function signedUserIds(waiverId: string, version: number, eventType: WaiverEventType, eventId: string): Promise<Set<string>> {
  const rows = await prisma.waiverSignature.findMany({
    where: { waiverId, version, eventType, eventId },
    select: { userId: true },
  });
  return new Set(rows.map((r) => r.userId));
}

export function waiverKey(waiverId: string, version: number, eventId: string) {
  return `${waiverId}:${version}:${eventId}`;
}

export type WaiverEventInfo = { clubId: string; name: string; where: string; required: boolean; href: string };

/** Look up the event a waiver request points at. */
export async function resolveWaiverEvent(eventType: WaiverEventType, eventId: string): Promise<WaiverEventInfo | null> {
  if (eventType === "TOURNAMENT") {
    const t = await prisma.tournament.findUnique({
      where: { id: eventId },
      select: { slug: true, name: true, clubId: true, waiverRequired: true, city: true, state: true, venueName: true, club: { select: { name: true } } },
    });
    if (!t) return null;
    return { clubId: t.clubId, name: t.name, where: `${t.venueName || t.club.name} · ${t.city}, ${t.state}`, required: t.waiverRequired, href: `/tournaments/${t.slug}` };
  }
  if (eventType === "LEAGUE") {
    const l = await prisma.league.findUnique({
      where: { id: eventId },
      select: { slug: true, name: true, clubId: true, waiverRequired: true, city: true, state: true, venueName: true, club: { select: { name: true } } },
    });
    if (!l) return null;
    return { clubId: l.clubId, name: l.name, where: `${l.venueName || l.club.name} · ${l.city}, ${l.state}`, required: l.waiverRequired, href: `/leagues/${l.slug}` };
  }
  const e = await prisma.clubEvent.findUnique({
    where: { id: eventId },
    select: { title: true, clubId: true, waiverRequired: true, venue: true, club: { select: { name: true, city: true, state: true } } },
  });
  if (!e) return null;
  return { clubId: e.clubId, name: e.title, where: `${e.venue || e.club.name} · ${e.club.city}, ${e.club.state}`, required: e.waiverRequired, href: `/events/${eventId}` };
}
