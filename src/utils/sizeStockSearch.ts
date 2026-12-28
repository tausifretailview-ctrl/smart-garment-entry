/**
 * Size Stock search (Dec 2026): typing a footwear article "1990" listed Hybrid-113, KIARA-11,
 * 4088021 and 4199021 above article 1990. The text was also searched inside barcodes and HSN
 * codes (footwear HSN 6404 19 90 contains "1990"), and barcode hits were listed first.
 *
 * Now the matches are taken from the best field that has any:
 *   1. product name, style or brand (an exact barcode match is kept too);
 *   2. else colour or category;
 *   3. else HSN code or part of a barcode (a barcode typed or scanned partly).
 * A whole article number / name typed ("1990") lists only the products with that name, as in
 * Purchase search (4199021 also contains 1990). Within the set: exact name, name starting with
 * the text, a word of the name starting with it, name containing it, then the rest; by name.
 */
import { isExactProductNameQueryMatch } from "@/utils/productSearch";

export type SizeStockCandidate = {
  product_name: string | null;
  brand?: string | null;
  style?: string | null;
  category?: string | null;
  color?: string | null;
  hsn_code?: string | null;
  barcode?: string | null;
};

/**
 * The word sent to the server (28 Dec 2026, JINDAL "4 STAR": "No products found", though
 * "STAR" listed it). The server returns the first 200 products by name that contain this word,
 * and the other words are checked here. "4" is in every footwear HSN (6404) and in many names,
 * so 4 STAR fell past the first 200. Take the longest word, preferring one with letters.
 */
export function sizeStockServerWord(query: string): string {
  const words = query.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return query;
  const score = (w: string) => (/[a-z]/i.test(w) ? 1000 : 0) + w.length;
  return words.reduce((best, w) => (score(w) > score(best) ? w : best), words[0]);
}

const lc = (v: string | null | undefined) => (v || "").trim().toLowerCase();
const tokensOf = (q: string) => lc(q).split(/\s+/).filter(Boolean);

/** Every word of the search is in these fields (or the whole search, spaces removed). */
function allIn(fields: Array<string | null | undefined>, query: string): boolean {
  const hay = fields.map(lc).join(" ");
  const tokens = tokensOf(query);
  if (tokens.length === 0) return false;
  if (tokens.every((t) => hay.includes(t))) return true;
  return hay.replace(/\s+/g, "").includes(lc(query).replace(/\s+/g, ""));
}

/** 1 name / style / brand, 2 colour / category, 3 HSN; 0 no text match. */
export function sizeStockTextTier(p: SizeStockCandidate, query: string): 0 | 1 | 2 | 3 {
  if (allIn([p.product_name, p.style, p.brand], query)) return 1;
  if (allIn([p.product_name, p.style, p.brand, p.color, p.category], query)) return 2;
  if (allIn([p.product_name, p.style, p.brand, p.color, p.category, p.hsn_code], query)) return 3;
  return 0;
}

function nameRank(p: SizeStockCandidate, query: string): number {
  const name = lc(p.product_name);
  const q = lc(query);
  if (!q) return 5;
  if (name === q) return 0;
  if (name.startsWith(q)) return 1;
  if (name.split(/[^a-z0-9]+/).some((w) => w.startsWith(q))) return 2;
  if (name.includes(q)) return 3;
  return 4;
}

/**
 * The products to list, best first. `textMatches`: found by name / brand / style / category /
 * colour / HSN; `barcodeMatches`: found by a barcode containing the text.
 */
export function pickSizeStockMatches<T extends SizeStockCandidate>(
  query: string,
  textMatches: readonly T[],
  barcodeMatches: readonly T[],
): T[] {
  const q = lc(query);
  const exactBarcode = barcodeMatches.filter((p) => lc(p.barcode) === q);
  const tiered = textMatches.map((p) => ({ p, tier: sizeStockTextTier(p, query) })).filter((x) => x.tier > 0);
  const best = tiered.length ? Math.min(...tiered.map((x) => x.tier)) : 0;

  let picked: T[];
  const exactName = tiered.filter((x) => isExactProductNameQueryMatch(x.p.product_name, query)).map((x) => x.p);
  if (exactName.length > 0) {
    picked = [...exactBarcode, ...exactName];
  } else if (best === 1 || best === 2) {
    picked = [...exactBarcode, ...tiered.filter((x) => x.tier === best).map((x) => x.p)];
  } else {
    // Nothing by name, style, brand, colour or category: HSN and part-barcode matches.
    picked = [...barcodeMatches, ...tiered.map((x) => x.p)];
  }

  const seen = new Set<T>();
  const unique = picked.filter((p) => (seen.has(p) ? false : (seen.add(p), true)));
  const exact = new Set(exactBarcode);
  return unique
    .map((p, i) => ({ p, i }))
    .sort(
      (a, b) =>
        Number(!exact.has(a.p)) - Number(!exact.has(b.p)) ||
        nameRank(a.p, query) - nameRank(b.p, query) ||
        lc(a.p.product_name).localeCompare(lc(b.p.product_name)) ||
        a.i - b.i,
    )
    .map((x) => x.p);
}
