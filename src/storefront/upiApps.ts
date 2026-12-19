/**
 * Website checkout: buttons that open PhonePe / Google Pay / Paytm / any UPI app with
 * the shop's UPI ID and the amount already filled in (instead of a QR on the phone).
 *
 * The order is saved BEFORE the app opens: on many phones the browser reloads the page
 * when the shopper comes back from the payment app, and the old flow (pay, come back,
 * paste UTR, Place order) then lost the whole checkout, so the shop saw no order at all.
 */

import { buildUpiPayLink } from "@/lib/upiPayLink";

export type UpiAppId = "phonepe" | "gpay" | "paytm" | "any";

export const UPI_APPS: Array<{ id: UpiAppId; label: string }> = [
  { id: "phonepe", label: "PhonePe" },
  { id: "gpay", label: "Google Pay" },
  { id: "paytm", label: "Paytm" },
  { id: "any", label: "Other UPI app" },
];

export function upiAppLabel(id: UpiAppId): string {
  return UPI_APPS.find((app) => app.id === id)?.label ?? "UPI app";
}

export function isAppleMobile(userAgent: string): boolean {
  return /iPhone|iPad|iPod/i.test(userAgent);
}

/** Phones and tablets can open a UPI app; a computer can only show the QR. */
export function isPhoneBrowser(userAgent: string): boolean {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent);
}

/** Same NPCI `upi://pay?…` query, sent to one app's own scheme. */
export function buildUpiAppLink(
  app: UpiAppId,
  params: { upiId: string; payeeName: string; amount: number; note?: string },
  userAgent = "",
): string {
  const generic = buildUpiPayLink(params);
  if (!generic) return "";
  const query = generic.slice(generic.indexOf("?"));
  if (app === "phonepe") return `phonepe://pay${query}`;
  if (app === "paytm") return `paytmmp://pay${query}`;
  if (app === "gpay") return `${isAppleMobile(userAgent) ? "gpay" : "tez"}://upi/pay${query}`;
  return generic;
}

/* --- the order just placed, kept for this tab so a reload still shows it ---------- */

export type SavedWebsiteOrder = {
  ref: string;
  waHref: string | null;
  payApp: UpiAppId | null;
  amount: number;
  savedAt: number;
};

const SAVED_ORDER_TTL_MS = 30 * 60 * 1000;

export function savedOrderKey(slug: string): string {
  return `ezzy:store-last-order:${slug.toLowerCase()}`;
}

export function parseSavedWebsiteOrder(raw: string | null, now = Date.now()): SavedWebsiteOrder | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<SavedWebsiteOrder>;
    if (!value || typeof value.ref !== "string" || !value.ref) return null;
    const savedAt = Number(value.savedAt);
    if (!Number.isFinite(savedAt) || now - savedAt > SAVED_ORDER_TTL_MS || savedAt > now + 60_000) return null;
    const payApp = UPI_APPS.some((app) => app.id === value.payApp) ? (value.payApp as UpiAppId) : null;
    return {
      ref: value.ref,
      waHref: typeof value.waHref === "string" ? value.waHref : null,
      payApp,
      amount: Number(value.amount) || 0,
      savedAt,
    };
  } catch {
    return null;
  }
}

export function readSavedWebsiteOrder(slug: string): SavedWebsiteOrder | null {
  try {
    return parseSavedWebsiteOrder(window.sessionStorage.getItem(savedOrderKey(slug)));
  } catch {
    return null;
  }
}

export function writeSavedWebsiteOrder(slug: string, order: SavedWebsiteOrder): void {
  try {
    window.sessionStorage.setItem(savedOrderKey(slug), JSON.stringify(order));
  } catch {
    /* storage blocked: the order is saved with the shop anyway */
  }
}

export function clearSavedWebsiteOrder(slug: string): void {
  try {
    window.sessionStorage.removeItem(savedOrderKey(slug));
  } catch {
    /* ignore */
  }
}
