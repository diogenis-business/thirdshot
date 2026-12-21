import { getCurrentUser, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getManagedClubs } from "@/lib/rbac";
import { fullName } from "@/lib/format";
import { AppShell } from "@/components/app/AppShell";
import type { SideNavItem } from "@/components/client/NavClient";

export default async function PlayerAppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser("/dashboard");
  const [unread, managed] = await Promise.all([
    prisma.notification.count({ where: { userId: user.id, isRead: false } }),
    user.role === "PLATFORM_ADMIN" ? Promise.resolve([1]) : getManagedClubs(user),
  ]);
  const canManage = managed.length > 0;
  const items: SideNavItem[] = [
    { section: "Play", href: "/dashboard", label: "Dashboard", icon: "dashboard", exact: true },
    { href: "/my-tournaments", label: "My tournaments", icon: "trophy" },
    { href: "/my-leagues", label: "My leagues", icon: "lists" },
    { href: "/my-matches", label: "My matches", icon: "matches" },
    { section: "Account", href: "/notifications", label: "Notifications", icon: "bell", badge: unread || undefined },
    { href: "/profile", label: "Profile", icon: "user" },
    { href: "/settings", label: "Settings", icon: "settings" },
    { section: "Organize", href: canManage ? "/manage" : "/manage/clubs/new", label: canManage ? "Organizer workspace" : "Host an event", icon: canManage ? "shield" : "plus", exact: true },
    { href: "/tournaments", label: "Find events", icon: "search" },
  ];

  return (
    <AppShell
      user={user}
      unread={unread}
      canManage={canManage}
      isAdmin={user.role === "PLATFORM_ADMIN"}
      items={items}
      context={{ label: "Player account", value: fullName(user) }}
    >
      {children}
    </AppShell>
  );
}
