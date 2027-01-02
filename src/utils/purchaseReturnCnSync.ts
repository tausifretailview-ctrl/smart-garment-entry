/**
 * Purchase return edited: keep its credit note voucher at the new return amount.
 *
 * The supplier balance counts the CN voucher, not the return's net amount. Before this, editing a
 * return (more items, other rates) left the voucher at the old amount, so the balance took off
 * too little (ZEALOUS INTERNATIONAL, 2 Jan 2027: return 19,491.15, CN still 2,172).
 *
 * Only a note not yet used on a bill ("pending" or "adjusted_outstanding") is changed. A note
 * that is on a bill or refunded keeps its voucher; the caller warns instead.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export type ReturnCnRow = {
  credit_status: string | null;
  credit_note_id: string | null;
  linked_bill_id: string | null;
};

export type ReturnCnSyncPlan = "none" | "update" | "warn";

/** What to do with the CN voucher of an edited return. */
export function planReturnCnSync(ret: ReturnCnRow | null, voucherAmount: number | null, newNet: number): ReturnCnSyncPlan {
  if (!ret?.credit_note_id || voucherAmount == null) return "none";
  if (Math.abs(round2(voucherAmount) - round2(newNet)) < 0.01) return "none";
  const status = ret.credit_status || "pending";
  if (!ret.linked_bill_id && (status === "pending" || status === "adjusted_outstanding")) return "update";
  return "warn";
}

/** Returns what was done; never throws (the return itself is already saved). */
export async function syncEditedReturnCreditNote(
  client: SupabaseClient,
  organizationId: string,
  returnId: string,
  newNet: number,
): Promise<{ plan: ReturnCnSyncPlan; oldAmount?: number; error?: string }> {
  try {
    const { data: ret, error: retErr } = await client
      .from("purchase_returns")
      .select("credit_status, credit_note_id, linked_bill_id")
      .eq("id", returnId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (retErr) throw retErr;
    const row = ret as ReturnCnRow | null;
    if (!row?.credit_note_id) return { plan: "none" };
    const { data: v, error: vErr } = await client
      .from("voucher_entries")
      .select("total_amount")
      .eq("id", row.credit_note_id)
      .eq("organization_id", organizationId)
      .eq("voucher_type", "credit_note")
      .is("deleted_at", null)
      .maybeSingle();
    if (vErr) throw vErr;
    const oldAmount = v ? Number((v as { total_amount: number | null }).total_amount) || 0 : null;
    const plan = planReturnCnSync(row, oldAmount, newNet);
    if (plan !== "update") return { plan, oldAmount: oldAmount ?? undefined };
    const { error: upErr } = await client
      .from("voucher_entries")
      .update({ total_amount: round2(newNet) })
      .eq("id", row.credit_note_id)
      .eq("organization_id", organizationId)
      .eq("voucher_type", "credit_note");
    if (upErr) throw upErr;
    return { plan, oldAmount: oldAmount ?? undefined };
  } catch (e) {
    return { plan: "warn", error: e instanceof Error ? e.message : String((e as { message?: string })?.message || e) };
  }
}
