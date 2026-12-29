/**
 * Soni A4 — tax invoice laid out like the SONI BROS (INDIA) bill: shop header with logo,
 * grey Invoice No / Date / Due Date band, Bill To beside Ship To, Items · HSN · Qty · Rate · Tax ·
 * Amount, Subtotal row, terms on the left and Taxable / GST / Total on the right, plus the
 * payment of the bill: each mode paid (Cash, UPI, Card / Bank, Finance) and the balance, or the
 * Cash on Delivery amount still to collect.
 *
 * Pure helpers for the template (tested on their own) and the saved-bill payment read.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { getStateFromGSTIN } from "@/utils/gstRegisterUtils";
import { roundInvoiceMoney } from "@/utils/invoiceGstRateSlabs";

export type SoniPaymentInput = {
  /** Bill amount to pay (after sale return when the bill nets it). */
  amountDue: number;
  paymentMethod?: string | null;
  paymentStatus?: string | null;
  cashAmount?: number | null;
  upiAmount?: number | null;
  cardAmount?: number | null;
  financeAmount?: number | null;
  paidAmount?: number | null;
  isCod?: boolean | null;
};

export type SoniPaymentSummary = {
  /** Each mode paid, in bill order: Cash, UPI, Card / Bank, Finance. */
  modes: Array<{ label: string; amount: number }>;
  received: number;
  balance: number;
  /** "Cash", "UPI", "Mix (Cash + UPI)", "Credit", "COD", "Cash + COD", "COD · UPI". */
  modeText: string;
  /** Pending COD: the amount the courier / shop still collects. 0 when not COD. */
  codToCollect: number;
  /** "UPI" once a COD bill was collected; "" otherwise. */
  codCollectedBy: string;
};

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Saved payment_method → a printed word. "" for pay-later / credit / unknown. */
export function soniMethodLabel(method?: string | null): string {
  const m = String(method || "").trim().toLowerCase();
  if (m === "cash") return "Cash";
  if (m === "upi") return "UPI";
  if (m === "card") return "Card";
  if (m === "bank" || m === "bank_transfer" || m === "neft" || m === "rtgs") return "Bank";
  if (m === "cheque") return "Cheque";
  if (m === "finance") return "Finance";
  return "";
}

const isCodMethod = (method?: string | null) => /^(cod|cash on delivery)$/i.test(String(method || "").trim());

/** Money paid on the bill by mode, the balance, and the COD amount to collect. */
export function computeSoniPayment(input: SoniPaymentInput): SoniPaymentSummary {
  const due = Math.max(0, roundInvoiceMoney(num(input.amountDue)));
  const method = String(input.paymentMethod || "").trim().toLowerCase();
  const isCod = Boolean(input.isCod) || isCodMethod(method);

  const modes: Array<{ label: string; amount: number }> = [];
  const add = (label: string, v: unknown) => {
    const a = roundInvoiceMoney(num(v));
    if (a > 0.005) modes.push({ label, amount: a });
  };
  add("Cash", input.cashAmount);
  add("UPI", input.upiAmount);
  add(method === "bank" || method === "bank_transfer" ? "Bank" : "Card / Bank", input.cardAmount);
  add("Finance", input.financeAmount);

  const paid = roundInvoiceMoney(num(input.paidAmount));
  const modesSum = roundInvoiceMoney(modes.reduce((s, m) => s + m.amount, 0));
  // A single-mode bill often keeps only paid_amount: show it under its mode.
  if (modes.length === 0 && paid > 0.005) {
    const label = soniMethodLabel(method);
    if (label) modes.push({ label, amount: paid });
  }
  // Received never goes past the bill (cash given beyond it is change, not payment).
  const receivedRaw = paid > 0.005 ? paid : modesSum > 0.005 ? modesSum : roundInvoiceMoney(modes.reduce((s, m) => s + m.amount, 0));
  const received = Math.min(due, receivedRaw);
  const balance = Math.max(0, roundInvoiceMoney(due - received));

  const status = String(input.paymentStatus || "").toLowerCase();
  const collected = isCod && (status === "completed" || balance < 0.01) && received > 0.005;
  const codCollectedBy = collected
    ? modes.length > 1
      ? "Mix"
      : modes[0]?.label || soniMethodLabel(method) || ""
    : "";
  const codToCollect = isCod && !collected ? balance : 0;

  const paidWords = modes.map((m) => m.label);
  let modeText: string;
  if (isCod) {
    if (collected) modeText = codCollectedBy ? `COD · ${codCollectedBy}` : "COD";
    else modeText = paidWords.length > 0 ? `${paidWords.join(" + ")} + COD` : "COD";
  } else if (paidWords.length > 1) {
    modeText = `Mix (${paidWords.join(" + ")})`;
  } else if (paidWords.length === 1) {
    modeText = balance > 0.005 ? `${paidWords[0]} + Credit` : paidWords[0];
  } else {
    modeText = soniMethodLabel(method) || (due > 0.005 ? "Credit" : "");
  }

  return { modes, received, balance, modeText, codToCollect, codCollectedBy };
}

/** "Karnataka" from the buyer's GSTIN; the shop's own state for a local bill without one. */
export function soniPlaceOfSupply(opts: {
  buyerGstin?: string | null;
  sellerGstin?: string | null;
  isInterState: boolean;
}): string {
  const buyer = getStateFromGSTIN(opts.buyerGstin);
  if (buyer.name) return buyer.name;
  if (!opts.isInterState) return getStateFromGSTIN(opts.sellerGstin).name || "";
  return "";
}

/** "Six Thousand Three Hundred Fifty Three Rupees" (and "… Paise" when there are any). */
export function soniAmountInWords(amount: number): string {
  const ones = [
    "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve",
    "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen",
  ];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const two = (n: number): string => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ""}`);
  const three = (n: number): string =>
    n >= 100 ? `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${two(n % 100)}` : ""}` : two(n);
  const words = (n: number): string => {
    if (n === 0) return "Zero";
    const parts: string[] = [];
    const crore = Math.floor(n / 10000000);
    const lakh = Math.floor((n % 10000000) / 100000);
    const thousand = Math.floor((n % 100000) / 1000);
    const rest = n % 1000;
    if (crore) parts.push(`${crore >= 100 ? words(crore) : two(crore)} Crore`);
    if (lakh) parts.push(`${two(lakh)} Lakh`);
    if (thousand) parts.push(`${two(thousand)} Thousand`);
    if (rest) parts.push(three(rest));
    return parts.join(" ");
  };
  const abs = Math.abs(roundInvoiceMoney(amount));
  const rupees = Math.floor(abs);
  const paise = Math.round((abs - rupees) * 100);
  const text = `${words(rupees)} Rupees${paise ? ` and ${two(paise)} Paise` : ""}`;
  return amount < 0 ? `Minus ${text}` : text;
}

export type SoniSavedPayment = {
  paymentMethod: string;
  paymentStatus: string;
  cashAmount: number;
  upiAmount: number;
  cardAmount: number;
  paidAmount: number;
  isCod: boolean;
  salesman: string;
};

/**
 * Payment of the saved bill (cash / UPI / card split, COD, salesman), so every print of it —
 * Sale Bill, POS, dashboards — shows the same payment details. Null when not found. Never throws.
 */
export async function fetchSoniSavedPayment(
  client: SupabaseClient,
  orgId: string,
  billNo: string,
): Promise<SoniSavedPayment | null> {
  try {
    // "*" so a shop without SQL 234 (no is_cod column) still reads the bill.
    const { data, error } = await client
      .from("sales")
      .select("*")
      .eq("organization_id", orgId)
      .eq("sale_number", billNo)
      .is("deleted_at", null)
      .limit(1);
    if (error) return null;
    const row = (data?.[0] ?? null) as Record<string, unknown> | null;
    if (!row) return null;
    return {
      paymentMethod: String(row.payment_method || ""),
      paymentStatus: String(row.payment_status || ""),
      cashAmount: num(row.cash_amount),
      upiAmount: num(row.upi_amount),
      cardAmount: num(row.card_amount),
      paidAmount: num(row.paid_amount),
      isCod: row.is_cod === true,
      salesman: String(row.salesman || "").trim(),
    };
  } catch {
    return null;
  }
}
