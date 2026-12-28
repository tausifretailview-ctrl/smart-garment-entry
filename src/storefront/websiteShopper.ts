/**
 * Website shopper remembered on this phone / computer (SQL 198).
 *
 * The browser keeps a long random key per shop. The checkout sends it with the order; the
 * server stores only its SHA-256 beside the shopper's details and links the order to it.
 * "My orders" sends the key back and gets the orders placed from this browser. Typing a
 * mobile number never shows anyone's orders: anyone can type any number at checkout.
 */

export type SavedShopper = {
  key: string;
  customerName: string;
  customerPhone: string;
  address: string;
  pincode: string;
};

export type ShopperOrderItem = { name: string; size: string | null; colour: string | null; qty: number };

export type ShopperOrderBill = {
  number: string;
  date: string | null;
  amount: number;
  paid: number;
  status: string | null;
};

export type ShopperOrder = {
  id: string;
  createdAt: string;
  status: string;
  items: ShopperOrderItem[];
  /** From the order text when the order has no saved lines (older orders). */
  itemsText: string;
  total: number | null;
  payment: string | null;
  paidNow: number | null;
  dueLater: number | null;
  bill: ShopperOrderBill | null;
};

export type ShopperAccount = {
  name: string;
  phone: string;
  address: string;
  pincode: string;
  orders: ShopperOrder[];
  appSubdomain: string | null;
};

const STORE_PREFIX = "ezzy:shopper:";

function storageKey(slug: string): string {
  return `${STORE_PREFIX}${String(slug || "").trim().toLowerCase()}`;
}

function safeStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function newShopperKey(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function isShopperKey(raw: unknown): raw is string {
  return typeof raw === "string" && /^[a-f0-9]{64}$/.test(raw);
}

export function loadSavedShopper(slug: string): SavedShopper | null {
  const store = safeStorage();
  if (!store) return null;
  try {
    const parsed = JSON.parse(store.getItem(storageKey(slug)) || "null") as Partial<SavedShopper> | null;
    if (!parsed || !isShopperKey(parsed.key)) return null;
    return {
      key: parsed.key,
      customerName: String(parsed.customerName ?? ""),
      customerPhone: String(parsed.customerPhone ?? ""),
      address: String(parsed.address ?? ""),
      pincode: String(parsed.pincode ?? ""),
    };
  } catch {
    return null;
  }
}

/** The key this browser uses for the shop (made on first use). */
export function shopperKeyFor(slug: string): string {
  return loadSavedShopper(slug)?.key ?? newShopperKey();
}

export function saveShopperDetails(slug: string, details: SavedShopper): void {
  const store = safeStorage();
  if (!store || !isShopperKey(details.key)) return;
  try {
    store.setItem(storageKey(slug), JSON.stringify(details));
  } catch {
    // Private mode / storage full: the order is saved anyway, only the prefill is lost.
  }
}

export function forgetShopper(slug: string): void {
  try {
    safeStorage()?.removeItem(storageKey(slug));
  } catch {
    // ignore
  }
}

function money(text: string | undefined): number | null {
  if (!text) return null;
  const n = Number(text.replace(/[^\d.]/g, ""));
  return Number.isFinite(n) && text.match(/\d/) ? n : null;
}

/** Reads total / payment out of the "STORE ORDER · … · Total ₹X · Pay … · Paid now ₹Y" text. */
export function parseOrderMessage(message: string): {
  itemsText: string;
  total: number | null;
  payment: string | null;
  paidNow: number | null;
  dueLater: number | null;
} {
  const parts = String(message || "")
    .replace(/\s*\[v:[^\]]*\]/g, "")
    .split(" · ")
    .map((p) => p.trim());
  const find = (prefix: string) => parts.find((p) => p.startsWith(prefix))?.slice(prefix.length).trim();
  const itemsText = parts[0] === "STORE ORDER" ? parts[1] ?? "" : "";
  return {
    itemsText,
    total: money(find("Total ")),
    // "(not checked - see bank)" is the shop's note on a UPI-app order, not for the shopper.
    payment: find("Pay ")?.replace(/\s*\(not checked[^)]*\)\s*$/i, "") || null,
    paidNow: money(find("Paid now ")),
    dueLater: money(find("Due later ")),
  };
}

/** What the shopper sees for the Order Book status. */
export function shopperOrderStatusLabel(status: string, billed: boolean): string {
  if (billed || status === "converted") return "Confirmed · bill made";
  if (status === "contacted") return "Payment confirmed";
  if (status === "closed") return "Cancelled";
  return "Order placed";
}

export function shopperAccountFromRpc(data: unknown): ShopperAccount | null {
  if (!data || typeof data !== "object") return null;
  const d = data as {
    ok?: boolean;
    shopper?: Record<string, unknown>;
    orders?: unknown;
    app_subdomain?: unknown;
  };
  if (d.ok !== true || !d.shopper) return null;
  // SQL 230: "Place order & pay" not paid (yet) is not an order for the shopper either.
  const orders = (Array.isArray(d.orders) ? d.orders : [])
    .filter((raw) => (raw as { status?: unknown } | null)?.status !== "awaiting_payment")
    .map((raw) => {
    const o = (raw ?? {}) as Record<string, unknown>;
    const parsed = parseOrderMessage(String(o.message ?? ""));
    const billRaw = o.bill as Record<string, unknown> | null | undefined;
    const items = (Array.isArray(o.items) ? o.items : [])
      .map((it) => {
        const i = (it ?? {}) as Record<string, unknown>;
        return {
          name: String(i.name ?? "").trim(),
          size: i.size ? String(i.size) : null,
          colour: i.colour ? String(i.colour) : null,
          qty: Number(i.qty) || 0,
        };
      })
      .filter((i) => i.name && i.qty > 0);
    return {
      id: String(o.id ?? ""),
      createdAt: String(o.created_at ?? ""),
      status: String(o.status ?? "new"),
      items,
      ...parsed,
      bill: billRaw
        ? {
            number: String(billRaw.number ?? ""),
            date: billRaw.date ? String(billRaw.date) : null,
            amount: Number(billRaw.amount) || 0,
            paid: Number(billRaw.paid) || 0,
            status: billRaw.status ? String(billRaw.status) : null,
          }
        : null,
    } satisfies ShopperOrder;
  });
  const sub = String(d.app_subdomain ?? "").trim();
  return {
    name: String(d.shopper.name ?? ""),
    phone: String(d.shopper.phone ?? ""),
    address: String(d.shopper.address ?? ""),
    pincode: String(d.shopper.pincode ?? ""),
    orders,
    appSubdomain: sub || null,
  };
}
