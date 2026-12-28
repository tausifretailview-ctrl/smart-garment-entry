import { createClient } from "@supabase/supabase-js";
import type { PublicStorefrontPayload } from "@/lib/websiteTypes";
import { attachSectionsToPublicPayload } from "@/lib/websiteSectionStore";
import { applyWebsiteProductDetails } from "@/lib/websiteProductDetails";
import { parseStorefrontTheme } from "@/lib/storefrontThemes";
import { parseStorefrontBanners } from "@/lib/storefrontBanners";
import { parseStorefrontVideos } from "@/lib/storefrontVideos";
import { parseStorefrontShowcase } from "@/lib/storefrontShowcase";
import { parsePublicProductReviews } from "@/lib/productReviewsPublic";
import { parseStorefrontSizeHelper } from "@/lib/sizeHelper";
import { storefrontTrialRoomForStore } from "@/lib/trialRoom";
import { applyProductSpins } from "@/lib/productSpin";
import { parseStorefrontSignals } from "@/lib/storefrontSignals";
import { parseStorefrontRequests, type StorefrontRequestKind } from "@/lib/storefrontRequests";
import { parseStorefrontCurrency, parseStorefrontStrips } from "@/lib/storefrontStrips";
import { enrichPublicStorefrontShop, type OrgPublicInfoSlice } from "./storefrontTheme";
import { shopperAccountFromRpc, type ShopperAccount } from "./websiteShopper";
import { offerFromRpc, perksFromRpc, type StorefrontOffer, type StorefrontPerks } from "./ellaPerks";
import { parseStorefrontHideOutOfStock, storefrontVisibleProducts } from "@/lib/storefrontOutOfStock";
import { applyStorefrontDiscount, parseStorefrontDiscount } from "@/lib/storefrontDiscount";
import { parseStorefrontPolicies } from "@/lib/storefrontPolicies";

const storefrontClient = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  },
);

type StorefrontRaw = {
  store: unknown;
  org: unknown;
  reviews: unknown;
  signals: unknown;
  /** get_public_website_product_details rows; null = read them separately (fallback). */
  details: unknown[] | null;
};

/**
 * Where the shared copy lives. The ERP's Vercel project serves /api/storefront on its own hosts
 * (app.inventoryshop.in, ellanoor.in, *.vercel.app). The bare inventoryshop.in store links are
 * served by another host with no /api there (the path answers with the page itself), so those
 * stores ask the ERP host directly (the answer carries Access-Control-Allow-Origin: *).
 */
export const STOREFRONT_CACHE_ORIGIN = "https://app.inventoryshop.in";

export function storefrontCacheUrls(slug: string, hostname: string | null | undefined): string[] {
  const q = `/api/storefront?slug=${encodeURIComponent(slug.trim().toLowerCase())}`;
  const host = (hostname || "").toLowerCase();
  if (host === "inventoryshop.in" || host === "www.inventoryshop.in") return [`${STOREFRONT_CACHE_ORIGIN}${q}`];
  if (!host || host === "localhost" || host === "127.0.0.1" || `https://${host}` === STOREFRONT_CACHE_ORIGIN) return [q];
  // Any other host (a shop's own domain): its own /api first, then the ERP host.
  return [q, `${STOREFRONT_CACHE_ORIGIN}${q}`];
}

async function fetchStorefrontCache(url: string): Promise<StorefrontRaw | null> {
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(10000) : undefined,
    });
    if (!res.ok || !(res.headers.get("content-type") || "").includes("application/json")) return null;
    const body = (await res.json()) as Partial<StorefrontRaw> & { v?: number };
    if (body?.v !== 1 || !body.store || typeof body.store !== "object") return null;
    return {
      store: body.store,
      org: body.org ?? null,
      reviews: body.reviews ?? null,
      signals: body.signals ?? null,
      details: Array.isArray(body.details) ? body.details : null,
    };
  } catch {
    return null;
  }
}

/**
 * The shared 1-minute copy of the catalogue (api/storefront.ts on Vercel), so a rush of shoppers
 * does not read the whole catalogue from the database once per phone. Null when it is not there
 * (local dev, an error): the page then reads the database directly as before.
 */
async function loadStorefrontFromCache(slug: string): Promise<StorefrontRaw | null> {
  if (typeof fetch !== "function") return null;
  const hostname = typeof window !== "undefined" ? window.location?.hostname : "";
  for (const url of storefrontCacheUrls(slug, hostname)) {
    const raw = await fetchStorefrontCache(url);
    if (raw) return raw;
  }
  return null;
}

/**
 * get_public_product_reviews answers 404 on a database where the reviews SQL has not run. Once
 * this browser has seen that, it stops asking for a day (one wasted round trip per visit).
 */
const REVIEWS_MISSING_KEY = "st-reviews-rpc-missing";
const REVIEWS_MISSING_MS = 24 * 60 * 60 * 1000;

function reviewsRpcKnownMissing(): boolean {
  try {
    const at = Number(window.localStorage.getItem(REVIEWS_MISSING_KEY));
    return Number.isFinite(at) && at > 0 && Date.now() - at < REVIEWS_MISSING_MS;
  } catch {
    return false;
  }
}

function rememberReviewsRpcMissing(error: unknown): void {
  const e = error as { code?: unknown; status?: unknown; message?: unknown } | null;
  // PostgREST: PGRST202 = function not found (HTTP 404).
  if (!e || (e.code !== "PGRST202" && e.status !== 404)) return;
  try {
    window.localStorage.setItem(REVIEWS_MISSING_KEY, String(Date.now()));
  } catch {
    /* private mode: ask again next time */
  }
}

async function loadStorefrontFromDatabase(slug: string): Promise<StorefrontRaw> {
  const [storeRes, orgRes, reviewsRes, signalsRes] = await Promise.all([
    storefrontClient.rpc("get_public_storefront" as never, { p_slug: slug } as never),
    storefrontClient.rpc("get_org_public_info" as never, { p_slug: slug } as never),
    // Stars + approved reviews. Any failure (including the function not existing yet) = no reviews.
    reviewsRpcKnownMissing()
      ? Promise.resolve({ data: null, error: true })
      : Promise.resolve(storefrontClient.rpc("get_public_product_reviews" as never, { p_slug: slug } as never))
          .then((res) => {
            if (res.error) rememberReviewsRpcMissing(res.error);
            return res;
          })
          .catch(() => ({ data: null, error: true })),
    // Best sellers / selling fast / just arrived / bought together. Any failure = none.
    Promise.resolve(storefrontClient.rpc("get_public_storefront_signals" as never, { p_slug: slug } as never)).catch(
      () => ({ data: null, error: true }),
    ),
  ]);
  if (storeRes.error) throw storeRes.error;
  return {
    store: storeRes.data,
    org: orgRes.error ? null : orgRes.data,
    reviews: reviewsRes.error ? null : reviewsRes.data,
    signals: signalsRes.error ? null : signalsRes.data,
    details: null,
  };
}

export async function loadPublicStorefront(slug: string): Promise<PublicStorefrontPayload> {
  const raw = (await loadStorefrontFromCache(slug)) ?? (await loadStorefrontFromDatabase(slug));
  const data = raw.store;
  if (!data || typeof data !== "object") return { published: false };

  const payload = data as PublicStorefrontPayload;
  const orgInfo = raw.org as OrgPublicInfoSlice | null;

  if (payload.shop) {
    payload.shop = enrichPublicStorefrontShop(payload.shop, orgInfo);
  }

  // Website → Theme → "Out of stock: remove from website": sold-out products are left out of
  // every list and section (they come back when stock arrives).
  if (payload.products?.length) {
    payload.products = storefrontVisibleProducts(payload.products, parseStorefrontHideOutOfStock(orgInfo?.settings));
  }

  if (orgInfo?.id && payload.products?.length) {
    const { details, spins } = raw.details
      ? websiteProductExtrasFromRows(raw.details)
      : await loadWebsiteProductExtras(slug, orgInfo.id);
    payload.products = applyProductSpins(applyWebsiteProductDetails(payload.products, details), spins);
  }

  // Website → Theme → "Discount on all products": the old price stays for the struck-through label.
  if (payload.products?.length) {
    payload.products = applyStorefrontDiscount(payload.products, parseStorefrontDiscount(orgInfo?.settings));
  }

  payload.theme = parseStorefrontTheme(orgInfo?.settings);
  payload.banners = parseStorefrontBanners(orgInfo?.settings);
  payload.videos = parseStorefrontVideos(orgInfo?.settings);
  payload.showcase = parseStorefrontShowcase(orgInfo?.settings);
  payload.sizeHelper = parseStorefrontSizeHelper(orgInfo?.settings);
  payload.requests = parseStorefrontRequests(orgInfo);
  payload.trialRoom = storefrontTrialRoomForStore(orgInfo);
  payload.strips = parseStorefrontStrips(orgInfo?.settings);
  payload.currency = parseStorefrontCurrency(orgInfo?.settings);
  payload.signals = parseStorefrontSignals(raw.signals);
  payload.reviews = parsePublicProductReviews(raw.reviews);
  payload.policies = parseStorefrontPolicies(orgInfo?.settings);
  payload.business_name = (orgInfo?.business_name || "").trim() || null;

  return attachSectionsToPublicPayload(payload, orgInfo?.settings);
}

type WebsiteProductExtraRow = { id: string; display_name?: string | null; description?: string | null; spin_urls?: unknown };

function websiteProductExtrasFromRows(data: unknown[]): {
  details: Array<{ id: string; display_name: string | null; description: string | null }>;
  spins: Array<{ id: string; spin_urls: unknown }>;
} {
  const rows = (data as WebsiteProductExtraRow[]).filter((r) => r && typeof r.id === "string");
  return {
    details: rows
      .filter((r) => r.display_name || r.description)
      .map((r) => ({ id: r.id, display_name: r.display_name ?? null, description: r.description ?? null })),
    spins: rows.filter((r) => Array.isArray(r.spin_urls) && r.spin_urls.length > 0).map((r) => ({ id: r.id, spin_urls: r.spin_urls })),
  };
}

/**
 * Website name, description and 360° frames per listing. First through
 * get_public_website_product_details (SQL 171): a server function that reads only the active
 * listings of a published store, so it does not depend on the table's public read rules. Before
 * that function exists (or if it fails) the store reads the table directly as before.
 */
async function loadWebsiteProductExtras(
  slug: string,
  orgId: string,
): Promise<{
  details: Array<{ id: string; display_name: string | null; description: string | null }>;
  spins: Array<{ id: string; spin_urls: unknown }>;
}> {
  try {
    const { data, error } = await storefrontClient.rpc("get_public_website_product_details" as never, { p_slug: slug } as never);
    if (!error && Array.isArray(data)) return websiteProductExtrasFromRows(data);
  } catch {
    /* function not added yet: read the table below */
  }
  const [details, spins] = await Promise.all([loadWebsiteProductDetails(orgId), loadWebsiteProductSpins(orgId)]);
  return { details, spins };
}

/**
 * Website name + description per listing. Read straight from website_products
 * (anon can select active rows of published stores) so get_public_storefront
 * does not need to change. Any error, including the columns not existing yet,
 * leaves the store on ERP names with no description.
 */
async function loadWebsiteProductDetails(
  orgId: string,
): Promise<Array<{ id: string; display_name: string | null; description: string | null }>> {
  try {
    const { data, error } = await storefrontClient
      .from("website_products" as never)
      .select("id, display_name, description")
      .eq("organization_id", orgId)
      .eq("is_active", true)
      .or("display_name.not.is.null,description.not.is.null");
    if (error || !Array.isArray(data)) return [];
    return data as Array<{ id: string; display_name: string | null; description: string | null }>;
  } catch {
    return [];
  }
}

/**
 * 360° spin frames per listing, read the same way as the website details. A separate request on
 * purpose: if the spin_urls column has not been added yet, only the spin is missing and the
 * store's names and descriptions still load.
 */
async function loadWebsiteProductSpins(orgId: string): Promise<Array<{ id: string; spin_urls: unknown }>> {
  try {
    const { data, error } = await storefrontClient
      .from("website_products" as never)
      .select("id, spin_urls")
      .eq("organization_id", orgId)
      .eq("is_active", true)
      .not("spin_urls", "eq", "{}");
    if (error || !Array.isArray(data)) return [];
    return data as Array<{ id: string; spin_urls: unknown }>;
  } catch {
    return [];
  }
}

/** "Reserve & try in store" / "Tell me when it's back" for one size; lands in Website → Enquiries. */
export async function submitStorefrontRequest(payload: {
  slug: string;
  kind: StorefrontRequestKind;
  customerName: string;
  customerPhone: string;
  productId: string;
  variantId: string;
}): Promise<{ ok: boolean; error?: string; holdUntil: string | null }> {
  const { data, error } = await storefrontClient.rpc("submit_public_storefront_request" as never, {
    p_slug: payload.slug,
    p_kind: payload.kind,
    p_customer_name: payload.customerName,
    p_customer_phone: payload.customerPhone,
    p_product_id: payload.productId,
    p_variant_id: payload.variantId,
  } as never);
  if (error) return { ok: false, error: "This is not available right now. Please message the shop.", holdUntil: null };
  const res = (data ?? {}) as { ok?: boolean; error?: string; hold_until?: string | null };
  return {
    ok: res.ok === true,
    error: typeof res.error === "string" ? res.error : undefined,
    holdUntil: typeof res.hold_until === "string" ? res.hold_until : null,
  };
}

export async function submitStorefrontEnquiry(payload: {
  slug: string;
  customerName: string;
  customerPhone: string;
  message?: string | null;
  productId?: string | null;
}): Promise<{ ok: boolean; error?: string; status?: number }> {
  const { data, error } = await storefrontClient.rpc("submit_public_storefront_enquiry" as never, {
    p_slug: payload.slug,
    p_customer_name: payload.customerName,
    p_customer_phone: payload.customerPhone,
    p_message: payload.message ?? null,
    p_product_id: payload.productId ?? null,
  } as never);

  if (error) {
    return { ok: false, error: error.message || "Could not submit enquiry" };
  }

  const result = data as { ok?: boolean; error?: string; status?: number } | null;
  if (!result || result.ok === false) {
    return {
      ok: false,
      error: result?.error || "Could not submit enquiry",
      status: result?.status,
    };
  }
  return { ok: true };
}

/**
 * Website checkout (SQL 190): checks every size still has free stock (stock minus other open
 * website orders), saves the order and holds its stock until the shop bills or cancels it.
 * On a database without that SQL the order is saved the old way (no stock held).
 */
export async function submitStorefrontOrder(payload: {
  slug: string;
  customerName: string;
  customerPhone: string;
  message: string;
  productId?: string | null;
  lines: Array<{ productId: string; variantId: string | null; qty: number; madeToOrder?: boolean }>;
  /** SQL 198: remember the shopper on this browser and save them in Customer Master. */
  shopper?: { key: string; address: string; pincode: string } | null;
  /**
   * SQL 230: "Place order & pay" — saved hidden (awaiting payment, stock held 30 minutes) and only
   * shown in Order Book once the gateway confirms the money. Older database: saved as Booked.
   */
  payOnline?: boolean;
}): Promise<{ ok: boolean; error?: string; status?: number; awaitingPayment?: boolean }> {
  const args = {
    p_slug: payload.slug,
    p_customer_name: payload.customerName,
    p_customer_phone: payload.customerPhone,
    p_message: payload.message,
    p_product_id: payload.productId ?? null,
    p_lines: payload.lines.map((line) => ({
      product_id: line.productId,
      variant_id: line.variantId,
      qty: line.qty,
      mto: line.madeToOrder === true,
    })),
  };
  type RpcReply = { data: unknown; error: { code?: string; message?: string } | null };
  let reply: RpcReply | null = null;
  if (payload.payOnline) {
    reply = (await storefrontClient.rpc("submit_public_storefront_order_online" as never, {
      ...args,
      p_shopper: payload.shopper ?? null,
    } as never)) as RpcReply;
    if (reply.error && isMissingRpcError(reply.error)) reply = null;
  }
  if (!reply && payload.shopper) {
    reply = (await storefrontClient.rpc("submit_public_storefront_order_v2" as never, {
      ...args,
      p_shopper: payload.shopper,
    } as never)) as RpcReply;
  }
  // No shopper, or a database without SQL 198: place the order the SQL 190 way.
  if (!reply || (reply.error && isMissingRpcError(reply.error))) {
    reply = (await storefrontClient.rpc("submit_public_storefront_order" as never, args as never)) as RpcReply;
  }
  const { data, error } = reply;
  if (error) {
    if (isMissingRpcError(error)) return submitStorefrontEnquiry(payload);
    return { ok: false, error: error.message || "Could not place the order" };
  }
  const result = data as { ok?: boolean; error?: string; status?: number } | null;
  if (!result || result.ok === false) {
    return { ok: false, error: result?.error || "Could not place the order", status: result?.status };
  }
  return { ok: true, awaitingPayment: (result as { awaiting_payment?: boolean }).awaiting_payment === true };
}

/** "My orders" (SQL 198): the orders placed from this browser. Null when unknown / not set up. */
export async function loadStorefrontShopper(slug: string, key: string): Promise<ShopperAccount | null> {
  try {
    const { data, error } = await storefrontClient.rpc("get_public_storefront_shopper" as never, {
      p_slug: slug,
      p_key: key,
    } as never);
    if (error) return null;
    return shopperAccountFromRpc(data);
  } catch {
    return null;
  }
}

/** PostgREST "function not found" (the SQL that adds it has not run on this database). */
function isMissingRpcError(error: { code?: string; message?: string }): boolean {
  return error.code === "PGRST202" || /could not find the function/i.test(String(error.message ?? ""));
}

/**
 * After a website order is saved: the shop's own WhatsApp (Ezzy ERP WhatsApp / WappConnect) sends
 * the shopper "Order confirmed" text + order PDF (storefront-order-whatsapp). Never blocks the
 * order: any failure is ignored, the order is already with the shop.
 */
export function requestOrderWhatsAppConfirmation(payload: {
  slug: string;
  customerPhone: string;
  /** The exact enquiry text just saved; the server only sends for that saved order. */
  message: string;
  orderRef: string;
  lines: Array<{ productId: string; code: string; size: string | null; qty: number; priceLabel: string }>;
}): void {
  try {
    const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    void fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/storefront-order-whatsapp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* order already placed */
  }
}

/** Reward points on this mobile at this shop. Null when the lookup is unavailable (SQL not applied, throttled). */
export async function loadShopperPerks(slug: string, phone: string): Promise<StorefrontPerks | null> {
  try {
    const { data, error } = await storefrontClient.rpc("get_public_storefront_customer_perks" as never, {
      p_slug: slug,
      p_phone: phone,
    } as never);
    if (error) return null;
    return perksFromRpc(data);
  } catch {
    return null;
  }
}

export type OfferCodeCheck =
  | { status: "valid"; offer: StorefrontOffer }
  | { status: "invalid" }
  | { status: "unavailable" };

export async function checkShopOfferCode(slug: string, code: string): Promise<OfferCodeCheck> {
  try {
    const { data, error } = await storefrontClient.rpc("check_public_storefront_offer_code" as never, {
      p_slug: slug,
      p_code: code,
    } as never);
    if (error || !data || typeof data !== "object") return { status: "unavailable" };
    const d = data as { ok?: boolean; error?: string };
    if (d.ok !== true) return d.error === "invalid_code" ? { status: "invalid" } : { status: "unavailable" };
    const offer = offerFromRpc(data);
    return offer ? { status: "valid", offer } : { status: "invalid" };
  } catch {
    return { status: "unavailable" };
  }
}

/**
 * AI Trial Room: the shopper's photo + a product → a preview of them wearing it
 * (storefront-try-on edge function). The photo is sent for this one preview and not stored.
 */
export async function requestTryOn(payload: {
  slug: string;
  productId: string;
  /** The product photo on screen; the server uses it only if it belongs to the product. */
  photoUrl?: string | null;
  /** JPEG data URL, already scaled down by the store. */
  photo: string;
}): Promise<{ ok: boolean; image?: string; error?: string }> {
  const fallback = "The trial room is not available right now. Please try again.";
  try {
    const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/storefront-try-on`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => null)) as { image?: unknown; error?: unknown } | null;
    if (res.ok && typeof data?.image === "string" && data.image.startsWith("data:image/")) {
      return { ok: true, image: data.image };
    }
    return { ok: false, error: typeof data?.error === "string" && data.error ? data.error : fallback };
  } catch {
    return { ok: false, error: "No internet connection. Please try again." };
  }
}

export type StorefrontOnlineGateway = "razorpay" | "phonepe";

function storefrontFunctionUrl(name: string): { url: string; headers: Record<string, string> } {
  const key = String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "");
  return {
    url: `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${name}`,
    headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
  };
}

export type StorefrontOnlinePayment = {
  gateway: StorefrontOnlineGateway;
  /** "standard": Razorpay popup on the store page; "link": the gateway's own payment page. */
  checkout: "standard" | "link";
  /** Razorpay test keys (store opened with ?paytest=1): no real money, the order is not marked paid. */
  test: boolean;
  /** The payment function handles "awaiting payment" orders (SQL 230); older one: save as Booked. */
  awaiting: boolean;
};

/**
 * Does this shop take payments through its own gateway (Settings → Payments, live keys)?
 * Then every website order is paid in the Razorpay popup, or on a payment page (PhonePe).
 * Any failure (function not deployed, network) means "no": the QR / UPI ID checkout stays.
 */
export async function checkStorefrontOnlinePayment(
  slug: string,
  options: { test?: boolean } = {},
): Promise<StorefrontOnlinePayment | null> {
  try {
    const { url, headers } = storefrontFunctionUrl("storefront-payment-link");
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ mode: "check", slug, test: options.test === true }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { gateway?: unknown; checkout?: unknown; test?: unknown; awaiting?: unknown };
    if (data.gateway !== "razorpay" && data.gateway !== "phonepe") return null;
    return {
      gateway: data.gateway,
      checkout: data.checkout === "standard" && data.gateway === "razorpay" ? "standard" : "link",
      test: data.test === true,
      awaiting: data.awaiting === true,
    };
  } catch {
    return null;
  }
}

export type StorefrontRazorpayOrder = {
  orderId: string;
  /** Paise. */
  amount: number;
  currency: string;
  keyId: string;
  name: string;
  test: boolean;
};

/** Razorpay order for an order that was just saved (the server reads the amount from that order). */
export async function createStorefrontRazorpayOrder(payload: {
  slug: string;
  customerPhone: string;
  message: string;
  orderRef: string;
  test?: boolean;
}): Promise<{ ok: true; order: StorefrontRazorpayOrder } | { ok: false; error: string }> {
  try {
    const { url, headers } = storefrontFunctionUrl("storefront-payment-link");
    const res = await fetch(url, { method: "POST", headers, body: JSON.stringify({ mode: "order", ...payload }) });
    const data = (await res.json().catch(() => null)) as Partial<StorefrontRazorpayOrder> & { error?: unknown } | null;
    if (
      res.ok &&
      data &&
      typeof data.orderId === "string" &&
      /^order_/.test(data.orderId) &&
      typeof data.keyId === "string" &&
      /^rzp_(live|test)_/.test(data.keyId) &&
      typeof data.amount === "number" &&
      data.amount >= 100
    ) {
      return {
        ok: true,
        order: {
          orderId: data.orderId,
          amount: data.amount,
          currency: typeof data.currency === "string" ? data.currency : "INR",
          keyId: data.keyId,
          name: typeof data.name === "string" ? data.name : "",
          test: data.test === true,
        },
      };
    }
    return { ok: false, error: typeof data?.error === "string" ? data.error : "Could not start the payment" };
  } catch {
    return { ok: false, error: "Could not start the payment" };
  }
}

/** After a reload: was the popup order paid meanwhile (popup check or webhook)? */
export async function checkStorefrontRazorpayPaid(slug: string, razorpayOrderId: string): Promise<boolean> {
  try {
    const { url, headers } = storefrontFunctionUrl("storefront-payment-link");
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ mode: "status", slug, razorpay_order_id: razorpayOrderId }),
    });
    const data = (await res.json().catch(() => null)) as { paid?: unknown } | null;
    return res.ok && data?.paid === true;
  } catch {
    return false;
  }
}

/** Online payment could not start: the waiting order goes to the shop as Booked (pay by QR). */
export async function markStorefrontOrderUnpaid(payload: {
  slug: string;
  customerPhone: string;
  message: string;
}): Promise<void> {
  try {
    const { url, headers } = storefrontFunctionUrl("storefront-payment-link");
    await fetch(url, { method: "POST", headers, body: JSON.stringify({ mode: "unpaid", ...payload }) });
  } catch {
    /* the order stays hidden; the shop still gets it if a payment comes in */
  }
}

/** Popup said paid: the server checks Razorpay's signature before the order is marked paid. */
export async function verifyStorefrontRazorpayPayment(payload: {
  slug: string;
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}): Promise<{ ok: true; test: boolean } | { ok: false; error: string }> {
  try {
    const { url, headers } = storefrontFunctionUrl("storefront-payment-link");
    const res = await fetch(url, { method: "POST", headers, body: JSON.stringify({ mode: "verify", ...payload }) });
    const data = (await res.json().catch(() => null)) as { paid?: unknown; test?: unknown; error?: unknown } | null;
    if (res.ok && data?.paid === true) return { ok: true, test: data.test === true };
    return { ok: false, error: typeof data?.error === "string" ? data.error : "Payment could not be verified" };
  } catch {
    return { ok: false, error: "Payment could not be verified" };
  }
}

/** Payment page for an order that was just saved (the server reads the amount from that order). */
export async function createStorefrontPaymentLink(payload: {
  slug: string;
  customerPhone: string;
  message: string;
  orderRef: string;
  returnUrl: string;
}): Promise<{ ok: true; paymentUrl: string } | { ok: false; error: string }> {
  try {
    const { url, headers } = storefrontFunctionUrl("storefront-payment-link");
    const res = await fetch(url, { method: "POST", headers, body: JSON.stringify({ mode: "create", ...payload }) });
    const data = (await res.json().catch(() => null)) as { paymentUrl?: unknown; error?: unknown } | null;
    const paymentUrl = typeof data?.paymentUrl === "string" ? data.paymentUrl : "";
    if (res.ok && /^https:\/\//.test(paymentUrl)) return { ok: true, paymentUrl };
    return { ok: false, error: typeof data?.error === "string" ? data.error : "Could not open the payment page" };
  } catch {
    return { ok: false, error: "Could not open the payment page" };
  }
}
