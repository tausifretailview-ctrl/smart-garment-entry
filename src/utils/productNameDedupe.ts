import { supabase } from "@/integrations/supabase/client";
import { cleanProductName, productNameMergeKey } from "@/utils/productNameMerge";
import { compactProductToken } from "@/utils/productSearch";
import { isMissingRpcFunctionError } from "@/utils/fetchAllRows";

export type SameNameProductMatch = {
  id: string;
  product_name: string;
  brand: string | null;
  category: string | null;
  style?: string | null;
  created_at?: string | null;
  /** Sum of active variant stock. */
  total_stock?: number;
};

export const normalizeProductNameKey = (name: string, category?: string | null): string =>
  `${productNameMergeKey(name)}|${productNameMergeKey(category)}`;

/**
 * Name-dupe gate lookup: existing org products whose name AND category match
 * case/whitespace-insensitively. Narrowed server-side (name-key RPC, else ilike),
 * matched exactly in memory (both also return look-alike names).
 */
export async function findSameNameProductsInOrg(
  organizationId: string,
  name: string,
  category?: string | null,
): Promise<SameNameProductMatch[]> {
  const trimmed = (name || "").trim().replace(/[%_,]/g, "");
  if (!trimmed) return [];

  // Indexed name-key lookup first. The %name% ilike reads every product of a big
  // shop when the name is new (no match): avg 421 ms, up to 3.4 s per Save (19 Oct).
  // The key also ignores - _ . / so its rows cover every same-name product; the
  // brand / category / style needed below come from a by-id read.
  let candidateIds: string[] | null = null;
  // The RPC already sums live variant stock, so the by-id read skips the
  // product_variants embed (avg 1.37 s, up to 6.7 s on 27 Oct). The embed has no
  // deleted_at filter, so it likely missed the partial variants index (deleted_at IS NULL).
  const rpcStockById = new Map<string, number>();
  if (!productNameKeyRpcMissing) {
    const { data: keyRows, error: keyError } = await (supabase.rpc as any)("find_products_by_name_key", {
      p_organization_id: organizationId,
      p_name: cleanProductName(name),
    });
    if (!keyError && Array.isArray(keyRows)) {
      candidateIds = (keyRows as ProductNameMatchRow[]).map((r) => {
        rpcStockById.set(r.id, Number(r.total_stock) || 0);
        return r.id;
      });
    } else if (isMissingRpcFunctionError(keyError)) {
      productNameKeyRpcMissing = true;
    }
  }
  if (candidateIds && candidateIds.length === 0) return [];

  const want = normalizeProductNameKey(name, category);
  if (candidateIds) {
    const { data, error } = await supabase
      .from("products")
      .select("id, product_name, brand, category, style, created_at")
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .in("id", candidateIds);
    if (error || !data) return [];
    return (data as SameNameProductMatch[])
      .filter((p) => normalizeProductNameKey(p.product_name || "", p.category) === want)
      .map((p) => ({ ...p, total_stock: rpcStockById.get(p.id) ?? 0 }));
  }

  const { data, error } = await supabase
    .from("products")
    .select("id, product_name, brand, category, style, created_at, product_variants(stock_qty, deleted_at)")
    .eq("organization_id", organizationId)
    .is("deleted_at", null)
    .ilike("product_name", `%${trimmed}%`)
    .limit(10);
  if (error || !data) return [];
  return (data as Array<SameNameProductMatch & { product_variants?: any[] | null }>)
    .filter((p) => normalizeProductNameKey(p.product_name || "", p.category) === want)
    .map(({ product_variants, ...p }) => ({
      ...p,
      total_stock: (product_variants || [])
        .filter((v) => !v.deleted_at)
        .reduce((sum, v) => sum + (Number(v.stock_qty) || 0), 0),
    }));
}

/** Transaction line tables — any row (even on a deleted bill) counts as history. */
const PRODUCT_HISTORY_TABLES = [
  "purchase_items",
  "sale_items",
  "sale_return_items",
  "purchase_return_items",
  "purchase_order_items",
  "quotation_items",
  "sale_order_items",
  "delivery_challan_items",
] as const;

/** True when the product appears on any transaction line. Fails safe (true) on query errors. */
export async function productHasAnyHistory(productId: string): Promise<boolean> {
  const results = await Promise.all(
    PRODUCT_HISTORY_TABLES.map((table) =>
      supabase.from(table).select("id").eq("product_id", productId).limit(1),
    ),
  );
  return results.some((r) => r.error || (r.data && r.data.length > 0));
}

/**
 * Name-dupe gate auto-reuse: when every same-name product is unused (0 stock and
 * no transaction history — usually left by a bill that never saved), return the
 * oldest one to put on the bill without asking. Any stock or history → null, so
 * the "Product already exists?" warning is shown.
 */
export async function pickUnusedSameNameProduct(
  matches: SameNameProductMatch[],
  hasHistory: (productId: string) => Promise<boolean> = productHasAnyHistory,
): Promise<string | null> {
  if (matches.length === 0) return null;
  if (matches.some((m) => (Number(m.total_stock) || 0) !== 0)) return null;
  const history = await Promise.all(matches.map((m) => hasHistory(m.id)));
  if (history.some(Boolean)) return null;
  const oldest = [...matches].sort((a, b) =>
    String(a.created_at || "").localeCompare(String(b.created_at || "")),
  )[0];
  return oldest.id;
}

const identityPart = (value?: string | null): string => (value || "").trim().toLowerCase();

/**
 * Purchase entry auto-use: a same-name product is the same item only when brand and
 * style also match (blank = blank). Shops name many items alike ("BRA") and tell
 * them apart by brand / style (cup B vs C); those must not be merged. Colour is per
 * size row, so it is matched later on the variant, not here.
 */
export function filterSameProductIdentity<T extends Pick<SameNameProductMatch, "brand" | "style">>(
  matches: T[],
  typed: { brand?: string | null; style?: string | null },
): T[] {
  const brand = identityPart(typed.brand);
  const style = identityPart(typed.style);
  return matches.filter((m) => identityPart(m.brand) === brand && identityPart(m.style) === style);
}

/**
 * Purchase entry: which same-name product to use without asking. The one holding
 * stock is the one in use; ties (e.g. all 0) go to the oldest, same as
 * pickUnusedSameNameProduct. Null only when there are no matches.
 */
export function pickPreferredSameNameProduct(matches: SameNameProductMatch[]): string | null {
  if (matches.length === 0) return null;
  const best = [...matches].sort((a, b) => {
    const byStock = (Number(b.total_stock) || 0) - (Number(a.total_stock) || 0);
    if (byStock !== 0) return byStock;
    return String(a.created_at || "").localeCompare(String(b.created_at || ""));
  })[0];
  return best.id;
}

/**
 * Product-name-only match key: the same product name whatever the case, spaces or
 * symbols (- _ . /) the user typed. "ELN-DUP" = "eln dup" = "ELN.DUP " = "ELN_Dup".
 * Same rule as compactProductNameKey and SQL normalize_product_name_key.
 */
export function productNameMatchKey(name: string | null | undefined): string {
  return compactProductToken(cleanProductName(name));
}

/**
 * ilike pattern that narrows the lookup: every letter of the key, in order, with
 * anything between them — so "ELNDUP" still finds "ELN-DUP" and "eln dup" finds "ELN.DUP".
 * Candidates are then matched exactly on productNameMatchKey.
 */
export function productNameIlikePattern(name: string | null | undefined): string | null {
  const chars = Array.from(productNameMatchKey(name)).filter((c) => !/[%_,\\]/.test(c));
  return chars.length ? `%${chars.join("%")}%` : null;
}

export type ProductNameMatchRow = {
  id: string;
  product_name: string;
  total_stock?: number;
  created_at?: string | null;
};

/**
 * The existing product the typed name means, or null. Rows whose key differs are
 * ignored (ilike also matches longer names); `excludeId` skips the product being
 * renamed. Ties go to the one holding stock, then the oldest.
 */
export function pickCanonicalProductName<T extends ProductNameMatchRow>(
  rows: T[],
  typedName: string,
  excludeId?: string | null,
): T | null {
  const want = productNameMatchKey(typedName);
  if (!want) return null;
  const same = rows.filter((r) => r.id !== excludeId && productNameMatchKey(r.product_name) === want);
  if (same.length === 0) return null;
  return [...same].sort((a, b) => {
    const byStock = (Number(b.total_stock) || 0) - (Number(a.total_stock) || 0);
    if (byStock !== 0) return byStock;
    return String(a.created_at || "").localeCompare(String(b.created_at || ""));
  })[0];
}

/** Set once the database answers that find_products_by_name_key is not applied. */
let productNameKeyRpcMissing = false;

/** Test hook: forget a previous "function missing" answer. */
export function resetProductNameKeyRpcProbe(): void {
  productNameKeyRpcMissing = false;
}

/**
 * Existing product with the same name (case / spaces / - _ . / ignored) in the org.
 * Only the product name is compared; brand, category, style and price are not.
 * A lookup error returns null so the caller carries on as before.
 */
export async function findProductNameMatch(
  organizationId: string,
  typedName: string,
  excludeId?: string | null,
): Promise<ProductNameMatchRow | null> {
  const pattern = productNameIlikePattern(typedName);
  if (!organizationId || !pattern) return null;

  // Indexed equality lookup on the name key. The %a%b%c% fallback below reads every
  // product of the shop and took up to 3 s on Save.
  if (!productNameKeyRpcMissing) {
    const { data, error } = await (supabase.rpc as any)("find_products_by_name_key", {
      p_organization_id: organizationId,
      p_name: cleanProductName(typedName),
    });
    if (!error && Array.isArray(data)) {
      return pickCanonicalProductName(data as ProductNameMatchRow[], typedName, excludeId);
    }
    if (isMissingRpcFunctionError(error)) productNameKeyRpcMissing = true;
  }

  const { data, error } = await supabase
    .from("products")
    .select("id, product_name, created_at, product_variants(stock_qty, deleted_at)")
    .eq("organization_id", organizationId)
    .is("deleted_at", null)
    .ilike("product_name", pattern)
    .limit(50);
  if (error || !data) return null;
  const rows = (
    data as Array<
      ProductNameMatchRow & {
        product_variants?: Array<{ stock_qty: number | null; deleted_at: string | null }> | null;
      }
    >
  ).map(
    ({ product_variants, ...p }) => ({
      ...p,
      total_stock: (product_variants || [])
        .filter((v) => !v.deleted_at)
        .reduce((sum, v) => sum + (Number(v.stock_qty) || 0), 0),
    }),
  );
  return pickCanonicalProductName(rows, typedName, excludeId);
}

/**
 * Save hit the one-name-per-shop index (idx_unique_active_product_name_per_org): another
 * live product has this name once spaces, capitals and hidden characters are cleaned.
 * The raw Postgres text ("duplicate key value violates unique constraint …") told the
 * user nothing, so a product with such a twin looked like it could not be edited at all.
 */
export function isProductNameTakenError(error: unknown): boolean {
  const e = error as { code?: unknown; message?: unknown; details?: unknown } | null;
  if (!e) return false;
  const text = `${String(e.message ?? "")} ${String(e.details ?? "")}`;
  if (/idx_unique_active_product_name_per_org/i.test(text)) return true;
  return e.code === "23505" && /product_name/i.test(text);
}

export const PRODUCT_NAME_TAKEN_MESSAGE =
  "Another product already has this name (it differs only by spaces, capitals or hidden characters). " +
  "Use Stock Report > Merge names to combine them into one product, then edit it.";

/**
 * Name to write on an edit Save. When the user did not touch the name (it cleans to the
 * same text), the stored spelling is sent back unchanged: cleaning it here could turn it
 * into the exact name of a look-alike twin and fail the whole Save on the unique name index.
 */
export function productNameForEditSave(
  typedName: string | null | undefined,
  loadedName: string | null | undefined,
): string {
  if (loadedName && cleanProductName(typedName) === cleanProductName(loadedName)) {
    return loadedName;
  }
  return cleanProductName(typedName);
}
