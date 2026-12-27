import type { SupabaseClient } from "@supabase/supabase-js";
import { everyRow } from "@/lib/data/everyRow";

/**
 * Which purchase returns / credit notes are behind the "CN offset" on Supplier Payment.
 *
 * The amounts on the page come from `allocateSupplierCreditToBills` (one pool, oldest bill
 * first). This file only explains them: it never changes a bill amount, and the notes always
 * add up to the pool (see `matchPool`).
 */

export type SupplierCnVoucherRow = {
  id: string;
  voucher_number: string | null;
  voucher_date: string | null;
  total_amount: number | null;
  description?: string | null;
};

export type SupplierCnReturnRow = {
  id: string;
  return_number: string | null;
  return_date: string | null;
  original_bill_number?: string | null;
  net_amount: number | null;
  credit_status: string | null;
  credit_note_id: string | null;
  linked_bill_id: string | null;
  credit_available_balance: number | null;
};

export type SupplierCnNote = {
  key: string;
  /** Purchase return number(s), or the CN voucher number when no return is linked. */
  number: string;
  /** CN voucher number, when the title is the return number. */
  voucherNumber: string | null;
  date: string | null;
  originalBill: string | null;
  /** Full value of the note. */
  noteAmount: number;
  /** Part not yet adjusted to a bill: this is what the CN offset uses. */
  available: number;
  status: "open" | "outstanding" | "other";
  /** Purchase return to mark adjusted when this note is ticked on a bill; null = cannot be ticked. */
  returnId: string | null;
  /** Why it cannot be ticked (shown on the row); null when it can. */
  blockedReason: string | null;
};

export type SupplierCnUse = { noteKey: string; billId: string; amount: number };

const round2 = (n: number) => Math.round(n * 100) / 100;
/**
 * Only a note of exactly one return, not on a bill yet and with a live CN voucher, can be ticked:
 * a return holds one bill (`linked_bill_id`), and without the voucher the supplier balance would
 * take the return off twice.
 */
function tickState(linked: SupplierCnReturnRow[]): Pick<SupplierCnNote, "returnId" | "blockedReason"> {
  if (linked.length === 0) return { returnId: null, blockedReason: "No return on this CN" };
  if (linked.length > 1) return { returnId: null, blockedReason: "CN of many returns" };
  if (linked[0].linked_bill_id) return { returnId: null, blockedReason: "Rest of a used CN" };
  return { returnId: linked[0].id, blockedReason: null };
}

const day = (d: string | null | undefined) => String(d || "").slice(0, 10) || null;

/** Open credit notes of one supplier, oldest first. Same rules as `unappliedCreditNotes` + returns adjusted in outstanding. */
export function buildSupplierCnNotes(
  vouchers: SupplierCnVoucherRow[],
  returns: SupplierCnReturnRow[],
): SupplierCnNote[] {
  const notes: SupplierCnNote[] = [];
  for (const cn of vouchers) {
    const total = Number(cn.total_amount) || 0;
    const linked = returns.filter((r) => r.credit_note_id === cn.id);
    let used = 0;
    for (const r of linked) {
      if (r.credit_status === "adjusted" && r.linked_bill_id) {
        used += r.credit_available_balance == null ? total : Math.max(0, total - Number(r.credit_available_balance));
      } else if (r.credit_status === "adjusted_outstanding" || r.credit_status === "refunded") {
        used += total;
      }
    }
    const available = round2(total - used);
    if (available <= 0.005) continue;
    const returnNumbers = linked.map((r) => r.return_number).filter(Boolean).join(", ");
    notes.push({
      key: `cn-${cn.id}`,
      number: returnNumbers || cn.voucher_number || "Credit note",
      voucherNumber: returnNumbers ? cn.voucher_number : null,
      date: day(linked[0]?.return_date) ?? day(cn.voucher_date),
      originalBill: linked.map((r) => r.original_bill_number).filter(Boolean).join(", ") || null,
      noteAmount: round2(total),
      available,
      status: "open",
      ...tickState(linked),
    });
  }
  const voucherById = new Map(vouchers.map((v) => [v.id, v]));
  for (const r of returns) {
    if (r.credit_status !== "adjusted_outstanding") continue;
    const amount = round2(Number(r.net_amount) || 0);
    if (amount <= 0.005) continue;
    const voucherNumber = (r.credit_note_id && voucherById.get(r.credit_note_id)?.voucher_number) || null;
    notes.push({
      key: `pr-${r.id}`,
      number: r.return_number || voucherNumber || "Purchase return",
      voucherNumber: r.return_number ? voucherNumber : null,
      date: day(r.return_date),
      originalBill: r.original_bill_number || null,
      noteAmount: amount,
      available: amount,
      status: "outstanding",
      ...(r.credit_note_id && voucherById.has(r.credit_note_id)
        ? tickState(returns.filter((x) => x.credit_note_id === r.credit_note_id))
        : { returnId: null, blockedReason: "Already in balance" }),
    });
  }
  return notes.sort((a, b) => (a.date || "").localeCompare(b.date || "") || a.number.localeCompare(b.number));
}

/** Make the notes add up to the pool the page uses, so the details can never disagree with the CN offset column. */
function matchPool(notes: SupplierCnNote[], pool: number): SupplierCnNote[] {
  let left = round2(Math.max(0, pool));
  const out: SupplierCnNote[] = [];
  for (const n of notes) {
    const available = round2(Math.min(n.available, left));
    if (available <= 0.005) continue;
    out.push({ ...n, available });
    left = round2(left - available);
  }
  if (left > 0.005) {
    out.push({
      key: "other",
      number: "Other supplier credit",
      voucherNumber: null,
      date: null,
      originalBill: null,
      noteAmount: left,
      available: left,
      status: "other",
      returnId: null,
      blockedReason: "No CN found",
    });
  }
  return out;
}

/**
 * Share each bill's CN offset out over the notes, oldest note first.
 * `bills` = bills in the order the offset was given (oldest first) with their offset amount.
 */
export function explainSupplierCnOffset(
  notes: SupplierCnNote[],
  pool: number,
  bills: Array<{ id: string; offset: number }>,
): { notes: SupplierCnNote[]; uses: SupplierCnUse[] } {
  const matched = matchPool(notes, pool);
  const uses: SupplierCnUse[] = [];
  let i = 0;
  let noteLeft = matched[0]?.available ?? 0;
  for (const bill of bills) {
    let need = round2(bill.offset);
    while (need > 0.005 && i < matched.length) {
      const amount = round2(Math.min(need, noteLeft));
      if (amount > 0) uses.push({ noteKey: matched[i].key, billId: bill.id, amount });
      need = round2(need - amount);
      noteLeft = round2(noteLeft - amount);
      if (noteLeft <= 0.005) {
        i += 1;
        noteLeft = matched[i]?.available ?? 0;
      }
    }
  }
  return { notes: matched, uses };
}

export async function fetchSupplierCnNotes(
  client: SupabaseClient,
  organizationId: string,
  supplierId: string,
): Promise<SupplierCnNote[]> {
  const [vouchers, returns] = await Promise.all([
    everyRow(
      client
        .from("voucher_entries")
        .select("id, voucher_number, voucher_date, total_amount, description")
        .eq("organization_id", organizationId)
        .in("reference_type", ["supplier", "SupplierPayment", "supplier_payment", "purchase"])
        .eq("voucher_type", "credit_note")
        .eq("reference_id", supplierId)
        .is("deleted_at", null)
        .order("id"),
    ),
    everyRow(
      client
        .from("purchase_returns")
        .select(
          "id, return_number, return_date, original_bill_number, net_amount, credit_status, credit_note_id, linked_bill_id, credit_available_balance",
        )
        .eq("organization_id", organizationId)
        .eq("supplier_id", supplierId)
        .is("deleted_at", null)
        .order("id"),
    ),
  ]);
  if (vouchers.error) throw vouchers.error;
  if (returns.error) throw returns.error;
  return buildSupplierCnNotes(
    (vouchers.data ?? []) as SupplierCnVoucherRow[],
    (returns.data ?? []) as SupplierCnReturnRow[],
  );
}
