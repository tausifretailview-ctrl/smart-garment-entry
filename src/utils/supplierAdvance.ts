/**
 * Supplier advance: money paid to a supplier before (or apart from) a purchase bill, and
 * adjusting it later against chosen pending bills.
 *
 * ## What counts as advance
 * An advance is a supplier payment voucher written against the SUPPLIER
 * (`reference_type = 'supplier'`, `reference_id = supplier.id`) instead of a bill. The
 * supplier balance (`computeSupplierTotalPaid` in supplierBalanceUtils) already counts it as
 * an on-account payment, so the supplier total is right, but the bills stay "Not Paid".
 * A positive opening balance (old dues) is settled by these payments first, oldest first;
 * only what is left over is advance that can go on bills. Legacy rows whose note shows they
 * duplicate cash already on a bill ("Payment at purchase", "Payment for Bill…") are skipped.
 *
 * ## Adjusting
 * Adjusting ₹X of an advance to a bill moves that money from the supplier to the bill:
 * - the whole advance: the voucher's `reference_id` becomes the bill id;
 * - a part: the advance voucher is lowered by X and a new voucher of X is written against
 *   the bill with the SAME date and payment method (number `<advance no>-A1`, `-A2`…).
 * No new money is paid: cash book, day book and the supplier balance stay the same; the bill
 * gets its paid amount and status (via `syncPurchaseBillPaymentsFromVouchersBatch`) and the
 * supplier ledger shows the payment on the advance date against that bill.
 * With the accounting engine on, the journal of a split advance is posted again for the
 * lowered amount and the new part gets its own (Dr Creditors, Cr Cash/Bank).
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { rollbackStep } from "@/lib/rollbackStep";
import { syncPurchaseBillPaymentsFromVouchersBatch } from "@/utils/purchaseBillSettlement";
import {
  deleteJournalEntryByReference,
  recordSupplierPaymentJournalEntry,
} from "@/utils/accounting/journalService";

const EPS = 0.009;

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export type SupplierAdvanceVoucherRow = {
  id: string;
  voucher_number: string | null;
  voucher_date: string | null;
  total_amount: number | null;
  discount_amount?: number | null;
  description?: string | null;
  payment_method?: string | null;
  created_at?: string | null;
};

export type SupplierAdvanceEntry = {
  voucherId: string;
  voucherNumber: string;
  voucherDate: string | null;
  paymentMethod: string | null;
  description: string;
  /** Cash amount of the voucher as saved. */
  amount: number;
  /** Part not taken by the opening balance: what can still go on bills. */
  available: number;
};

export type SupplierAdvanceSummary = {
  supplierId: string;
  entries: SupplierAdvanceEntry[];
  totalAvailable: number;
};

/**
 * Supplier-level payment that only repeats cash already stored on a bill (written by old
 * screens). Kept out of the advance list; the balance code treats such rows the same way.
 */
export function isLegacyBillDuplicateNote(description: string | null | undefined): boolean {
  const d = String(description ?? "").trim();
  if (!d) return false;
  if (d === "Payment at purchase") return true;
  return /Payment for Bills?\b/i.test(d);
}

/**
 * Pure: advance left on each supplier-level payment after the positive opening balance
 * takes the oldest ones. Vouchers with a settlement discount are left out (a discount is
 * never given on money paid in advance; splitting it would move the discount too).
 */
export function computeSupplierAdvanceEntries(
  supplierId: string,
  openingBalance: number,
  vouchers: SupplierAdvanceVoucherRow[],
): SupplierAdvanceSummary {
  const rows = (vouchers || [])
    .filter((v) => v && v.id && !isLegacyBillDuplicateNote(v.description))
    .slice()
    .sort((a, b) => {
      const da = String(a.voucher_date || "");
      const db = String(b.voucher_date || "");
      if (da !== db) return da < db ? -1 : 1;
      return String(a.created_at || "").localeCompare(String(b.created_at || ""));
    });

  let openingLeft = Math.max(0, round2(openingBalance));
  const entries: SupplierAdvanceEntry[] = [];
  for (const v of rows) {
    const cash = round2(Math.max(0, Number(v.total_amount) || 0));
    const disc = round2(Math.max(0, Number(v.discount_amount) || 0));
    const settlement = round2(cash + disc);
    const takenByOpening = Math.min(openingLeft, settlement);
    openingLeft = round2(openingLeft - takenByOpening);
    if (disc > EPS) continue;
    const available = round2(cash - takenByOpening);
    if (available <= EPS) continue;
    entries.push({
      voucherId: v.id,
      voucherNumber: String(v.voucher_number || v.id.slice(0, 8)),
      voucherDate: v.voucher_date ?? null,
      paymentMethod: v.payment_method ?? null,
      description: String(v.description || ""),
      amount: cash,
      available,
    });
  }
  return {
    supplierId,
    entries,
    totalAvailable: round2(entries.reduce((s, e) => s + e.available, 0)),
  };
}

const ADVANCE_VOUCHER_COLUMNS =
  "id, voucher_number, voucher_date, total_amount, discount_amount, description, payment_method, created_at, reference_id";

/** Advance list for one supplier (Supplier Payment tab, Purchase dashboard payment window). */
export async function fetchSupplierAdvances(
  client: SupabaseClient,
  organizationId: string,
  supplierId: string,
): Promise<SupplierAdvanceSummary> {
  const map = await fetchSupplierAdvanceTotals(client, organizationId, [supplierId]);
  return map.get(supplierId) ?? { supplierId, entries: [], totalAvailable: 0 };
}

/** Advance per supplier for a set of suppliers (batched by id). */
export async function fetchSupplierAdvanceTotals(
  client: SupabaseClient,
  organizationId: string,
  supplierIds: string[],
): Promise<Map<string, SupplierAdvanceSummary>> {
  const ids = [...new Set((supplierIds || []).filter(Boolean))];
  const out = new Map<string, SupplierAdvanceSummary>();
  if (!organizationId || ids.length === 0) return out;

  const suppliers = await fetchInIdBatches<{ id: string; opening_balance: number | null }>(
    ids,
    (slice) =>
      (client as any)
        .from("suppliers")
        .select("id, opening_balance")
        .eq("organization_id", organizationId)
        .in("id", slice)
        .order("id"),
  );
  const vouchers = await fetchInIdBatches<SupplierAdvanceVoucherRow & { reference_id: string }>(
    ids,
    (slice) =>
      (client as any)
        .from("voucher_entries")
        .select(ADVANCE_VOUCHER_COLUMNS)
        .eq("organization_id", organizationId)
        .eq("reference_type", "supplier")
        .eq("voucher_type", "payment")
        .is("deleted_at", null)
        .in("reference_id", slice)
        .order("id"),
  );

  const openingById = new Map<string, number>();
  for (const s of suppliers || []) openingById.set(s.id, Number(s.opening_balance) || 0);
  const vouchersBySupplier = new Map<string, SupplierAdvanceVoucherRow[]>();
  for (const v of vouchers || []) {
    const list = vouchersBySupplier.get(v.reference_id) ?? [];
    list.push(v);
    vouchersBySupplier.set(v.reference_id, list);
  }
  for (const id of ids) {
    out.set(
      id,
      computeSupplierAdvanceEntries(id, openingById.get(id) ?? 0, vouchersBySupplier.get(id) ?? []),
    );
  }
  return out;
}

export type AdvanceBillTarget = {
  billId: string;
  /** Bill number shown to the user (supplier invoice no / software bill no). */
  billRef: string;
  /** Amount still pending on the bill (after any CN shown on screen). */
  pending: number;
};

export type AdvanceAllocationPiece = {
  voucherId: string;
  billId: string;
  amount: number;
};

/**
 * Pure: spread the chosen advances over the chosen bills, in the order given (oldest
 * advance first onto the first bill), up to `limit` in all.
 */
export function planAdvanceAllocation(
  advances: Array<Pick<SupplierAdvanceEntry, "voucherId" | "available">>,
  bills: AdvanceBillTarget[],
  limit = Infinity,
): AdvanceAllocationPiece[] {
  const pieces: AdvanceAllocationPiece[] = [];
  const left = advances.map((a) => ({ id: a.voucherId, left: round2(a.available) }));
  let budget = Number.isFinite(limit) ? round2(Math.max(0, limit)) : Infinity;
  let ai = 0;
  for (const bill of bills) {
    let need = round2(Math.max(0, bill.pending));
    while (need > EPS && budget > EPS && ai < left.length) {
      const adv = left[ai];
      if (adv.left <= EPS) {
        ai++;
        continue;
      }
      const take = round2(Math.min(need, adv.left, budget));
      pieces.push({ voucherId: adv.id, billId: bill.billId, amount: take });
      adv.left = round2(adv.left - take);
      need = round2(need - take);
      if (budget !== Infinity) budget = round2(budget - take);
    }
  }
  return pieces;
}

/** Sum of a plan per bill. */
export function advancePlanTotalsByBill(pieces: AdvanceAllocationPiece[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const p of pieces) m.set(p.billId, round2((m.get(p.billId) || 0) + p.amount));
  return m;
}

type FullVoucherRow = SupplierAdvanceVoucherRow & {
  reference_id: string | null;
  deleted_at?: string | null;
};

/**
 * Move advance money onto bills (see the file note). Pieces are applied in order; a piece
 * that fails stops the run with an error, and the pieces already saved stay (each piece is
 * complete on its own). Bills touched are synced at the end, also after a failure.
 */
export async function applySupplierAdvanceToBills(
  client: SupabaseClient,
  params: {
    organizationId: string;
    supplierId: string;
    supplierName?: string;
    pieces: AdvanceAllocationPiece[];
    billRefById: Map<string, string>;
    postLedger: boolean;
    userId?: string | null;
  },
): Promise<{ adjusted: number; savedVoucherIds: string[] }> {
  const { organizationId, supplierId, pieces, billRefById, postLedger } = params;
  const touchedBills = new Set<string>();
  const savedVoucherIds: string[] = [];
  let adjusted = 0;

  try {
    for (const piece of pieces) {
      const amount = round2(piece.amount);
      if (amount <= EPS) continue;
      const billRef = billRefById.get(piece.billId) || piece.billId.slice(0, 8);

      // Fresh read: another screen may have used this advance meanwhile.
      const { data: v, error: readErr } = await (client as any)
        .from("voucher_entries")
        .select(`${ADVANCE_VOUCHER_COLUMNS}, deleted_at`)
        .eq("id", piece.voucherId)
        .eq("organization_id", organizationId)
        .maybeSingle();
      if (readErr) throw readErr;
      const row = v as FullVoucherRow | null;
      if (!row || row.deleted_at || row.reference_id !== supplierId) {
        throw new Error("This advance was changed or deleted on another screen. Please reload and try again.");
      }
      const cash = round2(Number(row.total_amount) || 0);
      if (Number(row.discount_amount) > EPS) {
        throw new Error(`Advance ${row.voucher_number} has a discount and cannot be adjusted.`);
      }
      if (amount > cash + EPS) {
        throw new Error(
          `Advance ${row.voucher_number} has only ₹${cash.toFixed(2)} left. Please reload and try again.`,
        );
      }
      const note = `Advance ${row.voucher_number} adjusted to Bill: ${billRef}${
        params.supplierName ? ` | Supplier: ${params.supplierName}` : ""
      }`;

      if (Math.abs(cash - amount) <= EPS) {
        // Whole advance goes on this bill: re-point it, nothing else changes.
        const newDescription = row.description ? `${row.description} | ${note}` : note;
        const { error: upErr } = await (client as any)
          .from("voucher_entries")
          .update({ reference_id: piece.billId, description: newDescription })
          .eq("id", row.id)
          .eq("organization_id", organizationId)
          .eq("reference_id", supplierId);
        if (upErr) throw upErr;
        savedVoucherIds.push(row.id);
      } else {
        // Part of the advance: lower it, then write the part against the bill.
        const remaining = round2(cash - amount);
        const { data: lowered, error: lowErr } = await (client as any)
          .from("voucher_entries")
          .update({ total_amount: remaining })
          .eq("id", row.id)
          .eq("organization_id", organizationId)
          .eq("reference_id", supplierId)
          .eq("total_amount", row.total_amount)
          .select("id");
        if (lowErr) throw lowErr;
        if (!lowered || lowered.length === 0) {
          throw new Error("This advance was changed on another screen. Please reload and try again.");
        }

        const restoreAdvance = () =>
          rollbackStep(
            "supplier-advance:restore-advance",
            () =>
              (client as any)
                .from("voucher_entries")
                .update({ total_amount: cash })
                .eq("id", row.id)
                .eq("organization_id", organizationId),
            { organizationId, recordId: row.id },
          );

        let inserted: { id: string } | null = null;
        let lastErr: unknown = null;
        for (let n = 1; n <= 30 && !inserted; n++) {
          const { data: ins, error: insErr } = await (client as any)
            .from("voucher_entries")
            .insert({
              organization_id: organizationId,
              voucher_number: `${row.voucher_number}-A${n}`,
              voucher_type: "payment",
              voucher_date: row.voucher_date,
              reference_type: "supplier",
              reference_id: piece.billId,
              description: note,
              total_amount: amount,
              discount_amount: 0,
              payment_method: row.payment_method || "cash",
              created_by: params.userId ?? null,
            })
            .select("id")
            .single();
          if (!insErr && ins?.id) {
            inserted = ins;
            break;
          }
          lastErr = insErr;
          if ((insErr as { code?: string } | null)?.code !== "23505") break;
        }
        if (!inserted) {
          await restoreAdvance();
          throw lastErr ?? new Error("Could not save the advance adjustment");
        }

        if (postLedger) {
          try {
            await deleteJournalEntryByReference(organizationId, "SupplierPayment", row.id, client);
            await recordSupplierPaymentJournalEntry(
              row.id,
              organizationId,
              remaining,
              0,
              row.payment_method || "cash",
              String(row.voucher_date),
              String(row.description || "Advance payment"),
              client,
            );
            await recordSupplierPaymentJournalEntry(
              inserted.id,
              organizationId,
              amount,
              0,
              row.payment_method || "cash",
              String(row.voucher_date),
              note,
              client,
            );
          } catch (glErr) {
            await deleteJournalEntryByReference(organizationId, "SupplierPayment", inserted.id, client);
            const insertedId = inserted.id;
            await rollbackStep(
              "supplier-advance:delete-part",
              () => (client as any).from("voucher_entries").delete().eq("id", insertedId),
              { organizationId, recordId: insertedId },
            );
            await restoreAdvance();
            await deleteJournalEntryByReference(organizationId, "SupplierPayment", row.id, client);
            await recordSupplierPaymentJournalEntry(
              row.id,
              organizationId,
              cash,
              0,
              row.payment_method || "cash",
              String(row.voucher_date),
              String(row.description || "Advance payment"),
              client,
            ).catch(() => undefined);
            throw glErr;
          }
        }
        savedVoucherIds.push(inserted.id);
      }
      touchedBills.add(piece.billId);
      adjusted = round2(adjusted + amount);
    }
  } finally {
    if (touchedBills.size > 0) {
      await syncPurchaseBillPaymentsFromVouchersBatch([...touchedBills], organizationId, client);
    }
  }
  return { adjusted, savedVoucherIds };
}
