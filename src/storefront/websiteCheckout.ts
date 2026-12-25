/**
 * Website checkout state that must survive the phone leaving the page to pay.
 *
 * On many phones the browser reloads the store when the shopper comes back from Google Pay /
 * PhonePe / the gateway's payment page, and an in-app browser (Instagram, Facebook) often opens
 * the store again in a NEW tab, where sessionStorage is empty. So two things are kept for 30
 * minutes in localStorage (shared by every tab of this browser):
 *  - the order just placed, so the bag reopens on "Order placed" (and "Pay again" for a link);
 *  - the checkout in progress (details + step), so a reload during payment loses nothing.
 *
 * Why no "open PhonePe / Google Pay" buttons with a plain UPI ID: NPCI (UPI Consolidated
 * Circular, Sep 2026, para 7.9) does not allow intent payments to non-verified merchants, so the
 * apps decline them ("declined for security reasons", "exceeded the bank limit"). A shop with a
 * payment gateway gets a payment link per order instead (storefront-payment-link); without one
 * the shopper pays the order's QR or the copied UPI ID.
 */

/** Phones and tablets: QR is saved to the gallery and scanned there; a computer shows it to scan. */
export function isPhoneBrowser(userAgent: string): boolean {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent);
}

const TTL_MS = 30 * 60 * 1000;

function freshSavedAt(value: unknown, now: number): number | null {
  const savedAt = Number(value);
  if (!Number.isFinite(savedAt) || now - savedAt > TTL_MS || savedAt > now + 60_000) return null;
  return savedAt;
}

function readJson(key: string): unknown {
  for (const store of ["localStorage", "sessionStorage"] as const) {
    try {
      const raw = window[store].getItem(key);
      if (raw) return JSON.parse(raw);
    } catch {
      /* storage blocked or bad JSON: try the next one */
    }
  }
  return null;
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked: the order is saved with the shop anyway */
  }
}

function removeKey(key: string): void {
  for (const store of ["localStorage", "sessionStorage"] as const) {
    try {
      window[store].removeItem(key);
    } catch {
      /* ignore */
    }
  }
}

/* --- the order just placed ----------------------------------------------------------- */

export type SavedWebsiteOrder = {
  ref: string;
  waHref: string | null;
  /** Gateway payment page for this order (shop with Razorpay / PhonePe), to pay again. */
  paymentUrl: string | null;
  amount: number;
  savedAt: number;
  /** Razorpay popup order (Standard Checkout), to open the popup again after a reload. */
  razorpay?: SavedRazorpayOrder | null;
  /** The popup's payment was checked by the server. */
  paid?: boolean;
};

export type SavedRazorpayOrder = {
  orderId: string;
  amount: number;
  currency: string;
  keyId: string;
  name: string;
  test: boolean;
};

function parseSavedRazorpayOrder(value: unknown): SavedRazorpayOrder | null {
  const r = value as Partial<SavedRazorpayOrder> | null;
  if (!r || typeof r !== "object") return null;
  if (typeof r.orderId !== "string" || !/^order_[A-Za-z0-9]+$/.test(r.orderId)) return null;
  if (typeof r.keyId !== "string" || !/^rzp_(live|test)_[A-Za-z0-9]+$/.test(r.keyId)) return null;
  const amount = Number(r.amount);
  if (!Number.isFinite(amount) || amount < 100) return null;
  return {
    orderId: r.orderId,
    amount,
    currency: typeof r.currency === "string" ? r.currency : "INR",
    keyId: r.keyId,
    name: typeof r.name === "string" ? r.name : "",
    test: r.test === true,
  };
}

export function savedOrderKey(slug: string): string {
  return `ezzy:store-last-order:${slug.toLowerCase()}`;
}

export function parseSavedWebsiteOrder(value: unknown, now = Date.now()): SavedWebsiteOrder | null {
  const v = (typeof value === "string" ? safeParse(value) : value) as Partial<SavedWebsiteOrder> | null;
  if (!v || typeof v !== "object" || typeof v.ref !== "string" || !v.ref) return null;
  const savedAt = freshSavedAt(v.savedAt, now);
  if (savedAt === null) return null;
  const paymentUrl = typeof v.paymentUrl === "string" && /^https:\/\//.test(v.paymentUrl) ? v.paymentUrl : null;
  return {
    ref: v.ref,
    waHref: typeof v.waHref === "string" ? v.waHref : null,
    paymentUrl,
    amount: Number(v.amount) || 0,
    savedAt,
    razorpay: parseSavedRazorpayOrder(v.razorpay),
    paid: v.paid === true,
  };
}

function safeParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function readSavedWebsiteOrder(slug: string): SavedWebsiteOrder | null {
  return parseSavedWebsiteOrder(readJson(savedOrderKey(slug)));
}

export function writeSavedWebsiteOrder(slug: string, order: SavedWebsiteOrder): void {
  writeJson(savedOrderKey(slug), order);
}

export function clearSavedWebsiteOrder(slug: string): void {
  removeKey(savedOrderKey(slug));
}

/* --- the checkout in progress -------------------------------------------------------- */

export type CheckoutDraft = {
  step: "details" | "payment";
  customerName: string;
  customerPhone: string;
  address: string;
  pincode: string;
  savedAt: number;
};

export function checkoutDraftKey(slug: string): string {
  return `ezzy:store-checkout:${slug.toLowerCase()}`;
}

export function parseCheckoutDraft(value: unknown, now = Date.now()): CheckoutDraft | null {
  const v = (typeof value === "string" ? safeParse(value) : value) as Partial<CheckoutDraft> | null;
  if (!v || typeof v !== "object") return null;
  if (v.step !== "details" && v.step !== "payment") return null;
  const savedAt = freshSavedAt(v.savedAt, now);
  if (savedAt === null) return null;
  const text = (x: unknown, max: number) => (typeof x === "string" ? x.slice(0, max) : "");
  return {
    step: v.step,
    customerName: text(v.customerName, 80),
    customerPhone: text(v.customerPhone, 20),
    address: text(v.address, 300),
    pincode: text(v.pincode, 6),
    savedAt,
  };
}

export function readCheckoutDraft(slug: string): CheckoutDraft | null {
  return parseCheckoutDraft(readJson(checkoutDraftKey(slug)));
}

export function writeCheckoutDraft(slug: string, draft: CheckoutDraft): void {
  writeJson(checkoutDraftKey(slug), draft);
}

export function clearCheckoutDraft(slug: string): void {
  removeKey(checkoutDraftKey(slug));
}

/** Open the bag on load: an order was just placed, or a checkout was on its way to payment. */
export function shouldReopenBag(slug: string): boolean {
  return Boolean(readSavedWebsiteOrder(slug) || readCheckoutDraft(slug)?.step === "payment");
}

/** Came back from the gateway's page: Razorpay adds razorpay_payment_link_status=paid. */
export function gatewayReturnSaysPaid(search: string): boolean {
  const params = new URLSearchParams(search);
  return params.get("razorpay_payment_link_status") === "paid" || params.get("code") === "PAYMENT_SUCCESS";
}
