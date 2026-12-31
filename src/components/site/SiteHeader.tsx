import Link from "next/link";
import { Bell, Plus } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getManagedClubs } from "@/lib/rbac";
import { Logo } from "@/components/ui";
import { MobileDrawer, UserMenu, type SideNavItem } from "@/components/client/NavClient";
import { SiteNavLinks } from "@/components/client/SiteNavLinks";
import { ThemePicker } from "@/components/client/ThemePicker";

export async function SiteHeader() {
  const user = await getCurrentUser();
  let unread = 0;
  let canManage = false;
  if (user) {
    const [count, managed] = await Promise.all([
      prisma.notification.count({ where: { userId: user.id, isRead: false } }),
      user.role === "PLATFORM_ADMIN" ? Promise.resolve([1]) : getManagedClubs(user),
    ]);
    unread = count;
    canManage = managed.length > 0;
  }

  const items: SideNavItem[] = [
    { section: "Explore", href: "/tournaments", label: "Tournaments", icon: "trophy" },
    { href: "/leagues", label: "Leagues", icon: "lists" },
    { href: "/clubs", label: "Clubs", icon: "club" },
    { href: "/rankings", label: "Rankings", icon: "flag" },
    { href: "/results", label: "Results", icon: "clipboard" },
    { href: "/pricing", label: "Pricing", icon: "money" },
    ...(user
      ? [
          { section: "Account", href: "/dashboard", label: "Dashboard", icon: "home", exact: true } as SideNavItem,
          { href: "/notifications", label: "Notifications", icon: "bell", badge: unread || undefined } as SideNavItem,
          {
            href: canManage ? "/manage" : "/manage/clubs/new",
            label: canManage ? "Organizer workspace" : "Host an event",
            icon: canManage ? "shield" : "plus",
            exact: true,
          } as SideNavItem,
          ...(user.role === "PLATFORM_ADMIN"
            ? [{ href: "/admin", label: "Platform admin", icon: "analytics", exact: true } as SideNavItem]
            : []),
        ]
      : [
          { section: "Company", href: "/about", label: "About", icon: "home" } as SideNavItem,
          { href: "/contact", label: "Contact", icon: "mail" } as SideNavItem,
        ]),
  ];

  const footer = user ? undefined : (
    <>
      <div className="drawer-theme">
        <span>Theme</span>
        <ThemePicker />
      </div>
      <Link href="/login" className="btn btn-outline">
        Sign in
      </Link>
      <Link href="/signup" className="btn btn-lime">
        Create account
      </Link>
      <Link href="/manage/clubs/new" className="btn btn-primary">
        <Plus size={15} /> Host an event
      </Link>
    </>
  );

  return (
    <>
      <div className="topbar">
        <div className="wrap topbar-inner">
          <div className="topbar-left">
            <span className="topbar-dot" />
            <span>The player-first home for pickleball competition</span>
          </div>
          <div className="topbar-links">
            <Link href="/pricing">Pricing</Link>
            <Link href="/results">Results</Link>
            <Link href="/contact">Contact</Link>
            <Link href={user ? (canManage ? "/manage" : "/manage/clubs/new") : "/pricing"} className="keep-mobile">
              For organizers
            </Link>
            {user ? null : (
              <span className="topbar-theme hide-mobile">
                <ThemePicker />
              </span>
            )}
          </div>
        </div>
      </div>
      <header className="site-header">
        <div className="wrap site-header-inner">
          <div className="site-header-left">
            <MobileDrawer items={items} footer={footer} />
            <Logo />
          </div>
          <SiteNavLinks />
          <div className="site-actions">
            {user ? (
              <>
                <Link href="/notifications" className="nav-bell" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
                  <Bell />
                  {unread > 0 ? <span className="nav-bell-dot">{unread > 9 ? "9+" : unread}</span> : null}
                </Link>
                <UserMenu user={user} canManage={canManage} isAdmin={user.role === "PLATFORM_ADMIN"} />
              </>
            ) : (
              <>
                <Link href="/login" className="btn btn-ghost btn-sm hide-mobile">
                  Sign in
                </Link>
                <Link href="/manage/clubs/new" className="btn btn-lime btn-pill btn-sm hide-mobile">
                  <Plus size={15} /> Host an event
                </Link>
              </>
            )}
          </div>
        </div>
      </header>
    </>
  );
}
