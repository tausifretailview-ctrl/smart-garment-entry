/**
 * Price Change & Barcode page (Dec 2026, PATEL R CHOICE ask, like their old software's
 * "Rate Adjustment" screen): scan a barcode or pick a product, type the new sale price / MRP,
 * save, then print labels with the new price. Pure helpers for that page live here.
 */

export type PriceChangeRow = {
  variant_id: string;
  product_id: string;
  product_name: string;
  brand: string;
  category: string;
  style: string;
  color: string;
  size: string;
  barcode: string;
  stock_qty: number;
  pur_price: number;
  old_sale_price: number;
  old_mrp: number;
  /** Text as typed; blank = keep the old price. */
  new_sale_price: string;
  new_mrp: string;
  /** Labels to print; starts at the stock (at least 1). */
  label_qty: string;
};

export type VariantForPriceChange = {
  id: string;
  product_id: string;
  barcode: string | null;
  size: string | null;
  color: string | null;
  stock_qty: number | null;
  pur_price: number | null;
  sale_price: number | null;
  mrp: number | null;
  products?: {
    product_name?: string | null;
    brand?: string | null;
    category?: string | null;
    style?: string | null;
    color?: string | null;
  } | null;
};

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export function priceChangeRowFromVariant(v: VariantForPriceChange): PriceChangeRow {
  const stock = num(v.stock_qty);
  return {
    variant_id: v.id,
    product_id: v.product_id,
    product_name: v.products?.product_name || "",
    brand: v.products?.brand || "",
    category: v.products?.category || "",
    style: v.products?.style || "",
    color: v.color || v.products?.color || "",
    size: v.size || "",
    barcode: v.barcode || "",
    stock_qty: stock,
    pur_price: num(v.pur_price),
    old_sale_price: num(v.sale_price),
    old_mrp: num(v.mrp),
    new_sale_price: "",
    new_mrp: "",
    label_qty: String(Math.max(1, Math.floor(stock))),
  };
}

/** Adds rows not already in the list (same item id) to the top; returns the new list and how many were added. */
export function mergePriceChangeRows(
  current: PriceChangeRow[],
  incoming: PriceChangeRow[],
): { rows: PriceChangeRow[]; added: number } {
  const have = new Set(current.map((r) => r.variant_id));
  const fresh = incoming.filter((r) => {
    if (have.has(r.variant_id)) return false;
    have.add(r.variant_id);
    return true;
  });
  return { rows: [...fresh, ...current], added: fresh.length };
}

/** A typed price: null when blank or not a number (keep old), else rounded to paise. */
export function parsePrice(text: string): number | null {
  const t = String(text ?? "").trim();
  if (t === "") return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

export function effectiveSalePrice(r: PriceChangeRow): number {
  return parsePrice(r.new_sale_price) ?? r.old_sale_price;
}

export function effectiveMrp(r: PriceChangeRow): number {
  return parsePrice(r.new_mrp) ?? r.old_mrp;
}

/** The fields this row would change, or null when nothing differs from the saved prices. */
export function priceChangeUpdate(r: PriceChangeRow): { sale_price?: number; mrp?: number } | null {
  const out: { sale_price?: number; mrp?: number } = {};
  const sp = parsePrice(r.new_sale_price);
  const mrp = parsePrice(r.new_mrp);
  if (sp !== null && sp !== r.old_sale_price) out.sale_price = sp;
  if (mrp !== null && mrp !== r.old_mrp) out.mrp = mrp;
  return Object.keys(out).length ? out : null;
}

/** Rows where the new sale price is above the new MRP (shown as a warning, not blocked). */
export function saleAboveMrp(r: PriceChangeRow): boolean {
  const mrp = effectiveMrp(r);
  return mrp > 0 && effectiveSalePrice(r) > mrp;
}

/** Rows where the new sale price is at or below the purchase rate (warning only). */
export function saleAtOrBelowCost(r: PriceChangeRow): boolean {
  return r.pur_price > 0 && effectiveSalePrice(r) > 0 && effectiveSalePrice(r) <= r.pur_price;
}

export type QuickSetMode = "sale_set" | "sale_pct_on_cost" | "sale_pct_change" | "sale_pct_off_mrp" | "mrp_set";

/** New price text for one row from a "set all" action; null leaves the row as it is. */
export function quickSetValue(r: PriceChangeRow, mode: QuickSetMode, value: number): string | null {
  if (!Number.isFinite(value)) return null;
  const round = (n: number) => String(Math.round(n));
  switch (mode) {
    case "sale_set":
    case "mrp_set":
      return value >= 0 ? String(value) : null;
    case "sale_pct_on_cost":
      return r.pur_price > 0 ? round(r.pur_price * (1 + value / 100)) : null;
    case "sale_pct_change":
      return r.old_sale_price > 0 ? round(Math.max(0, r.old_sale_price * (1 + value / 100))) : null;
    case "sale_pct_off_mrp": {
      const mrp = effectiveMrp(r);
      return mrp > 0 ? round(Math.max(0, mrp * (1 - value / 100))) : null;
    }
    default:
      return null;
  }
}

export function applyQuickSet(rows: PriceChangeRow[], mode: QuickSetMode, value: number): PriceChangeRow[] {
  return rows.map((r) => {
    const v = quickSetValue(r, mode, value);
    if (v === null) return r;
    return mode === "mrp_set" ? { ...r, new_mrp: v } : { ...r, new_sale_price: v };
  });
}

/** Label count as a whole number, 0 when blank. */
export function labelQty(r: PriceChangeRow): number {
  const n = Math.floor(Number(r.label_qty));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Items for Barcode Printing (same shape Product Dashboard → Print Barcodes sends), new prices. */
export function barcodeItemsFromRows(rows: PriceChangeRow[]) {
  return rows
    .filter((r) => labelQty(r) > 0)
    .map((r) => ({
      sku_id: r.variant_id,
      product_name: r.product_name,
      brand: r.brand,
      category: r.category,
      color: r.color,
      style: r.style,
      size: r.size,
      sale_price: effectiveSalePrice(r),
      mrp: effectiveMrp(r),
      pur_price: r.pur_price,
      barcode: r.barcode,
      qty: labelQty(r),
      bill_number: "",
      supplier_code: "",
    }));
}
