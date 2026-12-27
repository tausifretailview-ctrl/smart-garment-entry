/**
 * Supplier Payment: adjust ticked purchase return credit notes on ticked bills.
 *
 * Same result as Purchase Return → Adjust CN → bill: the bill's paid amount goes up by the
 * credit, the return becomes "adjusted" and points at the bill, and what did not fit stays on
 * the return as supplier credit. No money moves and the supplier balance does not change (it
 * already counts the CN voucher in full and leaves the credit out of the bill's payments).
 *
 * A return can point at ONE bill only, so a note is never split over bills.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { bestEffortWrite, rollbackStep } from "@/lib/rollbackStep";
import type { SupplierCnNote } from "@/utils/supplierCnOffsetDetails";
import {
  getPurchaseBillPendingAmount,
  reconcilePurchaseBillPaymentState,
  syncPurchaseBillPaymentFromVouchers,
} from "@/utils/purchaseBillSettlement";

const EPS = 0.009;
const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export type SupplierCnPiece = {
  noteKey: string;
  returnId: string;
  noteNumber: string;
  billId: string;
  /** Credit that goes on the bill. */
  amount: number;
  /** Credit that does not fit on the bill and stays with the supplier. */
  leftOver: number;
};

/**
 * Pure: put each ticked note on one ticked bill. The biggest note is placed first, on the
 * oldest bill that can take all of it; when none can, on the bill with the most pending.
 * `bills` = ticked bills, oldest first.
 */
export function planSupplierCnAllocation(
  notes: Array<Pick<SupplierCnNote, "key" | "returnId" | "number" | "available">>,
  bills: Array<{ billId: string; pending: number }>,
): SupplierCnPiece[] {
  const left = bills.map((b) => ({ id: b.billId, left: round2(Math.max(0, b.pending)) }));
  const pieces: SupplierCnPiece[] = [];
  for (const note of [...notes].sort((a, b) => b.available - a.available)) {
    const credit = round2(note.available);
    if (!note.returnId || credit <= EPS) continue;
    const bill =
      left.find((b) => b.left >= credit - EPS) ??
      left.reduce<(typeof left)[number] | null>((best, b) => (b.left > (best?.left ?? EPS) ? b : best), null);
    if (!bill) continue;
    const amount = round2(Math.min(credit, bill.left));
    bill.left = round2(bill.left - amount);
    pieces.push({
      noteKey: note.key,
      returnId: note.returnId,
      noteNumber: note.number,
      billId: bill.id,
      amount,
      leftOver: round2(credit - amount),
    });
  }
  return pieces;
}

type ReturnRow = {
  id: string;
  net_amount: number | null;
  credit_status: string | null;
  credit_note_id: string | null;
  linked_bill_id: string | null;
  credit_available_balance: number | null;
};

const CHANGED = "was changed on another screen. Please reload and try again.";

async function applyPiece(
  client: SupabaseClient,
  organizationId: string,
  piece: SupplierCnPiece,
  billRef: string,
): Promise<void> {
  // Fresh reads: another screen may have used this return or paid this bill meanwhile.
  const { data: retData, error: retErr } = await client
    .from("purchase_returns")
    .select("id, net_amount, credit_status, credit_note_id, linked_bill_id, credit_available_balance")
    .eq("id", piece.returnId)
    .eq("organization_id", organizationId)
    .is("deleted_at", null)
    .maybeSingle();
  if (retErr) throw retErr;
  const ret = retData as ReturnRow | null;
  const status = ret?.credit_status || "pending";
  if (!ret || ret.linked_bill_id || !ret.credit_note_id || !["pending", "adjusted_outstanding"].includes(status)) {
    throw new Error(`${piece.noteNumber} ${CHANGED}`);
  }
  const net = round2(Number(ret.net_amount));
  if (piece.amount > net + EPS) throw new Error(`${piece.noteNumber} ${CHANGED}`);

  const { data: voucher, error: voucherErr } = await client
    .from("voucher_entries")
    .select("id")
    .eq("id", ret.credit_note_id)
    .eq("organization_id", organizationId)
    .is("deleted_at", null)
    .maybeSingle();
  if (voucherErr) throw voucherErr;
  if (!voucher) throw new Error(`${piece.noteNumber} ${CHANGED}`);

  // Brings the bill's paid amount up to date first, so the credit is added to the right figure.
  const before = await syncPurchaseBillPaymentFromVouchers(piece.billId, organizationId, client);
  const { data: bill, error: billErr } = await client
    .from("purchase_bills")
    .select("id, net_amount, is_cancelled")
    .eq("id", piece.billId)
    .eq("organization_id", organizationId)
    .is("deleted_at", null)
    .maybeSingle();
  if (billErr) throw billErr;
  const pending = bill ? getPurchaseBillPendingAmount({ net_amount: bill.net_amount, paid_amount: before.paid_amount }) : 0;
  if (!bill || bill.is_cancelled || piece.amount > pending + EPS) throw new Error(`Bill ${billRef} ${CHANGED}`);

  const { data: marked, error: markErr } = await client
    .from("purchase_returns")
    .update({
      credit_status: "adjusted",
      linked_bill_id: piece.billId,
      credit_available_balance: round2(net - piece.amount),
    })
    .eq("id", ret.id)
    .eq("organization_id", organizationId)
    .is("linked_bill_id", null)
    .select("id");
  if (markErr) throw markErr;
  if (!marked || marked.length === 0) throw new Error(`${piece.noteNumber} ${CHANGED}`);

  const after = reconcilePurchaseBillPaymentState(
    { net_amount: bill.net_amount, paid_amount: round2(before.paid_amount + piece.amount) },
    0,
  );
  const { error: paidErr } = await client
    .from("purchase_bills")
    .update({ paid_amount: after.paid_amount, payment_status: after.payment_status })
    .eq("id", piece.billId)
    .eq("organization_id", organizationId);
  if (paidErr) {
    await rollbackStep(
      "supplier-cn-adjust:return",
      () =>
        client
          .from("purchase_returns")
          .update({
            credit_status: ret.credit_status,
            linked_bill_id: null,
            credit_available_balance: ret.credit_available_balance,
          })
          .eq("id", ret.id)
          .eq("organization_id", organizationId),
      { organizationId, recordId: ret.id },
    );
    throw paidErr;
  }

  await bestEffortWrite(
    "supplier-cn-adjust:description",
    () =>
      client
        .from("voucher_entries")
        .update({ description: `Credit Note adjusted against Bill: ${billRef}` })
        .eq("id", ret.credit_note_id as string)
        .eq("organization_id", organizationId),
    { organizationId, recordId: ret.credit_note_id },
  );
}

/**
 * Save the plan, one note after the other. Each note is complete on its own; the first one that
 * fails stops the run, and `error` says why (notes not reached stay pending). It does not throw,
 * because a payment may already be saved in the same step.
 */
export async function applySupplierCnsToBills(
  client: SupabaseClient,
  organizationId: string,
  pieces: SupplierCnPiece[],
  billRefById: Map<string, string>,
): Promise<{ adjusted: number; error: Error | null }> {
  let adjusted = 0;
  for (const piece of pieces) {
    try {
      await applyPiece(client, organizationId, piece, billRefById.get(piece.billId) || piece.billId.slice(0, 8));
      adjusted = round2(adjusted + piece.amount);
    } catch (e) {
      return { adjusted, error: e instanceof Error ? e : new Error(String((e as { message?: string })?.message || e)) };
    }
  }
  return { adjusted, error: null };
}
