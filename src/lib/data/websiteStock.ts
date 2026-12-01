/**
 * Website → Theme → Check website stock (Dec 2026): how much stock the website shows. With
 * "Out of stock: remove from website" on, only products with stock are on the store; the owner
 * wants to see which ones and how many pieces.
 *
 * One row per website listing (website_products, active): the listing's sizes are all the
 * product's sizes, or the one size it was added with. A listing is sold out when every one of
 * its sizes has qty 0 or less (the store's own rule, isStorefrontProductSoldOut). Read only.
 */
import { fetchAllRows, fetchInIdBatches } from "@/lib/data/fetchInIdBatches";

export type WebsiteListing = { id: string; product_id: string; variant_id: string | null };
export type WebsiteStockProduct = { id: string; product_name: string | null; brand: string | null };
export type WebsiteStockVariant = {
  id: string;
  product_id: string;
  size: string | null;
  color: string | null;
  stock_qty: number | null;
};

export type WebsiteStockSize = { label: string; qty: number };
export type WebsiteStockRow = {
  listingId: string;
  name: string;
  brand: string;
  sizes: WebsiteStockSize[];
  /** Pieces in stock (sizes with qty above 0). */
  qty: number;
  soldOut: boolean;
};
export type WebsiteStockSummary = {
  rows: WebsiteStockRow[];
  inStock: number;
  soldOut: number;
  pieces: number;
};

const sizeLabel = (v: WebsiteStockVariant) =>
  [v.size, v.color].map((p) => (p ?? "").trim()).filter(Boolean).join(" ") || "—";

/** Rows sorted with the most stock first; sold-out listings last. Deleted products drop out. */
export function summariseWebsiteStock(
  listings: readonly WebsiteListing[],
  products: readonly WebsiteStockProduct[],
  variants: readonly WebsiteStockVariant[],
): WebsiteStockSummary {
  const productById = new Map(products.map((p) => [p.id, p]));
  const variantsByProduct = new Map<string, WebsiteStockVariant[]>();
  for (const v of variants) {
    const list = variantsByProduct.get(v.product_id) ?? [];
    list.push(v);
    variantsByProduct.set(v.product_id, list);
  }

  const rows: WebsiteStockRow[] = [];
  for (const l of listings) {
    const product = productById.get(l.product_id);
    if (!product) continue; // deleted product: not on the store
    const all = variantsByProduct.get(l.product_id) ?? [];
    const sizes = (l.variant_id ? all.filter((v) => v.id === l.variant_id) : all).map((v) => ({
      label: sizeLabel(v),
      qty: Number(v.stock_qty) || 0,
    }));
    const qty = sizes.reduce((sum, s) => sum + Math.max(0, s.qty), 0);
    rows.push({
      listingId: l.id,
      name: (product.product_name ?? "").trim() || "—",
      brand: (product.brand ?? "").trim(),
      sizes,
      qty,
      soldOut: sizes.every((s) => s.qty <= 0),
    });
  }
  rows.sort((a, b) => Number(a.soldOut) - Number(b.soldOut) || b.qty - a.qty || a.name.localeCompare(b.name));
  const live = rows.filter((r) => !r.soldOut);
  return {
    rows,
    inStock: live.length,
    soldOut: rows.length - live.length,
    pieces: live.reduce((sum, r) => sum + r.qty, 0),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- website tables are not in the generated types
type Db = { from: (t: string) => any };

export async function fetchWebsiteStock(db: Db, orgId: string): Promise<WebsiteStockSummary> {
  const listings = await fetchAllRows<WebsiteListing>(() =>
    db
      .from("website_products")
      .select("id, product_id, variant_id")
      .eq("organization_id", orgId)
      .eq("is_active", true)
      .order("id"),
  );
  const productIds = listings.map((l) => l.product_id);
  const [products, variants] = await Promise.all([
    fetchInIdBatches<WebsiteStockProduct>(productIds, (batch) =>
      db
        .from("products")
        .select("id, product_name, brand")
        .eq("organization_id", orgId)
        .is("deleted_at", null)
        .in("id", batch)
        .order("id"),
    ),
    fetchInIdBatches<WebsiteStockVariant>(productIds, (batch) =>
      db
        .from("product_variants")
        .select("id, product_id, size, color, stock_qty")
        .eq("organization_id", orgId)
        .is("deleted_at", null)
        .in("product_id", batch)
        .order("id"),
    ),
  ]);
  return summariseWebsiteStock(listings, products, variants);
}
