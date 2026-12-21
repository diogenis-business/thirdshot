import { redirect } from "next/navigation";
import { prisma } from "./db";
import type { CurrentUser } from "./auth";

export type ClubArea = "club" | "members" | "courts" | "events" | "tournaments" | "leagues";

export class AppError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AppError";
  }
}

export type ClubPermissions = {
  isPlatformAdmin: boolean;
  role: string;
  membershipId: string | null;
  canManageClub: boolean;
  canManageMembers: boolean;
  canManageCourts: boolean;
  canManageEvents: boolean;
  canManageTournaments: boolean;
  canManageLeagues: boolean;
};

export function isPlatformAdmin(user: { role: string } | null | undefined) {
  return user?.role === "PLATFORM_ADMIN";
}

export async function getClubPermissions(
  user: { id: string; role: string },
  clubId: string,
): Promise<ClubPermissions | null> {
  if (user.role === "PLATFORM_ADMIN") {
    return {
      isPlatformAdmin: true,
      role: "PLATFORM_ADMIN",
      membershipId: null,
      canManageClub: true,
      canManageMembers: true,
      canManageCourts: true,
      canManageEvents: true,
      canManageTournaments: true,
      canManageLeagues: true,
    };
  }
  const membership = await prisma.clubMembership.findUnique({
    where: { clubId_userId: { clubId, userId: user.id } },
  });
  if (!membership || membership.status !== "ACTIVE") return null;
  const full = membership.role === "OWNER" || membership.role === "ADMIN";
  return {
    isPlatformAdmin: false,
    role: membership.role,
    membershipId: membership.id,
    canManageClub: full,
    canManageMembers: full || membership.canManageMembers,
    canManageCourts: full || membership.canManageCourts,
    canManageEvents: full || membership.canManageEvents,
    canManageTournaments: full || membership.canManageTournaments,
    canManageLeagues: full || membership.canManageLeagues,
  };
}

export function hasClubArea(perms: ClubPermissions | null, area: ClubArea): boolean {
  if (!perms) return false;
  switch (area) {
    case "club":
      return perms.canManageClub;
    case "members":
      return perms.canManageMembers;
    case "courts":
      return perms.canManageCourts;
    case "events":
      return perms.canManageEvents;
    case "tournaments":
      return perms.canManageTournaments;
    case "leagues":
      return perms.canManageLeagues;
  }
}

export function canEnterClubWorkspace(perms: ClubPermissions | null) {
  return !!perms && (perms.canManageClub || perms.canManageMembers || perms.canManageCourts || perms.canManageEvents || perms.canManageTournaments || perms.canManageLeagues);
}

export async function assertClubArea(user: CurrentUser, clubId: string, area: ClubArea): Promise<ClubPermissions> {
  const perms = await getClubPermissions(user, clubId);
  if (!perms || !hasClubArea(perms, area)) {
    throw new AppError("You do not have permission to do that for this club.");
  }
  return perms;
}

export async function getManagedClubs(user: { id: string; role: string }) {
  if (user.role === "PLATFORM_ADMIN") {
    const clubs = await prisma.club.findMany({ orderBy: { name: "asc" } });
    return clubs.map((club) => ({ club, membership: null as null | { role: string; title: string | null } }));
  }
  const memberships = await prisma.clubMembership.findMany({
    where: { userId: user.id, status: "ACTIVE", role: { in: ["OWNER", "ADMIN", "STAFF"] } },
    include: { club: true },
    orderBy: { joinedAt: "asc" },
  });
  return memberships
    .filter((m) => {
      const full = m.role === "OWNER" || m.role === "ADMIN";
      return full || m.canManageCourts || m.canManageMembers || m.canManageEvents || m.canManageTournaments || m.canManageLeagues;
    })
    .map((m) => ({ club: m.club, membership: { role: m.role, title: m.title } }));
}

export async function assertCanManageTournament(user: CurrentUser, tournament: { clubId: string }) {
  await assertClubArea(user, tournament.clubId, "tournaments");
}

export async function assertCanManageLeague(user: CurrentUser, league: { clubId: string }) {
  await assertClubArea(user, league.clubId, "leagues");
}

export function accessibleClubWhere(user: { id: string; role: string }) {
  if (user.role === "PLATFORM_ADMIN") return {};
  return {
    club: {
      memberships: {
        some: {
          userId: user.id,
          status: "ACTIVE",
          role: { in: ["OWNER", "ADMIN", "STAFF"] },
        },
      },
    },
  };
}

export async function requireClubWorkspace(clubId: string, area?: ClubArea) {
  const { getCurrentUser } = await import("./auth");
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=%2Fmanage%2Fclub");
  const perms = await getClubPermissions(user, clubId);
  if (!perms || !canEnterClubWorkspace(perms)) {
    redirect("/manage?error=You%20do%20not%20have%20access%20to%20that%20club.");
  }
  if (area && !hasClubArea(perms, area)) {
    redirect("/manage/club?error=You%20do%20not%20have%20permission%20for%20that%20area.");
  }
  const club = await prisma.club.findUnique({ where: { id: clubId } });
  if (!club) redirect("/manage?error=Club%20not%20found.");
  return { user, perms, club };
}
