"use client";

import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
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

export function SideNav({ items, variant = "side" }: { items: SideNavItem[]; variant?: "side" | "mobile" }) {
  const pathname = usePathname();
  const isMobile = variant === "mobile";
  const trackRef = useRef<HTMLDivElement>(null);
  const centeredPath = useRef<string | null>(null);
  const [arrows, setArrows] = useState({ left: false, right: false });
  const itemKey = items.map((item) => `${item.section ?? ""}:${item.href}:${item.label}`).join("|");

  const updateArrows = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const max = track.scrollWidth - track.clientWidth;
    const next = { left: track.scrollLeft > 1, right: track.scrollLeft < max - 1 };
    setArrows((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
  }, []);

  // Keep the current section in view: centered on phones, and inside a safe zone on tablets.
  const ensureActiveVisible = useCallback((smooth: boolean) => {
    const track = trackRef.current;
    if (!track) return;
    const active = track.querySelector<HTMLElement>("a.active");
    if (!active) return;
    const trackRect = track.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    const max = Math.max(0, track.scrollWidth - track.clientWidth);
    const tablet = window.matchMedia("(min-width: 641px)").matches;
    const contentLeft = track.scrollLeft + activeRect.left - trackRect.left;
    const contentRight = contentLeft + activeRect.width;
    let target: number;
    if (tablet) {
      // Tablet arrows sit in 46px side gutters, so keep the active pill clear of them.
      const inset = 46;
      if (contentLeft < inset) target = contentLeft - inset;
      else if (contentRight > track.clientWidth - inset) target = contentRight - (track.clientWidth - inset);
      else target = track.scrollLeft;
    } else {
      target = contentLeft - (track.clientWidth - activeRect.width) / 2;
    }
    target = Math.min(max, Math.max(0, target));
    if (Math.abs(target - track.scrollLeft) <= 1) return;
    if (smooth && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      track.scrollTo({ left: target, behavior: "smooth" });
    } else {
      track.scrollLeft = target;
    }
  }, []);

  useEffect(() => {
    if (!isMobile) return;
    const firstRun = centeredPath.current === null;
    centeredPath.current = pathname;
    const frame = requestAnimationFrame(() => {
      ensureActiveVisible(!firstRun);
      updateArrows();
    });
    return () => cancelAnimationFrame(frame);
  }, [isMobile, pathname, itemKey, ensureActiveVisible, updateArrows]);

  useEffect(() => {
    if (!isMobile) return;
    const track = trackRef.current;
    if (!track) return;
    const sync = () => {
      ensureActiveVisible(false);
      updateArrows();
    };
    sync();
    window.addEventListener("resize", sync);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    observer?.observe(track);
    let cancelled = false;
    document.fonts?.ready.then(() => {
      if (!cancelled) sync();
    });
    return () => {
      cancelled = true;
      window.removeEventListener("resize", sync);
      observer?.disconnect();
    };
  }, [isMobile, itemKey, ensureActiveVisible, updateArrows]);

  const scrollTrack = (direction: -1 | 1) => {
    const track = trackRef.current;
    if (!track) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const amount = Math.max(160, Math.round(track.clientWidth * 0.7));
    track.scrollBy({ left: direction * amount, behavior: reduce ? "auto" : "smooth" });
    if (reduce) updateArrows();
  };

  const links = items.map((item, index) => {
    const Icon = item.icon ? ICONS[item.icon] : null;
    return (
      <Fragment key={item.href + item.label}>
        {item.section ? (
          isMobile ? (
            index > 0 ? <span className="side-divider" aria-hidden="true" /> : null
          ) : (
            <div className="side-label">{item.section}</div>
          )
        ) : null}
        <Link href={item.href} className={cn(!isMobile && "side-link", isActive(pathname, item) && "active")}>
          {Icon ? <Icon size={16} /> : null}
          <span>{item.label}</span>
          {item.badge ? <span className="side-badge">{item.badge}</span> : null}
        </Link>
      </Fragment>
    );
  });

  if (!isMobile) {
    return (
      <nav className="side-nav" aria-label="Section navigation">
        {links}
      </nav>
    );
  }

  return (
    <nav
      className={cn("mobile-shell-nav", arrows.left && "has-left", arrows.right && "has-right")}
      aria-label="Section navigation"
    >
      <div className="mobile-shell-track" ref={trackRef} onScroll={updateArrows}>
        {links}
      </div>
      <button
        type="button"
        className={cn("mobile-nav-arrow", "is-left", !arrows.left && "is-hidden")}
        aria-label="Scroll sections left"
        aria-hidden={!arrows.left}
        tabIndex={arrows.left ? 0 : -1}
        onClick={() => scrollTrack(-1)}
      >
        <ChevronLeft />
      </button>
      <button
        type="button"
        className={cn("mobile-nav-arrow", "is-right", !arrows.right && "is-hidden")}
        aria-label="Scroll sections right"
        aria-hidden={!arrows.right}
        tabIndex={arrows.right ? 0 : -1}
        onClick={() => scrollTrack(1)}
      >
        <ChevronRight />
      </button>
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
          {user ? null : (
            <div className="mobile-panel-theme">
              <span>Theme</span>
              <ThemePicker />
            </div>
          )}
          <div className={cn("mobile-panel-actions", Boolean(user) && "is-divided")}>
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
