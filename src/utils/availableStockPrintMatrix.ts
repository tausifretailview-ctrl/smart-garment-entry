import { sizeMatrixKey, sortSizes } from "@/utils/sizeSort";

export type AvailableStockPrintItem = {
  particulars: string;
  color?: string;
  brand?: string;
  style?: string;
  size: string;
  orderQty: number;
  pendingQty: number;
  sizeStock?: { size: string; qty: number }[];
  /** Fallback on-hand for this line's size when sizeStock misses it. */
  onHandQty?: number;
};

export type AvailableStockCell = {
  stock: number;
  ordered: number;
  pending: number;
  available: number;
};

export type AvailableStockMatrixRow = {
  key: string;
  productName: string;
  color?: string;
  brand?: string;
  style?: string;
  cells: Map<string, AvailableStockCell>;
  totalStock: number;
  totalAvailable: number;
  totalOrdered: number;
  totalPending: number;
};

function emptyCell(): AvailableStockCell {
  return { stock: 0, ordered: 0, pending: 0, available: 0 };
}

/**
 * Article × size pick-list matrix: available = Size-wise Stock on-hand (stock_qty)
 * only for sizes that have order qty on that article. Extra warehouse sizes are
 * not printed and are not added into Avl totals.
 */
export function buildAvailableStockMatrix(items: AvailableStockPrintItem[]): {
  rows: AvailableStockMatrixRow[];
  sizes: string[];
  grandAvailable: number;
  grandOrdered: number;
} {
  const map = new Map<string, AvailableStockMatrixRow>();
  const rowKey = (item: AvailableStockPrintItem) =>
    `${item.particulars}||${item.brand || ""}||${item.color || ""}||${item.style || ""}`;

  items.forEach((item) => {
    const key = rowKey(item);
    if (!map.has(key)) {
      map.set(key, {
        key,
        productName: item.particulars,
        color: item.color,
        brand: item.brand,
        style: item.style,
        cells: new Map(),
        totalStock: 0,
        totalAvailable: 0,
        totalOrdered: 0,
        totalPending: 0,
      });
    }
    const row = map.get(key)!;
    const sz = sizeMatrixKey(item.size);
    const cur = row.cells.get(sz) || emptyCell();
    cur.ordered += item.orderQty || 0;
    cur.pending += item.pendingQty || 0;
    row.cells.set(sz, cur);
  });

  items.forEach((item) => {
    const key = rowKey(item);
    const row = map.get(key);
    if (!row) return;
    (item.sizeStock || []).forEach((s) => {
      const sz = sizeMatrixKey(s.size);
      const cur = row.cells.get(sz);
      if (!cur || cur.ordered <= 0) return;
      cur.stock = Number(s.qty) || 0;
    });
    const lineSz = sizeMatrixKey(item.size);
    const lineCell = row.cells.get(lineSz);
    const fallback = Number(item.onHandQty) || 0;
    if (lineCell && fallback > lineCell.stock) {
      lineCell.stock = fallback;
    }
  });

  const sizeSet = new Set<string>();
  map.forEach((row) => {
    row.cells.forEach((c, sz) => {
      if (c.ordered > 0) sizeSet.add(sz);
    });
  });
  const sizes = sortSizes(Array.from(sizeSet));

  const rows = Array.from(map.values()).map((row) => {
    row.cells.forEach((c) => {
      c.available = c.stock;
    });
    let totalStock = 0;
    let totalAvailable = 0;
    let totalOrdered = 0;
    let totalPending = 0;
    sizes.forEach((sz) => {
      const c = row.cells.get(sz);
      if (!c || c.ordered <= 0) return;
      totalStock += c.stock;
      totalAvailable += c.available;
      totalOrdered += c.ordered;
      totalPending += c.pending;
    });
    return { ...row, totalStock, totalAvailable, totalOrdered, totalPending };
  });

  return {
    rows,
    sizes,
    grandAvailable: rows.reduce((s, r) => s + r.totalAvailable, 0),
    grandOrdered: rows.reduce((s, r) => s + r.totalOrdered, 0),
  };
}

// ── Pick-list pages (A4 landscape) ──────────────────────────────────────────
// Rows used to be cut at a fixed 14 per page. Article names that wrap to two lines
// ("MR50 – BK (A WALK - IN,BLUE)") made 14 rows taller than the page: the last row ran onto a
// new sheet, then the page break left that sheet nearly blank (KS FOOTWEAR, Nov 2026).
// Heights below were measured in Chrome print layout (mm, A4 landscape, 6mm padding).

/** Article / Colour text as printed in the row. */
export function pickListArticleText(row: Pick<AvailableStockMatrixRow, "productName" | "color" | "brand" | "style">): string {
  const details = [row.brand, row.style].filter(Boolean).join(" · ");
  return `${row.productName}${row.color ? ` – ${row.color}` : ""}${details ? ` (${details})` : ""}`;
}

/** Width inside the page padding (297 − 2 × 6 mm). */
const PICK_LIST_INNER_WIDTH_MM = 285;
/** Sr 4% + Article / Colour 16%. No Total column (Jindal, Dec 2026: not wanted on the print). */
const PICK_LIST_FIXED_COLS_PERCENT = 20;
/**
 * Optional Total column (Dec 2026, Tausif: keep two pick lists, with and without Total).
 * Width asked for it, in % of the table.
 */
export const PICK_LIST_TOTAL_COL_PERCENT = 12;
const PICK_LIST_ARTICLE_COL_PERCENT = 16;
const PT_TO_MM = 25.4 / 72;

/** Width asked for each size column, in % of the table. */
export function pickListSizeColPercent(sizeCount: number, withTotal = false): number {
  const room = withTotal ? 80 - PICK_LIST_TOTAL_COL_PERCENT : 80;
  return Math.max(4.5, Math.floor(room / Math.max(1, sizeCount)));
}

/**
 * Printed width of a size column and of the Article column, mm. The table is fixed-layout and
 * 100% wide, so the browser scales the asked widths to fit: with 18+ sizes every column,
 * the Article column included, gets narrower.
 */
export function pickListColumnWidthsMm(sizeCount: number, withTotal = false): { sizeMm: number; articleMm: number } {
  const n = Math.max(1, sizeCount);
  const pct = pickListSizeColPercent(n, withTotal);
  const sum = PICK_LIST_FIXED_COLS_PERCENT + (withTotal ? PICK_LIST_TOTAL_COL_PERCENT : 0) + n * pct;
  return {
    sizeMm: (PICK_LIST_INNER_WIDTH_MM * pct) / sum,
    articleMm: (PICK_LIST_INNER_WIDTH_MM * PICK_LIST_ARTICLE_COL_PERCENT) / sum,
  };
}

/**
 * How one size cell is printed: two labelled figures, one under the other.
 *     STOCK 22      pieces in hand now
 *     ORDER  1      pieces ordered
 * It was "22/1" in small type, and staff could not tell which number was the stock and which
 * the order (Dec 2026).
 */
export type PickListCellLayout = {
  /** Words beside the stock figure and the order figure. */
  labels: readonly [string, string];
  /** One-letter labels (S / O), used when the size columns are narrow. */
  oneLetter: boolean;
  /** Size of the two figures, pt. */
  numPt: number;
  /** Size of the labels, pt. */
  labelPt: number;
  /** Gap between label and figure, mm. */
  gapMm: number;
  /** Printed height of a row of these cells, mm. */
  cellHeightMm: number;
};

/** Label pairs, widest first, with the width of the wider word in em (Arial bold capitals + spacing). */
const PICK_LIST_LABEL_SETS: Array<{ labels: readonly [string, string]; em: number }> = [
  { labels: ["STOCK", "ORDER"], em: 3.85 },
  { labels: ["STK", "ORD"], em: 2.36 },
  { labels: ["S", "O"], em: 0.84 },
];
/** Figure sizes tried in turn, biggest first (A4 setting / the smaller A5 setting). */
const PICK_LIST_NUM_PT = { a4: [14, 12.5, 11, 9.5, 8], a5: [11, 10, 9, 8, 7] } as const;
/** One digit of Arial bold, em. */
const PICK_LIST_DIGIT_EM = 0.556;

/**
 * The biggest, most clearly labelled cell that still fits the size column: full words and
 * 14pt figures for up to about 8 sizes, shorter labels and smaller figures as the sizes (or the
 * digits in the biggest number) grow, so a figure never runs into the next column.
 */
export function pickListCellLayout(opts: { sizeCount: number; maxDigits: number; isA4: boolean; withTotal?: boolean }): PickListCellLayout {
  const { sizeMm } = pickListColumnWidthsMm(opts.sizeCount, opts.withTotal);
  const digits = Math.max(1, opts.maxDigits);
  // Cell padding and border, both sides.
  const sidesMm = opts.isA4 ? 2.4 : 1.9;
  const rowPaddingMm = opts.isA4 ? 3 : 2.5;
  const sizes = opts.isA4 ? PICK_LIST_NUM_PT.a4 : PICK_LIST_NUM_PT.a5;
  let chosen: PickListCellLayout | null = null;
  for (const [i, numPt] of sizes.entries()) {
    const set = PICK_LIST_LABEL_SETS[Math.min(i, PICK_LIST_LABEL_SETS.length - 1)];
    const oneLetter = set.labels[0].length === 1;
    // A single letter is printed bigger, or it is lost beside the figure.
    const labelPt = oneLetter ? (opts.isA4 ? 8 : 6.5) : opts.isA4 ? 6.5 : 5.5;
    const gapMm = oneLetter ? 0.5 : 1.3;
    chosen = {
      labels: set.labels,
      oneLetter,
      numPt,
      labelPt,
      gapMm,
      // Two lines of figures at line-height 1.12, plus the cell's own padding and border.
      cellHeightMm: Math.round((2 * numPt * 1.12 * PT_TO_MM + rowPaddingMm) * 10) / 10,
    };
    const needMm = (set.em * labelPt + digits * PICK_LIST_DIGIT_EM * numPt) * PT_TO_MM + gapMm + sidesMm;
    if (needMm <= sizeMm) break;
  }
  return chosen!;
}

/** Digits of the longest figure printed in the size columns (a minus sign counts as one). */
export function pickListMaxDigits(numbers: Iterable<number>): number {
  let max = 1;
  for (const n of numbers) max = Math.max(max, String(Math.round(Number(n) || 0)).length);
  return max;
}

/** Article column: characters per line at its usual width (≈20–21 measured with word wrap; lower = safer). */
const PICK_LIST_CHARS_PER_LINE = 19;
const PICK_LIST_ARTICLE_USUAL_MM = 45.6;

/** Row height when the layout is not given: the biggest cell (full words, 14pt figures). */
export const PICK_LIST_CELL_HEIGHT_MM = 14;

/**
 * Printed height of one row in mm: the two-figure cells, or a long article name
 * (≈4 mm a line) when that is taller.
 */
export function estimatePickListRowHeightMm(
  articleText: string,
  cellHeightMm: number = PICK_LIST_CELL_HEIGHT_MM,
  sizeCount = 1,
  withTotal = false,
): number {
  const { articleMm } = pickListColumnWidthsMm(sizeCount, withTotal);
  const perLine = Math.max(6, Math.floor((PICK_LIST_CHARS_PER_LINE * Math.min(articleMm, PICK_LIST_ARTICLE_USUAL_MM)) / PICK_LIST_ARTICLE_USUAL_MM));
  const lines = Math.max(1, Math.ceil(String(articleText || "").trim().length / perLine));
  return Math.max(cellHeightMm, 2.8 + 4 * lines);
}

/** The line above the table that says what STOCK and ORDER mean. */
const PICK_LIST_LEGEND_MM = 6.5;

export const PICK_LIST_PAGE_BUDGET_MM = {
  /** 198mm inside the padding − full header and customer strip (~62) − legend − table head (10) − "continued" (5) − safety (6). */
  first: 115 - PICK_LIST_LEGEND_MM,
  /** 198mm − slim header (14) − legend − table head (10) − "continued" (5) − safety (6). */
  next: 163 - PICK_LIST_LEGEND_MM,
  /**
   * The last page has no "continued" line (already in the budget) but the note under the table:
   * its top margin and rule, and up to two lines of small text (7.4 mm measured in Chrome). There is no totals row any more
   * (removed Dec 2026), so no room is kept for one: keeping ~24 mm for it sent the 6th article of a
   * 6-row KS FOOTWEAR order to a second page with half of page 1 empty (Jan 2027).
   */
  lastExtra: 8,
};

/** Page room. The cell height no longer matters: it only sized the totals row, which is gone. */
export function pickListPageBudget(_cellHeightMm?: number): { first: number; next: number; lastExtra: number } {
  return { ...PICK_LIST_PAGE_BUDGET_MM };
}

/**
 * Split rows into pages that fit: as many rows as their heights allow, and the last page also
 * keeps room for the totals row and note (moving rows to a new page when it does not).
 */
export function paginateByHeight<T>(
  rows: T[],
  heightMm: (row: T) => number,
  budget: { first: number; next: number; lastExtra: number } = PICK_LIST_PAGE_BUDGET_MM,
): T[][] {
  if (rows.length === 0) return [[]];
  const pages: T[][] = [];
  let page: T[] = [];
  let used = 0;
  const cap = () => (pages.length === 0 ? budget.first : budget.next);
  for (const row of rows) {
    const h = heightMm(row);
    if (page.length > 0 && used + h > cap()) {
      pages.push(page);
      page = [];
      used = 0;
    }
    page.push(row);
    used += h;
  }
  // Room for totals + note on the last page; otherwise move its last rows to one more page.
  const lastCap = cap() - budget.lastExtra;
  const moved: T[] = [];
  while (page.length > 1 && used > lastCap) {
    const row = page.pop()!;
    used -= heightMm(row);
    moved.unshift(row);
  }
  pages.push(page);
  if (moved.length > 0) pages.push(moved);
  return pages;
}
