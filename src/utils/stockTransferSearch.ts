import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { supabase } from "@/integrations/supabase/client";
import { sortSearchResults } from "@/lib/utils";
import {
  buildProductTextOrFilter,
  expandProductSearchTerms,
  matchesProductSearchFields,
  matchesProductTokenBoundary,
  scoreProductSearchMatch,
} from "@/utils/productSearch";
import type { TransferScanVariant } from "@/utils/stockTransfer";

export interface TransferSearchResult extends TransferScanVariant {
  category: string | null;
  style: string | null;
  mrp: number | null;
  /** Unit (KGS, MTR, PCS…), for the godown transfer screen. */
  uom?: string | null;
}

export const TRANSFER_BARCODE_PATTERN = /^[A-Z]{2,4}[0-9]{5,}$|^[0-9]{6,}$/;

/** A typed word that can be an MRP or sale rate (695, 1999, 1999.50). Barcode-length numbers are not. */
const PRICE_TOKEN = /^\d{2,5}(\.\d+)?$/;

export interface TransferSearchPlan {
  /** Word sent to the database (product name / brand / style / category / barcode / colour / size). */
  dbTerm: string;
  /** Other words: every one must match the row's name, brand, style, category, colour, size or barcode. */
  textTokens: string[];
  /** Number words: each must match the MRP or sale rate, or appear in the row's text. */
  priceTokens: string[];
}

/**
 * Multi-word search ("MIDI 1999", "MK MIDI RED 1999 2049"): the longest text word goes to the
 * database, other words filter the rows here. Numbers can be MRP or sale rate. One word searches
 * as before.
 */
export function planTransferSearch(raw: string): TransferSearchPlan {
  const tokens = raw.trim().split(/\s+/).filter(Boolean);
  if (tokens.length <= 1) return { dbTerm: tokens[0] ?? "", textTokens: [], priceTokens: [] };
  const words = tokens.filter((t) => !PRICE_TOKEN.test(t));
  const numbers = tokens.filter((t) => PRICE_TOKEN.test(t));
  if (words.length === 0) {
    // Only numbers ("117 1999"): the first is the code, the rest are rates.
    return { dbTerm: numbers[0], textTokens: [], priceTokens: numbers.slice(1) };
  }
  const dbTerm = [...words].sort((a, b) => b.length - a.length)[0];
  return { dbTerm, textTokens: words.filter((w) => w !== dbTerm), priceTokens: numbers };
}

/** Whether a price word matches the MRP or sale rate (1999 = ₹1,999; 19 = ₹1,9xx). */
function matchesRate(token: string, ...rates: (number | null | undefined)[]): boolean {
  const t = Number(token);
  return rates.some((r) => {
    const n = Number(r) || 0;
    if (n <= 0) return false;
    if (Math.abs(n - t) < 0.005) return true;
    return !token.includes(".") && String(Math.round(n)).startsWith(token);
  });
}

/** Keeps the rows that match every extra word of a multi-word search. */
export function filterByTransferPlan<T extends TransferSearchResult>(rows: T[], plan: TransferSearchPlan): T[] {
  if (plan.textTokens.length === 0 && plan.priceTokens.length === 0) return rows;
  return rows.filter((r) => {
    const parts = {
      product_name: r.product_name,
      brand: r.brand ?? "",
      style: r.style ?? "",
      category: r.category ?? "",
      barcode: r.barcode ?? "",
      color: r.color ?? "",
      size: r.size ?? "",
    };
    if (plan.textTokens.some((t) => !matchesProductSearchFields(parts, t))) return false;
    const text = Object.values(parts).join(" ").toLowerCase();
    return plan.priceTokens.every((t) => matchesRate(t, r.mrp, r.sale_price) || text.includes(t.toLowerCase()));
  });
}

/**
 * Stock Transfer product search — same steps as the Sale bill search
 * (SalesInvoice): product name/brand/style/category ILIKE, then variants by
 * barcode / colour / size / matching product, smart sort. Goods with stock only.
 * Several words narrow the list (name + brand + colour + MRP / sale rate), see planTransferSearch.
 */
export async function searchTransferProducts(orgId: string, raw: string): Promise<TransferSearchResult[]> {
  if (raw.trim().length < 2) return [];
  const plan = planTransferSearch(raw);
  const query = plan.dbTerm;
  if (!query) return [];
  const escQuery = query.replace(/[%_,()]/g, "");

  const productOrFilter = buildProductTextOrFilter(expandProductSearchTerms(query));
  const strictIds: string[] = [];
  let productIds: string[] = [];
  if (productOrFilter) {
    const { data, error } = await supabase
      .from("products")
      .select("id, product_name, brand, style, category")
      .eq("organization_id", orgId)
      .eq("status", "active")
      .is("deleted_at", null)
      .or(productOrFilter)
      .limit(250);
    if (error) throw error;
    const rows = data || [];
    for (const p of rows) if (matchesProductTokenBoundary(p, query)) strictIds.push(p.id);
    const loose = rows
      .filter((p) =>
        matchesProductSearchFields(
          { product_name: p.product_name, brand: p.brand || "", style: p.style || "", category: p.category || "" },
          query,
        ),
      )
      .map((p) => p.id);
    productIds = [...new Set([...strictIds, ...loose])];
  }

  const isBarcode = TRANSFER_BARCODE_PATTERN.test(query);
  const byProduct = productIds.length > 0 ? `,product_id.in.(${productIds.join(",")})` : "";
  // A number on its own can be an MRP or sale rate ("1999" lists goods at ₹1,999).
  const byRate = PRICE_TOKEN.test(query) ? `,mrp.eq.${Number(query)},sale_price.eq.${Number(query)}` : "";
  const orFilter = isBarcode
    ? `barcode.eq.${pgFilterValue(escQuery)},barcode.ilike.${pgFilterValue(`${escQuery}%`)}${byProduct}`
    : `barcode.ilike.${pgFilterValue(`%${escQuery}%`)},color.ilike.${pgFilterValue(`%${escQuery}%`)},size.ilike.${pgFilterValue(`%${escQuery}%`)}${byProduct}${byRate}`;

  const { data, error } = await supabase
    .from("product_variants")
    .select(
      "id, size, color, barcode, stock_qty, pur_price, sale_price, mrp, product_id, products (product_name, brand, category, style, product_type, deleted_at, uom)",
    )
    .eq("organization_id", orgId)
    .is("deleted_at", null)
    .gt("stock_qty", 0)
    .or(orFilter)
    // Extra words are filtered here, so read more rows before they narrow the list.
    .limit(plan.textTokens.length + plan.priceTokens.length > 0 ? 500 : 200);
  if (error) throw error;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = ((data || []) as any[]).filter(
    (v) => v.products && !v.products.deleted_at && !["service", "combo"].includes(v.products.product_type ?? "goods"),
  );

  const rank = new Map([...strictIds, ...productIds].map((id, i) => [id, i]));
  const mapped = rows
    .sort((a, b) => (rank.get(a.product_id) ?? 9999) - (rank.get(b.product_id) ?? 9999))
    .map((v) => ({
      id: v.id as string,
      barcode: v.barcode as string | null,
      size: v.size as string | null,
      color: v.color as string | null,
      stock_qty: Number(v.stock_qty) || 0,
      pur_price: v.pur_price as number | null,
      sale_price: v.sale_price as number | null,
      mrp: v.mrp as number | null,
      product_name: (v.products?.product_name ?? "") as string,
      brand: (v.products?.brand ?? null) as string | null,
      category: (v.products?.category ?? null) as string | null,
      style: (v.products?.style ?? null) as string | null,
      uom: (v.products?.uom ?? null) as string | null,
    }));
  const results = filterByTransferPlan(mapped, plan);

  const score = (r: TransferSearchResult) =>
    scoreProductSearchMatch(
      {
        product_name: r.product_name,
        brand: r.brand ?? undefined,
        style: r.style ?? undefined,
        category: r.category ?? undefined,
        barcode: r.barcode ?? undefined,
      },
      query,
    );
  return sortSearchResults(results, query, { barcode: "barcode", style: "style", productName: "product_name" }).sort(
    (a, b) => score(b) - score(a),
  );
}
