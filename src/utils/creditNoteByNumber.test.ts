import { describe, expect, it } from "vitest";
import {
  creditNoteByNumberMessage,
  findCreditNoteByNumber,
  ilikeExact,
  moveWalkInCreditNoteToCustomer,
  normaliseCreditNoteNumber,
  planCreditNoteByNumber,
  type FoundCreditNote,
} from "./creditNoteByNumber";

const walkIn = (over: Partial<FoundCreditNote> = {}): FoundCreditNote => ({
  returnId: "sr1",
  returnNumber: "SR/26-27/1",
  creditNoteId: "cn1",
  customerId: null,
  customerName: "Walk-in Customer",
  refundType: "credit_note",
  creditStatus: "pending",
  linkedSaleId: null,
  available: 415,
  ...over,
});

describe("planCreditNoteByNumber", () => {
  it("a walk-in credit note moves to the bill's customer and is used", () => {
    expect(planCreditNoteByNumber(walkIn(), { customerId: "c1" })).toEqual({
      kind: "use", found: walkIn(), moveToCustomer: true, amount: 415,
    });
  });

  it("a walk-in bill must pick the customer first", () => {
    const plan = planCreditNoteByNumber(walkIn(), { customerId: "" });
    expect(plan.kind).toBe("needs_customer");
    expect(creditNoteByNumberMessage(plan, "sr/26-27/1")).toMatch(/Select or add the customer/);
  });

  it("the bill customer's own credit note is used without moving", () => {
    const plan = planCreditNoteByNumber(walkIn({ customerId: "c1", customerName: "Riya" }), { customerId: "c1" });
    expect(plan).toMatchObject({ kind: "use", moveToCustomer: false, amount: 415 });
  });

  it("another customer's credit note is refused with their name", () => {
    const plan = planCreditNoteByNumber(walkIn({ customerId: "c2", customerName: "Aman" }), { customerId: "c1" });
    expect(plan.kind).toBe("other_customer");
    expect(creditNoteByNumberMessage(plan, "x")).toContain("belongs to Aman");
  });

  it("used, cash-refunded, part-used walk-in and unknown numbers cannot be used", () => {
    expect(planCreditNoteByNumber(walkIn({ creditStatus: "adjusted", available: 0 }), { customerId: "c1" }).kind).toBe("used");
    expect(planCreditNoteByNumber(walkIn({ available: 0 }), { customerId: "c1" }).kind).toBe("used");
    expect(planCreditNoteByNumber(walkIn({ creditStatus: "refunded" }), { customerId: "c1" }).kind).toBe("used");
    expect(planCreditNoteByNumber(walkIn({ refundType: "cash_refund" }), { customerId: "c1" }).kind).toBe("cash_refund");
    // Part of a walk-in note was already used on a bill: it does not move to another customer.
    expect(
      planCreditNoteByNumber(walkIn({ creditStatus: "partially_adjusted", linkedSaleId: "s9", available: 100 }), { customerId: "c1" }).kind,
    ).toBe("used");
    expect(planCreditNoteByNumber(null, { customerId: "c1" })).toEqual({ kind: "not_found" });
    expect(creditNoteByNumberMessage({ kind: "not_found" }, " sr/9 ")).toBe("No sale return or credit note SR/9 in this shop.");
  });

  it("normalises typed / scanned numbers; wildcards never match other returns", () => {
    expect(normaliseCreditNoteNumber("  sr/26-27/1 ")).toBe("SR/26-27/1");
    expect(ilikeExact("SR/26-27/1")).toBe("SR/26-27/1");
    expect(ilikeExact("SR_1%")).toBe("SR\\_1\\%");
    expect(ilikeExact("*")).toBe("");
  });
});

type Call = { table: string; op: string; filters: Array<[string, string, unknown]>; values?: unknown };

/** Minimal PostgREST-style fake: each from() call gets the next queued result. */
function fakeDb(results: Array<{ data: unknown; error?: unknown }>) {
  const calls: Call[] = [];
  const db = {
    from(table: string) {
      const call: Call = { table, op: "select", filters: [] };
      calls.push(call);
      const result = results.shift() ?? { data: [] };
      const chain: Record<string, unknown> = {};
      const add = (kind: string) => (col: string, val: unknown) => {
        call.filters.push([kind, col, val]);
        return chain;
      };
      Object.assign(chain, {
        select: () => chain,
        update: (values: unknown) => {
          call.op = "update";
          call.values = values;
          return chain;
        },
        eq: add("eq"),
        is: add("is"),
        ilike: add("ilike"),
        limit: () => chain,
        then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
          Promise.resolve({ data: result.data, error: result.error ?? null }).then(resolve, reject),
      });
      return chain;
    },
  };
  return { db: db as never, calls };
}

const srRow = {
  id: "sr1", return_number: "SR/26-27/1", customer_id: null, customer_name: "Walk-in Customer",
  refund_type: "credit_note", credit_status: "pending", linked_sale_id: null, net_amount: 415,
  credit_available_balance: 415, credit_note_id: "cn1",
};

describe("findCreditNoteByNumber", () => {
  it("finds by return number; the credit-note row's balance wins", async () => {
    const { db, calls } = fakeDb([
      { data: [srRow] },
      { data: [{ id: "cn1", credit_amount: 415, used_amount: 15 }] },
    ]);
    const found = await findCreditNoteByNumber(db, "org", " sr/26-27/1");
    expect(found).toMatchObject({ returnId: "sr1", customerId: null, available: 400, creditNoteId: "cn1" });
    expect(calls[0].filters).toContainEqual(["ilike", "return_number", "SR/26-27/1"]);
    expect(calls[0].filters).toContainEqual(["eq", "organization_id", "org"]);
  });

  it("falls back to the credit-note number", async () => {
    const { db, calls } = fakeDb([
      { data: [] },
      { data: [{ id: "cn1", credit_amount: 415, used_amount: 0 }] },
      { data: [srRow] },
    ]);
    const found = await findCreditNoteByNumber(db, "org", "CN/26-27/4");
    expect(found?.available).toBe(415);
    expect(calls[1]).toMatchObject({ table: "credit_notes" });
    expect(calls[2].filters).toContainEqual(["eq", "credit_note_id", "cn1"]);
  });

  it("a lone wildcard looks nothing up", async () => {
    const { db, calls } = fakeDb([]);
    expect(await findCreditNoteByNumber(db, "org", " * ")).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("null when nothing matches; a return used at billing shows nothing left", async () => {
    expect(await findCreditNoteByNumber(fakeDb([{ data: [] }, { data: [] }]).db, "org", "SR/404")).toBeNull();
    const used = { ...srRow, credit_note_id: null, credit_status: "adjusted", linked_sale_id: "s1" };
    expect((await findCreditNoteByNumber(fakeDb([{ data: [used] }]).db, "org", "SR/26-27/1"))?.available).toBe(0);
  });
});

describe("moveWalkInCreditNoteToCustomer", () => {
  const params = { organizationId: "org", returnId: "sr1", creditNoteId: "cn1", customerId: "c1", customerName: "Riya " };

  it("moves the return and its credit note, only while they have no customer", async () => {
    const { db, calls } = fakeDb([{ data: [{ id: "sr1" }] }, { data: null }]);
    expect(await moveWalkInCreditNoteToCustomer(db, params)).toBe(true);
    expect(calls[0]).toMatchObject({ table: "sale_returns", op: "update", values: { customer_id: "c1", customer_name: "Riya" } });
    expect(calls[0].filters).toEqual(
      expect.arrayContaining([["is", "customer_id", null], ["is", "linked_sale_id", null], ["is", "deleted_at", null], ["eq", "id", "sr1"]]),
    );
    expect(calls[1]).toMatchObject({ table: "credit_notes", op: "update" });
    expect(calls[1].filters).toContainEqual(["is", "customer_id", null]);
  });

  it("false (and no credit-note change) when another counter moved it first", async () => {
    const { db, calls } = fakeDb([{ data: [] }]);
    expect(await moveWalkInCreditNoteToCustomer(db, params)).toBe(false);
    expect(calls).toHaveLength(1);
  });
});
