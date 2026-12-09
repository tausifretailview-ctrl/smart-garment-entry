import { pgFilterValue } from "@/lib/postgrestFilterValue";
/** Pure helpers for POS dashboard sale search (invoice number vs line-item matching). */

/** Default list is today — restored/older bills need a date change or invoice serial. */
export const POS_DASHBOARD_SEARCH_PLACEHOLDER =
  "Sale no / serial (not ₹ amount), customer, barcode...";

export const POS_DASHBOARD_SEARCH_HINT =
  "List defaults to today. Restored or older bills: change Daily date, or type the invoice serial (e.g. 1029) — not the amount.";

/** Numeric-only input that likely targets an invoice serial (e.g. "1029" → POS/26-27/1029). */
export function looksLikeInvoiceSequence(search: string): boolean {
  const t = search.trim();
  return /^\d{1,6}$/.test(t);
}

/**
 * Letters mean a customer name (or a written sale number such as POS/26-27/1843).
 * Those stay on the sale header. Product, size, color, and brand ILIKE must not
 * run — a name like "saras" was returning another customer's bill that only
 * contained that text on a line item, while the totals stayed at 0.
 */
export function isPosCustomerNameSearch(search: string): boolean {
  const t = search.trim();
  if (!t || looksLikeInvoiceSequence(t) || /^\d+$/.test(t)) return false;
  return /[A-Za-z]/.test(t);
}

/** True when line-item union search should run (barcode only). */
export function shouldUnionSaleItemsForPosSearch(searchStr: string): boolean {
  const t = searchStr.trim();
  if (!t) return false;
  // Invoice serials and customer names match the sale header only.
  if (looksLikeInvoiceSequence(t) || isPosCustomerNameSearch(t)) return false;
  // Digits that aren't invoice serials are barcode-like — align with invoice search min.
  if (/^\d+$/.test(t)) return t.length >= 8;
  return false;
}

/** PostgREST `.or()` filter for sale header text search. */
export function buildPosSaleHeaderSearchFilter(search: string): string {
  const t = search.trim();
  const parts = [
    `sale_number.ilike.${pgFilterValue(`%${t}%`)}`,
    `customer_name.ilike.${pgFilterValue(`%${t}%`)}`,
    `customer_phone.ilike.${pgFilterValue(`%${t}%`)}`,
  ];
  if (looksLikeInvoiceSequence(t)) {
    // Prefer suffix match: POS/26-27/1029 ends with /1029
    parts.unshift(`sale_number.ilike.${pgFilterValue(`%/${t}`)}`);
  }
  return parts.join(",");
}

/** Rank sale rows so exact invoice serial matches appear before substring / line-item hits. */
export function rankPosDashboardSearchResults<T extends { sale_number?: string | null; sale_date?: string | null }>(
  rows: T[],
  search: string,
): T[] {
  const t = search.trim();
  if (!t || rows.length <= 1) return rows;

  const score = (row: T): number => {
    const num = (row.sale_number || "").toLowerCase();
    const q = t.toLowerCase();
    if (!num) return 0;
    if (num.endsWith(`/${q}`)) return 100;
    if (num.includes(`/${q}/`)) return 90;
    if (num.includes(q)) return 50;
    return 0;
  };

  return [...rows].sort((a, b) => {
    const diff = score(b) - score(a);
    if (diff !== 0) return diff;
    const aDate = a.sale_date ? new Date(a.sale_date).getTime() : 0;
    const bDate = b.sale_date ? new Date(b.sale_date).getTime() : 0;
    return bDate - aDate;
  });
}
