import { enquiryMessageForDisplay } from "@/lib/storefrontVariantSummary";
import { orderQtyByVariant } from "@/lib/websiteOrderBook";
import type { WebsiteEnquiry } from "@/lib/websiteTypes";

/** POS query param that opens a new bill from a website order. */
export const POS_WEBSITE_ENQUIRY_PARAM = "websiteEnquiry";

export type WebsiteEnquiryBillPrefill = {
  customerName: string;
  /** Digits only, so POS links the customer with the same mobile (or creates one on save). */
  customerPhone: string;
  /** Booked barcodes in the order the shopper added them, each once. */
  barcodes: string[];
  /** Qty per barcode for website orders that saved their lines (SQL 190); others bill 1 each. */
  qtyByBarcode: Record<string, number>;
  notes: string;
};

/** 10 digits for Indian numbers saved with 91 or 0 in front; other numbers as digits. */
function indianMobileDigits(raw: string | null | undefined): string {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits;
}

/**
 * What POS fills in when the shop bills a website order: the shopper's name and
 * mobile (so the bill lands in their app history and earns points), the booked
 * pieces, and the order text (offer code, points, UTR) as the bill note.
 */
export function websiteEnquiryBillPrefill(
  row: Pick<WebsiteEnquiry, "customer_name" | "customer_phone" | "message" | "barcode" | "booked_pieces"> &
    Partial<Pick<WebsiteEnquiry, "order_lines">>,
): WebsiteEnquiryBillPrefill {
  const fromPieces = Array.isArray(row.booked_pieces)
    ? row.booked_pieces.map((p) => String(p?.barcode ?? "").trim())
    : [];
  const barcodes: string[] = [];
  for (const code of [...fromPieces, String(row.barcode ?? "").trim()]) {
    if (code && !barcodes.includes(code)) barcodes.push(code);
  }
  const qtyByVariant = orderQtyByVariant({ order_lines: row.order_lines ?? null });
  const qtyByBarcode: Record<string, number> = {};
  for (const piece of Array.isArray(row.booked_pieces) ? row.booked_pieces : []) {
    const code = String(piece?.barcode ?? "").trim();
    const qty = piece?.variant_id ? qtyByVariant[piece.variant_id] : undefined;
    if (code && qty && qty > 0) qtyByBarcode[code] = qty;
  }
  const text = enquiryMessageForDisplay(row.message);
  return {
    customerName: String(row.customer_name ?? "").trim(),
    customerPhone: indianMobileDigits(row.customer_phone),
    barcodes,
    qtyByBarcode,
    notes: text ? `Website order: ${text}`.slice(0, 500) : "Website order",
  };
}

/** Sale Bill navigation state key: a new Sale Bill filled from this website order. */
export const SALE_BILL_WEBSITE_ORDER_STATE = "fromWebsiteOrderId";

/** Screen the Order Book's Make bill opens: POS (counter) or Sale Bill (wholesale / GST bill). */
export type WebsiteBillScreen = "pos" | "sale-bill";

const BILL_SCREEN_KEY = "website-order-bill-screen";

/** Last screen this browser used for Make bill (Approve & make bill opens the same one). */
export function readWebsiteBillScreen(orgId: string | null | undefined): WebsiteBillScreen {
  try {
    return localStorage.getItem(`${BILL_SCREEN_KEY}:${orgId ?? ""}`) === "sale-bill" ? "sale-bill" : "pos";
  } catch {
    return "pos";
  }
}

export function writeWebsiteBillScreen(orgId: string | null | undefined, screen: WebsiteBillScreen): void {
  try {
    localStorage.setItem(`${BILL_SCREEN_KEY}:${orgId ?? ""}`, screen);
  } catch {
    /* private mode: keep the default */
  }
}

/** Ordered qty per variant, or per booked barcode for orders saved before SQL 190 (1 each). */
export function websiteOrderBillLines(
  row: Pick<WebsiteEnquiry, "barcode" | "booked_pieces"> & Partial<Pick<WebsiteEnquiry, "order_lines">>,
): { byVariant: Record<string, number>; barcodesWithoutVariant: string[] } {
  const byVariant = orderQtyByVariant({ order_lines: row.order_lines ?? null });
  const barcodesWithoutVariant: string[] = [];
  if (Object.keys(byVariant).length === 0) {
    const pieces = Array.isArray(row.booked_pieces) ? row.booked_pieces : [];
    for (const piece of pieces) {
      const variantId = String(piece?.variant_id ?? "").trim();
      const code = String(piece?.barcode ?? "").trim();
      if (variantId) byVariant[variantId] = Math.max(byVariant[variantId] ?? 0, 1);
      else if (code && !barcodesWithoutVariant.includes(code)) barcodesWithoutVariant.push(code);
    }
    const single = String(row.barcode ?? "").trim();
    if (pieces.length === 0 && single) barcodesWithoutVariant.push(single);
  }
  return { byVariant, barcodesWithoutVariant };
}
