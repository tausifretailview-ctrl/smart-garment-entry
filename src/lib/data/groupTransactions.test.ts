import { describe, expect, it } from "vitest";
import {
  cleanSearch,
  fetchGroupTxnLines,
  fetchGroupTxnPage,
  fillVoucherParties,
  matchesGroupTxnSearch,
  mergeGroupTxnPages,
  searchAmount,
  summarizeGroupTxns,
  txnModeLabel,
  txnShopPath,
  txnStatusLabel,
  type GroupTxn,
  type GroupTxnDb,
  type GroupTxnFilter,
} from "./groupTransactions";

/** A tiny query recorder that answers from a table of rows (eq / in / range only). */
function fakeDb(tables: Record<string, Record<string, unknown>[]>) {
  const calls: { table: string; ops: [string, ...unknown[]][] }[] = [];
  const db: GroupTxnDb = {
    from: (table: string) => {
      const call = { table, ops: [] as [string, ...unknown[]][] };
      calls.push(call);
      const q: Record<string, unknown> = {};
      const chain = (name: string) => (...args: unknown[]) => {
        call.ops.push([name, ...args]);
        return q;
      };
      for (const m of ["select", "eq", "is", "gte", "lte", "or", "order", "in"]) q[m] = chain(m);
      q.range = (from: number, to: number) => {
        call.ops.push(["range", from, to]);
        let rows = tables[table] ?? [];
        for (const [op, col, val] of call.ops) {
          if (op === "eq") rows = rows.filter((r) => r[col as string] === val);
          if (op === "in") rows = rows.filter((r) => (val as unknown[]).includes(r[col as string]));
        }
        rows = [...rows].sort((a, b) => (String(a.created_at) < String(b.created_at) ? 1 : -1));
        return Promise.resolve({ data: rows.slice(from, to + 1), error: null });
      };
      return q;
    },
  };
  return { db, calls };
}

const A = "shop-a";
const B = "shop-b";
const base: GroupTxnFilter = { shops: [A, B], types: ["sale"], from: "2026-12-01", to: "2026-12-01" };
const sale = (id: string, org: string, at: string, extra: Record<string, unknown> = {}) => ({
  id, organization_id: org, sale_number: `POS/${id}`, sale_type: "pos", sale_date: at, created_at: at,
  customer_name: "RAVI", customer_phone: "9876543210", net_amount: 1000, payment_method: "cash", payment_status: "completed",
  is_cancelled: false, is_dc_bill: false, ...extra,
});

describe("all shops transactions: reading", () => {
  it("reads the owner's shops only, newest first, a page at a time, with the period and DC filters", async () => {
    const { db, calls } = fakeDb({ sales: [sale("1", A, "2026-12-01T05:00:00Z"), sale("2", B, "2026-12-01T06:00:00Z"), sale("3", "other", "2026-12-01T07:00:00Z")] });
    const page = await fetchGroupTxnPage(db, { ...base, hideDc: true }, {}, 2);
    expect(page.rows.map((r) => [r.number, r.organizationId])).toEqual([["POS/2", B], ["POS/1", A]]);
    expect(page.cursor.sale).toEqual({ offset: 2, done: false });
    const ops = calls[0].ops.map((o) => o[0]);
    expect(ops).toEqual(["select", "in", "is", "gte", "lte", "eq", "order", "order", "range"]);
    expect(calls[0].ops.find((o) => o[0] === "in")).toEqual(["in", "organization_id", [A, B]]);
    expect(calls[0].ops.find((o) => o[0] === "eq")).toEqual(["eq", "is_dc_bill", false]);
    // Next page starts where the first stopped and marks the source done.
    const next = await fetchGroupTxnPage(db, base, page.cursor, 2);
    expect(next.rows).toEqual([]);
    expect(next.cursor.sale).toEqual({ offset: 2, done: true });
    // A done source is not read again.
    const n = calls.length;
    await fetchGroupTxnPage(db, base, next.cursor, 2);
    expect(calls.length).toBe(n);
  });

  it("no shops: nothing is read", async () => {
    const { db, calls } = fakeDb({});
    expect((await fetchGroupTxnPage(db, { ...base, shops: [] })).rows).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("search goes to the database as a safe or-filter (text and amount)", async () => {
    const { db, calls } = fakeDb({ sales: [] });
    await fetchGroupTxnPage(db, { ...base, search: "ravi,(x)*" });
    expect(calls[0].ops.find((o) => o[0] === "or")).toEqual([
      "or",
      "sale_number.ilike.\"*ravi x*\",customer_name.ilike.\"*ravi x*\",customer_phone.ilike.\"*ravi x*\"",
    ]);
    await fetchGroupTxnPage(db, { ...base, search: "₹1,299" });
    expect(calls[1].ops.find((o) => o[0] === "or")?.[1]).toContain("net_amount.eq.1299");
  });

  it("transfers: either shop of the owner, one row per transfer", async () => {
    const { db, calls } = fakeDb({
      stock_transfers: [
        { id: "t1", from_organization_id: A, to_organization_id: B, transfer_number: "TR/1", transfer_date: "2026-12-01T05:00:00Z", created_at: "2026-12-01T05:00:00Z", total_qty: 12, total_value: 6000, status: "pending" },
      ],
    });
    const page = await fetchGroupTxnPage(db, { ...base, types: ["transfer"] });
    expect(calls[0].ops.some((o) => o[0] === "in")).toBe(false);
    expect(calls[0].ops.find((o) => o[0] === "or")).toEqual(["or", `from_organization_id.in.(${A},${B}),to_organization_id.in.(${A},${B})`]);
    expect(page.rows[0]).toMatchObject({ type: "transfer", organizationId: A, toOrganizationId: B, party: "12 pcs", amount: 6000, status: "pending" });
    expect(txnStatusLabel(page.rows[0])).toBe("In transit");
  });

  it("vouchers: each kind is its own source; names come from the customer / supplier / bill", async () => {
    const { db } = fakeDb({
      voucher_entries: [
        { id: "v1", organization_id: A, voucher_number: "RCP/1", voucher_type: "receipt", voucher_date: "2026-12-01", created_at: "2026-12-01T08:00:00Z", total_amount: 500, payment_method: "upi", reference_type: "customer", reference_id: "c1" },
        { id: "v2", organization_id: B, voucher_number: "PAY/1", voucher_type: "payment", voucher_date: "2026-12-01", created_at: "2026-12-01T09:00:00Z", total_amount: 9000, payment_method: "bank_transfer", reference_type: "supplier", reference_id: "s1" },
        { id: "v3", organization_id: B, voucher_number: "EXP/1", voucher_type: "expense", voucher_date: "2026-12-01", created_at: "2026-12-01T10:00:00Z", total_amount: 300, payment_method: "cash", category: "Tea" },
      ],
      customers: [{ id: "c1", customer_name: "RAVI KUMAR" }],
      suppliers: [{ id: "s1", supplier_name: "SPYKAR LIFESTYLE" }],
    });
    const page = await fetchGroupTxnPage(db, { ...base, types: ["receipt", "payment", "expense"] });
    const rows = await fillVoucherParties(db, page.rows);
    expect(rows.map((r) => [r.type, r.party, txnModeLabel(r.mode)])).toEqual([
      ["receipt", "RAVI KUMAR", "UPI"],
      ["payment", "SPYKAR LIFESTYLE", "Bank"],
      ["expense", "Tea", "Cash"],
    ]);
  });

  it("a bill's lines, read page by page", async () => {
    const { db } = fakeDb({ sale_items: [{ id: "l1", sale_id: "s1", product_name: "SHIRT", size: "M", color: "BLUE", quantity: 2, unit_price: 999, line_total: 1998 }] });
    expect(await fetchGroupTxnLines(db, { type: "sale", id: "s1" })).toEqual([{ name: "SHIRT · BLUE", size: "M", qty: 2, rate: 999, amount: 1998 }]);
    expect(await fetchGroupTxnLines(db, { type: "receipt", id: "v1" })).toEqual([]);
  });
});

const txn = (key: string, type: GroupTxn["type"], at: string, org = A, extra: Partial<GroupTxn> = {}): GroupTxn => ({
  key, id: key, type, organizationId: org, number: key, date: at, at, party: "P", amount: 100, mode: null, status: null, cancelled: false, ...extra,
});

describe("all shops transactions: merging pages", () => {
  it("never shows a row past one a slower source has not reached yet", () => {
    // Sales read down to 10:00 and has more; purchases is complete.
    const pages = [
      {
        rows: [txn("s1", "sale", "2026-12-01T12:00"), txn("s2", "sale", "2026-12-01T10:00"), txn("p1", "purchase", "2026-12-01T11:00"), txn("p2", "purchase", "2026-12-01T08:00")],
        cursor: { sale: { offset: 2, done: false }, purchase: { offset: 2, done: true } },
      },
    ];
    const m = mergeGroupTxnPages(pages, { types: ["sale", "purchase"], shops: [A] });
    // p2 (08:00) waits: a sale between 08:00 and 10:00 may not be read yet.
    expect(m.rows.map((r) => r.key)).toEqual(["s1", "p1", "s2"]);
    expect(m.hasMore).toBe(true);
    const all = mergeGroupTxnPages(
      [...pages, { rows: [txn("s3", "sale", "2026-12-01T09:00")], cursor: { sale: { offset: 3, done: true }, purchase: { offset: 2, done: true } } }],
      { types: ["sale", "purchase"], shops: [A] },
    );
    expect(all.rows.map((r) => r.key)).toEqual(["s1", "p1", "s2", "s3", "p2"]);
    expect(all.hasMore).toBe(false);
  });

  it("keeps only the chosen shops (a transfer counts for both its shops) and the search", () => {
    const pages = [
      {
        rows: [txn("a", "sale", "2026-12-01T10:00", A), txn("b", "sale", "2026-12-01T09:00", B, { party: "SITA" }), txn("t", "transfer", "2026-12-01T08:00", A, { toOrganizationId: B })],
        cursor: { sale: { offset: 2, done: true }, transfer: { offset: 1, done: true } },
      },
    ];
    expect(mergeGroupTxnPages(pages, { types: ["sale", "transfer"], shops: [B] }).rows.map((r) => r.key)).toEqual(["b", "t"]);
    expect(mergeGroupTxnPages(pages, { types: ["sale", "transfer"], shops: [A, B], search: "sita" }).rows.map((r) => r.key)).toEqual(["b"]);
  });

  it("totals by type leave cancelled bills out of the amount", () => {
    const t = summarizeGroupTxns([txn("a", "sale", "1"), txn("b", "sale", "2", A, { cancelled: true }), txn("c", "purchase", "3", A, { amount: 40 })]);
    expect(t.sale).toEqual({ count: 2, amount: 100 });
    expect(t.purchase).toEqual({ count: 1, amount: 40 });
    expect(t.receipt).toEqual({ count: 0, amount: 0 });
  });
});

describe("all shops transactions: text", () => {
  it("search text and amounts", () => {
    expect(cleanSearch(" a,b(c)*%d ")).toBe("a b c d");
    expect([searchAmount("1,299"), searchAmount("₹1299.50"), searchAmount("POS/1"), searchAmount("0")]).toEqual([1299, 1299.5, null, null]);
    const row = txn("POS/26-27/7", "sale", "1", A, { party: "RAVI KUMAR", phone: "9876543210", amount: 2124 });
    expect(["pos/26-27", "kumar", "98765", "2124", "2,124"].map((q) => matchesGroupTxnSearch(row, q))).toEqual([true, true, true, true, true]);
    expect(matchesGroupTxnSearch(row, "sita")).toBe(false);
  });

  it("labels and where 'Open in this shop' goes", () => {
    expect([txnModeLabel("pay_later"), txnModeLabel("multiple"), txnModeLabel(null)]).toEqual(["Credit", "Mix", ""]);
    expect(txnStatusLabel({ type: "sale", status: "completed", cancelled: false })).toBe("Paid");
    expect(txnStatusLabel({ type: "sale", status: "completed", cancelled: true })).toBe("Cancelled");
    expect(txnStatusLabel({ type: "transfer", status: "rejected", cancelled: true })).toBe("Rejected");
    expect([
      txnShopPath({ type: "sale", saleType: "pos" }),
      txnShopPath({ type: "sale", saleType: "invoice" }),
      txnShopPath({ type: "purchase" }),
      txnShopPath({ type: "expense" }),
    ]).toEqual(["/pos-dashboard", "/sales-invoice-dashboard", "/purchase-bills", "/payments-dashboard"]);
  });
});
