/**
 * Cash on Delivery (COD) for Sale Bill and POS.
 *
 * Settings → Sale "Cash on Delivery option" (sale_settings.cash_on_delivery_enabled) shows a
 * COD button. A COD bill is saved like a credit bill (payment_method "pay_later", nothing paid)
 * with sales.is_cod = true (SQL 234). When the money comes in, Record Payment on the POS / Sales
 * dashboard saves the real mode, so payment_method then says how it was collected.
 */

export function isCashOnDeliveryEnabled(
  saleSettings?: { cash_on_delivery_enabled?: unknown } | null,
): boolean {
  return saleSettings?.cash_on_delivery_enabled === true;
}

/** Printed / shown payment mode of a COD bill not yet collected. */
export const COD_PAYMENT_LABEL = "COD";

export type CodSaleFields = {
  is_cod?: boolean | null;
  payment_status?: string | null;
  payment_method?: string | null;
  is_cancelled?: boolean | null;
};

export type CodState = "pending" | "collected" | null;

/** null = not a COD bill. Cancelled COD bills show nothing. */
export function codState(sale: CodSaleFields | null | undefined): CodState {
  if (!sale?.is_cod || sale.is_cancelled) return null;
  return String(sale.payment_status || "").toLowerCase() === "completed" ? "collected" : "pending";
}

/** How a collected COD bill was paid, e.g. "UPI". Empty while pending. */
export function codCollectedModeLabel(sale: CodSaleFields | null | undefined): string {
  if (codState(sale) !== "collected") return "";
  const m = String(sale?.payment_method || "").toLowerCase();
  if (m === "cash") return "Cash";
  if (m === "upi") return "UPI";
  if (m === "card") return "Card";
  if (m === "bank_transfer" || m === "bank") return "Bank";
  if (m === "cheque") return "Cheque";
  if (m === "multiple") return "Mix";
  return "";
}

/** Money still to collect on a COD bill (0 when not COD or collected). */
export function codPendingAmount(
  sale: (CodSaleFields & {
    net_amount?: number | string | null;
    paid_amount?: number | string | null;
    sale_return_adjust?: number | string | null;
  }) | null | undefined,
): number {
  if (codState(sale) !== "pending") return 0;
  const due =
    (Number(sale?.net_amount) || 0) - (Number(sale?.paid_amount) || 0) - (Number(sale?.sale_return_adjust) || 0);
  return Math.max(0, Math.round(due * 100) / 100);
}

/** A COD bill needs a mobile number so the courier / shop can reach the buyer. */
export function codMobileMissing(phone?: string | null): boolean {
  return String(phone || "").replace(/\D/g, "").length < 10;
}
