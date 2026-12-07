/**
 * The colour of the shop's logo, for stores that have not picked an accent colour.
 * Read once per logo and remembered in this browser, so a returning shopper sees the
 * store in its colour from the first paint.
 */
import { useEffect, useState } from "react";
import { readLogoColor } from "@/lib/logoColor";

const CACHE_PREFIX = "ezzy:store-logo-color:";
/** A found colour is kept for a month; "no colour" (which may be a failed download) for a day. */
const KEEP_COLOUR_MS = 30 * 24 * 60 * 60 * 1000;
const KEEP_NONE_MS = 24 * 60 * 60 * 1000;

type Picked = { url: string; color: string | null };

function readCache(slug: string, url: string | null | undefined, now = Date.now()): Picked | null {
  if (!slug || !url) return null;
  try {
    const raw = window.localStorage.getItem(CACHE_PREFIX + slug.toLowerCase());
    if (!raw) return null;
    const row = JSON.parse(raw) as { u?: unknown; c?: unknown; t?: unknown };
    if (row.u !== url || typeof row.t !== "number") return null;
    const color = typeof row.c === "string" && /^#[0-9a-f]{6}$/.test(row.c) ? row.c : null;
    if (now - row.t > (color ? KEEP_COLOUR_MS : KEEP_NONE_MS)) return null;
    return { url, color };
  } catch {
    return null;
  }
}

function writeCache(slug: string, picked: Picked): void {
  try {
    window.localStorage.setItem(
      CACHE_PREFIX + slug.toLowerCase(),
      JSON.stringify({ u: picked.url, c: picked.color, t: Date.now() }),
    );
  } catch {
    /* storage blocked: the colour is read again on the next visit */
  }
}

/** `wanted` false (the shop chose its own accent colour) reads nothing and returns null. */
export function useLogoColor(slug: string, logoUrl: string | null | undefined, wanted: boolean): string | null {
  const [picked, setPicked] = useState<Picked | null>(() => (wanted ? readCache(slug, logoUrl) : null));

  useEffect(() => {
    if (!wanted || !logoUrl || picked?.url === logoUrl) return;
    const cached = readCache(slug, logoUrl);
    if (cached) {
      setPicked(cached);
      return;
    }
    let live = true;
    void readLogoColor(logoUrl).then((color) => {
      if (!live) return;
      const next = { url: logoUrl, color };
      writeCache(slug, next);
      setPicked(next);
    });
    return () => {
      live = false;
    };
  }, [slug, logoUrl, wanted, picked?.url]);

  return wanted && logoUrl && picked?.url === logoUrl ? picked.color : null;
}
