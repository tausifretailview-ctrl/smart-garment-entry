/**
 * Shop logo + name on the loading screen of the public website.
 *
 * index.html shows a splash before any JS chunk loads. On a shop's website
 * (its own domain like ellanoor.in, or /<slug>/store) that splash must show
 * the shop, not Ezzy ERP. The inline script in index.html reads what this file
 * saved on the shopper's last visit (key `ezzy:store-brand:<key>`) and draws
 * the shop logo; on a first visit it shows only a plain loader.
 *
 * Keep `storeBrandKey` in step with the inline script in index.html.
 */

const BRAND_PREFIX = "ezzy:store-brand:";

export type StoreBootBrand = { name: string; logo: string | null };

type StoreBootWindow = Window & {
  __ezStoreBoot?: { key: string; brand: StoreBootBrand | null };
};

/** `host:ellanoor.in` on a shop domain, `slug:ellanoor` on /<slug>/store. */
export function storeBrandKey(opts: { customDomain: boolean; hostname: string; slug: string }): string {
  if (opts.customDomain) {
    return `host:${opts.hostname.toLowerCase().replace(/\.+$/, "").replace(/^www\./, "")}`;
  }
  return `slug:${opts.slug.trim().toLowerCase().replace(/-/g, "")}`;
}

export function writeStoreBootBrand(key: string, brand: StoreBootBrand): void {
  try {
    window.localStorage.setItem(BRAND_PREFIX + key, JSON.stringify(brand));
  } catch {
    /* storage blocked: next visit shows the plain loader */
  }
}

/** True when index.html is showing the shop logo splash (brand saved on an earlier visit). */
export function storeBootSplashHasLogo(): boolean {
  const boot = (window as StoreBootWindow).__ezStoreBoot;
  return Boolean(boot?.brand?.logo);
}

