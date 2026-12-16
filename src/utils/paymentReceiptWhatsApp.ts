import { normalizeWhatsAppPhone } from "@/lib/storefrontShare";

/**
 * Extra WhatsApp line(s) when a receipt includes settlement discount.
 * Place after the paid-amount line and before balance / payment mode in standard receipts.
 */
export function whatsappPaymentReceiptDiscountLines(
  discountAmount: number | undefined,
  discountReason: string | undefined,
  formatInrBody: (n: number) => string
): string {
  const d = Number(discountAmount);
  if (!Number.isFinite(d) || d <= 0) return "";
  const reason = (discountReason ?? "").trim();
  const reasonPart = reason ? ` (${reason})` : "";
  return `\nDiscount: ₹${formatInrBody(d)}${reasonPart}`;
}

/** Cheque / bank reference of a receipt, as shown on its WhatsApp message. */
export type ReceiptPaymentDetails = {
  chequeNumber?: string | null;
  /** dd/MM/yyyy or yyyy-MM-dd. */
  chequeDate?: string | null;
  transactionId?: string | null;
};

/** yyyy-MM-dd → dd/MM/yyyy; dd/MM/yyyy stays as it is. */
function receiptDateText(raw: string | null | undefined): string {
  const t = String(raw ?? "").trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  return iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : t;
}

/**
 * The voucher description suffix every receipt screen writes for a cheque
 * (" | Cheque No: 123456, Date: 05/12/2026"), so reprints can read it back.
 */
export function chequeDescriptionSuffix(chequeNumber: string | null | undefined, chequeDate?: string | null): string {
  const no = String(chequeNumber ?? "").trim();
  if (!no) return "";
  const date = receiptDateText(chequeDate);
  return ` | Cheque No: ${no}${date ? `, Date: ${date}` : ""}`;
}

/** Cheque no. / date and transaction id written into a receipt voucher's description. */
export function parseReceiptPaymentDetails(description: string | null | undefined): ReceiptPaymentDetails {
  const d = String(description ?? "");
  const out: ReceiptPaymentDetails = {};
  const cheque = /Cheque No:\s*([^,|]+?)\s*(?:,\s*Date:\s*(\d{1,2}\/\d{1,2}\/\d{4}))?\s*(?:\||$)/i.exec(d);
  if (cheque) {
    out.chequeNumber = cheque[1].trim();
    if (cheque[2]) out.chequeDate = cheque[2];
  }
  const txn = /Transaction ID:\s*([^,|]+)/i.exec(d);
  if (txn) out.transactionId = txn[1].trim();
  return out;
}

/**
 * WhatsApp lines after "Payment Mode:" — cheque number and date (KS Footwear, Dec 2026), or the
 * bank / UPI reference. Values given directly win over what the description says.
 */
export function whatsappPaymentReceiptPaymentDetailLines(
  details: ReceiptPaymentDetails & { description?: string | null; paymentDescription?: string | null },
): string {
  const parsed = parseReceiptPaymentDetails(details.description ?? details.paymentDescription);
  const chequeNumber = String(details.chequeNumber || parsed.chequeNumber || "").trim();
  const chequeDate = receiptDateText(details.chequeDate || parsed.chequeDate);
  const transactionId = String(details.transactionId || parsed.transactionId || "").trim();
  let out = "";
  if (chequeNumber) out += `\nCheque No: ${chequeNumber}`;
  if (chequeNumber && chequeDate) out += `\nCheque Date: ${chequeDate}`;
  if (!chequeNumber && transactionId) out += `\nRef / Txn ID: ${transactionId}`;
  return out;
}

/** WhatsApp settings fields that decide the automatic payment receipt. */
export type PaymentReceiptAutoSendSettings = {
  is_active?: boolean | null;
  send_provider?: string | null;
  /** Settings → WhatsApp "Auto-send Payment Receipt". Missing (SQL not run yet) = on. */
  auto_send_payment_receipt?: boolean | null;
};

/**
 * Send the receipt by itself only through Ezzy WhatsApp (built-in) or WappConnect, which take
 * a plain text message. The Meta Business API needs an approved template for this, so those
 * shops keep the "Send via WhatsApp" button.
 */
export function canAutoSendPaymentReceipt(settings: PaymentReceiptAutoSendSettings | null | undefined): boolean {
  if (!settings?.is_active) return false;
  if (settings.auto_send_payment_receipt === false) return false;
  return settings.send_provider === "builtin" || settings.send_provider === "wappconnect";
}

type DbError = { code?: string; message?: string } | null;
type SettingsQuery = {
  select: (cols: string) => {
    eq: (col: string, value: string) => { maybeSingle: () => Promise<{ data: unknown; error: DbError }> };
  };
};
type InvokeClient = {
  from: (table: string) => SettingsQuery;
  functions: {
    invoke: (
      name: string,
      opts: { body: unknown },
    ) => Promise<{ data: { success?: boolean; error?: string; reason?: string } | null; error: unknown }>;
  };
};

export type PaymentReceiptAutoSendResult = "sent" | "skipped" | "failed";

/**
 * After a payment is collected on the POS / Sales dashboard: send the receipt text to the
 * customer on WhatsApp when the shop's WhatsApp is on and "Auto-send Payment Receipt" is on.
 * Never throws; the cashier can still use the "Send via WhatsApp" button.
 */
export async function autoSendPaymentReceiptWhatsApp(
  client: unknown,
  args: { organizationId: string; phone: string | null | undefined; message: string; saleId?: string | null },
): Promise<PaymentReceiptAutoSendResult> {
  const sb = client as InvokeClient;
  const phone = String(args.phone || "").trim();
  if (!args.organizationId || !phone || !args.message) return "skipped";
  try {
    const read = (cols: string) =>
      sb.from("whatsapp_api_settings").select(cols).eq("organization_id", args.organizationId).maybeSingle();
    let { data, error } = await read("is_active, send_provider, auto_send_payment_receipt");
    if (error && String(error.code) === "42703") {
      // Column not added yet (SQL pending): the switch counts as on.
      ({ data, error } = await read("is_active, send_provider"));
    }
    if (error) throw error;
    if (!canAutoSendPaymentReceipt(data as PaymentReceiptAutoSendSettings | null)) return "skipped";

    const { data: res, error: sendError } = await sb.functions.invoke("send-whatsapp", {
      body: {
        organizationId: args.organizationId,
        phone,
        message: args.message,
        messageType: "text",
        // Not "sale": the invoice's 60-minute duplicate guard must not block a receipt.
        referenceType: "payment_receipt",
        referenceId: args.saleId || undefined,
        useWappConnect: true,
      },
    });
    if (sendError) throw sendError;
    if (res && res.success === false) throw new Error(String(res.error || res.reason || "WhatsApp send failed"));
    return "sent";
  } catch (err) {
    console.error("[paymentReceiptWhatsApp] auto-send failed:", err);
    return "failed";
  }
}

/** Receipt fields the WhatsApp message needs (same shape the receipt dialog uses). */
export type PaymentReceiptWhatsAppData = ReceiptPaymentDetails & {
  voucherNumber: string;
  voucherDate?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  invoiceNumber?: string | null;
  invoiceAmount: number;
  paidAmount: number;
  discountAmount?: number;
  discountReason?: string;
  currentBalance: number;
  paymentMethod?: string | null;
  paymentDescription?: string | null;
};

/** dd/MM/yyyy for an ISO date (yyyy-MM-dd…); anything else as given. */
function receiptHeaderDate(raw: string | null | undefined): string {
  if (!raw) return "-";
  return receiptDateText(raw) || "-";
}

/** The "PAYMENT RECEIPT" WhatsApp text sent to the customer. */
export function buildPaymentReceiptWhatsAppMessage(r: PaymentReceiptWhatsAppData): string {
  const fmt = (n: number) => Math.round(Number(n) || 0).toLocaleString("en-IN");
  const disc = whatsappPaymentReceiptDiscountLines(r.discountAmount, r.discountReason, fmt);
  return `*PAYMENT RECEIPT*\n\nReceipt No: ${r.voucherNumber}\nDate: ${receiptHeaderDate(r.voucherDate)}\n\nCustomer: ${String(r.customerName || "").toUpperCase()}\nInvoice: ${r.invoiceNumber || "-"}\n\nInvoice Amount: ₹${fmt(r.invoiceAmount)}\nPaid Amount: ₹${fmt(r.paidAmount)}${disc}\nBalance: ₹${fmt(r.currentBalance)}\n\nPayment Mode: ${String(r.paymentMethod || "cash").toUpperCase()}${whatsappPaymentReceiptPaymentDetailLines(r)}\n\nThank you for your payment!`;
}

/** wa.me chat link with the receipt text, or null when the customer has no usable phone. */
export function paymentReceiptWhatsAppUrl(r: PaymentReceiptWhatsAppData): string | null {
  const phone = normalizeWhatsAppPhone(r.customerPhone);
  if (phone.length < 8) return null;
  return `https://wa.me/${phone}?text=${encodeURIComponent(buildPaymentReceiptWhatsAppMessage(r))}`;
}
