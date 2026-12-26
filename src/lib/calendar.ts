/**
 * Build iCalendar (RFC 5545) files for club calendars. Pure functions only, so they can be
 * tested without a server.
 */

export type CalendarEventInput = {
  /** Stable id for the event. Calendar apps use it to update an event instead of adding a copy. */
  uid: string;
  title: string;
  start: Date;
  end: Date;
  /** All-day events use dates only. Timed events are in UTC. */
  allDay: boolean;
  location?: string | null;
  description?: string | null;
  url?: string | null;
};

/** Escape text for use in a calendar text field. */
export function icsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/[\r\n]+/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function pad(value: number, size = 2): string {
  return String(value).padStart(size, "0");
}

/** UTC stamp like 20261226T153000Z. */
export function icsUtc(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

/** Date only stamp like 20261226, from the UTC date of the given time. */
export function icsDay(date: Date): string {
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

/** Break a long line into chunks of at most 75 bytes, as the calendar format requires. */
export function foldIcsLine(line: string, limit = 75): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= limit) return line;
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  let max = limit;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > max) {
      parts.push(current);
      current = char;
      bytes = size;
      max = limit - 1; // continuation lines start with a space
    } else {
      current += char;
      bytes += size;
    }
  }
  parts.push(current);
  return parts.join("\r\n ");
}

/** Build a full calendar file for a club. All-day events include the end date. */
export function buildIcs(calendarName: string, events: CalendarEventInput[], now = new Date()): string {
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ThirdShot//Club Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsText(calendarName)}`,
  ];

  for (const event of events) {
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${event.uid}`);
    lines.push(`DTSTAMP:${icsUtc(now)}`);
    if (event.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${icsDay(event.start)}`);
      // The calendar format treats the end date as exclusive, so add one day.
      lines.push(`DTEND;VALUE=DATE:${icsDay(addDays(event.end, 1))}`);
    } else {
      lines.push(`DTSTART:${icsUtc(event.start)}`);
      lines.push(`DTEND:${icsUtc(event.end)}`);
    }
    lines.push(`SUMMARY:${icsText(event.title)}`);
    if (event.location) lines.push(`LOCATION:${icsText(event.location)}`);
    if (event.description) lines.push(`DESCRIPTION:${icsText(event.description)}`);
    if (event.url) lines.push(`URL:${event.url}`);
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return `${lines.map((line) => foldIcsLine(line)).join("\r\n")}\r\n`;
}
