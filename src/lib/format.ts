import { STATUS_LABELS } from "./constants";

export { teamDisplayName } from "./team-utils";

export function cn(...values: Array<string | false | null | undefined>) {
  return values.filter(Boolean).join(" ");
}

export function money(cents: number, opts: { exact?: boolean } = {}) {
  const value = cents / 100;
  const whole = Math.abs(cents % 100) === 0;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: opts.exact || !whole ? 2 : 0,
    maximumFractionDigits: opts.exact || !whole ? 2 : 0,
  }).format(value);
}

export function compactMoney(cents: number) {
  if (cents === 0) return "Free";
  return `$${Math.round(cents / 100).toLocaleString("en-US")}`;
}

const DATE_TZ = "UTC";

export function fmtDate(
  date: Date | string,
  style: "short" | "long" | "day" | "monthDay" | "weekday" | "month" = "short",
) {
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "—";
  const options: Intl.DateTimeFormatOptions =
    style === "long"
      ? { weekday: "short", month: "long", day: "numeric", year: "numeric", timeZone: DATE_TZ }
      : style === "day"
        ? { weekday: "short", month: "short", day: "numeric", timeZone: DATE_TZ }
        : style === "monthDay"
          ? { month: "short", day: "numeric", timeZone: DATE_TZ }
          : style === "weekday"
            ? { weekday: "short", timeZone: DATE_TZ }
            : style === "month"
              ? { month: "long", year: "numeric", timeZone: DATE_TZ }
              : { month: "short", day: "numeric", year: "numeric", timeZone: DATE_TZ };
  return new Intl.DateTimeFormat("en-US", options).format(d);
}

export function fmtTime(date: Date | string, time?: string | null) {
  if (time) {
    const [h, m] = time.split(":").map(Number);
    if (Number.isFinite(h)) {
      const suffix = h >= 12 ? "PM" : "AM";
      const hour = h % 12 === 0 ? 12 : h % 12;
      return `${hour}:${String(m || 0).padStart(2, "0")} ${suffix}`;
    }
  }
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: DATE_TZ }).format(d);
}

export function fmtDateTime(date: Date | string) {
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "—";
  return `${fmtDate(d, "monthDay")} · ${fmtTime(d)}`;
}

export function fmtDateRange(start: Date | string, end: Date | string) {
  const a = typeof start === "string" ? new Date(start) : start;
  const b = typeof end === "string" ? new Date(end) : end;
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return "—";
  const dayA = a.getUTCDate();
  const dayB = b.getUTCDate();
  const monthA = a.getUTCMonth();
  const monthB = b.getUTCMonth();
  const yearA = a.getUTCFullYear();
  const yearB = b.getUTCFullYear();
  const monthShort = (d: Date) => new Intl.DateTimeFormat("en-US", { month: "short", timeZone: DATE_TZ }).format(d);
  const monthLong = (d: Date) => new Intl.DateTimeFormat("en-US", { month: "long", timeZone: DATE_TZ }).format(d);
  const weekday = (d: Date) => new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: DATE_TZ }).format(d);

  if (yearA === yearB && monthA === monthB && dayA === dayB) {
    return `${weekday(a)}, ${monthLong(a)} ${dayA}, ${yearA}`;
  }
  if (yearA === yearB && monthA === monthB) {
    return `${weekday(a)}, ${monthLong(a)} ${dayA}–${dayB}, ${yearA}`;
  }
  if (yearA === yearB) {
    return `${monthShort(a)} ${dayA} – ${monthShort(b)} ${dayB}, ${yearB}`;
  }
  return `${monthShort(a)} ${dayA}, ${yearA} – ${monthShort(b)} ${dayB}, ${yearB}`;
}

export function fmtDateRangeCompact(start: Date | string, end: Date | string) {
  const a = typeof start === "string" ? new Date(start) : start;
  const b = typeof end === "string" ? new Date(end) : end;
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return "—";
  if (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  ) {
    return fmtDate(a, "day");
  }
  const sameYear = a.getUTCFullYear() === b.getUTCFullYear();
  return sameYear
    ? `${fmtDate(a, "monthDay")} – ${fmtDate(b, "monthDay")}, ${b.getUTCFullYear()}`
    : `${fmtDate(a, "monthDay")}, ${a.getUTCFullYear()} – ${fmtDate(b, "monthDay")}, ${b.getUTCFullYear()}`;
}

export function toDateInput(date: Date | string | null | undefined) {
  if (!date) return "";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

export function toDateTimeInput(date: Date | string | null | undefined) {
  if (!date) return "";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 16);
}

export function initials(first?: string | null, last?: string | null) {
  return `${(first || "?").trim().charAt(0)}${(last || "").trim().charAt(0)}`.toUpperCase() || "?";
}

export function fullName(person?: { firstName?: string | null; lastName?: string | null } | null) {
  if (!person) return "Unknown player";
  return `${person.firstName || ""} ${person.lastName || ""}`.trim() || "Unknown player";
}

export function slugify(value: string) {
  const base = value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 60);
  return base || "item";
}

export function label(value?: string | null) {
  if (!value) return "—";
  return STATUS_LABELS[value] ?? value.replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

export function leagueFormatLabel(format: string, teamSize?: number | null) {
  if (format === "SINGLES") return "Singles league";
  if (format === "INTER_CLUB") return "Inter-club league";
  if (format === "ROUND_ROBIN") return teamSize === 1 ? "Singles league" : "Fixed-team league";
  return "Fixed-team league";
}

/** Knockout round name from how many teams enter that round ("Round of 32", "Round of 16", ...). */
function knockoutRoundName(round: number, totalRounds: number) {
  const teams = 2 ** (totalRounds - round + 1);
  if (teams <= 2) return "Final";
  if (teams === 4) return "Semifinals";
  if (teams === 8) return "Quarterfinals";
  return `Round of ${teams}`;
}

export function roundTitle(bracketType: string, round: number, totalRounds: number) {
  if (bracketType === "WINNERS" || bracketType === "PLAYOFF") return knockoutRoundName(round, totalRounds);
  if (bracketType === "LOSERS") return `Losers round ${round}`;
  if (bracketType === "GRAND_FINAL") return "Grand final";
  if (bracketType === "GRAND_FINAL_RESET") return "Reset match";
  if (bracketType === "BRONZE") return "Bronze match";
  if (bracketType === "ROUND_ROBIN" || bracketType === "POOL") return `Round ${round}`;
  return `Round ${round}`;
}

type TeamLike = {
  name?: string | null;
  members?: Array<{ user?: { firstName?: string | null; lastName?: string | null } | null }> | null;
} | null | undefined;

export function teamName(team: TeamLike): string {
  if (!team) return "TBD";
  if (team.name && team.name.trim()) return team.name.trim();
  const names = (team.members || [])
    .map((m) => m.user?.lastName || m.user?.firstName || "")
    .filter(Boolean);
  if (names.length === 0) return "TBD";
  if (names.length === 1) return names[0];
  return `${names[0]} / ${names[names.length - 1]}`;
}

export function teamFullName(team: TeamLike): string {
  if (!team) return "TBD";
  const names = (team.members || [])
    .map((m) => fullName(m.user))
    .filter((n) => n && n !== "Unknown player");
  return names.join(" / ") || team.name || "TBD";
}

export function timeAgo(date: Date | string) {
  const d = typeof date === "string" ? new Date(date) : date;
  const seconds = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (seconds < 60) return "Just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return fmtDate(d, "short");
}

export function pct(value: number) {
  return `${Math.round(value)}%`;
}

/** Point difference as a share of all points in the games: 44–8 gives "+69.2%". */
export function diffPct(pointsFor: number, pointsAgainst: number) {
  const total = pointsFor + pointsAgainst;
  if (total === 0) return "—";
  const rounded = Math.round(((pointsFor - pointsAgainst) / total) * 1000) / 10 || 0;
  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(1)}%`;
}

export function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function toneForStatus(status?: string | null): "green" | "lime" | "amber" | "red" | "blue" | "neutral" {
  switch (status) {
    case "PUBLISHED":
    case "OPEN":
    case "CONFIRMED":
    case "PAID":
    case "ACTIVE":
    case "COMPLETED":
      return "green";
    case "IN_PROGRESS":
    case "PENDING":
    case "PENDING_PAYMENT":
    case "WAITLISTED":
      return "amber";
    case "APPLIED":
      return "blue";
    case "CANCELLED":
    case "DECLINED":
    case "FAILED":
    case "PAST_DUE":
    case "MAINTENANCE":
    case "CLOSED":
      return "red";
    case "REGISTRATION_CLOSED":
    case "INVITED":
      return "blue";
    case "REFUNDED":
      return "neutral";
    default:
      return "neutral";
  }
}

export function parseDateOnly(value: string): Date | null {
  if (!value) return null;
  const d = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function parseDateTime(value: string): Date | null {
  if (!value) return null;
  const d = new Date(value.length === 16 ? `${value}:00.000Z` : value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function addDays(date: Date, days: number) {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

export function addMonths(date: Date, months: number) {
  const d = new Date(date);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}
