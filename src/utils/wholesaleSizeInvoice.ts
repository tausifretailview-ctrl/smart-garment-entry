/**
 * Wholesale Size-wise A4 invoice (WholesaleSizeA4Template): size columns in the shop's size-group
 * order and product × colour rows grouped under brand / HSN headers.
 */
import {
  collectSizesOnBill,
  pivotRowKey,
  pivotSaleItemsBySize,
  resolveInvoiceSizeColumns,
  type InvoiceSizePivotRow,
} from "@/utils/invoiceSizePivot";
import { sizeMatrixKey } from "@/utils/sizeSort";
import { roundInvoiceMoney } from "@/utils/invoiceGstRateSlabs";

export type WholesaleSizeInvoiceItem = {
  particulars: string;
  size: string;
  qty: number;
  rate: number;
  total: number;
  sp?: number;
  mrp?: number;
  hsn?: string;
  brand?: string;
  color?: string;
  gstPercent?: number;
  discountPercent?: number;
};

/** A printed row: `listRate` is the rate before the line discount (the Rate column). */
export type WholesaleSizeRow = InvoiceSizePivotRow & { listRate: number };
type Group = { brand: string; hsn: string; rows: WholesaleSizeRow[] };

/**
 * Line value before GST. A GST-exclusive bill keeps each line total with its GST added
 * (Sale Bill lineTotal); the wholesale invoice prints rate and amount without GST and adds
 * the GST at the bottom.
 */
export function lineAmountBeforeGst(total: number, gstPercent: number | undefined, gstExclusive: boolean): number {
  const t = Number(total || 0);
  const g = Number(gstPercent || 0);
  return gstExclusive && g > 0 ? roundInvoiceMoney(t / (1 + g / 100)) : t;
}

/**
 * Size columns in the shop's own size-group order (28 … 42, then M … 3XL), from the first to the
 * last size sold on this bill, so a lingerie group does not print as M, L, XL, 28, 30.
 * Sizes outside the group fall back to the shared rule (sizes on the bill, sorted).
 */
export function wholesaleSizeColumns(items: WholesaleSizeInvoiceItem[], hintSizes?: string[] | null): string[] {
  const lines = items.map((item) => ({ particulars: item.particulars, size: item.size, qty: item.qty, total: item.total }));
  const sold = collectSizesOnBill(lines);
  const hints = [...new Set((hintSizes || []).map((h) => sizeMatrixKey(h)).filter((h) => h && h !== "—"))];
  if (sold.length === 0 || hints.length === 0 || !sold.every((sz) => hints.includes(sz))) {
    return resolveInvoiceSizeColumns(lines, null);
  }
  const at = sold.map((sz) => hints.indexOf(sz));
  return hints.slice(Math.min(...at), Math.max(...at) + 1);
}

/**
 * Product rows grouped under "BRAND · HSN" headers, in first-seen order (like a bill book).
 * `gstExclusive`: amounts without GST (GST goes in the totals), and no sale price in the MRP column.
 */
export function groupWholesaleSizeRows(
  items: WholesaleSizeInvoiceItem[],
  columns: string[],
  opts: { gstExclusive?: boolean } = {},
): {
  groups: Group[];
  columnQtyTotals: Record<string, number>;
  totalPcs: number;
  totalAmount: number;
} {
  const order: string[] = [];
  const byGroup = new Map<string, WholesaleSizeInvoiceItem[]>();
  for (const item of items) {
    const key = `${(item.brand || "").trim().toUpperCase()}||${(item.hsn || "").trim()}`;
    if (!byGroup.has(key)) {
      byGroup.set(key, []);
      order.push(key);
    }
    byGroup.get(key)!.push(item);
  }
  const groups: Group[] = order.map((key) => {
    const list = byGroup.get(key)!;
    const pivot = pivotSaleItemsBySize(
      list.map((item) => ({
        particulars: item.particulars,
        color: item.color,
        hsn: item.hsn,
        gstPercent: item.gstPercent,
        mrp: opts.gstExclusive ? item.mrp : item.mrp || item.sp,
        discountPercent: item.discountPercent,
        rate: item.rate,
        size: item.size,
        qty: item.qty,
        total: lineAmountBeforeGst(item.total, item.gstPercent, !!opts.gstExclusive),
      })),
      columns,
    );
    const [brand, hsn] = key.split("||");
    // Lines on one printed row share their rate (it is part of the row key).
    const rateByKey = new Map<string, number>();
    for (const item of list) {
      const k = pivotRowKey({ ...item, mrp: opts.gstExclusive ? item.mrp : item.mrp || item.sp });
      if (!rateByKey.has(k)) rateByKey.set(k, Number(item.rate || 0));
    }
    return {
      brand,
      hsn,
      rows: pivot.rows.map((r) => ({ ...r, listRate: rateByKey.get(r.key) || r.netRate })),
    };
  });
  const columnQtyTotals: Record<string, number> = {};
  columns.forEach((sz) => {
    columnQtyTotals[sz] = groups.reduce((s, g) => s + g.rows.reduce((t, r) => t + (r.qtyBySize[sz] || 0), 0), 0);
  });
  const all = groups.flatMap((g) => g.rows);
  return {
    groups,
    columnQtyTotals,
    totalPcs: all.reduce((s, r) => s + r.totalPairs, 0),
    totalAmount: roundInvoiceMoney(all.reduce((s, r) => s + r.amount, 0)),
  };
}


/** One printed line of the items table: a brand row, or a product row with its serial no. */
export type WholesalePrintLine =
  | { kind: "group"; brand: string; continued?: boolean }
  | { kind: "row"; row: WholesaleSizeRow; sr: number; hsn: string; brand: string };

export type WholesalePage = { lines: WholesalePrintLine[] };

/**
 * Space on an A4 sheet (283 mm inside a 6 mm print margin) for item lines, in mm. The header
 * (shop, buyer / ship-to / invoice details, dispatch strip, column headings), the totals band
 * and the page footer take about 85 mm; the last page also holds the GST summary, bank, terms,
 * totals and signatory. Kept a little short so a page never spills onto a blank sheet.
 */
export const WSA4_BODY_MM = 196;
/** Body room on a page before its footer: 283 mm less the header and page footer, kept 4 mm short. */
export const WSA4_PAGE_ITEMS_MM = 198;
export const WSA4_LAST_BODY_MM = 118;
/**
 * A4 landscape (197 mm tall inside the 6 mm margin): the same header and page footer leave
 * about this much for item lines on each page; the last page less the totals / GST footer.
 */
export const WSA4L_BODY_MM = 127;
export const WSA4L_PAGE_ITEMS_MM = 129;
/** Landscape item rows are printed with less padding. */
export const WSA4L_ROW_MM = 5.15;
const ROW_MM = 5.7;
const EXTRA_LINE_MM = 3.8;
const GROUP_MM = 5.4;

const linesFor = (text: string, widthMm: number, charMm: number): number => {
  const t = (text || "").trim();
  if (!t || widthMm <= 0) return 1;
  const perLine = Math.max(4, Math.floor((widthMm - 1.8) / charMm));
  // Wrap word by word, like the browser.
  let lines = 1;
  let used = 0;
  for (const word of t.split(/\s+/)) {
    const w = word.length;
    if (used === 0) {
      lines += Math.floor(Math.max(0, w - 1) / perLine);
      used = w % perLine || perLine;
    } else if (used + 1 + w <= perLine) {
      used += 1 + w;
    } else {
      lines += 1 + Math.floor(Math.max(0, w - 1) / perLine);
      used = w % perLine || perLine;
    }
  }
  return lines;
};

/**
 * Split the item lines into A4 pages. Every page repeats the header; a page that starts in
 * the middle of a brand repeats the brand row ("contd."). The last page keeps room for the
 * totals and GST summary (`lastPageExtraMm` more or less than usual, e.g. more HSN rows).
 */
export function paginateWholesaleLines(
  groups: Group[],
  opts: {
    showGroupHeaders: boolean;
    descWidthMm: number;
    colorWidthMm: number;
    hsnWidthMm?: number;
    lastPageExtraMm?: number;
    bodyMm?: number;
    lastBodyMm?: number;
    /** One-line product row height (mm); landscape rows are tighter. */
    rowMm?: number;
  },
): WholesalePage[] {
  const body = opts.bodyMm ?? WSA4_BODY_MM;
  const last = Math.max(40, (opts.lastBodyMm ?? WSA4_LAST_BODY_MM) - (opts.lastPageExtraMm ?? 0));

  const all: WholesalePrintLine[] = [];
  let sr = 0;
  groups.forEach((g, gi) => {
    if (opts.showGroupHeaders && (gi === 0 || g.brand !== groups[gi - 1].brand)) {
      all.push({ kind: "group", brand: g.brand });
    }
    for (const row of g.rows) {
      sr += 1;
      all.push({ kind: "row", row, sr, hsn: g.hsn, brand: g.brand });
    }
  });

  const height = (l: WholesalePrintLine): number => {
    if (l.kind === "group") return GROUP_MM;
    const n = Math.max(
      linesFor(l.row.productName, opts.descWidthMm, 1.85),
      opts.colorWidthMm > 0 ? linesFor(l.row.color || "", opts.colorWidthMm, 1.6) : 1,
      linesFor(l.hsn, opts.hsnWidthMm ?? 15, 1.45),
    );
    return (opts.rowMm ?? ROW_MM) + EXTRA_LINE_MM * (n - 1);
  };
  const contd = (l: WholesalePrintLine): WholesalePrintLine[] =>
    opts.showGroupHeaders && l.kind === "row" ? [{ kind: "group", brand: l.brand, continued: true }] : [];
  const sum = (ls: WholesalePrintLine[]) => ls.reduce((s, l) => s + height(l), 0);

  if (sum(all) <= last) return [{ lines: all }];

  const pages: WholesalePrintLine[][] = [];
  let cur: WholesalePrintLine[] = [];
  let h = 0;
  all.forEach((l, i) => {
    const lh = height(l);
    // A brand row never ends a page: it moves over with its first product.
    const need = l.kind === "group" && all[i + 1] ? lh + height(all[i + 1]) : lh;
    if (cur.length > 0 && h + need > body) {
      pages.push(cur);
      cur = [...contd(l)];
      h = sum(cur);
    }
    cur.push(l);
    h += lh;
  });
  // The last page also holds the totals and GST summary: its last products go to one more
  // page (the page before stays full, like a bill book).
  if (sum(cur) > last) {
    const tail: WholesalePrintLine[] = [];
    let rows = 0;
    for (let i = cur.length - 1; i > 0 && rows < 2; i--) {
      tail.unshift(cur[i]);
      if (cur[i].kind === "row") rows += 1;
    }
    let head = cur.slice(0, cur.length - tail.length);
    // Do not leave a brand row alone at the bottom of the page.
    while (head.length > 1 && head[head.length - 1].kind === "group") {
      tail.unshift(head[head.length - 1]);
      head = head.slice(0, -1);
    }
    pages.push(head);
    cur = tail[0]?.kind === "row" ? [...contd(tail[0]), ...tail] : tail;
  }
  pages.push(cur);
  return pages.map((lines) => ({ lines }));
}
