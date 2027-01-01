import { buildSaleOrderProductGroupKey } from "@/utils/saleOrderProductSearch";

/**
 * Settings → Sale → "Wholesale search" (Tausif, 21 Dec 2026, JINDAL): the Sale Bill product
 * search shows each article once (all its colours and size groups in one row); after picking
 * it, a window shows every colour with its sizes split by size group, each at its own price.
 * Default off: other shops keep one row per size / colour.
 */
export function isSaleWholesaleSearchOn(
  saleSettings?: { sale_wholesale_search?: boolean | null } | null,
): boolean {
  return saleSettings?.sale_wholesale_search === true;
}

/** One Sale Bill search row as SalesInvoice builds it (product + one variant). */
export type SaleBillSearchRow = {
  product: {
    id?: string;
    product_name?: string | null;
    brand?: string | null;
    category?: string | null;
    style?: string | null;
    color?: string | null;
    product_type?: string | null;
    uom?: string | null;
    size_group_id?: string | null;
    size_range?: string | null;
  };
  variant: {
    id: string;
    product_id?: string;
    size?: string | null;
    color?: string | null;
    sale_price?: number | null;
    mrp?: number | null;
    stock_qty?: number | null;
  };
};

/** A size group of the article in the search row: its sizes ("1-13") and price(s). */
export type SaleBillSearchSizeGroupChip = {
  key: string;
  label: string;
  minPrice: number;
  maxPrice: number;
};

export type SaleBillSearchGroup<R extends SaleBillSearchRow = SaleBillSearchRow> = {
  key: string;
  /** Product to show (name, brand, category): the row with the most stock. */
  first: R;
  rows: R[];
  productIds: string[];
  colors: string[];
  sizeGroups: SaleBillSearchSizeGroupChip[];
  minPrice: number;
  maxPrice: number;
  /** Every MRP of the article, lowest first (0 / blank left out): "MRP 2845, 2945". */
  mrps: number[];
  totalStock: number;
};

function isOwnRowProduct(row: SaleBillSearchRow): boolean {
  const type = row.product.product_type;
  if (type === "service" || type === "combo") return true;
  // Metre / roll goods: the barcode is the piece, so each stays its own row (as before).
  return (row.product.uom || "").toUpperCase() === "MTR" || /^\d+(\.\d+)?\s*MTR$/i.test(row.variant.size || "");
}

const price = (r: SaleBillSearchRow) => Number(r.variant.sale_price) || 0;

/**
 * Joins the search rows of one article into one row. The same rule as Sale Order search
 * (PR 2079): an article code first word ("0667109 WOMENS CML") joins colour products; a plain
 * name must match in full with the brand ("COASTER" and "Coaster Pro" stay two rows). So
 * "skipper Matrix" 1-13 and "skipper Matrix" 2-5 (two products, two size groups) are one row.
 * Services, combos and metre goods keep one row each. Order follows the first row of each group.
 */
export function groupSaleBillSearchRows<R extends SaleBillSearchRow>(
  rows: readonly R[],
  searchTerm: string,
): SaleBillSearchGroup<R>[] {
  const byKey = new Map<string, R[]>();
  for (const r of rows) {
    const key = isOwnRowProduct(r)
      ? `own:${r.variant.id}`
      : buildSaleOrderProductGroupKey(
          {
            product_name: r.product.product_name || "",
            brand: r.product.brand || "",
            category: r.product.category || "",
            style: r.product.style || "",
          },
          searchTerm,
        );
    const list = byKey.get(key);
    if (list) list.push(r);
    else byKey.set(key, [r]);
  }

  return Array.from(byKey.entries()).map(([key, list]) => {
    const first = list.reduce(
      (best, r) => ((Number(r.variant.stock_qty) || 0) > (Number(best.variant.stock_qty) || 0) ? r : best),
      list[0],
    );
    const colors: string[] = [];
    const seenColor = new Set<string>();
    const productIds: string[] = [];
    const chips = new Map<string, SaleBillSearchSizeGroupChip>();
    let totalStock = 0;
    for (const r of list) {
      const color = String(r.variant.color || r.product.color || "").trim();
      if (color && color !== "-" && !seenColor.has(color.toLowerCase())) {
        seenColor.add(color.toLowerCase());
        colors.push(color);
      }
      const pid = r.product.id || r.variant.product_id;
      if (pid && !productIds.includes(pid)) productIds.push(pid);
      totalStock += Number(r.variant.stock_qty) || 0;
      const label = String(r.product.size_range || "").trim();
      if (label) {
        const chipKey = r.product.size_group_id || label;
        const chip = chips.get(chipKey);
        if (!chip) chips.set(chipKey, { key: chipKey, label, minPrice: price(r), maxPrice: price(r) });
        else {
          chip.minPrice = Math.min(chip.minPrice, price(r));
          chip.maxPrice = Math.max(chip.maxPrice, price(r));
        }
      }
    }
    const prices = list.map(price);
    const mrps = distinctMrps(list);
    return {
      key,
      first,
      rows: list,
      productIds,
      colors,
      sizeGroups: Array.from(chips.values()).sort((a, b) =>
        a.label.localeCompare(b.label, undefined, { numeric: true }),
      ),
      minPrice: Math.min(...prices),
      maxPrice: Math.max(...prices),
      mrps,
      totalStock,
    };
  });
}

/** Distinct MRPs of the rows, lowest first; 0 / blank left out, 2845.004 and 2845 are one. */
function distinctMrps(rows: readonly SaleBillSearchRow[]): number[] {
  const byPaise = new Map<number, number>();
  for (const r of rows) {
    const mrp = Number(r.variant.mrp) || 0;
    if (mrp <= 0) continue;
    const paise = Math.round(mrp * 100);
    if (!byPaise.has(paise)) byPaise.set(paise, paise / 100);
  }
  return [...byPaise.values()].sort((a, b) => a - b);
}

/**
 * "MRP 2845, 2945" for the wholesale search row (Tausif, 25 Dec 2026: "1990 MRP 2845, 2990, 2145
 * show in search"). Whole rupees without decimals. Empty when the article has no MRP.
 */
export function formatSearchMrpList(mrps: readonly number[]): string {
  if (mrps.length === 0) return "";
  const f = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
  return `MRP ${mrps.map(f).join(", ")}`;
}

/**
 * Short MRP text for the Sale Order / Quotation / Challan search row: up to 3 MRPs listed, more as
 * a range with the count ("MRP 419.50–599.50 · 6 MRPs"), so a long list never squeezes the product
 * name (Tausif, 1 Jan 2027, KS FOOTWEAR FL2020 with 6 MRPs showed only "F…"). rangeOnly (Sale
 * Order with Settings → Sale "MRP wise rows" off): never each MRP, only lowest–highest.
 */
export function formatSearchMrpShort(mrps: readonly number[], rangeOnly = false): string {
  if (mrps.length <= 1 || (!rangeOnly && mrps.length <= 3)) return formatSearchMrpList(mrps);
  const f = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
  const range = `MRP ${f(mrps[0])}–${f(mrps[mrps.length - 1])}`;
  return rangeOnly ? range : `${range} · ${mrps.length} MRPs`;
}

/** "₹436.90" or "₹405.65–₹436.90". */
export function formatSearchPriceRange(min: number, max: number): string {
  const f = (n: number) => `₹${Number.isInteger(n) ? n : n.toFixed(2)}`;
  return Math.abs(max - min) < 0.005 ? f(min) : `${f(min)}–${f(max)}`;
}
