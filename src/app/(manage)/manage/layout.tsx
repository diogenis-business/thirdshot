import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getClubWorkspace } from "@/lib/club-context";
import { fullName } from "@/lib/format";
import { AppShell } from "@/components/app/AppShell";
import { ClubSwitcher } from "@/components/client/ClubSwitcher";
import type { SideNavItem } from "@/components/client/NavClient";

export default async function ManageLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser("/manage");
  const [{ managed, active, perms }, unread] = await Promise.all([
    getClubWorkspace(user),
    prisma.notification.count({ where: { userId: user.id, isRead: false } }),
  ]);
  const isAdmin = user.role === "PLATFORM_ADMIN";

  const items: SideNavItem[] = [
    { section: "Workspace", href: "/manage", label: "Overview", icon: "dashboard", exact: true },
    ...(active
      ? [
          { href: "/manage/tournaments", label: "Tournaments", icon: "trophy" } as SideNavItem,
          { href: "/manage/leagues", label: "Leagues", icon: "lists" } as SideNavItem,
          { href: "/manage/club", label: "Club workspace", icon: "club", exact: true } as SideNavItem,
          { href: "/manage/club/events", label: "Club events", icon: "calendar" } as SideNavItem,
          ...(perms?.canManageClub ? [{ href: "/manage/dashboards", label: "Dashboards", icon: "analytics" } as SideNavItem] : []),
          { href: "/manage/club/members", label: "Members & staff", icon: "users" } as SideNavItem,
          { href: "/manage/club/courts", label: "Courts", icon: "pin" } as SideNavItem,
          { href: "/manage/club/settings", label: "Club settings", icon: "settings" } as SideNavItem,
          { href: "/manage/clubs", label: "My clubs", icon: "home" } as SideNavItem,
        ]
      : [
          { href: "/manage/clubs", label: "My clubs", icon: "home" } as SideNavItem,
          { href: "/manage/clubs/new", label: "Create a club", icon: "plus" } as SideNavItem,
        ]),
    ...(isAdmin
      ? [
          { section: "Platform", href: "/admin", label: "Admin analytics", icon: "analytics", exact: true } as SideNavItem,
          { href: "/admin/users", label: "Users", icon: "user" } as SideNavItem,
          { href: "/admin/clubs", label: "All clubs", icon: "club" } as SideNavItem,
          { href: "/admin/tournaments", label: "All tournaments", icon: "trophy" } as SideNavItem,
          { href: "/admin/leagues", label: "All leagues", icon: "lists" } as SideNavItem,
          { href: "/admin/subscriptions", label: "Subscriptions", icon: "billing" } as SideNavItem,
          { href: "/admin/messages", label: "Messages", icon: "mail" } as SideNavItem,
        ]
      : []),
    { section: "Player", href: "/dashboard", label: "Player dashboard", icon: "user" },
    { href: "/notifications", label: "Notifications", icon: "bell", badge: unread || undefined },
  ];

  return (
    <AppShell
      user={user}
      unread={unread}
      canManage={managed.length > 0}
      isAdmin={isAdmin}
      items={items}
      context={
        active
          ? {
              label: active.membership ? `${active.membership.role.toLowerCase()} access` : "Platform admin access",
              value: active.club.name,
            }
          : { label: "Organizer workspace", value: fullName(user) }
      }
    >
      {managed.length > 1 && active ? <ClubSwitcher clubs={managed} activeSlug={active.club.slug} next="/manage/club" /> : null}
      {children}
    </AppShell>
  );
}
