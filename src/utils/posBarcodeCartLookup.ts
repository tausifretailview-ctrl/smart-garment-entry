/**
 * POS cart barcode rules — prevent partial / prefix matches from adding wrong SKU
 * while the cashier is still typing (KS Footwear: shared 0040… prefixes).
 */

/** Minimum digits for standard retail EAN-style barcodes at POS. */
export const POS_NUMERIC_BARCODE_MIN_LENGTH = 8;

/** Service products commonly use 2–7 digit POS codes (10, 18, 501, 8001). */
export const POS_SERVICE_NUMERIC_BARCODE_MIN_LENGTH = 2;
export const POS_SERVICE_NUMERIC_BARCODE_MAX_LENGTH = 7;

/** True for 2–7 digit service-style numeric codes (not leading-zero EAN prefixes). */
export function isPosServiceShortNumericBarcode(term: string): boolean {
  const t = term.trim();
  if (!/^\d+$/.test(t)) return false;
  // Leading-zero strings are retail EAN prefixes (0040…), not quick-service SKUs.
  if (t.startsWith("0")) return false;
  return (
    t.length >= POS_SERVICE_NUMERIC_BARCODE_MIN_LENGTH &&
    t.length <= POS_SERVICE_NUMERIC_BARCODE_MAX_LENGTH
  );
}

/** True when a numeric barcode string is long enough to resolve/add at POS. */
export function isCompleteNumericBarcodeForPosCart(term: string): boolean {
  const t = term.trim();
  if (!/^\d+$/.test(t)) return false;
  if (/^[1-9]$/.test(t)) return true;
  if (t.length >= POS_NUMERIC_BARCODE_MIN_LENGTH) return true;
  return isPosServiceShortNumericBarcode(t);
}

/** Stock report fetch uses the same complete numeric barcode rule as POS cart. */
export function isCompleteNumericBarcodeForStockReport(term: string): boolean {
  return isCompleteNumericBarcodeForPosCart(term);
}

/** Exact barcode string match (case-insensitive), else substring for text search. */
export function stockReportOldBarcodeKeyMatches(search: string, barcodeKey: string): boolean {
  const s = search.trim().toLowerCase();
  const b = barcodeKey.trim().toLowerCase();
  if (!s || !b) return false;
  if (/^\d+$/.test(s)) return b === s;
  return b.includes(s);
}

/** True when the scan box value is an alphanumeric SKU / barcode (not a plain name search). */
export function isPosAlphanumericBarcodeTerm(term: string): boolean {
  const t = term.trim();
  if (!t || /\s/.test(t)) return false;
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(t)) return false;
  if (t.length < 3) return false;
  // Require a digit so plain words (Bootcut, Shirt) still use dropdown pick.
  return /\d/.test(t);
}

export function shouldPosEnterUseExactBarcodeLookup(term: string): boolean {
  const t = term.trim();
  if (!t) return false;
  // Single-digit 1–9: quick-service dialog / dropdown, not exact-only.
  if (/^[1-9]$/.test(t)) return false;
  // Pure numeric: exact barcode lookup (never first ILIKE dropdown hit).
  if (/^\d+$/.test(t)) {
    if (isCompleteNumericBarcodeForPosCart(t)) return true;
    return t.length >= 4;
  }
  return isPosAlphanumericBarcodeTerm(t);
}

/** Pure digits — barcode/price path only; never auto-add first name hit. */
export function isPosPureNumericSearchTerm(term: string): boolean {
  return /^\d+$/.test(term.trim());
}

export type PosBarcodeCartLookupOptions = {
  /** When true (default), skip ILIKE `%term%` variant and purchase-item fallbacks. */
  exactOnly?: boolean;
};

export const POS_BARCODE_CART_LOOKUP_EXACT: PosBarcodeCartLookupOptions = { exactOnly: true };
export const POS_BARCODE_SEARCH_LOOKUP: PosBarcodeCartLookupOptions = { exactOnly: false };

type PosSearchRowLike = {
  variant?: { barcode?: string | null; sale_price?: unknown; mrp?: unknown } | null;
  product?: { default_sale_price?: unknown } | null;
  displayBarcode?: string | null;
};

const sameCode = (a: string | null | undefined, term: string) => !!a && a.trim().toLowerCase() === term.trim().toLowerCase();

/** The search-list row is the typed code's own barcode (not a longer code that contains it). */
export function isPosExactBarcodeRow(term: string, row: PosSearchRowLike): boolean {
  if (sameCode(row.displayBarcode, term) || sameCode(row.variant?.barcode, term)) return true;
  // "195 1499": the barcode part.
  const bp = parsePosBarcodePriceTerm(term);
  return !!bp && (sameCode(row.displayBarcode, bp.code) || sameCode(row.variant?.barcode, bp.code));
}

/**
 * Enter with the search list open (Nov 2026, short barcodes like 195 or 1): when the typed code
 * is exactly a product's barcode, it goes through the exact barcode lookup — one item is added,
 * several prices open the price window — instead of adding whichever row is highlighted.
 * Shops whose barcodes are 1–3 digits never reached the exact lookup before (4+ digits only).
 */
export function posEnterShouldUseExactBarcode(term: string, rows: readonly PosSearchRowLike[]): boolean {
  const t = term.trim();
  if (!t) return false;
  if (/\s/.test(t) && !parsePosBarcodePriceTerm(t)) return false;
  return rows.some((r) => isPosExactBarcodeRow(t, r));
}

/** The search list with the typed code's own barcode rows first (their order kept). */
export function posSearchRowsExactBarcodeFirst<T extends PosSearchRowLike>(term: string, rows: readonly T[]): T[] {
  const t = term.trim();
  if (!t) return [...rows];
  const exact = rows.filter((r) => isPosExactBarcodeRow(t, r));
  if (exact.length === 0) return [...rows];
  const rest = rows.filter((r) => !isPosExactBarcodeRow(t, r));
  // "195 1499": the item at that price before the barcode's other prices.
  const bp = sameCode(exact[0].displayBarcode, t) || sameCode(exact[0].variant?.barcode, t) ? null : parsePosBarcodePriceTerm(t);
  if (!bp) return [...exact, ...rest];
  const atPrice = exact.filter((r) => r.variant && posVariantHasPrice(r.variant, r.product, bp.price));
  return [...atPrice, ...exact.filter((r) => !atPrice.includes(r)), ...rest];
}

/**
 * Barcode + sale price typed together (Nov 2026, Patel R Choice): "195 1499" or "195-1499" —
 * the item with barcode 195 at ₹1499, added at once. The code part must look like a barcode
 * (digits, or letters with a digit), so a name + price search ("top 1350") is not taken.
 */
export function parsePosBarcodePriceTerm(term: string): { code: string; price: number; spaced: boolean } | null {
  const m = /^(\S+?)(\s+|\s*-\s*)(\d+(?:\.\d{1,2})?)$/.exec(term.trim());
  if (!m) return null;
  const code = m[1].replace(/-+$/, "");
  if (!code || !/\d/.test(code) || !/^[a-z0-9][a-z0-9_-]*$/i.test(code)) return null;
  const price = Number(m[3]);
  if (!(price > 0)) return null;
  return { code, price, spaced: /\s/.test(m[2]) && !m[2].includes("-") };
}

/** The item is at this price: its sale price (or MRP), to the paisa. */
export function posVariantHasPrice(
  variant: { sale_price?: unknown; mrp?: unknown },
  product: { default_sale_price?: unknown } | null | undefined,
  price: number,
): boolean {
  const same = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 && Math.abs(n - price) < 0.005;
  };
  return same(variant.sale_price) || (!(Number(variant.sale_price) > 0) && same(product?.default_sale_price)) || same(variant.mrp);
}
