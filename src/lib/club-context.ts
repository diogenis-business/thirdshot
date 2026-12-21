import { cookies } from "next/headers";
import { getManagedClubs, canEnterClubWorkspace, getClubPermissions } from "./rbac";
import type { CurrentUser } from "./auth";

export const ACTIVE_CLUB_COOKIE = "ts_club";

/** Resolve the managed club selected in the cookie, or the first accessible club. */
export async function getActiveManagedClub(user: CurrentUser) {
  const managed = await getManagedClubs(user);
  if (managed.length === 0) return { managed, active: null };
  const store = await cookies();
  const selected = store.get(ACTIVE_CLUB_COOKIE)?.value;
  const match = managed.find((m) => m.club.slug === selected || m.club.id === selected);
  return { managed, active: match || managed[0] };
}

export async function getClubWorkspace(user: CurrentUser) {
  const { managed, active } = await getActiveManagedClub(user);
  if (!active) return { managed, active: null, perms: null };
  const perms = await getClubPermissions(user, active.club.id);
  if (!perms || !canEnterClubWorkspace(perms)) return { managed, active: null, perms: null };
  return { managed, active, perms };
}
