import { createHash } from "node:crypto";

/** UTC calendar day as YYYY-MM-DD. */
function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Daily visitor key for page view counts: a salted hash of the IP address and browser
 * string for one UTC day. The raw IP address and browser string are never stored, and the
 * key changes every day, so one visitor counts once per event page per day.
 */
export function visitorKey(ip: string | null | undefined, userAgent: string | null | undefined, day: string, salt = process.env.TRACK_SALT || "thirdshot-views"): string {
  return createHash("sha256").update(`${salt}|${day}|${ip || ""}|${userAgent || ""}`).digest("hex").slice(0, 32);
}

export { dayKey as trackingDay };
