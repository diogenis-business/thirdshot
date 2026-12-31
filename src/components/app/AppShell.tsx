import type { ReactNode } from "react";
import Link from "next/link";
import { Bell, Home, LogOut } from "lucide-react";
import type { CurrentUser } from "@/lib/auth";
import { Logo } from "@/components/ui";
import { MobileDrawer, SideNav, UserMenu, type SideNavItem } from "@/components/client/NavClient";

export function AppShell({
  user,
  unread,
  canManage,
  isAdmin,
  items,
  context,
  children,
}: {
  user: CurrentUser;
  unread: number;
  canManage: boolean;
  isAdmin: boolean;
  items: SideNavItem[];
  context?: { label: string; value: string };
  children: ReactNode;
}) {
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <Logo light href="/" />
        </div>
        {context ? (
          <div className="sidebar-context">
            <span>{context.label}</span>
            <strong>{context.value}</strong>
          </div>
        ) : null}
        <SideNav items={items} />
        <div className="side-foot">
          <Link href="/" className="side-link">
            <Home size={16} /> <span>Public site</span>
          </Link>
          <form action="/api/auth/logout" method="post">
            <button type="submit" className="side-link" style={{ width: "100%", background: "transparent", border: 0, textAlign: "left" }}>
              <LogOut size={16} /> <span>Sign out</span>
            </button>
          </form>
        </div>
      </aside>
      <div className="shell-main">
        <header className="app-topbar">
          <div className="app-topbar-left">
            <MobileDrawer
              items={items}
              context={context}
              navLabel="Section navigation"
              footer={
                <Link href="/" className="drawer-link">
                  <Home size={17} />
                  <span>Public site</span>
                </Link>
              }
            />
            <div className="topbar-brand">
              <Logo />
            </div>
            <span className="app-topbar-title">{context?.value || "ThirdShot"}</span>
          </div>
          <div className="app-topbar-right">
            <Link href="/notifications" className="nav-bell" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
              <Bell />
              {unread > 0 ? <span className="nav-bell-dot">{unread > 9 ? "9+" : unread}</span> : null}
            </Link>
            <UserMenu user={user} canManage={canManage} isAdmin={isAdmin} />
          </div>
        </header>
        <main className="app-content">{children}</main>
      </div>
    </div>
  );
}
