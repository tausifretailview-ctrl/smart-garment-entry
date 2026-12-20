/**
 * Shared, 1-minute copy of a shop website's catalogue (Vercel Function, runs on Vercel only).
 *
 * Without it every shopper's phone asks the database for the whole catalogue (Ella Noor:
 * 481 products, 1,090 sizes, ~500 KB, ~1.5 s of database work) on every visit and on every
 * return to the tab. The database is the same one every shop bills on, so a rush of website
 * visitors also slowed billing. Here Vercel's CDN keeps one answer per shop for 60 seconds:
 * 1,000 visitors in a minute cost one catalogue read, not 1,000. (19 Dec 2026)
 *
 * Stock shown can be up to ~1 minute old. That is safe: checkout
 * (submit_public_storefront_order) checks free stock again under a per-shop lock.
 *
 * GET /api/storefront?slug=<shop slug>
 *   200 { v: 1, store, org, reviews, signals, details } (each = that RPC's data, or null)
 *   4xx/5xx: not cached; the page then reads the database directly as before.
 *
 * Only public (anon) functions are called, with the same publishable key the page uses.
 */

const SUPABASE_URL =
  process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "https://lkbbrqcsbhqjvsxiorvp.supabase.co";
const SUPABASE_KEY =
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxrYmJycWNzYmhxanZzeGlvcnZwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjI0NTAyMzIsImV4cCI6MjA3ODAyNjIzMn0.DkxBeR40bFS06Ea9TZcQ9KTuSgik5akoiQFv5mye4ts";

/** Fresh for 60 s; for 5 more minutes an old copy is served while one request refreshes it. */
const CACHED = "public, max-age=0, s-maxage=60, stale-while-revalidate=300";
const NOT_CACHED = "no-store";

type RpcResult = { ok: boolean; data: unknown };

async function rpc(name: string, slug: string): Promise<RpcResult> {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ p_slug: slug }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return { ok: false, data: null };
    return { ok: true, data: await res.json() };
  } catch {
    return { ok: false, data: null };
  }
}

function json(body: unknown, status: number, cache: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cache,
      // Public catalogue data only. Lets the bare inventoryshop.in store links (served by another
      // host with no /api of its own) read this shared copy from app.inventoryshop.in.
      "Access-Control-Allow-Origin": "*",
    },
  });
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== "GET") return json({ error: "GET only" }, 405, NOT_CACHED);
    const slug = (new URL(request.url).searchParams.get("slug") || "").trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]{0,99}$/.test(slug)) return json({ error: "bad slug" }, 400, NOT_CACHED);

    const [store, org, reviews, signals, details] = await Promise.all([
      rpc("get_public_storefront", slug),
      rpc("get_org_public_info", slug),
      rpc("get_public_product_reviews", slug),
      rpc("get_public_storefront_signals", slug),
      rpc("get_public_website_product_details", slug),
    ]);

    // Without the catalogue or the shop's settings the page must not cache a half answer.
    if (!store.ok || !org.ok) return json({ error: "store not available" }, 502, NOT_CACHED);

    return json(
      {
        v: 1,
        store: store.data,
        org: org.data,
        reviews: reviews.ok ? reviews.data : null,
        signals: signals.ok ? signals.data : null,
        details: details.ok && Array.isArray(details.data) ? details.data : null,
      },
      200,
      CACHED,
    );
  },
};
