import { requirePlatformAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppShell } from "@/components/app/AppShell";
import type { SideNavItem } from "@/components/client/NavClient";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePlatformAdmin();
  const [unread, newMessages] = await Promise.all([
    prisma.notification.count({ where: { userId: user.id, isRead: false } }),
    prisma.contactMessage.count({ where: { status: "NEW" } }),
  ]);

  const items: SideNavItem[] = [
    { section: "Platform admin", href: "/admin", label: "Analytics", icon: "analytics", exact: true },
    { href: "/admin/users", label: "Users", icon: "user" },
    { href: "/admin/clubs", label: "Clubs", icon: "club" },
    { href: "/admin/tournaments", label: "Tournaments", icon: "trophy" },
    { href: "/admin/leagues", label: "Leagues", icon: "lists" },
    { href: "/admin/subscriptions", label: "Subscriptions", icon: "billing" },
    { href: "/admin/dupr", label: "DUPR", icon: "network" },
    { href: "/admin/messages", label: "Messages", icon: "mail", badge: newMessages || undefined },
    { section: "Workspace", href: "/manage", label: "Organizer workspace", icon: "dashboard", exact: true },
    { section: "Player", href: "/dashboard", label: "Player dashboard", icon: "home", exact: true },
    { href: "/notifications", label: "Notifications", icon: "bell", badge: unread || undefined },
  ];

  return (
    <AppShell
      user={user}
      unread={unread}
      canManage
      isAdmin
      items={items}
      context={{ label: "Platform administration", value: "ThirdShot" }}
    >
      {children}
    </AppShell>
  );
}
