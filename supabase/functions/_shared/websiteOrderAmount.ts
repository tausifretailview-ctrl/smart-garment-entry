// Server-side check of the amount a website shopper is asked to pay online (audit 2 Jan 2027).
//
// The saved order text ("STORE ORDER · … · Total ₹X · Pay ₹Y online · Due later ₹Z") is written
// by the shopper's browser, so it cannot be trusted on its own: someone could save a ₹3,200 order
// with "Pay ₹1 online". Before a payment is started, storefront-payment-link prices the order's
// saved lines (order_lines: variant + qty) from the shop's own website prices, takes off only the
// offer code and reward points the shop really allows, and refuses a payment below that.
//
// The store-wide website discount (Website → Theme) is taken off each price, as the store does.
// Pure maths here (tested in src/storefront/websiteOrderAmount.test.ts); the database reads are in
// loadWebsiteOrderPricing below.

/** Rupee rounding on the website (prices shown without paise, % offers rounded). */
export const AMOUNT_TOLERANCE = 2;
/** Same as ELLA_ADVANCE_PERCENT on the website: the smallest advance a shopper may pay. */
export const ADVANCE_PERCENT = 30;

export type PricedLine = { qty: number; unitPrice: number | null };

export type ServerOffer = {
  discountPercent: number | null;
  discountFlat: number | null;
  minOrder: number | null;
};

export type ServerPerks = {
  pointsEnabled: boolean;
  redemptionEnabled: boolean;
  points: number;
  pointValue: number;
  minPoints: number;
  maxRedeemPercent: number;
  minPurchaseForRedemption: number;
};

export type ClaimedAmounts = {
  total: number | null;
  payOnline: number | null;
  dueLater: number;
  offerCode: string | null;
  usesPoints: boolean;
};

function rupees(raw: string): number | null {
  const n = Number(raw.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

/** Reads Total / Pay ₹ online / Due later / Code / Points out of the saved order text. */
export function claimedAmountsFromOrder(message: string | null | undefined): ClaimedAmounts {
  const out: ClaimedAmounts = { total: null, payOnline: null, dueLater: 0, offerCode: null, usesPoints: false };
  for (const raw of String(message ?? "").split(" · ")) {
    const seg = raw.trim();
    let m = seg.match(/^Total ₹\s?([\d,]+(?:\.\d{1,2})?)$/);
    if (m) {
      out.total = rupees(m[1]);
      continue;
    }
    m = seg.match(/^Pay ₹\s?([\d,]+(?:\.\d{1,2})?) online\b/);
    if (m) {
      out.payOnline = rupees(m[1]);
      continue;
    }
    m = seg.match(/^Due later ₹\s?([\d,]+(?:\.\d{1,2})?)$/);
    if (m) {
      out.dueLater = rupees(m[1]) ?? 0;
      continue;
    }
    m = seg.match(/^Code (\S{1,40})(?: |$)/);
    if (m) {
      out.offerCode = m[1].toUpperCase();
      continue;
    }
    if (/^Points \d+ -₹/.test(seg)) out.usesPoints = true;
  }
  return out;
}

export type StoreDiscount = { type: "percent" | "amount"; value: number };

/** Website → Theme "Discount on all products" (same rule as storefrontDiscountedPrice). */
export function parseStoreDiscount(orgSettings: unknown): StoreDiscount | null {
  if (!orgSettings || typeof orgSettings !== "object" || Array.isArray(orgSettings)) return null;
  const raw = (orgSettings as Record<string, unknown>).storefront_discount as
    | { enabled?: unknown; type?: unknown; value?: unknown }
    | undefined;
  if (!raw || typeof raw !== "object" || raw.enabled !== true) return null;
  const type = raw.type === "amount" ? "amount" : "percent";
  const n = Number(raw.value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return { type, value: type === "percent" ? Math.min(90, n) : n };
}

export function storeDiscountedPrice(price: number, discount: StoreDiscount | null): number {
  if (!discount || price <= 0) return price;
  const next = discount.type === "percent" ? price * (1 - discount.value / 100) : price - discount.value;
  return next <= 0 ? price : Math.round(next);
}

/** Same rule as ellaOfferDiscount on the website. */
export function offerDiscount(subtotal: number, offer: ServerOffer | null): number {
  if (!offer || !Number.isFinite(subtotal) || subtotal <= 0) return 0;
  if (offer.minOrder != null && subtotal < offer.minOrder) return 0;
  if (offer.discountPercent != null && offer.discountPercent > 0) {
    return Math.min(subtotal, Math.round((subtotal * Math.min(offer.discountPercent, 90)) / 100));
  }
  if (offer.discountFlat != null && offer.discountFlat > 0) return Math.min(subtotal, Math.round(offer.discountFlat));
  return 0;
}

/** Same rule as ellaRedeemablePoints: the most rupees reward points may take off this amount. */
export function maxPointsAmount(amount: number, perks: ServerPerks | null): number {
  if (!perks || !perks.pointsEnabled || !perks.redemptionEnabled) return 0;
  if (perks.points <= 0 || perks.pointValue <= 0 || !Number.isFinite(amount) || amount <= 0) return 0;
  if (amount < perks.minPurchaseForRedemption) return 0;
  if (perks.points < perks.minPoints) return 0;
  const points = Math.min(perks.points, Math.floor((amount * perks.maxRedeemPercent) / 100 / perks.pointValue));
  return points > 0 ? Math.round(points * perks.pointValue) : 0;
}

export type AmountCheck =
  | { ok: true; amount: number; expectedTotal: number }
  | { ok: false; reason: string; expectedTotal: number | null };

/**
 * Is "Pay ₹Y online" on this order an honest amount for what was ordered?
 * - the order's Total is at least the lines' website value, less the real offer / points;
 * - paid in full: Pay = Total; advance: Pay ≥ 30% of Total and Pay + Due later = Total.
 */
export function checkOnlinePayAmount(input: {
  message: string | null | undefined;
  lines: PricedLine[];
  offer: ServerOffer | null;
  perks: ServerPerks | null;
}): AmountCheck {
  const claimed = claimedAmountsFromOrder(input.message);
  if (claimed.payOnline === null || claimed.payOnline <= 0) return { ok: false, reason: "no_online_amount", expectedTotal: null };
  if (claimed.total === null) return { ok: false, reason: "no_total", expectedTotal: null };

  const priced = input.lines.filter((l) => Number.isFinite(l.qty) && l.qty > 0);
  if (priced.length === 0 || priced.some((l) => l.unitPrice === null || !Number.isFinite(l.unitPrice) || l.unitPrice < 0)) {
    return { ok: false, reason: "lines_not_priced", expectedTotal: null };
  }
  const subtotal = priced.reduce((sum, l) => sum + (l.unitPrice as number) * l.qty, 0);
  if (subtotal <= 0) return { ok: false, reason: "lines_not_priced", expectedTotal: null };

  const afterCode = subtotal - (claimed.offerCode ? offerDiscount(subtotal, input.offer) : 0);
  const afterPoints = afterCode - (claimed.usesPoints ? maxPointsAmount(afterCode, input.perks) : 0);
  const expectedTotal = Math.max(0, Math.round(afterPoints));

  if (claimed.total + AMOUNT_TOLERANCE < expectedTotal) return { ok: false, reason: "total_below_prices", expectedTotal };
  const pay = claimed.payOnline;
  if (claimed.dueLater > 0) {
    const minAdvance = Math.round((claimed.total * ADVANCE_PERCENT) / 100);
    if (pay + AMOUNT_TOLERANCE < minAdvance) return { ok: false, reason: "advance_too_small", expectedTotal };
    if (pay + claimed.dueLater + AMOUNT_TOLERANCE < claimed.total) return { ok: false, reason: "parts_below_total", expectedTotal };
  } else if (pay + AMOUNT_TOLERANCE < claimed.total) {
    return { ok: false, reason: "pay_below_total", expectedTotal };
  }
  return { ok: true, amount: pay, expectedTotal };
}

// ---------------------------------------------------------------------------------------------
// Database reads (service role, inside storefront-payment-link)

type Db = {
  // deno-lint-ignore no-explicit-any
  from: (table: string) => any;
};

type OrderLine = { variant_id?: unknown; product_id?: unknown; qty?: unknown };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Prices the saved order lines the way the website shows them
 * (website display price, else the size's sale price, else the product's default sale price)
 * and loads the offer code and the shopper's points the text claims.
 */
export async function loadWebsiteOrderPricing(
  db: Db,
  orgId: string,
  orderLines: unknown,
  message: string | null | undefined,
  phoneDigits: string,
): Promise<{ lines: PricedLine[]; offer: ServerOffer | null; perks: ServerPerks | null }> {
  const raw: OrderLine[] = Array.isArray(orderLines) ? orderLines : [];
  const wanted = raw
    .map((l) => ({
      variantId: String(l?.variant_id ?? ""),
      productId: String(l?.product_id ?? ""),
      qty: Math.floor(Number(l?.qty ?? 0)),
    }))
    .filter((l) => UUID_RE.test(l.variantId) && UUID_RE.test(l.productId) && l.qty > 0)
    .slice(0, 60);

  let lines: PricedLine[] = [];
  const { data: orgRow } = await db.from("organizations").select("settings").eq("id", orgId).maybeSingle();
  const storeDiscount = parseStoreDiscount(orgRow?.settings);
  if (wanted.length > 0) {
    const variantIds = [...new Set(wanted.map((l) => l.variantId))];
    const productIds = [...new Set(wanted.map((l) => l.productId))];
    const [{ data: variants }, { data: products }, { data: listed }] = await Promise.all([
      db.from("product_variants").select("id, product_id, sale_price").eq("organization_id", orgId).in("id", variantIds),
      db.from("products").select("id, default_sale_price").eq("organization_id", orgId).in("id", productIds),
      db
        .from("website_products")
        .select("product_id, variant_id, display_price")
        .eq("organization_id", orgId)
        .eq("is_active", true)
        .in("product_id", productIds),
    ]);
    const variantById = new Map<string, { product_id: string; sale_price: unknown }>(
      (variants ?? []).map((v: { id: string; product_id: string; sale_price: unknown }) => [v.id, v]),
    );
    const productById = new Map<string, { default_sale_price: unknown }>(
      (products ?? []).map((p: { id: string; default_sale_price: unknown }) => [p.id, p]),
    );
    type Listed = { product_id: string; variant_id: string | null; display_price: unknown };
    const listedRows: Listed[] = listed ?? [];
    lines = wanted.map((l) => {
      const variant = variantById.get(l.variantId);
      if (!variant || variant.product_id !== l.productId) return { qty: l.qty, unitPrice: null };
      const wp = listedRows.find((r) => r.product_id === l.productId && r.variant_id === l.variantId)
        ?? listedRows.find((r) => r.product_id === l.productId && !r.variant_id);
      const price = numOrNull(wp?.display_price)
        ?? numOrNull(variant.sale_price)
        ?? numOrNull(productById.get(l.productId)?.default_sale_price);
      return { qty: l.qty, unitPrice: price === null ? null : storeDiscountedPrice(price, storeDiscount) };
    });
  }

  const claimed = claimedAmountsFromOrder(message);
  let offer: ServerOffer | null = null;
  if (claimed.offerCode) {
    const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10); // Asia/Kolkata date
    const { data: rows } = await db
      .from("push_campaigns")
      .select("offer_code, valid_till, status, website_discount_percent, website_discount_flat, website_min_order, created_at")
      .eq("organization_id", orgId)
      .in("status", ["sending", "done"])
      .ilike("offer_code", claimed.offerCode)
      .order("created_at", { ascending: false })
      .limit(5);
    const hit = (rows ?? []).find((r: { offer_code: string | null; valid_till: string | null }) =>
      String(r.offer_code ?? "").trim().toUpperCase() === claimed.offerCode
      && (!r.valid_till || String(r.valid_till).slice(0, 10) >= today)
    );
    if (hit) {
      offer = {
        discountPercent: numOrNull(hit.website_discount_percent),
        discountFlat: numOrNull(hit.website_discount_flat),
        minOrder: numOrNull(hit.website_min_order),
      };
    }
  }

  let perks: ServerPerks | null = null;
  if (claimed.usesPoints && phoneDigits.length >= 10) {
    const last10 = phoneDigits.slice(-10);
    const [{ data: settingsRow }, { data: customers }] = await Promise.all([
      db.from("settings").select("sale_settings").eq("organization_id", orgId).maybeSingle(),
      db
        .from("customers")
        .select("phone, points_balance")
        .eq("organization_id", orgId)
        .is("deleted_at", null)
        .like("phone", `%${last10}`)
        .limit(20),
    ]);
    let ss: Record<string, unknown> = {};
    try {
      const v = settingsRow?.sale_settings;
      ss = (typeof v === "string" ? JSON.parse(v) : v) ?? {};
    } catch {
      ss = {};
    }
    const points = Math.max(
      0,
      ...((customers ?? []) as Array<{ phone: string | null; points_balance: unknown }>)
        .filter((c) => String(c.phone ?? "").replace(/\D/g, "").slice(-10) === last10)
        .map((c) => Math.floor(Number(c.points_balance ?? 0)) || 0),
    );
    const on = ss.enable_points_system === true || ss.enable_points_system === "true";
    perks = {
      pointsEnabled: on,
      redemptionEnabled: on && (ss.enable_points_redemption === true || ss.enable_points_redemption === "true"),
      points,
      pointValue: numOrNull(ss.points_redemption_value) ?? 1,
      minPoints: numOrNull(ss.min_points_for_redemption) ?? 1,
      maxRedeemPercent: Math.min(100, Math.max(0, numOrNull(ss.max_redemption_percent) ?? 50)),
      minPurchaseForRedemption: numOrNull(ss.min_purchase_for_redemption) ?? 0,
    };
  }

  return { lines, offer, perks };
}
