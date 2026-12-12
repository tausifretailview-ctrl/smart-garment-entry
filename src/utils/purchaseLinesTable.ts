/**
 * Column spans for the Purchase Entry desktop lines table. The table always has 11 columns
 * (tick, SR NO, item, barcode, QTY, PUR.RATE, SALE.RATE, SUB TOTAL, TOTAL, remove, action) plus
 * SIZE, MRP, HSN, GST % and DISC % when shown. The inline search row and the Total row used fixed
 * spans that only fitted with SIZE shown: with SIZE hidden the QTY total sat under PUR.RATE.
 */
export type PurchaseLinesTableColumns = {
  showSize: boolean;
  /** BARCODE column; off in a no-barcode (wholesale) shop. Default on. */
  showBarcode?: boolean;
  showMrp: boolean;
  /** HSN column (user column right + Settings → product fields HSN). Default off. */
  showHsn?: boolean;
  showGst: boolean;
  showDiscPercent: boolean;
  /** MARGIN ₹ and MARGIN % after TOTAL (Settings → Purchase margin columns). Default off. */
  showMargin?: boolean;
};

const barcodeCols = (c: PurchaseLinesTableColumns) => Number(c.showBarcode !== false);

export function purchaseLinesColumnCount(c: PurchaseLinesTableColumns): number {
  return 10 + barcodeCols(c) + Number(c.showSize) + Number(c.showMrp) + Number(!!c.showHsn) + Number(c.showGst) + Number(c.showDiscPercent) + 2 * Number(!!c.showMargin);
}

/** Inline search row: tick, SR NO, then the search box over item (+ size) + barcode, then the rest. */
export function purchaseInlineSearchRowSpans(c: PurchaseLinesTableColumns): { search: number; rest: number } {
  const search = 1 + barcodeCols(c) + Number(c.showSize);
  return { search, rest: purchaseLinesColumnCount(c) - 2 - search };
}

/** Total row: "Total:" over tick, SR NO, item (+ size); barcode blank; QTY total; then the rest. */
export function purchaseTotalRowSpans(c: PurchaseLinesTableColumns): { label: number; rest: number } {
  const label = 3 + Number(c.showSize);
  return { label, rest: purchaseLinesColumnCount(c) - label - barcodeCols(c) - 1 };
}

/** Arrow keys in the inline search box: move through the results and wrap at either end. */
export function nextInlineSearchIndex(key: "ArrowDown" | "ArrowUp", current: number, count: number): number {
  if (count <= 0) return current;
  if (key === "ArrowDown") return current < count - 1 ? current + 1 : 0;
  return current > 0 ? current - 1 : count - 1;
}

/** Heading of the Purchase HSN column: the default label "HSN Code" is "HSN" (a narrow column). */
export function hsnHeading(label: string): string {
  const l = label.trim();
  return !l || /^hsn\s*code$/i.test(l) ? "HSN" : l.toUpperCase();
}

/**
 * Margin of one purchase line, per unit: sale rate − (pur rate − line DISC %).
 * Percent is on the sale rate (how a brand's "28% margin" is quoted).
 */
export function purchaseLineMargin(item: { pur_price: number; sale_price: number; discount_percent?: number }): {
  amount: number;
  percent: number;
} {
  const sale = Number(item.sale_price) || 0;
  const netPur = (Number(item.pur_price) || 0) * (1 - (Number(item.discount_percent) || 0) / 100);
  const amount = Math.round((sale - netPur) * 100) / 100;
  const percent = sale > 0 ? Math.round((amount / sale) * 10000) / 100 : 0;
  return { amount, percent };
}

/**
 * Purchase Bill line columns after ITEM NAME, in the app's own order. With Settings → Purchase
 * "Drag to reorder bill columns" on, a user drags the headings into another order
 * (src/lib/billColumnOrder.ts); the rows, the Total row and the Tab / Enter order follow it.
 * MARGIN is MARGIN ₹ + MARGIN % moving together.
 */
export type PurchaseMovableCol =
  | "size"
  | "barcode"
  | "qty"
  | "pur_rate"
  | "sale_rate"
  | "mrp"
  | "hsn"
  | "gst"
  | "sub_total"
  | "disc_percent"
  | "total"
  | "margin";

export const PURCHASE_MOVABLE_COLS: readonly PurchaseMovableCol[] = [
  "size",
  "barcode",
  "qty",
  "pur_rate",
  "sale_rate",
  "mrp",
  "hsn",
  "gst",
  "sub_total",
  "disc_percent",
  "total",
  "margin",
];

/** Which movable columns are on screen for these column settings. */
export function purchaseMovableColShown(c: PurchaseLinesTableColumns): Record<PurchaseMovableCol, boolean> {
  return {
    size: !!c.showSize,
    barcode: c.showBarcode !== false,
    qty: true,
    pur_rate: true,
    sale_rate: true,
    mrp: !!c.showMrp,
    hsn: !!c.showHsn,
    gst: !!c.showGst,
    sub_total: true,
    disc_percent: !!c.showDiscPercent,
    total: true,
    margin: !!c.showMargin,
  };
}
