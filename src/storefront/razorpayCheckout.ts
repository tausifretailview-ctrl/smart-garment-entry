// Razorpay Standard Checkout popup for website orders (storefront-payment-link modes "order" / "verify").
// Only the Key ID and the Razorpay order id reach the browser; the Key Secret stays on the server.

const CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

export type RazorpaySuccess = {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
};

type RazorpayInstance = {
  open: () => void;
  on: (event: "payment.failed", handler: (response: { error?: { description?: string; reason?: string } }) => void) => void;
};

type RazorpayConstructor = new (options: Record<string, unknown>) => RazorpayInstance;

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

let loading: Promise<boolean> | null = null;

/** Loads checkout.js once. false when it cannot load (offline, blocked): use the payment page instead. */
export function loadRazorpayCheckout(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  if (loading) return loading;
  loading = new Promise<boolean>((resolve) => {
    const script = document.createElement("script");
    script.src = CHECKOUT_SRC;
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => {
      script.remove();
      loading = null;
      resolve(false);
    };
    document.head.appendChild(script);
  });
  return loading;
}

/** "Payment failed: <reason>" from Razorpay's payment.failed event. */
export function razorpayFailureText(response: { error?: { description?: string; reason?: string } } | null): string {
  const text = String(response?.error?.description ?? "").trim();
  return text ? `Payment failed: ${text}` : "Payment failed. Please try again.";
}

/**
 * Opens the popup. Exactly one of the callbacks runs: onSuccess (popup's handler), onDismiss
 * (shopper closed it) or onFailed (Razorpay's payment.failed; the popup stays open to retry,
 * so onFailed only shows the message).
 */
export function openRazorpayCheckout(options: {
  keyId: string;
  orderId: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  prefill: { name?: string; contact?: string };
  themeColor?: string;
  onSuccess: (response: RazorpaySuccess) => void;
  onDismiss: () => void;
  onFailed: (message: string) => void;
}): boolean {
  const Razorpay = typeof window === "undefined" ? undefined : window.Razorpay;
  if (!Razorpay) return false;
  const rzp = new Razorpay({
    key: options.keyId,
    order_id: options.orderId,
    amount: options.amount,
    currency: options.currency,
    name: options.name || "Payment",
    description: options.description,
    prefill: options.prefill,
    theme: { color: options.themeColor ?? "#5b1a2a" },
    handler: (response: RazorpaySuccess) => options.onSuccess(response),
    modal: { ondismiss: () => options.onDismiss(), confirm_close: true },
  });
  rzp.on("payment.failed", (response) => options.onFailed(razorpayFailureText(response)));
  rzp.open();
  return true;
}

const PAYTEST_KEY = "ezzy:store-paytest";

/** ?paytest=1 on the store page tries the shop's Razorpay TEST keys; remembered for this tab. */
export function razorpayTestRequested(
  search: string,
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null,
): boolean {
  const flag = new URLSearchParams(search).get("paytest");
  try {
    if (flag === "1") storage?.setItem(PAYTEST_KEY, "1");
    else if (flag === "0") storage?.removeItem(PAYTEST_KEY);
    return flag === "1" || storage?.getItem(PAYTEST_KEY) === "1";
  } catch {
    return flag === "1";
  }
}
