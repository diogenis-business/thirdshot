import { redirect } from "next/navigation";
import { getClubPermissions } from "./rbac";
import type { CurrentUser } from "./auth";

export async function requireTournamentManager(user: CurrentUser, clubId: string) {
  const perms = await getClubPermissions(user, clubId);
  if (!perms?.canManageTournaments) {
    redirect("/manage?error=" + encodeURIComponent("You do not have permission to manage tournaments for that club."));
  }
  return perms;
}

export async function requireLeagueManager(user: CurrentUser, clubId: string) {
  const perms = await getClubPermissions(user, clubId);
  if (!perms?.canManageLeagues) {
    redirect("/manage?error=" + encodeURIComponent("You do not have permission to manage leagues for that club."));
  }
  return perms;
}

export async function requireClubPageArea(user: CurrentUser, clubId: string, area: "club" | "members" | "courts" | "events") {
  const perms = await getClubPermissions(user, clubId);
  const ok =
    perms &&
    (area === "club"
      ? perms.canManageClub
      : area === "members"
        ? perms.canManageMembers
        : area === "courts"
          ? perms.canManageCourts
          : perms.canManageEvents);
  if (!ok) {
    redirect(`/manage/club?error=` + encodeURIComponent("You do not have permission for that club area."));
  }
  return perms!;
}

export function dollarsInput(cents: number | null | undefined) {
  if (cents == null) return "";
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}
