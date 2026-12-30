import { readFileSync } from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import { fmtDate } from "./format";
import { fmtClock, fmtLength, type PrepSimResult, type PrepSimSlot } from "./prep-sim";

// Landscape US Letter page for the timeline grid.
const PAGE_W = 792;
const PAGE_H = 612;
const MARGIN = 40;
const CONTENT_W = PAGE_W - MARGIN * 2;
const BOTTOM = PAGE_H - 44;

const INK = "#1c2620";
const MUTED = "#66736b";
const LINE = "#deded4";
const TRACK = "#f6f6f2";

// Same colours as the timeline on screen: fill for the block, dot for the legend chip.
const DIV_COLORS = [
  { fill: "#dcefe4", dot: "#2f7d5b" },
  { fill: "#fbe1eb", dot: "#c2457a" },
  { fill: "#e0eafa", dot: "#3b66c4" },
  { fill: "#fcefd2", dot: "#b5820b" },
  { fill: "#ebe4fa", dot: "#6d4fc4" },
  { fill: "#d9f1ef", dot: "#1f8a86" },
  { fill: "#fde5d6", dot: "#c4622a" },
  { fill: "#ecf3d3", dot: "#6d8a1f" },
];

// Noto Sans SC (SIL Open Font License 1.1) covers Latin, Cyrillic and CJK text, like the receipt PDF.
const FONT_DIR = path.join(process.cwd(), "src", "lib", "fonts");
const FONT_FILES = { regular: "NotoSansSC-Regular.otf", bold: "NotoSansSC-Bold.otf" } as const;

let fontCache: { regular: Buffer; bold: Buffer } | null = null;
function loadFonts() {
  if (!fontCache) {
    fontCache = {
      regular: readFileSync(path.join(FONT_DIR, FONT_FILES.regular)),
      bold: readFileSync(path.join(FONT_DIR, FONT_FILES.bold)),
    };
  }
  return fontCache;
}

/**
 * Left edge and width of each block as a share (0–1) of the track, measured from axisStart.
 * Pure geometry, so the tests can check block widths without reading the PDF.
 */
export function timelineBlocks(
  slots: PrepSimSlot[],
  axisStart: number,
  span: number,
): Array<{ key: string; left: number; width: number }> {
  return slots.map((s) => ({
    key: s.key,
    left: (s.startMinute - axisStart) / span,
    width: (s.endMinute - s.startMinute) / span,
  }));
}

export type PrepTimelinePdfInput = {
  tournamentName: string;
  clubName: string;
  /** "YYYY-MM-DD" of the simulated day. */
  day: string;
  sim: PrepSimResult;
  /** Registered (active, in-event) teams per division id, for the Start times table. */
  registered: Record<string, number>;
};

/** Build the Prep Wizard timeline PDF: court grid for the day, legend and the start-times table. */
export async function renderPrepTimelinePdf(input: PrepTimelinePdfInput): Promise<Uint8Array> {
  const { sim, day } = input;
  const fonts = loadFonts();
  const dayLong = fmtDate(`${day}T00:00:00.000Z`, "long");

  const doc = new PDFDocument({
    size: [PAGE_W, PAGE_H],
    margin: MARGIN,
    autoFirstPage: false,
    bufferPages: true,
    info: {
      Title: `Timeline — ${input.tournamentName}`,
      Author: "ThirdShot",
      Creator: "ThirdShot",
      Producer: "ThirdShot",
    },
  });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  doc.registerFont("regular", fonts.regular);
  doc.registerFont("bold", fonts.bold);

  let y = MARGIN;
  const newPage = () => {
    doc.addPage({ size: [PAGE_W, PAGE_H], margin: MARGIN });
    y = MARGIN;
  };
  const ensure = (height: number) => {
    if (y + height > BOTTOM) newPage();
  };
  const text = (
    value: string,
    x: number,
    top: number,
    size: number,
    opts: { bold?: boolean; color?: string; align?: "right" | "center"; width?: number } = {},
  ) => {
    if (!value) return;
    doc.font(opts.bold ? "bold" : "regular").fontSize(size).fillColor(opts.color ?? INK);
    let drawX = x;
    if (opts.align && opts.width != null) {
      const spare = opts.width - doc.widthOfString(value);
      drawX = x + (opts.align === "right" ? spare : spare / 2);
    }
    doc.text(value, drawX, top, { lineBreak: false });
  };
  /** Cut a long label with "…" so it never runs past maxWidth. */
  const fit = (value: string, maxWidth: number, size: number, bold = false) => {
    doc.font(bold ? "bold" : "regular").fontSize(size);
    if (doc.widthOfString(value) <= maxWidth) return value;
    let cut = Array.from(value);
    while (cut.length > 1 && doc.widthOfString(`${cut.join("")}…`) > maxWidth) cut = cut.slice(0, -1);
    return `${cut.join("")}…`;
  };
  const hRule = (top: number, color: string = LINE) => {
    doc.moveTo(MARGIN, top).lineTo(PAGE_W - MARGIN, top).lineWidth(0.6).strokeColor(color).stroke();
  };

  /* --------------------------------- Header -------------------------------- */

  newPage();
  text("THIRDSHOT · EVENT PLANNER · TIMELINE", MARGIN, y, 7.5, { bold: true, color: MUTED });
  y += 13;
  text(fit(input.tournamentName, CONTENT_W, 17, true), MARGIN, y, 17, { bold: true });
  y += 23;
  text(fit(`${input.clubName} · ${dayLong}`, CONTENT_W, 9), MARGIN, y, 9, { color: MUTED });
  y += 15;
  const courtCount = sim.courts.length;
  const summary = `Day starts ${fmtClock(sim.dayStart)} · ${courtCount} court${courtCount === 1 ? "" : "s"} · ${sim.totalMatches} match${sim.totalMatches === 1 ? "" : "es"}`;
  text(summary, MARGIN, y, 10, { bold: true });
  y += 15;
  hRule(y);
  y += 10;

  /* -------------------------------- Timeline ------------------------------- */

  const labelW = 74;
  const trackX = MARGIN + labelW + 8;
  const trackW = PAGE_W - MARGIN - trackX;
  const pct = (minute: number, axisStart: number, span: number) => (minute - axisStart) / span;

  if (courtCount === 0 || sim.totalMatches === 0) {
    text("No matches to show for this day. Each division needs at least 2 teams, and at least one court must be ticked.", MARGIN, y, 9, {
      color: MUTED,
    });
    y += 18;
  } else {
    const firstStart = sim.startMinute ?? sim.dayStart;
    const lastEnd = sim.endMinute ?? sim.dayStart + 60;
    const axisStart = Math.floor(Math.min(sim.dayStart, firstStart) / 15) * 15;
    const axisEnd = Math.max(axisStart + 60, Math.ceil(lastEnd / 15) * 15);
    const span = axisEnd - axisStart;
    const tickStep = [15, 30, 60, 120, 240].find((step) => step * (trackW / span) >= 40) ?? 240;
    const ticks: number[] = [];
    for (let t = Math.ceil(axisStart / tickStep) * tickStep; t <= axisEnd; t += tickStep) ticks.push(t);

    const geometry = new Map(timelineBlocks(sim.slots, axisStart, span).map((b) => [b.key, b]));

    const drawRuler = () => {
      ticks.forEach((t, i) => {
        const tx = trackX + pct(t, axisStart, span) * trackW;
        if (i === 0) text(fmtClock(t), tx, y, 6.5, { color: MUTED });
        else if (i === ticks.length - 1 && t === axisEnd) text(fmtClock(t), tx, y, 6.5, { color: MUTED, align: "right", width: 0 });
        else text(fmtClock(t), tx, y, 6.5, { color: MUTED, align: "center", width: 0 });
      });
      y += 12;
    };

    const rowH = 24;
    const gap = 4;
    const trackH = 20;
    drawRuler();
    for (const court of sim.courts) {
      const slots = sim.slots.filter((s) => s.courtId === court.id);
      if (y + rowH > BOTTOM) {
        newPage();
        text("TIMELINE (CONTINUED)", MARGIN, y, 7.5, { bold: true, color: MUTED });
        y += 12;
        drawRuler();
      }
      text(fit(court.name, labelW, 8, true), MARGIN, y + 2, 8, { bold: true });
      text(`${slots.length} match${slots.length === 1 ? "" : "es"}`, MARGIN, y + 11, 6.5, { color: MUTED });

      doc.roundedRect(trackX, y, trackW, trackH, 4).fillColor(TRACK).fill();
      doc.roundedRect(trackX, y, trackW, trackH, 4).lineWidth(0.5).strokeColor(LINE).stroke();
      for (const s of slots) {
        const g = geometry.get(s.key)!;
        const bx = trackX + g.left * trackW;
        const bw = Math.max(2, g.width * trackW);
        const color = DIV_COLORS[s.divisionIndex % DIV_COLORS.length]!;
        // 2pt gap between blocks: inset each block by 1pt on both sides. No bar on the left edge.
        const fillW = Math.max(1.5, bw - 2);
        doc.roundedRect(bx + 1, y + 2, fillW, trackH - 4, 3).fillColor(color.fill).fill();
        doc.roundedRect(bx + 1, y + 2, fillW, trackH - 4, 3).lineWidth(0.4).strokeColor("#c9d2c7").stroke();
        doc.save();
        doc.rect(bx + 1, y + 2, fillW, trackH - 4).clip();
        text(s.code, bx + 4, y + 6.5, 6.5, { bold: true, color: INK });
        doc.restore();
      }
      y += rowH + gap;
    }

    // Legend: one chip per division with matches, wrapped across lines.
    const legend = sim.divisions.filter((d) => d.matches > 0);
    if (legend.length > 0) {
      ensure(16);
      y += 4;
      let lx = MARGIN;
      for (const d of legend) {
        const label = d.divisionName;
        doc.font("regular").fontSize(8);
        const w = doc.widthOfString(label);
        if (lx > MARGIN && lx + 12 + w > PAGE_W - MARGIN) {
          lx = MARGIN;
          y += 12;
          ensure(12);
        }
        const color = DIV_COLORS[d.divisionIndex % DIV_COLORS.length]!;
        doc.roundedRect(lx, y + 1, 8, 8, 2).fillColor(color.dot).fill();
        text(label, lx + 12, y, 8, { color: INK });
        lx += 12 + w + 14;
      }
      y += 16;
    }
  }

  /* ------------------------------ Start times ------------------------------ */

  ensure(40);
  y += 6;
  hRule(y);
  y += 10;
  text("Start times", MARGIN, y, 11, { bold: true });
  y += 17;

  const columns = [
    { label: "Division", x: MARGIN, width: 236, align: "left" as const },
    { label: "Start", x: 288, width: 66, align: "left" as const },
    { label: "Est. end", x: 362, width: 66, align: "left" as const },
    { label: "Registered", x: 442, width: 70, align: "right" as const },
    { label: "Simulated", x: 522, width: 66, align: "right" as const },
    { label: "Matches", x: 600, width: 60, align: "right" as const },
    { label: "Length", x: 676, width: 76, align: "right" as const },
  ];
  const drawTableHead = () => {
    for (const c of columns) {
      const x = c.align === "right" ? c.x + c.width : c.x;
      text(c.label.toUpperCase(), x, y, 7, { bold: true, color: MUTED, align: c.align === "right" ? "right" : undefined, width: c.align === "right" ? 0 : undefined });
    }
    y += 11;
    hRule(y);
    y += 5;
  };
  drawTableHead();
  for (const d of sim.divisions) {
    if (y + 14 > BOTTOM) {
      newPage();
      text("START TIMES (CONTINUED)", MARGIN, y, 7.5, { bold: true, color: MUTED });
      y += 12;
      drawTableHead();
    }
    const hasStart = d.startMinute != null && d.endMinute != null;
    const cells: Array<{ c: (typeof columns)[number]; value: string; bold?: boolean; muted?: boolean }> = [
      { c: columns[0]!, value: fit(d.divisionName, columns[0]!.width, 8.5, true), bold: true },
      { c: columns[1]!, value: hasStart ? fmtClock(d.startMinute!) : "—", bold: hasStart, muted: !hasStart },
      { c: columns[2]!, value: hasStart ? fmtClock(d.endMinute!) : "—", muted: !hasStart },
      { c: columns[3]!, value: String(input.registered[d.divisionId] ?? 0) },
      { c: columns[4]!, value: String(d.teamCount) },
      { c: columns[5]!, value: String(d.matches) },
      { c: columns[6]!, value: hasStart ? fmtLength(d.endMinute! - d.startMinute!) : "—", muted: !hasStart },
    ];
    for (const cell of cells) {
      const right = cell.c.align === "right";
      text(cell.value, right ? cell.c.x + cell.c.width : cell.c.x, y, 8.5, {
        bold: cell.bold,
        color: cell.muted ? MUTED : INK,
        align: right ? "right" : undefined,
        width: right ? 0 : undefined,
      });
    }
    y += 13;
    hRule(y);
    y += 5;
  }

  ensure(16);
  y += 4;
  text("Times are estimates and subject to change.", MARGIN, y, 7.5, { color: MUTED });

  /* -------------------------------- Footer --------------------------------- */

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    text(`ThirdShot · Event Planner · ${fit(input.tournamentName, 420, 7)}`, MARGIN, PAGE_H - 24, 7, { color: MUTED });
    const label = `Page ${i - range.start + 1} of ${range.count}`;
    doc.font("regular").fontSize(7);
    text(label, PAGE_W - MARGIN - doc.widthOfString(label), PAGE_H - 24, 7, { color: MUTED });
  }

  doc.end();
  return new Uint8Array(await finished);
}
