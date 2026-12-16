import { normalizeWhatsAppPhone } from "@/lib/storefrontShare";
import { whatsappPaymentReceiptPaymentDetailLines } from "@/utils/paymentReceiptWhatsApp";

/** One supplier payment as sent to the supplier on WhatsApp. */
export type SupplierPaymentWhatsAppData = {
  voucherNumber: string;
  /** yyyy-MM-dd */
  voucherDate?: string | null;
  supplierName?: string | null;
  supplierPhone?: string | null;
  /** Supplier invoice no. / bill no. this payment is against; empty for advance / on account. */
  billNumber?: string | null;
  paidAmount: number;
  discountAmount?: number | null;
  paymentMethod?: string | null;
  description?: string | null;
  /** Shop name that paid, shown at the end. */
  shopName?: string | null;
};

function ddmmyyyy(raw: string | null | undefined): string {
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(raw ?? ""));
  return iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : String(raw ?? "-") || "-";
}

/** The "PAYMENT ADVICE" WhatsApp text telling a supplier what was paid. */
export function buildSupplierPaymentWhatsAppMessage(p: SupplierPaymentWhatsAppData): string {
  const fmt = (n: number) => Math.round(Number(n) || 0).toLocaleString("en-IN");
  const disc = Number(p.discountAmount) || 0;
  const against = String(p.billNumber || "").trim();
  const lines = [
    "*PAYMENT ADVICE*",
    "",
    `Payment No: ${p.voucherNumber}`,
    `Date: ${ddmmyyyy(p.voucherDate)}`,
    "",
    `Supplier: ${String(p.supplierName || "").toUpperCase()}`,
    `Against: ${against ? `Bill ${against}` : "Advance / On account"}`,
    "",
    `Paid Amount: ₹${fmt(p.paidAmount)}`,
  ];
  if (disc > 0) lines.push(`Discount: ₹${fmt(disc)}`);
  lines.push(
    "",
    `Payment Mode: ${String(p.paymentMethod || "cash").replace(/_/g, " ").toUpperCase()}${whatsappPaymentReceiptPaymentDetailLines({ description: p.description })}`,
  );
  const shop = String(p.shopName || "").trim();
  lines.push("", shop ? `From: ${shop}` : "Thank you.");
  return lines.join("\n");
}

/** wa.me chat link with the payment advice, or null when the supplier has no usable phone. */
export function supplierPaymentWhatsAppUrl(p: SupplierPaymentWhatsAppData): string | null {
  const phone = normalizeWhatsAppPhone(p.supplierPhone);
  if (phone.length < 8) return null;
  return `https://wa.me/${phone}?text=${encodeURIComponent(buildSupplierPaymentWhatsAppMessage(p))}`;
}
