/**
 * Leads app: shop logo + name on the loading screen, never the blue "Ezzy ERP" one. The Leads
 * login page and the app save the shop's name and logo here; the inline splash in index.html
 * (before any JS loads) and AppBootSplash (while the app's screens load) draw them on the dark
 * violet Leads background. Same idea as src/lib/dispatchBootBrand.ts.
 *
 * Keep LEADS_BRAND_KEY and isLeadsBootPath in step with the inline script in index.html.
 */
import { isLeadsAppMode } from "@/lib/leadsAppMode";

export const LEADS_BRAND_KEY = "ezzy:leads-brand";

export type LeadsBootBrand = { slug: string; name: string; logo: string | null };

/** /<shop>/leads-app (and its screens) and /<shop>/leads-app-login. */
export function isLeadsBootPath(pathname: string): boolean {
  return /^\/[^/]+\/leads-app(-login)?(\/|$)/i.test(pathname);
}

/** True while the Leads app (Android app, or its pages in a browser) is opening. */
export function isLeadsBoot(): boolean {
  if (typeof window === "undefined") return false;
  return isLeadsBootPath(window.location.pathname) || isLeadsAppMode();
}

export function writeLeadsBootBrand(brand: LeadsBootBrand): void {
  if (!brand.slug || !brand.name) return;
  try {
    const next = JSON.stringify({ slug: brand.slug, name: brand.name, logo: brand.logo || null });
    if (window.localStorage.getItem(LEADS_BRAND_KEY) !== next) window.localStorage.setItem(LEADS_BRAND_KEY, next);
  } catch {
    /* storage blocked: the next opening shows the plain Leads loader */
  }
}

/** The shop saved on the last opening; not shown on a page of another shop. */
export function readLeadsBootBrand(pathname?: string): LeadsBootBrand | null {
  try {
    const raw = window.localStorage.getItem(LEADS_BRAND_KEY);
    if (!raw) return null;
    const b = JSON.parse(raw) as Partial<LeadsBootBrand> | null;
    if (!b || typeof b.name !== "string" || !b.name || typeof b.slug !== "string") return null;
    const path = pathname ?? window.location.pathname;
    if (isLeadsBootPath(path)) {
      const pathSlug = path.split("/").filter(Boolean)[0] ?? "";
      if (pathSlug.toLowerCase() !== b.slug.toLowerCase()) return null;
    }
    return { slug: b.slug, name: b.name, logo: typeof b.logo === "string" && b.logo ? b.logo : null };
  } catch {
    return null;
  }
}
