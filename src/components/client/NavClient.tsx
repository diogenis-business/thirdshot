"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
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
  Palette,
  Plus,
  Search,
  Settings,
  Shield,
  Swords,
  Trophy,
  User,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/format";
import { Avatar, Logo } from "@/components/ui";
import { ThemePicker } from "@/components/client/ThemePicker";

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

export function SideNav({ items }: { items: SideNavItem[] }) {
  const pathname = usePathname();
  return (
    <nav className="side-nav" aria-label="Section navigation">
      {items.map((item) => {
        const Icon = item.icon ? ICONS[item.icon] : null;
        return (
          <NavItem key={item.href + item.label} item={item} active={isActive(pathname, item)} className={cn("side-link", isActive(pathname, item) && "active")}>
            {Icon ? <Icon size={16} /> : null}
            <span>{item.label}</span>
            {item.badge ? <span className="side-badge">{item.badge}</span> : null}
          </NavItem>
        );
      })}
    </nav>
  );
}

function NavItem({
  item,
  active,
  className,
  onClick,
  children,
}: {
  item: SideNavItem;
  active: boolean;
  className?: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <>
      {item.section ? <div className="side-label">{item.section}</div> : null}
      <Link href={item.href} className={className} aria-current={active ? "page" : undefined} onClick={onClick}>
        {children}
      </Link>
    </>
  );
}

/**
 * Shared mobile navigation: a menu button plus a partial-width drawer that
 * slides in over a dim background. Used by the public site header and the
 * app shell (Player, Organizer, Admin).
 */
export function MobileDrawer({
  items,
  context,
  footer,
  navLabel = "Main navigation",
}: {
  items: SideNavItem[];
  context?: { label: string; value: string };
  footer?: ReactNode;
  navLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const panelRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(true);

  const close = useCallback((restore = true) => {
    restoreFocus.current = restore;
    setOpen(false);
  }, []);

  // Close on route change without moving focus (the user tapped a link).
  useEffect(() => {
    restoreFocus.current = false;
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.querySelector<HTMLElement>(".drawer-close")?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        close();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), select, input, textarea, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((node) => node.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !panelRef.current.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !panelRef.current.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
      if (restoreFocus.current) btnRef.current?.focus();
    };
  }, [open, close]);

  return (
    <div className="drawer-wrap">
      <button
        ref={btnRef}
        type="button"
        className="drawer-btn"
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        aria-controls="mobile-drawer"
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <X /> : <Menu />}
      </button>
      {open
        ? createPortal(
            <div className="drawer-root">
              <button type="button" className="drawer-scrim" aria-label="Close menu" tabIndex={-1} onClick={() => close()} />
              <div
                ref={panelRef}
                id="mobile-drawer"
                className="drawer-panel"
                role="dialog"
                aria-modal="true"
                aria-label="Menu"
              >
                <div className="drawer-head">
                  <Logo />
                  <button type="button" className="drawer-close" aria-label="Close menu" onClick={() => close()}>
                    <X />
                  </button>
                </div>
                {context ? (
                  <div className="drawer-context">
                    <span>{context.label}</span>
                    <strong>{context.value}</strong>
                  </div>
                ) : null}
                <nav className="drawer-nav" aria-label={navLabel}>
                  {items.map((item) => {
                    const Icon = item.icon ? ICONS[item.icon] : null;
                    const active = isActive(pathname, item);
                    return (
                      <NavItem
                        key={item.href + item.label}
                        item={item}
                        active={active}
                        className={cn("drawer-link", active && "active")}
                        onClick={() => close(false)}
                      >
                        {Icon ? <Icon size={17} /> : null}
                        <span>{item.label}</span>
                        {item.badge ? <span className="side-badge">{item.badge}</span> : null}
                      </NavItem>
                    );
                  })}
                </nav>
                {footer ? <div className="drawer-foot">{footer}</div> : null}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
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
        <Avatar person={user} />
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
              <User size={15} /> Profile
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
            <label className="user-drop-theme">
              <Palette size={15} />
              <span>Theme</span>
              <ThemePicker />
            </label>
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

export function LogoInClient({ light = false }: { light?: boolean }) {
  return <Logo light={light} />;
}
