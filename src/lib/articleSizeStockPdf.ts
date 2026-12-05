/**
 * Stock Report → Article sizes → PDF (KS Footwear, Dec 2026): a colourful A4 sheet of the same
 * view — each article in its own coloured card (brand and total pieces in the title bar), one row
 * per MRP and colour, its sizes as "size / qty" chips, and the colour's total. Page numbers and
 * the grand total at the end.
 */
import { format } from "date-fns";
import type { ArticleGroup } from "@/utils/articleSizeStock";

type RGB = readonly [number, number, number];

/** Title-bar colours, one per article in turn. */
const PALETTE: readonly RGB[] = [
  [79, 70, 229], // indigo
  [13, 148, 136], // teal
  [124, 58, 237], // violet
  [234, 88, 12], // orange
  [2, 132, 199], // sky
  [225, 29, 72], // rose
  [5, 150, 105], // emerald
];

const tint = (c: RGB, amount: number): RGB => [
  Math.round(c[0] + (255 - c[0]) * amount),
  Math.round(c[1] + (255 - c[1]) * amount),
  Math.round(c[2] + (255 - c[2]) * amount),
];

const money = (n: number) => `Rs. ${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const pcs = (n: number) => `${Number(n || 0).toLocaleString("en-IN")} pcs`;

export type ArticleSizeStockPdfInput = {
  articles: ArticleGroup[];
  totalQty: number;
  colourLines: number;
  shopName?: string;
  /** e.g. "Brand: RLX · Article: DM63" */
  filterText?: string;
  now?: Date;
};

type Doc = import("jspdf").jsPDF;

const M = 10; // page margin, mm
const HEADER_H = 24;
const TITLE_H = 9;
const CHIP_H = 6;
const CHIP_GAP = 1.6;
const ROW_PAD = 2;
const COL = { mrp: 24, colour: 30, total: 20 };

function chipWidth(doc: Doc, size: string, qty: number): number {
  const hasSize = size && size.toLowerCase() !== "none";
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  const s = hasSize ? doc.getTextWidth(size) : 0;
  doc.setFont("helvetica", "normal");
  const q = doc.getTextWidth(String(qty));
  const slash = hasSize ? doc.getTextWidth(" / ") : 0;
  return s + slash + q + 4;
}

/** Size chips wrapped into lines that fit `width`. */
function layoutChips(doc: Doc, sizes: ArticleGroup["mrps"][number]["colours"][number]["sizes"], width: number) {
  const lines: Array<Array<{ size: string; qty: number; w: number }>> = [[]];
  let used = 0;
  for (const s of sizes) {
    const w = chipWidth(doc, s.size, s.qty);
    if (used > 0 && used + w > width) {
      lines.push([]);
      used = 0;
    }
    lines[lines.length - 1].push({ ...s, w });
    used += w + CHIP_GAP;
  }
  return lines;
}

export function buildArticleSizeStockPdf(doc: Doc, input: ArticleSizeStockPdfInput): Doc {
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const innerW = pageW - M * 2;
  const sizesW = innerW - COL.mrp - COL.colour - COL.total;
  const bottom = pageH - 12;
  const now = input.now ?? new Date();
  let y = M;

  const pageHeader = (first: boolean) => {
    if (first) {
      // Banner: deep indigo with a lighter stripe.
      doc.setFillColor(49, 46, 129);
      doc.roundedRect(M, y, innerW, HEADER_H, 3, 3, "F");
      doc.setFillColor(99, 102, 241);
      doc.rect(M, y + HEADER_H - 3, innerW, 3, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(15);
      doc.text(input.shopName || "Stock Report", M + 5, y + 8.5);
      doc.setFontSize(11);
      doc.text("Article-wise Stock  ·  Size / Qty", M + 5, y + 15);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.text(format(now, "dd MMM yyyy, hh:mm a"), M + innerW - 5, y + 8.5, { align: "right" });
      if (input.filterText) doc.text(input.filterText, M + innerW - 5, y + 15, { align: "right", maxWidth: innerW / 2 });
      y += HEADER_H + 4;

      // Summary chips.
      const chips: Array<{ label: string; fill: RGB; text: RGB }> = [
        { label: `${input.articles.length.toLocaleString("en-IN")} articles`, fill: [30, 41, 59], text: [255, 255, 255] },
        { label: `${input.colourLines.toLocaleString("en-IN")} colours`, fill: [241, 245, 249], text: [30, 41, 59] },
        { label: `${pcs(input.totalQty)} in stock`, fill: [209, 250, 229], text: [6, 95, 70] },
      ];
      let x = M;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      for (const c of chips) {
        const w = doc.getTextWidth(c.label) + 8;
        doc.setFillColor(...c.fill);
        doc.roundedRect(x, y, w, 7.5, 2, 2, "F");
        doc.setTextColor(...c.text);
        doc.text(c.label, x + 4, y + 5.1);
        x += w + 3;
      }
      y += 11;
    } else {
      doc.setTextColor(71, 85, 105);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.text(`${input.shopName || "Stock Report"} · Article-wise Stock (continued)`, M, y + 4);
      y += 8;
    }
    // Column captions.
    doc.setFillColor(15, 23, 42);
    doc.rect(M, y, innerW, 6.5, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.text("MRP", M + COL.mrp - 2, y + 4.4, { align: "right" });
    doc.text("COLOUR", M + COL.mrp + 3, y + 4.4);
    doc.text("AVAILABLE SIZES (SIZE / QTY)", M + COL.mrp + COL.colour + 2, y + 4.4);
    doc.text("TOTAL", M + innerW - 2, y + 4.4, { align: "right" });
    y += 8.5;
  };

  const newPage = () => {
    doc.addPage();
    y = M;
    pageHeader(false);
  };

  pageHeader(true);

  input.articles.forEach((a, ai) => {
    const colour = PALETTE[ai % PALETTE.length];
    const light = tint(colour, 0.9);
    const chipFill = tint(colour, 0.82);
    const rows = a.mrps.flatMap((m) =>
      m.colours.map((c, ci) => ({ mrp: m.mrp, firstOfMrp: ci === 0, colour: c, lines: layoutChips(doc, c.sizes, sizesW - 3) })),
    );
    const rowH = (r: (typeof rows)[number]) => Math.max(1, r.lines.length) * (CHIP_H + 1.2) + ROW_PAD * 2 - 1.2;
    const blockH = TITLE_H + rows.reduce((s, r) => s + rowH(r), 0) + 3;
    // Keep an article on one page when it fits on a fresh one; never leave a lone title bar.
    const firstRowH = rows.length ? rowH(rows[0]) : 0;
    const fitsOnFreshPage = blockH <= bottom - (M + 16.5);
    if (y + TITLE_H + firstRowH + 3 > bottom || (fitsOnFreshPage && y + blockH > bottom)) newPage();

    const title = () => {
      doc.setFillColor(...colour);
      doc.roundedRect(M, y, innerW, TITLE_H, 2, 2, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11.5);
      doc.text(a.article || "—", M + 4, y + 6.2);
      const aw = doc.getTextWidth(a.article || "—");
      if (a.brand) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9);
        doc.text(a.brand.toUpperCase(), M + 4 + aw + 4, y + 6.2);
      }
      // Total pieces pill.
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      const label = pcs(a.total);
      const pw = doc.getTextWidth(label) + 7;
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(M + innerW - pw - 3, y + 1.6, pw, TITLE_H - 3.2, 2, 2, "F");
      doc.setTextColor(...colour);
      doc.text(label, M + innerW - 3 - pw / 2, y + 6, { align: "center" });
      y += TITLE_H;
    };
    title();

    rows.forEach((r, ri) => {
      const h = rowH(r);
      if (y + h > bottom) {
        newPage();
        title();
      }
      // Row background (soft tint on alternate rows) and side rules in the article colour.
      doc.setFillColor(...(ri % 2 === 0 ? ([255, 255, 255] as RGB) : light));
      doc.rect(M, y, innerW, h, "F");
      doc.setDrawColor(...tint(colour, 0.6));
      doc.setLineWidth(0.3);
      doc.line(M, y, M, y + h);
      doc.line(M + innerW, y, M + innerW, y + h);
      doc.setDrawColor(226, 232, 240);
      doc.line(M, y + h, M + innerW, y + h);

      const mid = y + ROW_PAD + CHIP_H / 2 + 1.4;
      if (r.firstOfMrp || ri === 0) {
        doc.setTextColor(15, 23, 42);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.text(money(r.mrp), M + COL.mrp - 2, mid, { align: "right" });
      }
      doc.setTextColor(30, 41, 59);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.text(r.colour.colour.toUpperCase(), M + COL.mrp + 3, mid, { maxWidth: COL.colour - 4 });

      let cy = y + ROW_PAD;
      if (r.colour.sizes.length === 0) {
        doc.setTextColor(148, 163, 184);
        doc.setFont("helvetica", "normal");
        doc.text("—", M + COL.mrp + COL.colour + 2, mid);
      }
      for (const line of r.lines) {
        let cx = M + COL.mrp + COL.colour + 2;
        for (const chip of line) {
          doc.setFillColor(...chipFill);
          doc.setDrawColor(...tint(colour, 0.55));
          doc.roundedRect(cx, cy, chip.w, CHIP_H, 1.4, 1.4, "FD");
          const hasSize = chip.size && chip.size.toLowerCase() !== "none";
          let tx = cx + 2;
          doc.setFontSize(9);
          if (hasSize) {
            doc.setFont("helvetica", "bold");
            doc.setTextColor(...colour);
            doc.text(chip.size, tx, cy + 4.2);
            tx += doc.getTextWidth(chip.size);
            doc.setFont("helvetica", "normal");
            doc.setTextColor(148, 163, 184);
            doc.text(" / ", tx, cy + 4.2);
            tx += doc.getTextWidth(" / ");
          }
          doc.setFont("helvetica", hasSize ? "normal" : "bold");
          doc.setTextColor(15, 23, 42);
          doc.text(String(chip.qty), tx, cy + 4.2);
          cx += chip.w + CHIP_GAP;
        }
        cy += CHIP_H + 1.2;
      }

      doc.setFont("helvetica", "bold");
      doc.setFontSize(10.5);
      doc.setTextColor(...(r.colour.total > 0 ? ([15, 23, 42] as RGB) : ([148, 163, 184] as RGB)));
      doc.text(r.colour.total.toLocaleString("en-IN"), M + innerW - 3, mid, { align: "right" });
      y += h;
    });
    y += 3;
  });

  // Grand total band.
  if (y + 10 > bottom) newPage();
  doc.setFillColor(6, 95, 70);
  doc.roundedRect(M, y, innerW, 9, 2, 2, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.text(
    `${input.articles.length.toLocaleString("en-IN")} articles  ·  ${input.colourLines.toLocaleString("en-IN")} colours`,
    M + 4,
    y + 6,
  );
  doc.text(`Total ${pcs(input.totalQty)}`, M + innerW - 4, y + 6, { align: "right" });

  // Page numbers.
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`Page ${p} of ${pages}`, pageW - M, pageH - 6, { align: "right" });
    doc.text(`Generated ${format(now, "dd/MM/yyyy HH:mm")}`, M, pageH - 6);
  }
  doc.setTextColor(0, 0, 0);
  return doc;
}

export async function exportArticleSizeStockPdf(input: ArticleSizeStockPdfInput): Promise<void> {
  if (input.articles.length === 0) return;
  const [{ default: jsPDF }, { downloadJsPdf }] = await Promise.all([import("jspdf"), import("@/utils/mobileDocumentDelivery")]);
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  buildArticleSizeStockPdf(doc, input);
  await downloadJsPdf(doc, `Article_Sizes_Stock_${format(input.now ?? new Date(), "yyyy-MM-dd_HHmm")}.pdf`);
}
