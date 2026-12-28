import { describe, expect, it } from "vitest";
import { renderPrepTimelinePdf, timelineBlocks } from "@/lib/prep-timeline-pdf";
import { simulatePrepDay, type PrepSimCourt, type PrepSimDivisionInput } from "@/lib/prep-sim";

function courts(count: number): PrepSimCourt[] {
  return Array.from({ length: count }, (_, i) => ({ id: `c${i + 1}`, name: `Court ${i + 1}` }));
}

function div(over: Partial<PrepSimDivisionInput> = {}): PrepSimDivisionInput {
  const teamCount = over.teamCount ?? 4;
  return {
    id: "d1",
    name: "Mixed Doubles 3.5",
    format: "ROUND_ROBIN",
    startMinute: 480,
    matchMinutes: 25,
    teamCount,
    teams: Array.from({ length: teamCount }, (_, i) => ({ name: `Team ${i + 1}`, players: [] })),
    ...over,
  };
}

function pdfHeader(bytes: Uint8Array) {
  return Buffer.from(bytes.slice(0, 5)).toString("latin1");
}

describe("timeline block geometry", () => {
  it("gives each block its own width, not its distance from the start of the day", () => {
    const sim = simulatePrepDay({ dayStart: 480, courts: courts(1), divisions: [div({ teamCount: 3 })] });
    // Three rounds on one court: 8:00–8:25, 8:25–8:50, 8:50–9:15. Axis 8:00–9:15 = 75 minutes.
    const blocks = timelineBlocks(sim.slots, 480, 75);
    expect(blocks.map((b) => [b.left, b.width])).toEqual([
      [0, 25 / 75],
      [25 / 75, 25 / 75],
      [50 / 75, 25 / 75],
    ]);
    for (const b of blocks) expect(b.left + b.width).toBeLessThanOrEqual(1);
  });
});

describe("prep timeline PDF", () => {
  it("draws a day with a court grid and start times", async () => {
    const sim = simulatePrepDay({
      dayStart: 480,
      courts: courts(3),
      divisions: [
        div({ id: "men", name: "Men's Doubles 4.0 & Under", teamCount: 5 }),
        div({ id: "mixed", name: "Mixed Doubles 4.0 & Under", format: "POOL_PLAY", teamCount: 6 }),
      ],
    });
    const pdf = await renderPrepTimelinePdf({
      tournamentName: "Brooklyn Winter Open",
      clubName: "Baseline Athletic Club",
      day: "2027-01-16",
      sim,
      registered: { men: 5, mixed: 6 },
    });
    expect(pdfHeader(pdf)).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(2000);
    // The page count footer is drawn on every page; one page holds this small day.
    const text = Buffer.from(pdf).toString("latin1");
    expect(text).toContain("/Type /Page");
  });

  it("splits a long day over more than one page", async () => {
    const divisions = Array.from({ length: 4 }, (_, i) =>
      div({ id: `d${i + 1}`, name: `Division ${i + 1} with a long name`, teamCount: 6, format: "ROUND_ROBIN" }),
    );
    const sim = simulatePrepDay({ dayStart: 480, courts: courts(12), divisions });
    const pdf = await renderPrepTimelinePdf({
      tournamentName: "Long Day Open",
      clubName: "Baseline Athletic Club",
      day: "2027-01-17",
      sim,
      registered: { d1: 6, d2: 6, d3: 6, d4: 6 },
    });
    const text = Buffer.from(pdf).toString("latin1");
    const pages = text.match(/\/Type \/Page\b/g) ?? [];
    expect(pages.length).toBeGreaterThan(1);
    expect(pdfHeader(pdf)).toBe("%PDF-");
  });

  it("still makes a valid PDF when no court is ticked", async () => {
    const sim = simulatePrepDay({ dayStart: 480, courts: [], divisions: [div()] });
    const pdf = await renderPrepTimelinePdf({
      tournamentName: "Empty Day Open",
      clubName: "Baseline Athletic Club",
      day: "2027-01-16",
      sim,
      registered: { d1: 4 },
    });
    expect(pdfHeader(pdf)).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(800);
  });
});
