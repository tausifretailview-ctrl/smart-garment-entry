/**
 * Website → Theme → "Discount on all products" (Dec 2026): one store-wide offer, either a
 * percentage ("10% off") or a flat amount in rupees ("₹300 off"), taken off every product's
 * website price. The store shows the old price struck through next to the new one, and the bag,
 * checkout and WhatsApp order all use the new price. Billing and stock are not touched.
 *
 * Saved on organizations.settings.storefront_discount = { enabled, type, value }; the store reads
 * it through get_org_public_info (SQL 171 adds the key to that function's list).
 */
import type { PublicStorefrontProduct } from "@/lib/websiteTypes";

export const STOREFRONT_DISCOUNT_KEY = "storefront_discount";

export type StorefrontDiscountType = "percent" | "amount";

export type StorefrontDiscountSetting = {
  enabled: boolean;
  type: StorefrontDiscountType;
  value: number;
};

/** A discount the store applies (switched on, with a usable value). */
export type StorefrontDiscount = { type: StorefrontDiscountType; value: number };

/** Highest percentage accepted: a typo such as 100 must not give everything away. */
export const STOREFRONT_DISCOUNT_MAX_PERCENT = 90;

export const STOREFRONT_DISCOUNT_DEFAULT: StorefrontDiscountSetting = { enabled: false, type: "percent", value: 0 };

function cleanValue(type: StorefrontDiscountType, raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (type === "percent") return Math.min(STOREFRONT_DISCOUNT_MAX_PERCENT, Math.round(n * 100) / 100);
  return Math.round(n * 100) / 100;
}

/** The saved setting as the Theme tab shows it (off by default). */
export function parseStorefrontDiscountSetting(orgSettings: unknown): StorefrontDiscountSetting {
  if (!orgSettings || typeof orgSettings !== "object" || Array.isArray(orgSettings)) return STOREFRONT_DISCOUNT_DEFAULT;
  const raw = (orgSettings as Record<string, unknown>)[STOREFRONT_DISCOUNT_KEY];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return STOREFRONT_DISCOUNT_DEFAULT;
  const r = raw as { enabled?: unknown; type?: unknown; value?: unknown };
  const type: StorefrontDiscountType = r.type === "amount" ? "amount" : "percent";
  return { enabled: r.enabled === true, type, value: cleanValue(type, r.value) };
}

/** The discount the store applies, or null when it is off or has no value. */
export function parseStorefrontDiscount(orgSettings: unknown): StorefrontDiscount | null {
  const s = parseStorefrontDiscountSetting(orgSettings);
  return s.enabled && s.value > 0 ? { type: s.type, value: s.value } : null;
}

/** "10% off" / "₹300 off". */
export function storefrontDiscountLabel(discount: StorefrontDiscount): string {
  const value = Number.isInteger(discount.value) ? String(discount.value) : discount.value.toFixed(2).replace(/0$/, "");
  return discount.type === "percent"
    ? `${value}% off`
    : `₹${Number(discount.value).toLocaleString("en-IN", { maximumFractionDigits: 2 })} off`;
}

/**
 * The price after the discount, in whole rupees. A flat amount as big as the price leaves that
 * product at its own price (never free or negative).
 */
export function storefrontDiscountedPrice(price: number | null | undefined, discount: StorefrontDiscount | null): number | null {
  if (price == null || !Number.isFinite(Number(price))) return price == null ? null : Number(price);
  const p = Number(price);
  if (!discount || p <= 0) return p;
  const next = discount.type === "percent" ? p * (1 - discount.value / 100) : p - discount.value;
  if (next <= 0) return p;
  return Math.round(next);
}

/**
 * The store's products with the discount taken off the listing price and every size's price.
 * The old price stays on original_price for the struck-through label.
 */
export function applyStorefrontDiscount(
  products: PublicStorefrontProduct[],
  discount: StorefrontDiscount | null,
): PublicStorefrontProduct[] {
  if (!discount) return products;
  const label = storefrontDiscountLabel(discount);
  return products.map((product) => {
    const price = storefrontDiscountedPrice(product.display_price, discount);
    const changed = price != null && product.display_price != null && price < Number(product.display_price);
    return {
      ...product,
      display_price: price,
      original_price: changed ? Number(product.display_price) : null,
      discount_label: changed ? label : null,
      variants: (product.variants ?? []).map((v) => {
        const vp = storefrontDiscountedPrice(v.display_price, discount);
        const vChanged = vp != null && v.display_price != null && vp < Number(v.display_price);
        return { ...v, display_price: vp, original_price: vChanged ? Number(v.display_price) : null };
      }),
    };
  });
}
