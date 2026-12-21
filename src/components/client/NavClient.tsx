"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  CircleDollarSign,
  ClipboardList,
  CreditCard,
  FileText,
  Flag,
  GitBranch,
  Home,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Mail,
  MapPin,
  Menu,
  Network,
  Plus,
  Search,
  Settings,
  Shield,
  Swords,
  Trophy,
  User,
  Users,
  X,
  ChevronDown,
} from "lucide-react";
import { cn } from "@/lib/format";
import { Avatar, Logo } from "@/components/ui";

const ICONS = {
  dashboard: LayoutDashboard,
  trophy: Trophy,
  users: Users,
  calendar: CalendarDays,
  pin: MapPin,
  settings: Settings,
  bell: Bell,
  user: User,
  shield: Shield,
  billing: CreditCard,
  club: Building2,
  lists: ListChecks,
  analytics: BarChart3,
  mail: Mail,
  home: Home,
  flag: Flag,
  clipboard: ClipboardList,
  network: Network,
  money: CircleDollarSign,
  search: Search,
  plus: Plus,
  matches: Swords,
  brackets: GitBranch,
  files: FileText,
} as const;

export type IconName = keyof typeof ICONS;

export type SideNavItem = {
  href: string;
  label: string;
  icon?: IconName;
  exact?: boolean;
  badge?: number;
  section?: string;
};

function isActive(pathname: string, item: SideNavItem) {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function SideNav({ items, variant = "side" }: { items: SideNavItem[]; variant?: "side" | "mobile" }) {
  const pathname = usePathname();
  return (
    <nav className={variant === "mobile" ? "mobile-shell-nav" : "side-nav"} aria-label="Section navigation">
      {items.map((item) => {
        const Icon = item.icon ? ICONS[item.icon] : null;
        return (
          <Fragment key={item.href + item.label}>
            {item.section ? <div className="side-label">{item.section}</div> : null}
            <Link href={item.href} className={cn(variant === "side" ? "side-link" : "", isActive(pathname, item) && "active")}>
              {Icon ? <Icon size={16} /> : null}
              <span>{item.label}</span>
              {item.badge ? <span className="side-badge">{item.badge}</span> : null}
            </Link>
          </Fragment>
        );
      })}
    </nav>
  );
}

export function UserMenu({
  user,
  canManage,
  isAdmin,
}: {
  user: { firstName: string; lastName: string; username: string; profile?: { avatarUrl?: string | null } | null };
  canManage: boolean;
  isAdmin: boolean;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="user-menu">
      <button type="button" className="user-menu-btn" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-label="Account menu">
        <Avatar person={user} size="sm" />
        <ChevronDown size={14} />
      </button>
      {open ? (
        <>
          <button type="button" aria-label="Close menu" style={{ position: "fixed", inset: 0, zIndex: 80, background: "transparent", border: 0 }} onClick={() => setOpen(false)} />
          <div className="user-drop">
            <div className="user-drop-head">
              <strong>
                {user.firstName} {user.lastName}
              </strong>
              <span>@{user.username}</span>
            </div>
            <Link href="/dashboard">
              <LayoutDashboard size={15} /> Dashboard
            </Link>
            <Link href="/profile">
              <User size={15} /> Player profile
            </Link>
            <Link href="/my-matches">
              <Swords size={15} /> My matches
            </Link>
            {canManage ? (
              <Link href="/manage">
                <Shield size={15} /> Organizer workspace
              </Link>
            ) : (
              <Link href="/manage/clubs/new">
                <Plus size={15} /> Host an event
              </Link>
            )}
            {isAdmin ? (
              <Link href="/admin">
                <BarChart3 size={15} /> Platform admin
              </Link>
            ) : null}
            <Link href="/settings">
              <Settings size={15} /> Settings
            </Link>
            <form action="/api/auth/logout" method="post">
              <button type="submit" className="danger">
                <LogOut size={15} /> Sign out
              </button>
            </form>
          </div>
        </>
      ) : null}
    </div>
  );
}

type MobileUser = {
  firstName: string;
  lastName: string;
  username: string;
  profile?: { avatarUrl?: string | null } | null;
  role: string;
} | null;

export function MobileMenu({
  user,
  unread,
  canManage,
  children,
}: {
  user: MobileUser;
  unread: number;
  canManage: boolean;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);

  return (
    <div className="mobile-menu-wrap">
      <button type="button" className="mobile-toggle" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-label="Open menu">
        {open ? <X /> : <Menu />}
      </button>
      {open ? (
        <div className="mobile-panel open">
          <nav>
            <Link href="/tournaments">Tournaments</Link>
            <Link href="/leagues">Leagues</Link>
            <Link href="/clubs">Clubs</Link>
            <Link href="/rankings">Rankings</Link>
            <Link href="/results">Results</Link>
            <Link href="/pricing">Pricing</Link>
            {user ? (
              <>
                <Link href="/dashboard">Dashboard</Link>
                <Link href="/notifications">Notifications{unread > 0 ? ` (${unread})` : ""}</Link>
                <Link href={canManage ? "/manage" : "/manage/clubs/new"}>{canManage ? "Organizer workspace" : "Host an event"}</Link>
                {user.role === "PLATFORM_ADMIN" ? <Link href="/admin">Platform admin</Link> : null}
              </>
            ) : (
              <>
                <Link href="/about">About</Link>
                <Link href="/contact">Contact</Link>
              </>
            )}
          </nav>
          <div className="mobile-panel-actions">
            {user ? (
              <>
                <Link href="/profile" className="btn btn-outline btn-sm">
                  <Avatar person={user} size="sm" /> {user.firstName}
                </Link>
                <Link href="/settings" className="btn btn-outline btn-sm">
                  Settings
                </Link>
                <form action="/api/auth/logout" method="post">
                  <button type="submit" className="btn btn-danger btn-sm">
                    <LogOut size={14} /> Sign out
                  </button>
                </form>
              </>
            ) : (
              <>
                <Link href="/login" className="btn btn-outline btn-sm">
                  Sign in
                </Link>
                <Link href="/signup" className="btn btn-lime btn-sm">
                  Create account
                </Link>
                <Link href="/manage/clubs/new" className="btn btn-primary btn-sm">
                  Host an event
                </Link>
              </>
            )}
          </div>
          {children}
        </div>
      ) : null}
    </div>
  );
}

export function LogoInClient({ light = false }: { light?: boolean }) {
  return <Logo light={light} />;
}
