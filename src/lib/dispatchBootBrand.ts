/**
 * Dispatch app: shop logo + name on the loading screen (Tausif, 28 Dec 2026).
 *
 * The Dispatch app showed the blue "Ezzy ERP" loading screen while it opened. Now it shows the
 * shop the phone used last: the Dispatch login page and the app save the shop's name and logo
 * here, and both the inline splash in index.html (before any JS loads) and AppBootSplash (while
 * the app's screens load) draw them on the green Dispatch background.
 *
 * Keep DISPATCH_BRAND_KEY and isDispatchBootPath in step with the inline script in index.html.
 */
import { isDispatchAppMode } from "@/lib/dispatchAppMode";

export const DISPATCH_BRAND_KEY = "ezzy:dispatch-brand";

export type DispatchBootBrand = { slug: string; name: string; logo: string | null };

/** /<shop>/dispatch-app and /<shop>/dispatch-app-login. */
export function isDispatchBootPath(pathname: string): boolean {
  return /^\/[^/]+\/dispatch-app(-login)?(\/|$)/i.test(pathname);
}

/** True while the Dispatch app (Android app, or its pages in a browser) is opening. */
export function isDispatchBoot(): boolean {
  if (typeof window === "undefined") return false;
  return isDispatchBootPath(window.location.pathname) || isDispatchAppMode();
}

export function writeDispatchBootBrand(brand: DispatchBootBrand): void {
  if (!brand.slug || !brand.name) return;
  try {
    const next = JSON.stringify({ slug: brand.slug, name: brand.name, logo: brand.logo || null });
    if (window.localStorage.getItem(DISPATCH_BRAND_KEY) !== next) window.localStorage.setItem(DISPATCH_BRAND_KEY, next);
  } catch {
    /* storage blocked: the next opening shows the plain Dispatch loader */
  }
}

/**
 * The shop saved on the last opening. On a page of another shop (its slug in the address) the
 * saved shop is not shown, so a phone of two shops never shows the wrong logo.
 */
export function readDispatchBootBrand(pathname?: string): DispatchBootBrand | null {
  try {
    const raw = window.localStorage.getItem(DISPATCH_BRAND_KEY);
    if (!raw) return null;
    const b = JSON.parse(raw) as Partial<DispatchBootBrand> | null;
    if (!b || typeof b.name !== "string" || !b.name || typeof b.slug !== "string") return null;
    const path = pathname ?? window.location.pathname;
    if (isDispatchBootPath(path)) {
      const pathSlug = path.split("/").filter(Boolean)[0] ?? "";
      if (pathSlug.toLowerCase() !== b.slug.toLowerCase()) return null;
    }
    return { slug: b.slug, name: b.name, logo: typeof b.logo === "string" && b.logo ? b.logo : null };
  } catch {
    return null;
  }
}
