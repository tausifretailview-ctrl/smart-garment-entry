/**
 * Settings → Website → Add products (Dec 2026): the products with stock that can be published.
 *
 * Before, the list read every variant of the shop (in-stock or not, one page after another), then
 * read the variants of every in-stock product again, 100 products a request, one request after
 * another, and showed nothing until all of that was done. A big shop waited a long time on
 * "Loading…", and a request for 100 products with more than 1,000 variants lost rows silently.
 *
 * Now one pass reads only the variants with stock (pages read side by side), which also give the
 * sizes, colours and barcodes; the products follow in batches of 200 read side by side.
 * With a search, the matching products are read first and then their variants.
 */
import { fetchAllRows, fetchInIdBatches, SERVER_MAX_ROWS } from "@/lib/data/fetchInIdBatches";
import { aggregateWebsiteVariantStock } from "@/lib/storefrontStock";
import { aggregateVariantRows, type VariantPieceLabels } from "@/lib/storefrontVariantSummary";

export type WebsitePickerProduct = {
  id: string;
  product_name: string | null;
  brand: string | null;
  category: string | null;
  image_url: string | null;
  default_sale_price: number | null;
};

export type WebsitePickerVariant = {
  id: string;
  product_id: string;
  sale_price: number | null;
  stock_qty: number | null;
  size: string | null;
  color: string | null;
  barcode: string | null;
};

export type WebsitePickerData = {
  products: WebsitePickerProduct[];
  stock: Record<string, { qty: number; price: number | null }>;
  labels: Record<string, VariantPieceLabels>;
  /** Sizes in stock per product, for the Barcodes window. */
  variants?: Record<string, WebsitePickerVariant[]>;
};

type Db = { from: (table: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any

const PRODUCT_SELECT = "id, product_name, brand, category, image_url, default_sale_price";
const VARIANT_SELECT = "id, product_id, sale_price, stock_qty, size, color, barcode";
/** Pages read at the same time. */
const PARALLEL_PAGES = 6;

/**
 * Every row of a query, past the 1,000-row server cap: the first page also returns the row count,
 * the other pages are then read side by side. If more rows turn up than counted, the rest is read
 * page by page. `build(withCount)` returns a fresh query ordered by a unique column.
 */
export async function fetchAllRowsParallel<T>(
  build: (withCount: boolean) => {
    range: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown; count?: number | null }>;
  },
  pageRows = SERVER_MAX_ROWS,
  parallel = PARALLEL_PAGES,
): Promise<T[]> {
  const first = await build(true).range(0, pageRows - 1);
  if (first.error) throw first.error;
  const firstRows = first.data ?? [];
  if (firstRows.length < pageRows) return firstRows;
  const total = typeof first.count === "number" ? first.count : null;
  const pages: T[][] = [firstRows];
  if (total !== null) {
    const starts: number[] = [];
    for (let from = pageRows; from < total; from += pageRows) starts.push(from);
    for (let i = 0; i < starts.length; i += parallel) {
      const chunk = await Promise.all(
        starts.slice(i, i + parallel).map(async (from) => {
          const { data, error } = await build(false).range(from, from + pageRows - 1);
          if (error) throw error;
          return data ?? [];
        }),
      );
      pages.push(...chunk);
    }
  }
  // Rows added since the count (or no count): read on until a short page.
  let next = pages.reduce((n, p) => n + p.length, 0);
  if (pages[pages.length - 1].length === pageRows) {
    for (;;) {
      const { data, error } = await build(false).range(next, next + pageRows - 1);
      if (error) throw error;
      const page = data ?? [];
      pages.push(page);
      next += page.length;
      if (page.length < pageRows) break;
    }
  }
  return pages.flat();
}

/**
 * Products to list: a product whose variants all have no stock is left out; a product with no
 * variant rows at all is kept (no stock signal either way). Sorted by name.
 */
export function pickInStockProducts(
  products: readonly WebsitePickerProduct[],
  variants: readonly WebsitePickerVariant[],
): WebsitePickerData {
  const stockAll = aggregateWebsiteVariantStock([...variants]);
  const list = products
    .filter((p) => {
      const entry = stockAll[p.id];
      return !entry || entry.qty > 0;
    })
    .sort((a, b) => (a.product_name ?? "").localeCompare(b.product_name ?? "", "en"));
  const shown = new Set(list.map((p) => p.id));
  const stock: WebsitePickerData["stock"] = {};
  for (const id of shown) if (stockAll[id]) stock[id] = stockAll[id];
  // Sizes / colours / barcodes of the pieces in stock only.
  const inStock = variants.filter((v) => shown.has(v.product_id) && (Number(v.stock_qty) || 0) > 0);
  const labels = aggregateVariantRows(inStock);
  const byProduct: Record<string, WebsitePickerVariant[]> = {};
  for (const v of inStock) (byProduct[v.product_id] ||= []).push(v);
  return { products: list, stock, labels, variants: byProduct };
}

export async function fetchWebsitePickerData(db: Db, orgId: string, search: string): Promise<WebsitePickerData> {
  const term = search.trim();
  if (!term) {
    const variants = await fetchAllRowsParallel<WebsitePickerVariant>((withCount) =>
      db
        .from("product_variants")
        .select(VARIANT_SELECT, withCount ? { count: "exact" } : undefined)
        .eq("organization_id", orgId)
        .is("deleted_at", null)
        .gt("stock_qty", 0)
        .order("id"),
    );
    const ids = [...new Set(variants.map((v) => v.product_id))];
    const products = await fetchInIdBatches<WebsitePickerProduct>(ids, (batch) =>
      db
        .from("products")
        .select(PRODUCT_SELECT)
        .eq("organization_id", orgId)
        .is("deleted_at", null)
        .in("id", batch)
        .order("id"),
    );
    const wanted = new Set(ids);
    return pickInStockProducts(products.filter((p) => wanted.has(p.id)), variants);
  }

  const products = await fetchAllRows<WebsitePickerProduct>(() =>
    db
      .from("products")
      .select(PRODUCT_SELECT)
      .eq("organization_id", orgId)
      .is("deleted_at", null)
      .ilike("product_name", `%${term}%`)
      .order("id"),
  );
  if (products.length === 0) return { products: [], stock: {}, labels: {} };
  const variants = await fetchInIdBatches<WebsitePickerVariant>(
    products.map((p) => p.id),
    (batch) =>
      db
        .from("product_variants")
        .select(VARIANT_SELECT)
        .eq("organization_id", orgId)
        .is("deleted_at", null)
        .in("product_id", batch)
        .order("id"),
  );
  return pickInStockProducts(products, variants);
}

/** Variants of published products (every row, batched), for the Catalogue tab's stock and labels. */
export async function fetchPublishedVariants(db: Db, orgId: string, productIds: readonly string[]): Promise<WebsitePickerVariant[]> {
  return fetchInIdBatches<WebsitePickerVariant>(productIds, (batch) =>
    db
      .from("product_variants")
      .select(VARIANT_SELECT)
      .eq("organization_id", orgId)
      .is("deleted_at", null)
      .in("product_id", batch)
      .order("id"),
  );
}

export type CatalogueStockFilter = "all" | "in_stock" | "out_of_stock";

/** Catalogue tab filter: in stock = more than 0 pieces across the product's variants. */
export function matchesCatalogueStockFilter(qty: number | null | undefined, filter: CatalogueStockFilter): boolean {
  if (filter === "all") return true;
  const inStock = (Number(qty) || 0) > 0;
  return filter === "in_stock" ? inStock : !inStock;
}
