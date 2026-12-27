import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { applySupplierCnsToBills, planSupplierCnAllocation, type SupplierCnPiece } from "./supplierCnAdjust";
import { buildSupplierCnNotes, type SupplierCnReturnRow, type SupplierCnVoucherRow } from "./supplierCnOffsetDetails";
import { syncPurchaseBillPaymentFromVouchers } from "./purchaseBillSettlement";
import { computeSnapshotForSupplier } from "./supplierBalanceUtils";
import { deleteSupplierPaymentVoucher } from "./supplierPaymentDelete";
import { hasUnexplainedBillPaymentDrift } from "./purchaseBillReturnAdjust";

vi.mock("@/lib/errorLogger", () => ({ logError: vi.fn() }));
vi.mock("@/lib/data/orgSettings", () => ({ getAccountingEngineSettingsRow: async () => ({ accounting_engine_enabled: false }) }));

type Row = Record<string, unknown>;

/** Small in-memory stand-in for the tables this feature touches. */
function fakeDb(tables: Record<string, Row[]>, failUpdateOf?: string) {
  const client = {
    from(table: string) {
      const tests: Array<(r: Row) => boolean> = [];
      let patch: Row | null = null;
      const run = () => {
        const rows = (tables[table] ?? []).filter((r) => tests.every((t) => t(r)));
        if (!patch) return { data: rows.map((r) => ({ ...r })), error: null };
        if (failUpdateOf === table) return { data: null, error: new Error(`${table} refused`) };
        for (const r of rows) Object.assign(r, patch);
        return { data: rows.map((r) => ({ ...r })), error: null };
      };
      const q = {
        select: () => q,
        update: (p: Row) => ((patch = p), q),
        eq: (col: string, v: unknown) => (tests.push((r) => r[col] === v), q),
        is: (col: string, v: unknown) => (tests.push((r) => (r[col] ?? null) === v), q),
        maybeSingle: async () => {
          const { data, error } = run();
          return { data: data?.[0] ?? null, error };
        },
        then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, bad),
      };
      return q;
    },
  };
  return client as unknown as SupabaseClient;
}

const ORG = "org";
const base = { organization_id: ORG, deleted_at: null };

function shop() {
  return {
    purchase_bills: [
      { ...base, id: "b1", supplier_id: "s", net_amount: 10000, paid_amount: 0, payment_status: "unpaid", is_cancelled: false },
      { ...base, id: "b2", supplier_id: "s", net_amount: 40000, paid_amount: 0, payment_status: "unpaid", is_cancelled: false },
    ] as Row[],
    purchase_returns: [
      { ...base, id: "r1", supplier_id: "s", return_number: "PR/1", net_amount: 6000, credit_status: "pending", credit_note_id: "cn1", linked_bill_id: null, credit_available_balance: null },
      { ...base, id: "r2", supplier_id: "s", return_number: "PR/2", net_amount: 2500, credit_status: "adjusted_outstanding", credit_note_id: "cn2", linked_bill_id: null, credit_available_balance: null },
    ] as Row[],
    voucher_entries: [
      { ...base, id: "cn1", voucher_type: "credit_note", reference_type: "supplier", reference_id: "s", total_amount: 6000, description: "x" },
      { ...base, id: "cn2", voucher_type: "credit_note", reference_type: "supplier", reference_id: "s", total_amount: 2500, description: "y" },
    ] as Row[],
  };
}
type Shop = ReturnType<typeof shop>;

const balance = (db: Shop) => {
  const vouchers = db.voucher_entries.filter((v) => !v.deleted_at);
  return computeSnapshotForSupplier(
    "s", 0,
    db.purchase_bills as never,
    vouchers.filter((v) => v.voucher_type === "payment") as never,
    vouchers.filter((v) => v.voucher_type === "credit_note") as never,
    db.purchase_returns as never,
    0,
  ).balance;
};
const pay = (db: Shop, id: string, billId: string, amount: number) =>
  db.voucher_entries.push({ ...base, id, voucher_type: "payment", reference_type: "supplier", reference_id: billId, total_amount: amount, discount_amount: 0 });
const piece = (over: Partial<SupplierCnPiece> = {}): SupplierCnPiece => ({
  noteKey: "cn-cn1", returnId: "r1", noteNumber: "PR/1", billId: "b1", amount: 6000, leftOver: 0, ...over,
});
const refs = new Map([["b1", "INV-1"], ["b2", "INV-2"]]);
const bill = (db: Shop, id: string) => {
  const b = db.purchase_bills.find((x) => x.id === id)!;
  return [b.paid_amount, b.payment_status];
};

describe("planSupplierCnAllocation", () => {
  const note = (key: string, available: number, returnId: string | null = key) => ({ key, returnId, number: key, available });

  it("puts each note whole on one bill, the biggest first, on the oldest bill that can take it", () => {
    const plan = planSupplierCnAllocation(
      [note("small", 5000), note("big", 10000)],
      [{ billId: "old", pending: 10000 }, { billId: "mid", pending: 5000 }, { billId: "new", pending: 50000 }],
    );
    expect(plan.map((p) => [p.noteKey, p.billId, p.amount, p.leftOver])).toEqual([
      ["big", "old", 10000, 0],
      ["small", "mid", 5000, 0],
    ]);
  });

  it("uses the bill with the most pending when no bill can take the whole note, and says what is left", () => {
    const plan = planSupplierCnAllocation([note("a", 9000)], [{ billId: "x", pending: 2000 }, { billId: "y", pending: 7000 }]);
    expect(plan).toEqual([{ noteKey: "a", returnId: "a", noteNumber: "a", billId: "y", amount: 7000, leftOver: 2000 }]);
  });

  it("leaves out notes that cannot be ticked, and notes with no bill left", () => {
    expect(planSupplierCnAllocation([note("a", 100, null)], [{ billId: "x", pending: 2000 }])).toEqual([]);
    expect(planSupplierCnAllocation([note("a", 100), note("b", 100)], [{ billId: "x", pending: 100 }])).toHaveLength(1);
    expect(planSupplierCnAllocation([note("a", 100)], [])).toEqual([]);
  });
});

describe("which notes can be ticked", () => {
  const cn = (id: string, total = 1000): SupplierCnVoucherRow => ({ id, voucher_number: id, voucher_date: "2026-11-01", total_amount: total });
  const ret = (id: string, over: Partial<SupplierCnReturnRow>): SupplierCnReturnRow => ({
    id, return_number: id, return_date: "2026-11-01", net_amount: 1000, credit_status: "pending", credit_note_id: null,
    linked_bill_id: null, credit_available_balance: null, ...over,
  });

  it("only a CN of one return that is not on a bill yet", () => {
    const notes = buildSupplierCnNotes(
      [cn("open"), cn("part"), cn("manual"), cn("two", 2000), cn("out")],
      [
        ret("r-open", { credit_note_id: "open" }),
        ret("r-part", { credit_note_id: "part", credit_status: "adjusted", linked_bill_id: "b", credit_available_balance: 400 }),
        ret("r-two-a", { credit_note_id: "two" }),
        ret("r-two-b", { credit_note_id: "two" }),
        ret("r-out", { credit_note_id: "out", credit_status: "adjusted_outstanding" }),
        ret("r-out-no-cn", { credit_status: "adjusted_outstanding" }),
      ],
    );
    expect(Object.fromEntries(notes.map((n) => [n.key, n.returnId]))).toEqual({
      "cn-open": "r-open", "cn-part": null, "cn-manual": null, "cn-two": null, "pr-r-out": "r-out", "pr-r-out-no-cn": null,
    });
    expect(notes.every((n) => Boolean(n.returnId) !== Boolean(n.blockedReason))).toBe(true);
  });
});

describe("applySupplierCnsToBills", () => {
  it("CN only: bill part paid, return adjusted on it, supplier balance the same", async () => {
    const db = shop();
    const before = balance(db);
    expect(before).toBe(41500);
    expect(await applySupplierCnsToBills(fakeDb(db), ORG, [piece()], refs)).toEqual({ adjusted: 6000, error: null });
    expect(bill(db, "b1")).toEqual([6000, "partial"]);
    expect(db.purchase_returns[0]).toMatchObject({ credit_status: "adjusted", linked_bill_id: "b1", credit_available_balance: 0 });
    expect(db.voucher_entries[0].description).toBe("Credit Note adjusted against Bill: INV-1");
    expect(balance(db)).toBe(before);
  });

  it("a return adjusted in outstanding also moves to the bill without changing the balance", async () => {
    const db = shop();
    const before = balance(db);
    await applySupplierCnsToBills(fakeDb(db), ORG, [piece({ returnId: "r2", amount: 2500 })], refs);
    expect(bill(db, "b1")).toEqual([2500, "partial"]);
    expect(balance(db)).toBe(before);
  });

  it("cash and CN in one save close the bill; the balance drops by the cash only", async () => {
    const db = shop();
    const before = balance(db);
    const client = fakeDb(db);
    pay(db, "p1", "b1", 4000);
    await syncPurchaseBillPaymentFromVouchers("b1", ORG, client);
    await applySupplierCnsToBills(client, ORG, [piece()], refs);
    expect(bill(db, "b1")).toEqual([10000, "paid"]);
    expect(balance(db)).toBe(before - 4000);
  });

  it("cash paid later is added to the CN, and deleting that payment leaves the CN on the bill", async () => {
    const db = shop();
    const client = fakeDb(db);
    await applySupplierCnsToBills(client, ORG, [piece()], refs);
    const before = balance(db);
    pay(db, "p1", "b1", 3000);
    await syncPurchaseBillPaymentFromVouchers("b1", ORG, client);
    expect(bill(db, "b1")).toEqual([9000, "partial"]);
    expect(balance(db)).toBe(before - 3000);
    await deleteSupplierPaymentVoucher(db.voucher_entries.at(-1) as never, ORG, null, client);
    expect(bill(db, "b1")).toEqual([6000, "partial"]);
    expect(balance(db)).toBe(before);
  });

  it("two notes on one bill add up", async () => {
    const db = shop();
    await applySupplierCnsToBills(fakeDb(db), ORG, [piece(), piece({ returnId: "r2", amount: 2500 })], refs);
    expect(bill(db, "b1")).toEqual([8500, "partial"]);
  });

  it("a note bigger than the bill keeps the rest as supplier credit", async () => {
    const db = shop();
    db.purchase_bills[0].net_amount = 4000;
    const before = balance(db);
    await applySupplierCnsToBills(fakeDb(db), ORG, [piece({ amount: 4000, leftOver: 2000 })], refs);
    expect(bill(db, "b1")).toEqual([4000, "paid"]);
    expect(db.purchase_returns[0].credit_available_balance).toBe(2000);
    expect(balance(db)).toBe(before);
  });

  it("stops and writes nothing when the return was used or the bill was paid on another screen", async () => {
    const used = shop();
    Object.assign(used.purchase_returns[0], { credit_status: "adjusted", linked_bill_id: "b2" });
    const a = await applySupplierCnsToBills(fakeDb(used), ORG, [piece()], refs);
    expect([a.adjusted, a.error?.message]).toEqual([0, "PR/1 was changed on another screen. Please reload and try again."]);
    expect(bill(used, "b1")).toEqual([0, "unpaid"]);

    const paid = shop();
    paid.purchase_bills[0].paid_amount = 9000;
    const b = await applySupplierCnsToBills(fakeDb(paid), ORG, [piece()], refs);
    expect(b.error?.message).toContain("Bill INV-1 was changed on another screen");
    expect(paid.purchase_returns[0].credit_status).toBe("pending");
  });

  it("gives the return back when the bill cannot be saved", async () => {
    const db = shop();
    const res = await applySupplierCnsToBills(fakeDb(db, "purchase_bills"), ORG, [piece()], refs);
    expect(res.adjusted).toBe(0);
    expect(res.error?.message).toBe("purchase_bills refused");
    expect(db.purchase_returns[0]).toMatchObject({ credit_status: "pending", linked_bill_id: null, credit_available_balance: null });
  });
});

describe("hasUnexplainedBillPaymentDrift", () => {
  const onBill = { linked_bill_id: "b1", net_amount: 6000, credit_available_balance: 0, credit_status: "adjusted" };
  it("a CN on the bill explains the difference, anything more is still reported", () => {
    expect(hasUnexplainedBillPaymentDrift([{ bill_id: "b1", drift_amount: 6000 }], [onBill])).toBe(false);
    expect(hasUnexplainedBillPaymentDrift([{ bill_id: "b1", drift_amount: 7000 }], [onBill])).toBe(true);
    expect(hasUnexplainedBillPaymentDrift([{ bill_id: "b2", drift_amount: 10 }], [onBill])).toBe(true);
  });
});
