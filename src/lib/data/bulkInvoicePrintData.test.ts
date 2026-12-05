import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};
const reads: Array<{ table: string; select: string }> = [];
let failSelect: ((table: string, select: string) => boolean) | null = null;

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      let select = "";
      const filters: Array<(r: Row) => boolean> = [];
      const chain: Record<string, unknown> = {};
      chain.select = (s: string) => ((select = s), chain);
      chain.eq = (c: string, v: unknown) => (filters.push((r) => r[c] === v), chain);
      chain.in = (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), chain);
      chain.is = (c: string) => (filters.push((r) => r[c] == null), chain);
      chain.order = () => chain;
      chain.range = async () => {
        reads.push({ table, select });
        if (failSelect?.(table, select)) return { data: null, error: { message: "column does not exist" } };
        return { data: (tables[table] ?? []).filter((r) => filters.every((f) => f(r))), error: null };
      };
      return chain;
    },
  },
}));

import { loadBulkPrintInvoices } from "./bulkInvoicePrintData";

const ORG = "org-1";

beforeEach(() => {
  reads.length = 0;
  failSelect = null;
  for (const k of Object.keys(tables)) delete tables[k];
  tables.sale_items = [
    { id: "i2", sale_id: "s1", product_id: "p1", created_at: "2026-12-05T10:02:00Z", deleted_at: null },
    { id: "i1", sale_id: "s1", product_id: "p1", created_at: "2026-12-05T10:01:00Z", deleted_at: null },
    { id: "i3", sale_id: "s2", product_id: "p2", created_at: "2026-12-05T11:00:00Z", deleted_at: null },
    { id: "gone", sale_id: "s2", product_id: "p2", created_at: "2026-12-05T11:00:00Z", deleted_at: "2026-12-05" },
  ];
  tables.products = [
    { id: "p1", brand: "BLUE OLIVES", color: "BLUE", style: "SLIM" },
    { id: "p2", brand: "SPARX", color: "BLACK", style: null },
  ];
  tables.customers = [
    { id: "c1", organization_id: ORG, gst_number: "27ABCDE1234F1Z5", transport_details: "VRL", points_balance: 40, print_name: "  RAJ   TRADERS ", print_address: "" },
    { id: "c-other-shop", organization_id: "org-2", gst_number: "X", points_balance: 1 },
  ];
  tables.sale_financer_details = [
    { id: "f1", organization_id: ORG, sale_id: "s1", financer_name: "BAJAJ", emi_amount: 2000 },
    { id: "f2", organization_id: ORG, sale_id: "s2", financer_name: "HDB" },
    { id: "f3", organization_id: ORG, sale_id: "s2", financer_name: "HDB AGAIN" },
  ];
  tables.voucher_entries = [
    { id: "v1", reference_id: "s2", voucher_type: "receipt", payment_method: "credit_note_adjustment", voucher_date: "2026-12-04", deleted_at: null },
  ];
  tables.sale_returns = [{ id: "r1", linked_sale_id: "s2", return_date: "2026-12-03", deleted_at: null }];
});

const bills = [
  { id: "s1", customer_id: "c1", customers: { customer_name: "RAJ" }, sale_return_adjust: 0 },
  { id: "s2", customer_id: "c-other-shop", sale_return_adjust: 150 },
  { id: "s3", customer_id: null, sale_items: [{ id: "kept" }], sale_return_adjust: 0, financerDetails: { financer_name: "KEPT" } },
];

describe("loadBulkPrintInvoices", () => {
  it("loads every bill in one read per table, each bill getting its own lines in line order", async () => {
    const { invoices } = await loadBulkPrintInvoices(ORG, bills);

    expect(reads.map((r) => r.table).sort()).toEqual(
      ["customers", "products", "sale_financer_details", "sale_items", "sale_returns", "voucher_entries"].sort(),
    );
    expect(invoices.map((i) => i.id)).toEqual(["s1", "s2", "s3"]);
    expect(invoices[0].sale_items.map((i: Row) => i.id)).toEqual(["i1", "i2"]);
    expect(invoices[0].sale_items[0].products).toMatchObject({ brand: "BLUE OLIVES", style: "SLIM" });
    expect(invoices[1].sale_items.map((i: Row) => i.id)).toEqual(["i3"]);
    // A bill that already had its lines keeps them (not read again).
    expect(invoices[2].sale_items).toEqual([{ id: "kept" }]);
  });

  it("fills the customer's GST, transport and points; another shop's customer is not read", async () => {
    const { invoices, customerPrint } = await loadBulkPrintInvoices(ORG, bills);
    expect(invoices[0].customers).toEqual({ customer_name: "RAJ", gst_number: "27ABCDE1234F1Z5", transport_details: "VRL", points_balance: 40 });
    expect(invoices[1].customers).toBeUndefined();
    expect(customerPrint?.get("c1")).toMatchObject({ print_name: "RAJ TRADERS", print_address: "" });
    expect(customerPrint?.has("c-other-shop")).toBe(false);
  });

  it("finance details: one row per bill as before (two rows give none); a bill that had them keeps them", async () => {
    const { invoices } = await loadBulkPrintInvoices(ORG, bills);
    expect(invoices[0].financerDetails).toMatchObject({ financer_name: "BAJAJ", emi_amount: 2000 });
    expect(invoices[1].financerDetails).toBeUndefined();
    expect(invoices[2].financerDetails).toEqual({ financer_name: "KEPT" });
  });

  it("credit note date only for bills with an adjustment and no date: the earliest of voucher and return", async () => {
    const { invoices } = await loadBulkPrintInvoices(ORG, bills);
    expect(invoices[1].cn_adjust_date).toBe("2026-12-03");
    expect("cn_adjust_date" in invoices[0]).toBe(false);
  });

  it("a database without the print columns still loads the customers (no print details)", async () => {
    failSelect = (table, select) => table === "customers" && select.includes("print_name");
    const { invoices, customerPrint } = await loadBulkPrintInvoices(ORG, bills);
    expect(customerPrint).toBeNull();
    expect(invoices[0].customers).toMatchObject({ gst_number: "27ABCDE1234F1Z5" });
  });

  it("a failed read of the lines throws, so the dashboard falls back to one bill at a time", async () => {
    failSelect = (table) => table === "sale_items";
    await expect(loadBulkPrintInvoices(ORG, bills)).rejects.toBeTruthy();
  });
});
