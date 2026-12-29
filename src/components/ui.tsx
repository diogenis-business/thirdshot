import type { ReactNode } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleAlert,
  Info,
  Star,
  TriangleAlert,
} from "lucide-react";
import { cn, fullName, initials, label as prettyLabel, toneForStatus } from "@/lib/format";

export function Logo({ light = false, href = "/" }: { light?: boolean; href?: string }) {
  return (
    <Link href={href} className={cn("brand", light && "brand-light")} aria-label="ThirdShot home">
      <span className="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">
          <path d="M4.5 17.5L10.5 5.5" stroke="#103d2d" strokeWidth="3" strokeLinecap="round" />
          <path d="M10.5 18.5L16.5 6.5" stroke="#103d2d" strokeWidth="3" strokeLinecap="round" />
          <circle cx="18.2" cy="17" r="2.3" fill="#103d2d" />
        </svg>
      </span>
      <span className="brand-word">
        Third<span>Shot</span>
      </span>
    </Link>
  );
}

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: "green" | "lime" | "amber" | "red" | "blue" | "neutral" | "outline" | "dark";
  className?: string;
}) {
  return <span className={cn("badge", `badge-${tone}`, className)}>{children}</span>;
}

export function StatusBadge({ status, className }: { status?: string | null; className?: string }) {
  if (!status) return null;
  return (
    <Badge tone={toneForStatus(status)} className={className}>
      {prettyLabel(status)}
    </Badge>
  );
}

function hashTone(value: string) {
  let sum = 0;
  for (let i = 0; i < value.length; i++) sum += value.charCodeAt(i);
  return (sum % 5) + 1;
}

type PersonLike = {
  firstName?: string | null;
  lastName?: string | null;
  profile?: { avatarUrl?: string | null } | null;
} | null | undefined;

export function Avatar({
  person,
  src,
  size = "md",
  className,
}: {
  person?: PersonLike;
  src?: string | null;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}) {
  const name = fullName(person || null);
  const image = src ?? person?.profile?.avatarUrl ?? null;
  const sizeClass = size === "sm" ? "avatar-sm" : size === "lg" ? "avatar-lg" : size === "xl" ? "avatar-xl" : "";
  return (
    <span className={cn("avatar", sizeClass, className)} data-tone={hashTone(name)} title={name}>
      {image ? <img src={image} alt={name} /> : initials(person?.firstName, person?.lastName)}
    </span>
  );
}

export function ClubMark({ club, size = "md" }: { club: { name: string; logoUrl?: string | null }; size?: "sm" | "md" | "lg" }) {
  const words = club.name.split(/\s+/).filter(Boolean);
  const chars = (words.length >= 2 ? words[0][0] + words[1][0] : club.name.slice(0, 2)).toUpperCase();
  return (
    <span className={cn("club-mark", size === "sm" && "club-mark-sm", size === "lg" && "club-mark-lg")}>
      {club.logoUrl ? <img src={club.logoUrl} alt={club.name} /> : chars}
    </span>
  );
}

export function Flash({
  notice,
  error,
  warning,
}: {
  notice?: string | null;
  error?: string | null;
  warning?: string | null;
}) {
  if (!notice && !error && !warning) return null;
  return (
    <div className="stack-sm mb-3">
      {notice ? (
        <div className="alert alert-success" role="status">
          <Check size={17} /> <span>{notice}</span>
        </div>
      ) : null}
      {error ? (
        <div className="alert alert-error" role="alert">
          <CircleAlert size={17} /> <span>{error}</span>
        </div>
      ) : null}
      {warning ? (
        <div className="alert alert-warning" role="status">
          <TriangleAlert size={17} /> <span>{warning}</span>
        </div>
      ) : null}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      {icon ? <div className="empty-icon">{icon}</div> : null}
      <h3>{title}</h3>
      {children ? <p>{children}</p> : null}
      {action}
    </div>
  );
}

export function SectionHead({
  eyebrow,
  title,
  description,
  link,
}: {
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  link?: { href: string; label: string };
}) {
  return (
    <div className="section-head">
      <div>
        {eyebrow ? <span className="eyebrow">{eyebrow}</span> : null}
        <h2>{title}</h2>
        {description ? <p>{description}</p> : null}
      </div>
      {link ? (
        <Link href={link.href} className="link-arrow">
          {link.label} <ArrowRight size={15} />
        </Link>
      ) : null}
    </div>
  );
}

export function PageHead({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        {eyebrow ? <span className="eyebrow">{eyebrow}</span> : null}
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {actions ? <div className="page-head-actions">{actions}</div> : null}
    </div>
  );
}

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="back-link">
      <ArrowLeft size={14} /> {children}
    </Link>
  );
}

export type TabItem = { href: string; label: string; count?: number; active?: boolean };

export function Tabs({ tabs }: { tabs: TabItem[] }) {
  return (
    <div className="tabs" role="navigation">
      {tabs.map((tab) => (
        <Link key={tab.href + tab.label} href={tab.href} className={cn("tab", tab.active && "active")}>
          {tab.label}
          {tab.count !== undefined ? <span className="count">{tab.count}</span> : null}
        </Link>
      ))}
    </div>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  optional,
  children,
  className,
}: {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  optional?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("field", className)}>
      <label className="label" htmlFor={htmlFor}>
        <span>{label}</span>
        {optional ? <span className="opt">Optional</span> : null}
      </label>
      {children}
      {hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

export function InfoNote({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "warning" | "success" }) {
  const Icon = tone === "warning" ? TriangleAlert : tone === "success" ? Check : Info;
  return (
    <div className={cn("alert", `alert-${tone}`)}>
      <Icon size={17} />
      <div>{children}</div>
    </div>
  );
}

/** Five stars with the given rating filled in (rounded to the nearest star). */
export function Stars({ rating, size = 15 }: { rating: number; size?: number }) {
  const filled = Math.round(rating);
  return (
    <span className="stars" role="img" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={size} className={n <= filled ? "star-on" : "star-off"} aria-hidden="true" />
      ))}
    </span>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: "accent" | "lime";
}) {
  return (
    <div className={cn("stat-card", tone)}>
      <div className="stat-card-top">
        <span className="stat-label">{label}</span>
        {icon ? <span className="stat-icon">{icon}</span> : null}
      </div>
      <div className="stat-value">{value}</div>
      {hint ? <div className="stat-hint">{hint}</div> : null}
    </div>
  );
}

export function Pager({
  page,
  totalPages,
  buildHref,
}: {
  page: number;
  totalPages: number;
  buildHref: (page: number) => string;
}) {
  if (totalPages <= 1) return null;
  return (
    <div className="row-between mt-3">
      {page > 1 ? (
        <Link href={buildHref(page - 1)} className="btn btn-outline btn-sm">
          <ArrowLeft size={14} /> Previous
        </Link>
      ) : (
        <span />
      )}
      <span className="small muted">
        Page {page} of {totalPages}
      </span>
      {page < totalPages ? (
        <Link href={buildHref(page + 1)} className="btn btn-outline btn-sm">
          Next <ArrowRight size={14} />
        </Link>
      ) : (
        <span />
      )}
    </div>
  );
}

export function firstParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}
