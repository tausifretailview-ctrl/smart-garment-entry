/**
 * Website → Theme → "Out of stock: remove from website" (Nov 2026, asked for Ella'Noor).
 *
 * Off (default): sold-out products stay on the store, marked out of stock (enquiry / "tell me
 * when it's back"). On: products with no stock left in any size are left out of the store
 * altogether — lists, sections, search — and come back by themselves when stock arrives.
 *
 * Saved on organizations.settings.storefront_hide_out_of_stock = { enabled }; the store reads it
 * through get_org_public_info like the other store switches. No SQL needed.
 */
import type { PublicStorefrontProduct } from "@/lib/websiteTypes";

export const STOREFRONT_HIDE_OUT_OF_STOCK_KEY = "storefront_hide_out_of_stock";

export function parseStorefrontHideOutOfStock(orgSettings: unknown): boolean {
  if (!orgSettings || typeof orgSettings !== "object" || Array.isArray(orgSettings)) return false;
  const raw = (orgSettings as Record<string, unknown>)[STOREFRONT_HIDE_OUT_OF_STOCK_KEY];
  return Boolean(raw && typeof raw === "object" && (raw as { enabled?: unknown }).enabled === true);
}

type StockFields = Pick<PublicStorefrontProduct, "stock_status" | "stock_left"> & {
  variants?: Array<Pick<PublicStorefrontProduct["variants"][number], "stock_status" | "stock_left">> | null;
};

/** No stock in any size: the listing is out of stock, or every size is (qty 0 or marked out). */
export function isStorefrontProductSoldOut(p: StockFields): boolean {
  const sizeOut = (v: { stock_status: string; stock_left: number | null }) =>
    v.stock_status === "out_of_stock" || (v.stock_left != null && Number(v.stock_left) <= 0);
  const variants = p.variants ?? [];
  if (variants.length > 0) return variants.every(sizeOut);
  return sizeOut(p);
}

/** The products the store shows: all, or without the sold-out ones when the switch is on. */
export function storefrontVisibleProducts<T extends StockFields>(products: T[], hideOutOfStock: boolean): T[] {
  return hideOutOfStock ? products.filter((p) => !isStorefrontProductSoldOut(p)) : products;
}
