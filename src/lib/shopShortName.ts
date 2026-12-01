/**
 * Short shop name shown inside the app (Patel R Choice, Dec 2026: "PATEL RCHOICE PRCAMEN"
 * did not fit the shop cards, switcher or title bar; the owner wants "PRCM").
 *
 * Saved on organizations.settings.short_name, which a shop admin may write and every login of
 * the shop already reads (OrganizationContext loads each shop's settings). No SQL needed.
 * Only the app's own labels use it: bills, WhatsApp messages, the website and the PWA keep the
 * full name.
 */
export const SHOP_SHORT_NAME_KEY = "short_name";
export const SHOP_SHORT_NAME_MAX = 20;

/** Trimmed, single spaces, at most SHOP_SHORT_NAME_MAX characters. */
export function normaliseShopShortName(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, SHOP_SHORT_NAME_MAX).trim();
}

/** The short name saved in a shop's settings, or "" when none. */
export function readShopShortName(settings: unknown): string {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) return "";
  const raw = (settings as Record<string, unknown>)[SHOP_SHORT_NAME_KEY];
  return typeof raw === "string" ? normaliseShopShortName(raw) : "";
}

type ShopLike = { name?: string | null; settings?: unknown } | null | undefined;

/** The name the app shows for a shop: its short name when set, else its full name. */
export function shopDisplayName(shop: ShopLike, fallback = ""): string {
  if (!shop) return fallback;
  return readShopShortName(shop.settings) || (shop.name ?? "").trim() || fallback;
}

/** A shop's settings with the short name set (or removed when blank); other keys kept. */
export function withShopShortName(settings: unknown, shortName: string): Record<string, unknown> {
  const current =
    settings && typeof settings === "object" && !Array.isArray(settings) ? { ...(settings as Record<string, unknown>) } : {};
  const next = normaliseShopShortName(shortName);
  if (next) current[SHOP_SHORT_NAME_KEY] = next;
  else delete current[SHOP_SHORT_NAME_KEY];
  return current;
}
