import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRows, fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import {
  computePendingSaleReturnCreditByIndex,
  filterBalanceValidSales,
  type CustomerBalanceCoreSale,
  type CustomerBalanceCoreSaleReturn,
} from "@/utils/customerBalanceCore";
import {
  isSaleReturnConsumedAtBilling,
  resolveCnAvailableFromRows,
  type CreditNoteLiveRow,
} from "@/utils/saleReturnCnBalance";

export type CustomerPendingCreditNote = {
  saleReturnId: string;
  creditNoteId: string | null;
  /** CN number when a credit_notes row exists, else the return number. */
  label: string;
  returnNumber: string;
  returnDate: string | null;
  netAmount: number;
  /** What can be applied now (whole rupees). */
  available: number;
};

type SaleReturnRow = CustomerBalanceCoreSaleReturn & {
  id: string;
  return_number?: string | null;
  credit_note_id?: string | null;
};

/**
 * Pick the pending credit notes out of a customer's returns.
 *
 * available = min(balance-core remaining, live credit note remaining):
 *   - balance core is what "Pending CN / return" on Account at a glance adds up, so a CN
 *     already used at billing (sale_return_adjust) or on another invoice is not shown again;
 *   - the live credit_notes balance is what adjust_invoice_balance enforces.
 * Refunded / cash-refund returns and returns absorbed at billing are left out.
 */
export function pickPendingCreditNotes(
  saleReturns: SaleReturnRow[],
  sales: CustomerBalanceCoreSale[],
  creditNotesById: Map<string, CreditNoteLiveRow>,
): CustomerPendingCreditNote[] {
  const balanceRemaining = computePendingSaleReturnCreditByIndex(
    saleReturns,
    filterBalanceValidSales(sales),
  );
  const out: CustomerPendingCreditNote[] = [];
  saleReturns.forEach((sr, i) => {
    const forBalance = balanceRemaining[i] || 0;
    if (forBalance < 1) return;
    if (isSaleReturnConsumedAtBilling(sr)) return;
    const cnId = String(sr.credit_note_id || "").trim();
    const cn = cnId ? creditNotesById.get(cnId) ?? null : null;
    const live = resolveCnAvailableFromRows(sr, cn);
    const available = Math.floor(Math.min(forBalance, live) + 0.005);
    if (available < 1) return;
    const returnNumber = String(sr.return_number || "").trim() || "Sale return";
    out.push({
      saleReturnId: sr.id,
      creditNoteId: cn?.id ?? (cnId || null),
      label: String(cn?.credit_note_number || "").trim() || returnNumber,
      returnNumber,
      returnDate: sr.return_date ?? null,
      netAmount: Math.max(0, Number(sr.net_amount || 0)),
      available,
    });
  });
  // Oldest first — that is the order they are used against invoices.
  out.sort(
    (a, b) =>
      String(a.returnDate || "").localeCompare(String(b.returnDate || "")) ||
      a.returnNumber.localeCompare(b.returnNumber),
  );
  return out;
}

export async function fetchCustomerPendingCreditNotes(
  client: SupabaseClient,
  organizationId: string,
  customerId: string,
): Promise<CustomerPendingCreditNote[]> {
  const saleReturns = await fetchAllRows<SaleReturnRow>(() =>
    client
      .from("sale_returns")
      .select(
        "id, return_number, return_date, net_amount, credit_status, linked_sale_id, credit_available_balance, refund_type, credit_note_id",
      )
      .eq("customer_id", customerId)
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .order("id") as any,
  );
  if (saleReturns.length === 0) return [];

  const sales = await fetchAllRows<CustomerBalanceCoreSale>(() =>
    client
      .from("sales")
      .select("id, sale_return_adjust, payment_status, is_cancelled")
      .eq("customer_id", customerId)
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .order("id") as any,
  );

  const cnIds = saleReturns.map((r) => String(r.credit_note_id || "").trim()).filter(Boolean);
  const cnRows = await fetchInIdBatches<CreditNoteLiveRow>(cnIds, (batch) =>
    client
      .from("credit_notes")
      .select("id, credit_amount, used_amount, credit_note_number")
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .in("id", batch) as any,
  );
  const creditNotesById = new Map(cnRows.map((c) => [c.id, c]));

  return pickPendingCreditNotes(saleReturns, sales, creditNotesById);
}

/**
 * Spread ticked credit notes over the picked invoices: oldest invoice first, oldest CN first,
 * never more than an invoice's pay amount or a CN's available amount.
 */
export function planCreditNoteAllocations(
  invoices: Array<{ id: string; sale_number?: string | null; due: number }>,
  creditNotes: CustomerPendingCreditNote[],
): {
  total: number;
  bySale: Map<string, number>;
  byCreditNote: Map<string, Array<{ saleId: string; saleNumber: string | null; amount: number }>>;
} {
  const left = creditNotes.map((c) => c.available);
  const bySale = new Map<string, number>();
  const byCreditNote = new Map<string, Array<{ saleId: string; saleNumber: string | null; amount: number }>>();
  let total = 0;
  let ci = 0;
  for (const inv of invoices) {
    let need = Math.max(0, Math.round(Number(inv.due) || 0));
    while (need > 0 && ci < creditNotes.length) {
      if (left[ci] <= 0) {
        ci++;
        continue;
      }
      const take = Math.min(need, left[ci]);
      left[ci] -= take;
      need -= take;
      total += take;
      bySale.set(inv.id, (bySale.get(inv.id) || 0) + take);
      const key = creditNotes[ci].saleReturnId;
      const list = byCreditNote.get(key) ?? [];
      list.push({ saleId: inv.id, saleNumber: inv.sale_number ?? null, amount: take });
      byCreditNote.set(key, list);
    }
  }
  return { total, bySale, byCreditNote };
}
