/**
 * POS → S/R Adj → "CN No." (Dec 2026, Patel R Choice PRCL SR/26-27/1): a credit note saved
 * without a customer ("Walk-in Customer") could never be used — POS lists only the selected
 * customer's credit notes. The cashier now types the return / credit-note number; a credit note
 * with no customer moves to the bill's customer and is then used through the normal customer
 * credit flow (apply_pos_credit_fifo), so it is marked used / part-used and cannot be spent twice.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  creditNoteLiveRemaining,
  isSaleReturnConsumedAtBilling,
  resolveCnAvailableFromRows,
  type CreditNoteLiveRow,
} from "@/utils/saleReturnCnBalance";

export type FoundCreditNote = {
  returnId: string;
  returnNumber: string;
  creditNoteId: string | null;
  customerId: string | null;
  customerName: string;
  refundType: string;
  creditStatus: string;
  linkedSaleId: string | null;
  /** Credit still unused, ₹. */
  available: number;
};

export type CreditNoteByNumberPlan =
  | { kind: "not_found" }
  | { kind: "cash_refund"; found: FoundCreditNote }
  | { kind: "used"; found: FoundCreditNote }
  | { kind: "needs_customer"; found: FoundCreditNote }
  | { kind: "other_customer"; found: FoundCreditNote }
  | { kind: "use"; found: FoundCreditNote; moveToCustomer: boolean; amount: number };

/** Statuses whose credit can still be used (same pool as getAvailableCN). */
const OPEN_STATUSES = new Set(["pending", "partially_adjusted", "adjusted_outstanding"]);

/** "sr/26-27/1 " → "SR/26-27/1". */
export function normaliseCreditNoteNumber(raw: string): string {
  return raw.trim().replace(/\s+/g, "").toUpperCase();
}

/** ilike value matching `number` exactly, ignoring case: wildcards typed or scanned stay literal. */
export function ilikeExact(number: string): string {
  return number.replace(/[*]/g, "").replace(/[\\%_]/g, "\\$&");
}

/**
 * What the cashier's number leads to on this bill. `amount` is the credit (not capped to the
 * bill — the S/R box caps it).
 */
export function planCreditNoteByNumber(
  found: FoundCreditNote | null,
  bill: { customerId: string | null | undefined },
): CreditNoteByNumberPlan {
  if (!found) return { kind: "not_found" };
  if (found.refundType.toLowerCase() === "cash_refund") return { kind: "cash_refund", found };
  const status = found.creditStatus.toLowerCase() || "pending";
  if (!OPEN_STATUSES.has(status) || found.available <= 0.005) return { kind: "used", found };
  if (found.customerId) {
    if (bill.customerId && found.customerId === bill.customerId) {
      return { kind: "use", found, moveToCustomer: false, amount: found.available };
    }
    return { kind: "other_customer", found };
  }
  if (!bill.customerId) return { kind: "needs_customer", found };
  // Only an untouched walk-in credit note moves (canChangeSaleReturnCustomer rule): once part of
  // it was used on a bill, moving it would show that credit again under another customer.
  if (found.linkedSaleId || status !== "pending") return { kind: "used", found };
  return { kind: "use", found, moveToCustomer: true, amount: found.available };
}

type ReturnRow = {
  id: string;
  return_number: string | null;
  customer_id: string | null;
  customer_name: string | null;
  refund_type: string | null;
  credit_status: string | null;
  linked_sale_id: string | null;
  net_amount: number | null;
  credit_available_balance: number | null;
  credit_note_id: string | null;
};

const RETURN_COLS =
  "id, return_number, customer_id, customer_name, refund_type, credit_status, linked_sale_id, net_amount, credit_available_balance, credit_note_id";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped select strings
type Db = SupabaseClient<any>;

/** The sale return with this return number, or the one behind this credit-note number. */
export async function findCreditNoteByNumber(
  db: Db,
  organizationId: string,
  rawNumber: string,
): Promise<FoundCreditNote | null> {
  const number = normaliseCreditNoteNumber(rawNumber);
  if (!ilikeExact(number).replace(/\\/g, "")) return null;

  const { data: byReturn, error } = await db
    .from("sale_returns")
    .select(RETURN_COLS)
    .eq("organization_id", organizationId)
    .ilike("return_number", ilikeExact(number))
    .is("deleted_at", null)
    .limit(1);
  if (error) throw error;
  let row = (byReturn?.[0] ?? null) as ReturnRow | null;
  let cn: CreditNoteLiveRow | null = null;

  if (!row) {
    const { data: cnRows, error: cnErr } = await db
      .from("credit_notes")
      .select("id, credit_amount, used_amount, credit_note_number")
      .eq("organization_id", organizationId)
      .ilike("credit_note_number", ilikeExact(number))
      .is("deleted_at", null)
      .limit(1);
    if (cnErr) throw cnErr;
    cn = (cnRows?.[0] ?? null) as CreditNoteLiveRow | null;
    if (!cn) return null;
    const { data: srRows, error: srErr } = await db
      .from("sale_returns")
      .select(RETURN_COLS)
      .eq("organization_id", organizationId)
      .eq("credit_note_id", cn.id)
      .is("deleted_at", null)
      .limit(1);
    if (srErr) throw srErr;
    row = (srRows?.[0] ?? null) as ReturnRow | null;
    if (!row) return null;
  } else if (row.credit_note_id) {
    const { data: cnRows, error: cnErr } = await db
      .from("credit_notes")
      .select("id, credit_amount, used_amount, credit_note_number")
      .eq("organization_id", organizationId)
      .eq("id", row.credit_note_id)
      .is("deleted_at", null)
      .limit(1);
    if (cnErr) throw cnErr;
    cn = (cnRows?.[0] ?? null) as CreditNoteLiveRow | null;
  }

  const consumed = isSaleReturnConsumedAtBilling(row);
  return {
    returnId: row.id,
    returnNumber: row.return_number || number,
    creditNoteId: row.credit_note_id,
    customerId: row.customer_id,
    customerName: (row.customer_name || "").trim() || "Walk-in Customer",
    refundType: row.refund_type || "",
    creditStatus: row.credit_status || "pending",
    linkedSaleId: row.linked_sale_id,
    available: consumed ? 0 : cn?.id ? creditNoteLiveRemaining(cn) : resolveCnAvailableFromRows(row, null),
  };
}

/**
 * Move a walk-in credit note (no customer) to the bill's customer. Only a row that still has no
 * customer and no linked bill is changed, so two tills cannot move the same credit note to two
 * customers. Returns false when nothing was moved (someone else moved or used it first).
 */
export async function moveWalkInCreditNoteToCustomer(
  db: Db,
  params: {
    organizationId: string;
    returnId: string;
    creditNoteId: string | null;
    customerId: string;
    customerName: string;
  },
): Promise<boolean> {
  const name = params.customerName.trim() || "Customer";
  const { data, error } = await db
    .from("sale_returns")
    .update({ customer_id: params.customerId, customer_name: name })
    .eq("organization_id", params.organizationId)
    .eq("id", params.returnId)
    .is("customer_id", null)
    .is("linked_sale_id", null)
    .is("deleted_at", null)
    .select("id");
  if (error) throw error;
  if (!data || data.length === 0) return false;
  if (params.creditNoteId) {
    const { error: cnErr } = await db
      .from("credit_notes")
      .update({ customer_id: params.customerId, customer_name: name })
      .eq("organization_id", params.organizationId)
      .eq("id", params.creditNoteId)
      .is("customer_id", null);
    if (cnErr) throw cnErr;
  }
  return true;
}

/** The message the cashier sees for a number that cannot be used on this bill. */
export function creditNoteByNumberMessage(plan: CreditNoteByNumberPlan, typed: string): string | null {
  const money = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  switch (plan.kind) {
    case "not_found":
      return `No sale return or credit note ${normaliseCreditNoteNumber(typed)} in this shop.`;
    case "cash_refund":
      return `${plan.found.returnNumber} was refunded in cash — there is no credit to use.`;
    case "used":
      return `${plan.found.returnNumber} is already used.`;
    case "needs_customer":
      return `${plan.found.returnNumber} (${money(plan.found.available)}) has no customer. Select or add the customer on this bill first — the credit note then moves to them and is used here.`;
    case "other_customer":
      return `${plan.found.returnNumber} belongs to ${plan.found.customerName}. Select that customer on the bill to use it.`;
    default:
      return null;
  }
}
