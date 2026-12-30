/** Wording for the "new website order / booking / enquiry" alert in the ERP. */

export type StorefrontEnquiryRow = {
  id: string;
  customer_name?: string | null;
  customer_phone?: string | null;
  message?: string | null;
  size?: string | null;
  /** Paid on the shop's gateway (SQL 200). */
  online_paid_amount?: number | string | null;
  /** new = Booked; awaiting_payment = "Place order & pay" not paid yet. */
  status?: string | null;
};

/**
 * Realtime UPDATE on website_enquiries: should the shop be told now? An online-pay order is held
 * back at INSERT; it is told when the gateway confirms ("paid"), or when the payment page could
 * not be made and the store turned it into a Booked order to pay by QR/UPI ("booked").
 */
export function onlinePayOrderUpdateAlert(row: StorefrontEnquiryRow): "paid" | "booked" | null {
  if (!isOnlinePayStoreOrder(row.message)) return null;
  if (Number(row.online_paid_amount) > 0) return "paid";
  if (row.status === "new") return "booked";
  return null;
}

/** Website order with "Pay ₹X online": the shop is told once the gateway confirms (SQL 230). */
export function isOnlinePayStoreOrder(message: string | null | undefined): boolean {
  const m = String(message || "");
  return /^STORE ORDER\b/.test(m) && m.split(" · ").some((seg) => /^Pay ₹\s?[\d,]+(?:\.\d{1,2})? online\b/.test(seg.trim()));
}

export type StorefrontEnquiryKind = "order" | "booking" | "enquiry";

/** Cart checkouts start with "STORE ORDER"; paid product bookings carry "Booking ₹…". */
export function storefrontEnquiryKind(message: string | null | undefined): StorefrontEnquiryKind {
  const m = String(message || "");
  if (/^STORE ORDER\b/.test(m)) return "order";
  if (/(^|·\s*)Booking\s/.test(m)) return "booking";
  return "enquiry";
}

export function storefrontEnquiryAlert(row: StorefrontEnquiryRow): { title: string; body: string } {
  const kind = storefrontEnquiryKind(row.message);
  const who = (row.customer_name || "").trim() || (row.customer_phone || "").trim() || "A customer";
  const paid = Number(row.online_paid_amount) > 0;
  const title =
    kind === "order" ? `${paid ? "Paid website order" : "New website order"} · ${who}` : kind === "booking" ? `New booking · ${who}` : `New enquiry · ${who}`;
  const detail = String(row.message || "")
    .replace(/^STORE ORDER\s*·\s*/, "")
    .replace(/(\s*\[v:[0-9a-f-]+\])+\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  const phone = (row.customer_phone || "").trim();
  const body = [detail.slice(0, 140) || "Open Website → Enquiries to reply.", phone && phone !== who ? phone : ""]
    .filter(Boolean)
    .join(" · ");
  return { title, body };
}
