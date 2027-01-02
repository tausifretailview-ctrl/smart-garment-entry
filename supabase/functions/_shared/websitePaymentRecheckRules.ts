// Rules for re-checking open website payments with the gateway (no network, no imports), used by
// websitePaymentRecheck.ts. Tested in src/storefront/websitePaymentRecheck.test.ts.

export const RECHECK_MIN_AGE_MS = 3 * 60_000;
export const RECHECK_EVERY_RUN_UNTIL_MS = 90 * 60_000;
export const RECHECK_MAX_AGE_MS = 24 * 60 * 60_000;

/**
 * Is this open payment due for a check in this run? 3 to 90 minutes old: every run (10 minutes).
 * Up to 24 hours (a payment link's life): once an hour. Older: never.
 */
export function recheckDue(createdAtMs: number, nowMs: number): boolean {
  const age = nowMs - createdAtMs;
  if (!Number.isFinite(age) || age < RECHECK_MIN_AGE_MS || age > RECHECK_MAX_AGE_MS) return false;
  if (age <= RECHECK_EVERY_RUN_UNTIL_MS) return true;
  return new Date(nowMs).getUTCMinutes() < 10;
}

export type RazorpayPayment = { id?: unknown; order_id?: unknown; status?: unknown; amount?: unknown };

/** The payment of this Razorpay order that holds the full amount: captured first, else authorized. */
export function paymentForOrder(
  payments: RazorpayPayment[] | null | undefined,
  orderId: string,
  paise: number,
): { id: string; status: "captured" | "authorized" } | null {
  const fits = (payments ?? []).filter(
    (p) => typeof p?.id === "string" && /^pay_[A-Za-z0-9]{1,40}$/.test(p.id) && p.order_id === orderId && Number(p.amount) === paise,
  );
  const captured = fits.find((p) => p.status === "captured");
  if (captured) return { id: captured.id as string, status: "captured" };
  const authorized = fits.find((p) => p.status === "authorized");
  return authorized ? { id: authorized.id as string, status: "authorized" } : null;
}

/** A Razorpay payment link (plink_…) that is fully paid → its payment id. */
export function paidPaymentOfLink(link: Record<string, unknown> | null | undefined, paise: number): string | null {
  if (!link || link.status !== "paid" || Number(link.amount_paid) < paise) return null;
  const payments = Array.isArray(link.payments) ? (link.payments as Array<Record<string, unknown>>) : [];
  const hit = payments.find((p) => typeof p?.payment_id === "string" && (p.status === "captured" || p.status === undefined));
  const id = String(hit?.payment_id ?? "");
  return /^pay_[A-Za-z0-9]{1,40}$/.test(id) ? id : null;
}

/** PhonePe status answer for our transaction: paid in full? */
export function phonepeStatusPaid(data: Record<string, unknown> | null | undefined, transactionId: string, paise: number): string | null {
  if (!data || data.success !== true || data.code !== "PAYMENT_SUCCESS") return null;
  const d = (data.data ?? {}) as Record<string, unknown>;
  if (d.merchantTransactionId !== transactionId || Number(d.amount) !== paise) return null;
  return String(d.transactionId ?? transactionId);
}
