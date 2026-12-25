import { readFileSync } from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import fontkit from "fontkit";
import { fmtDateTime, fullName, money } from "./format";
import { paymentBreakdown } from "./pricing";
import type { Receipt } from "./receipts";

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 48;
const CONTENT_W = PAGE_W - MARGIN * 2;
const BOTTOM_LIMIT = PAGE_H - 60;
const FOOTER_TOP = PAGE_H - 28;

const INK = "#1c2620";
const MUTED = "#66736b";
const LINE = "#deded4";
const GREEN = "#1a6b3b";
const SOFT = "#f6f6f2";
const BADGE = "#eef3ee";

// Noto Sans SC (SIL Open Font License 1.1) covers Latin, Cyrillic and CJK text.
// pdfkit embeds only the glyphs used in each PDF, so the file stays small.
const FONT_DIR = path.join(process.cwd(), "src", "lib", "fonts");
const FONT_FILES = { regular: "NotoSansSC-Regular.otf", bold: "NotoSansSC-Bold.otf" } as const;

type FontName = keyof typeof FONT_FILES;
type LoadedFonts = { regular: Buffer; bold: Buffer; supported: Set<number> | null };

let fontCache: LoadedFonts | null = null;
let activeSupported: Set<number> | null = null;

/** Read the fonts once per server process, plus the set of characters they can draw. */
function loadFonts(): LoadedFonts {
  if (fontCache) return fontCache;
  const regular = readFileSync(path.join(FONT_DIR, FONT_FILES.regular));
  const bold = readFileSync(path.join(FONT_DIR, FONT_FILES.bold));
  let supported: Set<number> | null = null;
  try {
    const parsed = fontkit.create(regular) as unknown as { characterSet?: number[] };
    if (Array.isArray(parsed.characterSet)) supported = new Set(parsed.characterSet);
  } catch {
    // If the font coverage cannot be read, keep every character.
    supported = null;
  }
  fontCache = { regular, bold, supported };
  return fontCache;
}

/**
 * Keep newlines and only the characters the embedded font can draw
 * (for example, emoji are dropped), so no empty boxes appear on the receipt.
 */
function cleanText(input: string | null | undefined): string {
  const text = String(input ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, " ");
  if (!activeSupported) return text;
  let out = "";
  for (const ch of text) {
    if (ch === "\n" || activeSupported.has(ch.codePointAt(0) as number)) out += ch;
  }
  return out;
}

type TextOpts = {
  size?: number;
  bold?: boolean;
  color?: string;
  lineHeight?: number;
  gapAfter?: number;
};

type TableRow = { label: string; value: string; bold?: boolean; green?: boolean; borderTop?: boolean };

type Cell = { label: string; lines: Array<{ text: string; bold?: boolean }> };

type BoxPart = { text: string; size: number; bold?: boolean; color?: string };

class ReceiptWriter {
  private y = MARGIN;

  constructor(private readonly doc: PDFKit.PDFDocument) {
    const fonts = loadFonts();
    this.doc.registerFont("regular", fonts.regular);
    this.doc.registerFont("bold", fonts.bold);
    this.addPage();
  }

  private addPage() {
    this.doc.addPage({ size: [PAGE_W, PAGE_H], margin: MARGIN });
    this.y = MARGIN;
  }

  private startPageIfNeeded(height: number) {
    if (this.y + height > BOTTOM_LIMIT) this.addPage();
  }

  private widthOf(text: string, size: number, bold: boolean): number {
    this.doc.font(bold ? "bold" : "regular").fontSize(size);
    return this.doc.widthOfString(text);
  }

  private wrap(text: string, size: number, maxWidth: number, bold = false): string[] {
    const widthOf = (s: string) => this.widthOf(s, size, bold);
    const lines: string[] = [];
    for (const para of cleanText(text).split("\n")) {
      if (!para.trim()) {
        lines.push("");
        continue;
      }
      let current = "";
      for (const word of para.trim().split(/\s+/)) {
        const candidate = current ? `${current} ${word}` : word;
        if (widthOf(candidate) <= maxWidth) {
          current = candidate;
          continue;
        }
        if (current) lines.push(current);
        // Break a word that is longer than one line, character by character (safe for any script).
        let rest = Array.from(word);
        while (rest.length > 0 && widthOf(rest.join("")) > maxWidth) {
          let cut = rest.length - 1;
          while (cut > 1 && widthOf(rest.slice(0, cut).join("")) > maxWidth) cut -= 1;
          lines.push(rest.slice(0, cut).join(""));
          rest = rest.slice(cut);
        }
        current = rest.join("");
      }
      if (current) lines.push(current);
    }
    return lines.length > 0 ? lines : [""];
  }

  private drawLine(
    text: string,
    x: number,
    top: number,
    size: number,
    opts: { bold?: boolean; color?: string; align?: "right" | "center"; width?: number } = {},
  ) {
    if (!text) return;
    this.doc.font(opts.bold ? "bold" : "regular").fontSize(size).fillColor(opts.color ?? INK);
    let drawX = x;
    if (opts.align && opts.width != null) {
      const spare = opts.width - this.doc.widthOfString(text);
      drawX = x + (opts.align === "right" ? spare : spare / 2);
    }
    this.doc.text(text, drawX, top, { lineBreak: false });
  }

  private hRule(top: number, thickness = 0.7, color: string = LINE) {
    this.doc.moveTo(MARGIN, top).lineTo(PAGE_W - MARGIN, top).lineWidth(thickness).strokeColor(color).stroke();
  }

  header(title: string, reference: string, status: string) {
    this.drawLine("THIRDSHOT RECEIPT", MARGIN, this.y, 7.5, { bold: true, color: MUTED });
    this.y += 13;
    for (const line of this.wrap(title, 20, CONTENT_W, true)) {
      this.drawLine(line, MARGIN, this.y, 20, { bold: true });
      this.y += 25;
    }
    this.y += 3;

    const refText = cleanText(`Reference ${reference} ·`);
    this.drawLine(refText, MARGIN, this.y, 10, { color: MUTED });
    const badgeX = MARGIN + this.widthOf(refText, 10, false) + 6;
    const badgeText = cleanText(status);
    const badgeSize = 8;
    const badgeW = this.widthOf(badgeText, badgeSize, true) + 15;
    const badgeH = 16;
    const badgeTop = this.y - 2;
    this.doc.rect(badgeX, badgeTop, badgeW, badgeH).fill(BADGE);
    this.drawLine(badgeText, badgeX + 7.5, badgeTop + 2.5, badgeSize, { bold: true });
    this.y += 22;
  }

  grid(cells: Cell[]) {
    const gap = 22;
    const colW = (CONTENT_W - gap) / 2;
    const size = 9.5;
    const lh = Math.round(size * 1.38 * 10) / 10;
    for (let i = 0; i < cells.length; i += 2) {
      const parts = cells.slice(i, i + 2).map((cell) => ({
        cell,
        lines: cell.lines.map((line) => ({
          ...line,
          wrapped: this.wrap(line.text, line.bold ? 10 : size, colW, !!line.bold),
        })),
      }));
      const height = Math.max(
        ...parts.map((p) => 14 + p.lines.reduce((sum, l) => sum + l.wrapped.length * (l.bold ? 14 : lh), 0)),
      );
      this.startPageIfNeeded(height + 12);
      const top = this.y;
      parts.forEach((p, idx) => {
        const x = MARGIN + idx * (colW + gap);
        this.drawLine(p.cell.label.toUpperCase(), x, top, 7.5, { bold: true, color: MUTED });
        let cy = top + 13;
        for (const l of p.lines) {
          const lSize = l.bold ? 10 : size;
          const lLh = l.bold ? 14 : lh;
          for (const wl of l.wrapped) {
            this.drawLine(wl, x, cy, lSize, { bold: l.bold });
            cy += lLh;
          }
        }
      });
      this.y = top + height + 10;
    }
  }

  section(title: string) {
    this.startPageIfNeeded(46);
    this.y += 12;
    this.hRule(this.y, 0.7, LINE);
    this.y += 12;
    this.drawLine(title, MARGIN, this.y, 12, { bold: true });
    this.y += 20;
  }

  eyebrow(text: string) {
    this.startPageIfNeeded(15);
    this.y += 2;
    this.drawLine(text.toUpperCase(), MARGIN, this.y, 7.5, { bold: true, color: MUTED });
    this.y += 12;
  }

  text(text: string, opts: TextOpts = {}) {
    const size = opts.size ?? 10;
    const lh = Math.round(size * (opts.lineHeight ?? 1.4) * 10) / 10;
    for (const line of this.wrap(text, size, CONTENT_W, !!opts.bold)) {
      this.startPageIfNeeded(lh + 3);
      this.drawLine(line, MARGIN, this.y, size, { bold: opts.bold, color: opts.color });
      this.y += lh;
    }
    if (opts.gapAfter) this.y += opts.gapAfter;
  }

  spacer(height: number) {
    this.y += height;
  }

  table(rows: TableRow[]) {
    const size = 9.5;
    const lh = Math.round(size * 1.4 * 10) / 10;
    rows.forEach((r, index) => {
      const left = this.wrap(r.label, size, CONTENT_W * 0.66, !!r.bold);
      const right = this.wrap(r.value, size, CONTENT_W * 0.32, !!r.bold);
      const count = Math.max(left.length, right.length);
      const rowH = count * lh + 14;
      this.startPageIfNeeded(rowH + (r.borderTop ? 10 : 0));
      if (r.borderTop) {
        this.y += 5;
        this.hRule(this.y, 1.2, INK);
        this.y += 6;
      }
      const top = this.y;
      left.forEach((line, i) => this.drawLine(line, MARGIN, top + i * lh, size, { bold: r.bold }));
      right.forEach((line, i) =>
        this.drawLine(line, MARGIN, top + i * lh, size, {
          bold: r.bold,
          color: r.green ? GREEN : INK,
          align: "right",
          width: CONTENT_W,
        }),
      );
      this.y = top + count * lh + 7;
      // A row that starts with a strong top rule draws its own divider.
      if (!rows[index + 1]?.borderTop) this.hRule(this.y, 0.7, LINE);
      this.y += 2;
    });
  }

  box(parts: BoxPart[]) {
    const padX = 11;
    const padY = 8;
    const innerW = CONTENT_W - padX * 2;
    const rendered = parts.map((p) => ({
      ...p,
      lh: Math.round(p.size * 1.42 * 10) / 10,
      lines: this.wrap(p.text, p.size, innerW, !!p.bold),
    }));
    const contentH = rendered.reduce((sum, p) => sum + p.lines.length * p.lh, 0);
    const boxH = contentH + padY * 2;
    this.startPageIfNeeded(boxH + 4);
    this.doc.rect(MARGIN, this.y, CONTENT_W, boxH).fill(SOFT);
    let top = this.y + padY;
    for (const p of rendered) {
      for (const line of p.lines) {
        this.drawLine(line, MARGIN + padX, top, p.size, { bold: p.bold, color: p.color });
        top += p.lh;
      }
    }
    this.y += boxH;
  }

  finish(reference: string) {
    const range = this.doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      this.doc.switchToPage(i);
      this.doc.page.margins.bottom = 0;
      const label = `Page ${i - range.start + 1} of ${range.count}`;
      this.drawLine(cleanText(`ThirdShot receipt · ${reference}`), MARGIN, FOOTER_TOP, 8, { color: MUTED });
      this.drawLine(label, PAGE_W - MARGIN - this.widthOf(label, 8, false), FOOTER_TOP, 8, { color: MUTED });
    }
  }
}

/** Build a PDF receipt on the server from the same payment record as the receipt page. */
export async function renderReceiptPdf(receipt: NonNullable<Receipt>): Promise<Uint8Array> {
  const { payment, kind, clubName, where, title, subtitle, waiver, policy, refund } = receipt;
  const b = paymentBreakdown(payment);
  const isPaid = payment.status === "PAID";
  const isRefunded = payment.status === "REFUNDED";
  const isPending = payment.status === "PENDING";
  const balanceDueCents = isPending ? payment.amountCents : 0;
  const paidCents = isPaid || isRefunded ? payment.amountCents : 0;
  const refundedCents = refund.refundedCents;

  const method =
    payment.method === "DEMO"
      ? "Demo card •••• 4242 (no real charge)"
      : payment.method === "CARD"
        ? "Card"
        : payment.method === "MANUAL"
          ? "Recorded offline"
          : "—";
  const kindLabel =
    kind === "tournament"
      ? "Tournament entry"
      : kind === "league"
        ? "League entry"
        : kind === "clubEvent"
          ? "Club event"
          : kind === "subscription"
            ? "Club subscription"
            : "Payment";

  activeSupported = loadFonts().supported;

  const doc = new PDFDocument({
    size: [PAGE_W, PAGE_H],
    margin: MARGIN,
    autoFirstPage: false,
    bufferPages: true,
    info: {
      Title: cleanText(`Receipt ${payment.reference} · ${title}`),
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

  const w = new ReceiptWriter(doc);

  w.header(title, payment.reference, payment.status);

  w.grid([
    { label: "Paid by", lines: [{ text: fullName(payment.user), bold: true }, { text: payment.user.email }] },
    {
      label: "For",
      lines: [
        { text: title, bold: true },
        ...(subtitle ? [{ text: subtitle }] : []),
        { text: `${clubName}${where ? ` · ${where}` : ""}` },
      ],
    },
    { label: "Purpose", lines: [{ text: kindLabel, bold: true }, { text: payment.description }] },
    {
      label: "Payment method",
      lines: [{ text: method, bold: true }, { text: payment.paidAt ? `Paid ${fmtDateTime(payment.paidAt)}` : "Not paid yet" }],
    },
  ]);

  w.section("Itemized charges");
  const rows: TableRow[] = [];
  if (b.hasBreakdown) {
    rows.push({ label: b.discountCents > 0 ? "Entry fee before discount" : "Entry fee", value: money(b.entryBeforeDiscountCents) });
    if (b.discountCents > 0) {
      rows.push({ label: `Discount${b.discountCode ? ` (${b.discountCode})` : ""}`, value: `-${money(b.discountCents)}`, green: true });
    }
    rows.push({
      label: `Card processing fee${b.passFees ? " (2.9% + $0.30)" : " — covered by the club"}`,
      value: money(b.processingFeeCents),
    });
  } else {
    rows.push({ label: "Registration / entry", value: money(b.totalCents) });
  }
  rows.push({ label: "Entry total", value: money(payment.amountCents), bold: true, borderTop: true });
  rows.push({ label: "Amount paid", value: paidCents > 0 ? money(paidCents) : "—" });
  if (refundedCents > 0) rows.push({ label: "Refunded", value: `-${money(refundedCents)}`, green: true });
  rows.push({ label: "Balance due", value: balanceDueCents > 0 ? money(balanceDueCents) : "$0.00", bold: true });
  w.table(rows);

  w.spacer(6);
  if (isPending) {
    w.text(`${money(balanceDueCents)} is still due. Complete payment from your ThirdShot account to confirm the spot.`, {
      size: 9,
      color: MUTED,
    });
  } else if (payment.status === "CANCELLED") {
    w.text("This checkout was cancelled. No payment was taken and no balance is due.", { size: 9, color: MUTED });
  } else if (refundedCents > 0) {
    const text = refund.isFull
      ? "This payment was refunded in full."
      : `This payment was refunded in part (${money(refundedCents)} of ${money(payment.amountCents)}${
          refund.percent != null ? `, ${refund.percent}% under the refund rule` : ""
        }).`;
    w.text(`${text} No balance is due.`, { size: 9, color: MUTED });
  }

  w.section("Policies & agreements");
  w.eyebrow("Event rules and refund policy");
  if (policy.text) {
    w.text(policy.text, { size: 9.5, lineHeight: 1.5 });
    const note = `${
      policy.acceptedAt ? `Accepted ${fmtDateTime(policy.acceptedAt)} when the entry was registered.` : "Accepted when the entry was registered."
    }${!policy.stored ? " (The exact wording was not saved for this older payment; this is the standard policy text.)" : ""}`;
    w.text(note, { size: 8, color: MUTED, lineHeight: 1.4, gapAfter: 8 });
  } else {
    w.text("No event rules agreement applies to this payment.", { size: 9.5, color: MUTED, gapAfter: 8 });
  }

  if (refund.rulesText) {
    w.eyebrow("Refund rules");
    w.text(refund.rulesText, { size: 9.5, lineHeight: 1.5 });
    if (isRefunded && refundedCents > 0) {
      w.text(
        `Refund applied: ${refund.percent != null ? `${refund.percent}% of ${money(payment.amountCents)} = ` : ""}${money(refundedCents)}.`,
        { size: 8, color: MUTED },
      );
    }
    if (!refund.rulesStored) {
      w.text("The rules were not saved for this older payment; these are the event's current rules.", { size: 8, color: MUTED });
    }
    w.spacer(6);
  }

  w.eyebrow("Waiver");
  if (waiver) {
    const parts: BoxPart[] = [
      { text: `${waiver.title} — Version ${waiver.version}`, size: 9.5, bold: true },
      { text: `Signed as ${waiver.typedName} on ${fmtDateTime(waiver.signedAt)}.`, size: 9.5 },
    ];
    if (waiver.guardianName) {
      parts.push({
        text: `Parent or guardian: ${waiver.guardianName}${waiver.guardianEmail ? ` (${waiver.guardianEmail})` : ""}.`,
        size: 9.5,
      });
    }
    w.box(parts);
  } else {
    w.text("No waiver signature is on file for this entry.", { size: 9.5, color: MUTED });
  }

  w.section("Record details");
  const recordRows: TableRow[] = [{ label: "Payment created", value: fmtDateTime(payment.createdAt) }];
  if (payment.paidAt) recordRows.push({ label: "Paid", value: fmtDateTime(payment.paidAt) });
  if (payment.providerPaymentId) recordRows.push({ label: "Processor reference", value: payment.providerPaymentId });
  recordRows.push({ label: "Receipt reference", value: payment.reference });
  w.table(recordRows);

  w.spacer(12);
  w.text("This receipt is generated from ThirdShot payment records. Keep it for your records.", { size: 8, color: MUTED });

  w.finish(payment.reference);
  doc.end();
  return new Uint8Array(await finished);
}
