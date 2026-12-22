import Link from "next/link";
import { Bell, Plus } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getManagedClubs } from "@/lib/rbac";
import { Logo } from "@/components/ui";
import { MobileMenu, UserMenu } from "@/components/client/NavClient";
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
          <Logo />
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
            <MobileMenu user={user} unread={unread} canManage={canManage} />
          </div>
        </div>
      </header>
    </>
  );
}
