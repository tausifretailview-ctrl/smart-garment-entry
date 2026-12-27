import { describe, expect, it } from "vitest";
import {
  buildSupplierCnNotes,
  explainSupplierCnOffset,
  type SupplierCnReturnRow,
  type SupplierCnVoucherRow,
} from "./supplierCnOffsetDetails";
import { allocateSupplierCreditToBills } from "./supplierBillOutstanding";
import { computeSnapshotForSupplier } from "./supplierBalanceUtils";

const cn = (id: string, total: number, date = "2026-11-01"): SupplierCnVoucherRow => ({
  id, voucher_number: `CN/${id}`, voucher_date: date, total_amount: total,
});
const ret = (id: string, over: Partial<SupplierCnReturnRow>): SupplierCnReturnRow => ({
  id, return_number: `PR/${id}`, return_date: "2026-11-01", original_bill_number: null, net_amount: 0,
  credit_status: "pending", credit_note_id: null, linked_bill_id: null, credit_available_balance: null, ...over,
});

describe("supplier CN offset details", () => {
  const vouchers = [cn("a", 50000, "2026-11-02"), cn("b", 30000), cn("c", 9000), cn("d", 7000), cn("e", 1200), cn("f", 400)];
  const returns = [
    ret("a", { credit_note_id: "a", net_amount: 50000, return_date: "2026-11-02", original_bill_number: "6334524" }),
    ret("b", { credit_note_id: "b", net_amount: 30000, credit_status: "adjusted", linked_bill_id: "x", credit_available_balance: 12000 }),
    ret("c", { credit_note_id: "c", net_amount: 9000, credit_status: "adjusted", linked_bill_id: "x" }),
    ret("d", { credit_note_id: "d", net_amount: 7000, credit_status: "refunded" }),
    ret("e", { credit_note_id: "e", net_amount: 1200, credit_status: "adjusted_outstanding", return_date: "2026-12-01" }),
  ];
  const notes = buildSupplierCnNotes(vouchers, returns);

  it("lists only what is left on each note, oldest first", () => {
    expect(notes.map((n) => [n.number, n.voucherNumber, n.noteAmount, n.available, n.status])).toEqual([
      ["CN/f", null, 400, 400, "open"],
      ["PR/b", "CN/b", 30000, 12000, "open"],
      ["PR/a", "CN/a", 50000, 50000, "open"],
      ["PR/e", "CN/e", 1200, 1200, "outstanding"],
    ]);
  });

  it("adds up to the credit pool the page uses", () => {
    const snap = computeSnapshotForSupplier(
      "s", 0, [], [],
      vouchers.map((v) => ({ id: v.id, reference_id: "s", total_amount: v.total_amount })),
      returns.map((r) => ({ ...r, supplier_id: "s" })),
      0,
    );
    const pool = snap.unappliedCreditNotes + 1200; // + returns adjusted in outstanding, as on the page
    expect(notes.reduce((s, n) => s + n.available, 0)).toBe(pool);
  });

  it("splits a note over two bills and every bill's lines add up to its CN offset", () => {
    const bills = [
      { id: "b1", net_amount: 20000, paid_amount: 5000, bill_date: "2026-10-28" },
      { id: "b2", net_amount: 40000, paid_amount: 0, bill_date: "2026-10-29" },
      { id: "b3", net_amount: 40000, paid_amount: 0, bill_date: "2026-10-30" },
    ];
    const pool = 63600;
    const map = allocateSupplierCreditToBills(bills, pool);
    const rows = bills.map((b) => ({ id: b.id, offset: map.get(b.id)!.creditAllocated }));
    const { uses } = explainSupplierCnOffset(notes, pool, rows);
    expect(uses.filter((u) => u.billId === "b1").map((u) => [u.noteKey, u.amount])).toEqual([["cn-f", 400], ["cn-b", 12000], ["cn-a", 2600]]);
    for (const r of rows) {
      expect(uses.filter((u) => u.billId === r.id).reduce((s, u) => s + u.amount, 0)).toBeCloseTo(r.offset, 2);
    }
  });

  it("keeps to the pool: extra credit shows as its own line, notes are never above it", () => {
    const more = explainSupplierCnOffset(notes, 64000, [{ id: "b1", offset: 64000 }]);
    expect(more.notes.at(-1)).toMatchObject({ number: "Other supplier credit", available: 400 });
    const less = explainSupplierCnOffset(notes, 500, [{ id: "b1", offset: 500 }]);
    expect(less.notes.map((n) => n.available)).toEqual([400, 100]);
    expect(explainSupplierCnOffset([], 0, []).notes).toEqual([]);
  });
});
