import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { fmtDateTime, fullName, money } from "./format";
import { paymentBreakdown } from "./pricing";
import type { Receipt } from "./receipts";

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 48;
const CONTENT_W = PAGE_W - MARGIN * 2;
const BOTTOM_LIMIT = PAGE_H - 60;

const INK = rgb(0.11, 0.15, 0.125);
const MUTED = rgb(0.4, 0.45, 0.42);
const LINE = rgb(0.87, 0.87, 0.83);
const GREEN = rgb(0.1, 0.42, 0.23);
const SOFT = rgb(0.965, 0.965, 0.95);
const BADGE = rgb(0.933, 0.953, 0.933);

// Extra characters that the built-in PDF fonts can draw (Windows-1252 range above Latin-1).
const WINANSI_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");

/**
 * Built-in PDF fonts only cover Latin text. Map a few common symbols and drop
 * characters they cannot draw, so one odd character never breaks the download.
 */
function pdfSafe(input: string | null | undefined): string {
  return String(input ?? "")
    .replace(/\u2212/g, "-")
    .replace(/[\u00a0\u2007\u202f]/g, " ")
    .replace(/[\t\r]/g, " ")
    .split("")
    .filter((ch) => {
      if (ch === "\n") return true;
      const code = ch.charCodeAt(0);
      if (code >= 0x20 && code <= 0x7e) return true;
      if (code >= 0xa0 && code <= 0xff) return true;
      return WINANSI_EXTRA.has(ch);
    })
    .join("");
}

type TextOpts = {
  size?: number;
  bold?: boolean;
  color?: RGB;
  lineHeight?: number;
  gapAfter?: number;
};

type TableRow = { label: string; value: string; bold?: boolean; green?: boolean; borderTop?: boolean };

type Cell = { label: string; lines: Array<{ text: string; bold?: boolean }> };

type BoxPart = { text: string; size: number; bold?: boolean; color?: RGB };

class ReceiptWriter {
  private page!: PDFPage;
  private y = MARGIN;

  constructor(
    private readonly doc: PDFDocument,
    private readonly regular: PDFFont,
    private readonly bold: PDFFont,
  ) {
    this.addPage();
  }

  private addPage() {
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.y = MARGIN;
  }

  private startPageIfNeeded(height: number) {
    if (this.y + height > BOTTOM_LIMIT) this.addPage();
  }

  private wrap(text: string, size: number, maxWidth: number, bold = false): string[] {
    const font = bold ? this.bold : this.regular;
    const widthOf = (s: string) => font.widthOfTextAtSize(s, size);
    const lines: string[] = [];
    for (const para of pdfSafe(text).split("\n")) {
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
        let rest = word;
        while (widthOf(rest) > maxWidth && rest.length > 1) {
          let cut = rest.length - 1;
          while (cut > 1 && widthOf(rest.slice(0, cut)) > maxWidth) cut -= 1;
          lines.push(rest.slice(0, cut));
          rest = rest.slice(cut);
        }
        current = rest;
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
    opts: { bold?: boolean; color?: RGB; align?: "right" | "center"; width?: number } = {},
  ) {
    if (!text) return;
    const font = opts.bold ? this.bold : this.regular;
    let drawX = x;
    if (opts.align && opts.width != null) {
      const spare = opts.width - font.widthOfTextAtSize(text, size);
      drawX = x + (opts.align === "right" ? spare : spare / 2);
    }
    this.page.drawText(text, { x: drawX, y: PAGE_H - top - size * 0.8, size, font, color: opts.color ?? INK });
  }

  private hRule(top: number, thickness = 0.7, color: RGB = LINE) {
    this.page.drawLine({
      start: { x: MARGIN, y: PAGE_H - top },
      end: { x: PAGE_W - MARGIN, y: PAGE_H - top },
      thickness,
      color,
    });
  }

  private advance(lines: number, lineHeight: number) {
    return lines * lineHeight;
  }

  header(title: string, reference: string, status: string) {
    this.drawLine("THIRDSHOT RECEIPT", MARGIN, this.y, 7.5, { bold: true, color: MUTED });
    this.y += 13;
    for (const line of this.wrap(title, 20, CONTENT_W, true)) {
      this.drawLine(line, MARGIN, this.y, 20, { bold: true });
      this.y += 25;
    }
    this.y += 3;

    const refText = pdfSafe(`Reference ${reference} ·`);
    this.drawLine(refText, MARGIN, this.y, 10, { color: MUTED });
    const badgeX = MARGIN + this.regular.widthOfTextAtSize(refText, 10) + 6;
    const badgeText = pdfSafe(status);
    const badgeSize = 8;
    const badgeW = this.bold.widthOfTextAtSize(badgeText, badgeSize) + 14;
    const badgeH = 15;
    const badgeTop = this.y - 3;
    this.page.drawRectangle({ x: badgeX, y: PAGE_H - badgeTop - badgeH, width: badgeW, height: badgeH, color: BADGE });
    this.drawLine(badgeText, badgeX + 7, badgeTop + (badgeH - badgeSize * 0.8) / 2, badgeSize, { bold: true });
    this.y += 20;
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
        ...parts.map((p) => 13 + p.lines.reduce((sum, l) => sum + this.advance(l.wrapped.length, l.bold ? 14 : lh), 0)),
      );
      this.startPageIfNeeded(height + 12);
      const top = this.y;
      parts.forEach((p, idx) => {
        const x = MARGIN + idx * (colW + gap);
        this.drawLine(pdfSafe(p.cell.label).toUpperCase(), x, top, 7.5, { bold: true, color: MUTED });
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
    this.drawLine(pdfSafe(title), MARGIN, this.y, 12, { bold: true });
    this.y += 18;
  }

  eyebrow(text: string) {
    this.startPageIfNeeded(15);
    this.y += 2;
    this.drawLine(pdfSafe(text).toUpperCase(), MARGIN, this.y, 7.5, { bold: true, color: MUTED });
    this.y += 11;
  }

  text(text: string, opts: TextOpts = {}) {
    const size = opts.size ?? 10;
    const lh = Math.round(size * (opts.lineHeight ?? 1.4) * 10) / 10;
    for (const line of this.wrap(text, size, CONTENT_W, !!opts.bold)) {
      this.startPageIfNeeded(lh);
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
      const rowH = count * lh + 13;
      this.startPageIfNeeded(rowH + (r.borderTop ? 10 : 0));
      if (r.borderTop) {
        this.y += 5;
        this.hRule(this.y, 1.2, INK);
        this.y += 5;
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
      this.y = top + count * lh + 5;
      // A row that starts with a strong top rule draws its own divider.
      if (!rows[index + 1]?.borderTop) this.hRule(this.y, 0.7, LINE);
      this.y += 2;
    });
  }

  box(parts: BoxPart[]) {
    const padX = 11;
    const padY = 9;
    const innerW = CONTENT_W - padX * 2;
    const rendered = parts.map((p) => ({
      ...p,
      lh: Math.round(p.size * 1.42 * 10) / 10,
      lines: this.wrap(p.text, p.size, innerW, !!p.bold),
    }));
    const contentH = rendered.reduce((sum, p) => sum + this.advance(p.lines.length, p.lh), 0);
    const boxH = contentH + padY * 2;
    this.startPageIfNeeded(boxH + 4);
    this.page.drawRectangle({ x: MARGIN, y: PAGE_H - this.y - boxH, width: CONTENT_W, height: boxH, color: SOFT });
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
    const pages = this.doc.getPages();
    pages.forEach((page, idx) => {
      page.drawText(pdfSafe(`ThirdShot receipt · ${reference}`), { x: MARGIN, y: 26, size: 8, font: this.regular, color: MUTED });
      const label = `Page ${idx + 1} of ${pages.length}`;
      page.drawText(label, {
        x: PAGE_W - MARGIN - this.regular.widthOfTextAtSize(label, 8),
        y: 26,
        size: 8,
        font: this.regular,
        color: MUTED,
      });
    });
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

  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(`Receipt ${payment.reference} · ${title}`));
  doc.setAuthor("ThirdShot");
  doc.setCreator("ThirdShot");
  doc.setProducer("ThirdShot");
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const w = new ReceiptWriter(doc, regular, bold);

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
  return doc.save();
}
