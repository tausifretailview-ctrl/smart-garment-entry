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
};

const barcodeCols = (c: PurchaseLinesTableColumns) => Number(c.showBarcode !== false);

export function purchaseLinesColumnCount(c: PurchaseLinesTableColumns): number {
  return 10 + barcodeCols(c) + Number(c.showSize) + Number(c.showMrp) + Number(!!c.showHsn) + Number(c.showGst) + Number(c.showDiscPercent);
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
