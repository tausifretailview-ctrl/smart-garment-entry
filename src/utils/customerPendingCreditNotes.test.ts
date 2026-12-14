import { describe, expect, it } from "vitest";
import { computePendingStandaloneSaleReturns } from "@/utils/customerBalanceCore";
import {
  pickPendingCreditNotes,
  planCreditNoteAllocations,
  type CustomerPendingCreditNote,
} from "@/utils/customerPendingCreditNotes";

const cn = (id: string, available: number, date = "2026-12-01"): CustomerPendingCreditNote => ({
  saleReturnId: id,
  creditNoteId: `cn-${id}`,
  label: `CN/${id}`,
  returnNumber: `SR/${id}`,
  returnDate: date,
  netAmount: available,
  available,
});

describe("pickPendingCreditNotes", () => {
  it("lists only credit still unused and matches the balance strip total", () => {
    const saleReturns = [
      // pending, CN header partly used
      { id: "a", return_number: "SR/1", return_date: "2026-12-01", net_amount: 2000, credit_status: "partially_adjusted", credit_available_balance: 1500, credit_note_id: "c1" },
      // absorbed at billing — must not show (double credit)
      { id: "b", return_number: "SR/2", return_date: "2026-12-02", net_amount: 1000, credit_status: "adjusted", linked_sale_id: "s1", credit_available_balance: 0 },
      // cash refunded
      { id: "c", return_number: "SR/3", return_date: "2026-12-03", net_amount: 800, credit_status: "refunded", credit_available_balance: 0 },
      // pending without credit_notes row
      { id: "d", return_number: "SR/4", return_date: "2026-11-20", net_amount: 600, credit_status: "pending", credit_available_balance: null },
    ];
    const sales = [{ id: "s1", sale_return_adjust: 1000, payment_status: "completed", is_cancelled: false }];
    const cns = new Map([["c1", { id: "c1", credit_amount: 2000, used_amount: 500, credit_note_number: "CN/26-27/9" }]]);
    const list = pickPendingCreditNotes(saleReturns as any, sales as any, cns);
    expect(list.map((r) => [r.label, r.available])).toEqual([
      ["SR/4", 600],
      ["CN/26-27/9", 1500],
    ]);
    expect(list.reduce((s, r) => s + r.available, 0)).toBe(
      computePendingStandaloneSaleReturns(saleReturns as any, sales as any),
    );
  });

  it("never shows more than the live credit note balance", () => {
    const saleReturns = [
      { id: "a", return_number: "SR/1", net_amount: 2000, credit_status: "pending", credit_available_balance: 2000, credit_note_id: "c1" },
    ];
    const cns = new Map([["c1", { id: "c1", credit_amount: 2000, used_amount: 1200 }]]);
    expect(pickPendingCreditNotes(saleReturns as any, [], cns)[0].available).toBe(800);
  });
});

describe("planCreditNoteAllocations", () => {
  it("uses oldest CN on oldest bill, capped by each bill and CN", () => {
    const plan = planCreditNoteAllocations(
      [
        { id: "inv1", sale_number: "INV/1", due: 500 },
        { id: "inv2", sale_number: "INV/2", due: 7950 },
      ],
      [cn("a", 300), cn("b", 1000)],
    );
    expect(plan.total).toBe(1300);
    expect(plan.bySale.get("inv1")).toBe(500);
    expect(plan.bySale.get("inv2")).toBe(800);
    expect(plan.byCreditNote.get("a")).toEqual([{ saleId: "inv1", saleNumber: "INV/1", amount: 300 }]);
    expect(plan.byCreditNote.get("b")).toEqual([
      { saleId: "inv1", saleNumber: "INV/1", amount: 200 },
      { saleId: "inv2", saleNumber: "INV/2", amount: 800 },
    ]);
  });

  it("CN bigger than bills leaves the rest unused", () => {
    const plan = planCreditNoteAllocations([{ id: "inv1", due: 400 }], [cn("a", 1000)]);
    expect(plan.total).toBe(400);
    expect(plan.byCreditNote.get("a")?.[0].amount).toBe(400);
  });

  it("nothing planned without invoices", () => {
    expect(planCreditNoteAllocations([], [cn("a", 1000)]).total).toBe(0);
  });
});
