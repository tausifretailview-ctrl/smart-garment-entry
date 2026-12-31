/** Raw variant row from product_variants query */
export type SizeGridVariantSource = {
  id: string;
  size: string | null;
  color: string | null;
  barcode?: string | null;
  sale_price?: number | null;
  mrp?: number | null;
  stock_qty?: number | null;
  pur_price?: number | null;
  product_id?: string;
};

export type MergedSizeGridVariant = {
  id: string;
  product_id?: string;
  product_name?: string;
  size: string;
  color: string;
  barcode?: string | null;
  sale_price: number;
  mrp: number;
  stock_qty: number;
  pur_price?: number;
  /** Every raw variant id merged into this size+colour cell (rep id included). */
  variant_ids: string[];
  /** Size group of the cell's product (from `products`), when it has one. */
  size_group_id?: string | null;
};

/** Product master fields needed to colour variants that come from several products. */
export type SizeGridProductInfo = {
  id: string;
  product_name?: string | null;
  color?: string | null;
  size_group_id?: string | null;
};

/**
 * Colour to show for each product's variants when one size grid holds several
 * products (e.g. "0667109 WOMENS CML" + "0667109 WOMENS KHK" grouped by the
 * search). Uses products.color; when that is blank and the group has more than
 * one product, falls back to the part of the product name that differs
 * ("CML" / "KHK") so each product still gets its own colour row.
 */
export function buildSizeGridColorByProduct(
  products: SizeGridProductInfo[],
): Map<string, string> {
  const result = new Map<string, string>();
  const names = products.map((p) => String(p.product_name ?? "").trim());
  let prefixLen = 0;
  if (products.length > 1) {
    const first = names[0];
    while (
      prefixLen < first.length &&
      names.every((n) => n[prefixLen] === first[prefixLen])
    ) {
      prefixLen++;
    }
    const allSameName = names.every((n) => n === first);
    // Only cut on a word boundary so "WOMENS CML" doesn't become "ML".
    while (!allSameName && prefixLen > 0 && !/[\s\-|/]/.test(first[prefixLen - 1] ?? "")) {
      prefixLen--;
    }
  }
  products.forEach((p, i) => {
    const own = String(p.color ?? "").trim();
    if (own) {
      result.set(p.id, own);
      return;
    }
    if (products.length > 1) {
      const suffix = names[i].slice(prefixLen).replace(/^[\s\-|/]+/, "").trim();
      // Same name on every product (e.g. MRP duplicates) → no colour to show.
      if (suffix) result.set(p.id, suffix.toUpperCase());
    }
  });
  return result;
}

export function sizeColorKey(
  size: string | null | undefined,
  color: string | null | undefined,
): string {
  return `${(size || "").toLowerCase()}_${(color || "").toLowerCase()}`;
}

/**
 * Price lot of a size box: the same article bought again at another price (footwear lots such as
 * KD-7 sizes 5–11 at ₹190 and sizes 11–13, 1 at ₹220). Rounded to paise.
 */
export function priceLotKey(salePrice: number | null | undefined): string {
  return (Math.round((Number(salePrice) || 0) * 100) / 100).toFixed(2);
}

/** One size box when prices are kept apart: size + colour + price lot ("5_red@123.50"). */
export function sizeLotQtyKey(
  size: string | null | undefined,
  color: string | null | undefined,
  salePrice: number | null | undefined,
): string {
  return `${sizeColorKey(size, color)}@${priceLotKey(salePrice)}`;
}

function pickRepresentativeVariant<T extends SizeGridVariantSource>(
  variants: T[],
  selectedSalePrice?: number,
): T {
  let best = variants[0];
  for (let i = 1; i < variants.length; i++) {
    const v = variants[i];
    const existingStock = best.stock_qty || 0;
    const newStock = v.stock_qty || 0;

    if (selectedSalePrice != null) {
      const existingMatchesPrice =
        Math.round(best.sale_price || 0) === Math.round(selectedSalePrice);
      const newMatchesPrice =
        Math.round(v.sale_price || 0) === Math.round(selectedSalePrice);

      if (newMatchesPrice && !existingMatchesPrice) {
        best = v;
      } else if (newMatchesPrice === existingMatchesPrice && newStock > existingStock) {
        best = v;
      }
    } else if (newStock > existingStock) {
      best = v;
    }
  }
  return best;
}

/**
 * Merge duplicate size+color variants for size-grid display.
 * Sums stock across all matching rows (Size Stock report parity); keeps one
 * representative variant for id/pricing (prefers selected sale price, then highest stock).
 */
export function mergeSizeColorVariantsForGrid<T extends SizeGridVariantSource>(
  variants: T[],
  options?: {
    selectedSalePrice?: number;
    cartQtyByVariant?: Map<string, number>;
    /**
     * Quotation: show live on-hand. Cart qty is not a reservation and must not
     * reduce the stock figure on the grid.
     */
    holdLiveStock?: boolean;
    defaultColor?: string;
    /** When variants come from several products: colour + name per product id. */
    products?: SizeGridProductInfo[];
    /**
     * Keep each sale price apart: the same size + colour at two prices is two boxes (one per
     * price lot), so each books at its own price. Rows at the same price still merge.
     */
    splitByPrice?: boolean;
    /**
     * Keep each MRP apart: the same size + colour bought at two MRPs is two boxes, so the bill
     * takes stock from the MRP the shop picks (Tausif, 31 Dec 2026: "MRP wise different row").
     */
    splitByMrp?: boolean;
    /**
     * Size group of each row (Sale Order): the same size + colour in two size groups (kids 8 in
     * 8X10, adult 8 in 6X11) is two boxes, each carrying its own group.
     */
    sizeGroupOf?: (v: T) => string | null;
  },
): MergedSizeGridVariant[] {
  const colorByProduct = buildSizeGridColorByProduct(options?.products ?? []);
  const nameByProduct = new Map(
    (options?.products ?? []).map((p) => [p.id, p.product_name ?? undefined]),
  );
  const groupByProduct = new Map(
    (options?.products ?? []).map((p) => [p.id, p.size_group_id ?? null]),
  );
  const effectiveColor = (v: T): string =>
    String(v.color ?? "").trim() ||
    (v.product_id ? colorByProduct.get(v.product_id) : undefined) ||
    options?.defaultColor ||
    "";

  const groups = new Map<string, T[]>();
  for (const v of variants) {
    const baseKey = options?.splitByPrice
      ? sizeLotQtyKey(v.size, effectiveColor(v), v.sale_price)
      : sizeColorKey(v.size, effectiveColor(v));
    const mrpKey = options?.splitByMrp ? `${baseKey}|m:${priceLotKey(v.mrp)}` : baseKey;
    const key = options?.sizeGroupOf ? `${mrpKey}|sg:${options.sizeGroupOf(v) ?? ""}` : mrpKey;
    const list = groups.get(key) || [];
    list.push(v);
    groups.set(key, list);
  }

  const { selectedSalePrice, cartQtyByVariant, holdLiveStock = false, defaultColor = "" } = options ?? {};

  return Array.from(groups.values()).map((group) => {
    const rep = pickRepresentativeVariant(group, selectedSalePrice);
    const totalStock = group.reduce((sum, v) => sum + (v.stock_qty || 0), 0);
    const cartReserved = holdLiveStock
      ? 0
      : group.reduce(
          (sum, v) => sum + (cartQtyByVariant?.get(v.id) || 0),
          0,
        );
    return {
      id: rep.id,
      product_id: rep.product_id,
      product_name: rep.product_id ? nameByProduct.get(rep.product_id) || undefined : undefined,
      size: rep.size || "",
      color: effectiveColor(rep) || defaultColor,
      barcode: rep.barcode,
      sale_price: rep.sale_price || 0,
      mrp: rep.mrp || 0,
      pur_price: rep.pur_price ?? undefined,
      stock_qty: Math.max(0, totalStock - cartReserved),
      variant_ids: group.map((v) => v.id),
      size_group_id: options?.sizeGroupOf
        ? options.sizeGroupOf(rep)
        : (rep.product_id ? groupByProduct.get(rep.product_id) : undefined) ??
        group.map((v) => (v.product_id ? groupByProduct.get(v.product_id) : null)).find(Boolean) ??
        null,
    };
  });
}
