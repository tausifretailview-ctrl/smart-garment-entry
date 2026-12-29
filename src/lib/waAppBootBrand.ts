/**
 * WhatsApp phone app ("Ezzy Messages"): shop logo + name on the loading screen, never the blue
 * "Ezzy ERP" one. The app's login page and the app save the shop's name and logo here; the inline
 * splash in index.html (before any JS loads) and AppBootSplash (while the screens load) draw them
 * on the dark green background. Same idea as src/lib/leadsBootBrand.ts.
 *
 * Keep WA_APP_BRAND_KEY and isWaAppBootPath in step with the inline script in index.html.
 */
import { isWaAppMode } from "@/lib/waAppMode";

export const WA_APP_BRAND_KEY = "ezzy:whatsapp-app-brand";

export type WaAppBootBrand = { slug: string; name: string; logo: string | null };

/** /<shop>/whatsapp-app (and its screens) and /<shop>/whatsapp-app-login. */
export function isWaAppBootPath(pathname: string): boolean {
  return /^\/[^/]+\/whatsapp-app(-login)?(\/|$)/i.test(pathname);
}

/** True while this app (Android app, or its pages in a browser) is opening. */
export function isWaAppBoot(): boolean {
  if (typeof window === "undefined") return false;
  // The app's mark first: asking also keeps it for the session, before a redirect drops it.
  return isWaAppMode() || isWaAppBootPath(window.location.pathname);
}

export function writeWaAppBootBrand(brand: WaAppBootBrand): void {
  if (!brand.slug || !brand.name) return;
  try {
    const next = JSON.stringify({ slug: brand.slug, name: brand.name, logo: brand.logo || null });
    if (window.localStorage.getItem(WA_APP_BRAND_KEY) !== next) window.localStorage.setItem(WA_APP_BRAND_KEY, next);
  } catch {
    /* storage blocked: the next opening shows the plain loader */
  }
}

/** The shop saved on the last opening; not shown on a page of another shop. */
export function readWaAppBootBrand(pathname?: string): WaAppBootBrand | null {
  try {
    const raw = window.localStorage.getItem(WA_APP_BRAND_KEY);
    if (!raw) return null;
    const b = JSON.parse(raw) as Partial<WaAppBootBrand> | null;
    if (!b || typeof b.name !== "string" || !b.name || typeof b.slug !== "string") return null;
    const path = pathname ?? window.location.pathname;
    if (isWaAppBootPath(path)) {
      const pathSlug = path.split("/").filter(Boolean)[0] ?? "";
      if (pathSlug.toLowerCase() !== b.slug.toLowerCase()) return null;
    }
    return { slug: b.slug, name: b.name, logo: typeof b.logo === "string" && b.logo ? b.logo : null };
  } catch {
    return null;
  }
}
