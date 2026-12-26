import { describe, expect, it } from "vitest";
import { buildIcs, foldIcsLine, icsDay, icsText, icsUtc, type CalendarEventInput } from "@/lib/calendar";

describe("calendar text and dates", () => {
  it("escapes commas, semicolons, backslashes and line breaks", () => {
    expect(icsText("Open play, social; and more")).toBe("Open play\\, social\\; and more");
    expect(icsText("Line one\nLine two")).toBe("Line one\\nLine two");
    expect(icsText("C:\\temp")).toBe("C:\\\\temp");
  });

  it("writes UTC times and date-only stamps", () => {
    expect(icsUtc(new Date("2026-12-26T15:30:05Z"))).toBe("20261226T153005Z");
    expect(icsDay(new Date("2026-12-26T00:00:00Z"))).toBe("20261226");
  });
});

describe("foldIcsLine", () => {
  it("leaves short lines alone and folds long lines under 75 bytes", () => {
    expect(foldIcsLine("SUMMARY:Quick match")).toBe("SUMMARY:Quick match");
    const long = `DESCRIPTION:${"x".repeat(200)}`;
    const folded = foldIcsLine(long);
    const parts = folded.split("\r\n");
    expect(parts.length).toBeGreaterThan(2);
    for (const part of parts) expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    expect(parts.slice(1).every((part) => part.startsWith(" "))).toBe(true);
    expect(folded.replace(/\r\n /g, "")).toBe(long);
  });
});

describe("buildIcs", () => {
  const now = new Date("2026-12-26T12:00:00Z");
  const events: CalendarEventInput[] = [
    {
      uid: "event-1@thirdshot.app",
      title: "Friday Night Social, Doubles",
      start: new Date("2026-12-26T18:00:00Z"),
      end: new Date("2026-12-26T21:00:00Z"),
      allDay: false,
      location: "Baseline Athletic Club",
      description: "Bring a paddle.",
      url: "https://example.com/events/1",
    },
    {
      uid: "tournament-2@thirdshot.app",
      title: "Winter Open",
      start: new Date("2027-01-09T00:00:00Z"),
      end: new Date("2027-01-10T00:00:00Z"),
      allDay: true,
    },
  ];

  it("writes a valid calendar with both events", () => {
    const ics = buildIcs("Baseline Athletic Club · ThirdShot", events, now);
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("X-WR-CALNAME:Baseline Athletic Club · ThirdShot");
    expect(ics).toContain("UID:event-1@thirdshot.app");
    expect(ics).toContain("DTSTAMP:20261226T120000Z");
    expect(ics).toContain("DTSTART:20261226T180000Z");
    expect(ics).toContain("DTEND:20261226T210000Z");
    expect(ics).toContain("SUMMARY:Friday Night Social\\, Doubles");
    expect(ics).toContain("LOCATION:Baseline Athletic Club");
    expect(ics).toContain("URL:https://example.com/events/1");
    expect((ics.match(/BEGIN:VEVENT/g) ?? []).length).toBe(2);
  });

  it("writes all-day events with an exclusive end date", () => {
    const ics = buildIcs("Club", events, now);
    expect(ics).toContain("DTSTART;VALUE=DATE:20270109");
    expect(ics).toContain("DTEND;VALUE=DATE:20270111");
  });

  it("writes an empty calendar when there are no events", () => {
    const ics = buildIcs("Club", [], now);
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).not.toContain("BEGIN:VEVENT");
    expect(ics).toContain("END:VCALENDAR");
  });
});
