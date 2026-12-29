import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  billDispatchStatus,
  countDispatchRows,
  deliveryStatusForDispatch,
  dispatchSaleBillsFrom,
  fetchDispatchSaleBills,
  fetchSaleBillLines,
  markBillDelivered,
  mergeDispatchRows,
  startBillDispatch,
  undoBillDispatchStep,
} from "./saleBillDispatch";
import type { DispatchOrderRow } from "./saleOrderDispatch";

type Err = { code?: string; message?: string } | null;

/** A fake client: `sales` reads / updates and `sale_orders` link reads, with the filters it saw. */
function fakeClient(opts: {
  bills?: Record<string, unknown>[];
  linked?: Array<{ invoiced_sale_id: string | null }>;
  /** Error for a read / update that names the dispatch columns (before SQL 134). */
  missingColumns?: boolean;
  linkError?: boolean;
  updateError?: Err;
  lines?: Record<string, unknown>[];
}) {
  const selects: string[] = [];
  const filters: string[] = [];
  const updates: Array<Record<string, unknown>> = [];
  const missing = { code: "42703", message: "column sales.dispatch_staff does not exist" };
  const client = {
    from: (table: string) => ({
      select: (cols: string) => {
        selects.push(`${table}: ${cols}`);
        const chain: Record<string, unknown> = {};
        const add = (name: string) => (c: string, v?: unknown) => {
          filters.push(`${table} ${name} ${c}${v === undefined ? "" : `=${String(v)}`}`);
          return chain;
        };
        Object.assign(chain, {
          eq: add("eq"),
          is: add("is"),
          gte: add("gte"),
          in: (c: string, v: string[]) => (filters.push(`${table} in ${c}=${v.join(",")}`), chain),
          order: () => chain,
          range: () => {
            if (table === "sales") {
              if (opts.missingColumns && cols.includes("dispatch_staff")) return Promise.resolve({ data: null, error: missing });
              return Promise.resolve({ data: opts.bills ?? [], error: null });
            }
            if (opts.linkError) return Promise.resolve({ data: null, error: { message: "boom" } });
            return Promise.resolve({ data: opts.linked ?? [], error: null });
          },
          then: (resolve: (v: unknown) => void) => resolve({ data: opts.lines ?? [], error: null }),
        });
        return chain;
      },
      update: (v: Record<string, unknown>) => {
        updates.push(v);
        const hasExtra = Object.keys(v).length > 1;
        const error = opts.updateError ?? (opts.missingColumns && hasExtra ? missing : null);
        return { eq: () => ({ eq: () => Promise.resolve({ error }) }) };
      },
    }),
  } as unknown as SupabaseClient;
  return { client, selects, filters, updates };
}

const bill = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  sale_number: `INV/${id}`,
  sale_date: "2026-12-03T10:00:00+05:30",
  customer_name: "SHREE TRADERS",
  customer_phone: "9822000001",
  net_amount: "12400",
  salesman: "RAJU",
  total_qty: "8",
  delivery_status: "undelivered",
  ...extra,
});

describe("sale bill dispatch: settings and status", () => {
  it("reads the switch-on day; anything else means off", () => {
    expect(dispatchSaleBillsFrom({ dispatch_sale_bills_from: "2026-12-01" })).toBe("2026-12-01");
    expect(dispatchSaleBillsFrom({ dispatch_sale_bills_from: "2026-12-01T05:00:00Z" })).toBe("2026-12-01");
    expect(dispatchSaleBillsFrom({ dispatch_sale_bills_from: null })).toBeNull();
    expect(dispatchSaleBillsFrom({ dispatch_sale_bills_from: true })).toBeNull();
    expect(dispatchSaleBillsFrom({ dispatch_sale_bills_from: "yes" })).toBeNull();
    expect(dispatchSaleBillsFrom(null)).toBeNull();
  });

  it("maps the bill's delivery status to the dispatch step and back", () => {
    expect(billDispatchStatus("undelivered")).toBe("pending");
    expect(billDispatchStatus(null)).toBe("pending");
    expect(billDispatchStatus("IN_PROCESS")).toBe("in_process");
    expect(billDispatchStatus("delivered")).toBe("delivered");
    expect(billDispatchStatus("order_cancelled")).toBeNull();
    expect(deliveryStatusForDispatch("pending")).toBe("undelivered");
    expect(deliveryStatusForDispatch("in_process")).toBe("in_process");
    expect(deliveryStatusForDispatch("delivered")).toBe("delivered");
  });
});

describe("sale bill dispatch: list", () => {
  it("lists Sale Bills from the switch-on day, leaving out bills made for an order and cancelled deliveries", async () => {
    const { client, filters } = fakeClient({
      bills: [
        bill("b1", { dispatch_staff: "RAMESH", delivery_status: "in_process" }),
        bill("b-order"),
        bill("b-cancel", { delivery_status: "order_cancelled" }),
      ],
      linked: [{ invoiced_sale_id: "b-order" }, { invoiced_sale_id: null }],
    });
    const { rows, staffSaved } = await fetchDispatchSaleBills(client, "o1", "2026-12-01");
    expect(staffSaved).toBe(true);
    expect(filters).toEqual(
      expect.arrayContaining([
        "sales eq organization_id=o1",
        "sales eq sale_type=sale_invoice",
        "sales eq is_cancelled=false",
        "sales is deleted_at=null",
        "sales gte sale_date=2026-12-01T00:00:00+05:30",
        "sale_orders in invoiced_sale_id=b1,b-order,b-cancel",
      ]),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: "b1",
      kind: "bill",
      order_number: "INV/b1",
      net_amount: 12400,
      total_qty: 8,
      status: "invoiced",
      dispatch_status: "in_process",
      dispatch_staff: "RAMESH",
    });
  });

  it("before SQL 134 still lists bills (status only)", async () => {
    const { client, selects } = fakeClient({ bills: [bill("b1")], missingColumns: true });
    const { rows, staffSaved } = await fetchDispatchSaleBills(client, "o1", "2026-12-01");
    expect(staffSaved).toBe(false);
    expect(rows.map((r) => r.id)).toEqual(["b1"]);
    expect(rows[0].dispatch_staff).toBeNull();
    expect(selects.filter((s) => s.startsWith("sales:"))).toHaveLength(2);
  });

  it("a failed order-link read does not hide the bills", async () => {
    const { client } = fakeClient({ bills: [bill("b1")], linkError: true });
    const { rows } = await fetchDispatchSaleBills(client, "o1", "2026-12-01");
    expect(rows.map((r) => r.id)).toEqual(["b1"]);
  });

  it("loads the bill's lines with order_qty = quantity", async () => {
    const { client } = fakeClient({ lines: [{ id: "si1", product_name: "MR50", quantity: "5" }] });
    expect(await fetchSaleBillLines(client, "b1")).toEqual([{ id: "si1", product_name: "MR50", quantity: "5", order_qty: 5 }]);
  });
});

describe("sale bill dispatch: steps", () => {
  const now = new Date("2026-12-04T10:00:00Z");

  it("start needs a staff name; every step writes the bill's delivery status", async () => {
    const { client, updates } = fakeClient({});
    await expect(startBillDispatch(client, "o1", "b1", { name: " " })).rejects.toThrow(/staff/);
    await startBillDispatch(client, "o1", "b1", { name: " RAMESH ", employeeId: "e1" }, now);
    await markBillDelivered(client, "o1", "b1", now);
    await undoBillDispatchStep(client, "o1", "b1", "delivered");
    await undoBillDispatchStep(client, "o1", "b1", "in_process");
    await undoBillDispatchStep(client, "o1", "b1", "pending");
    expect(updates).toEqual([
      { delivery_status: "in_process", dispatch_staff: "RAMESH", dispatch_staff_id: "e1", dispatch_started_at: now.toISOString(), delivered_at: null },
      { delivery_status: "delivered", delivered_at: now.toISOString() },
      { delivery_status: "in_process", delivered_at: null },
      { delivery_status: "undelivered", dispatch_staff: null, dispatch_staff_id: null, dispatch_started_at: null, delivered_at: null },
    ]);
  });

  it("before SQL 134 the status still moves", async () => {
    const { client, updates } = fakeClient({ missingColumns: true });
    await markBillDelivered(client, "o1", "b1", now);
    expect(updates).toEqual([{ delivery_status: "delivered", delivered_at: now.toISOString() }, { delivery_status: "delivered" }]);
  });

  it("other save errors are shown", async () => {
    const { client } = fakeClient({ updateError: { code: "42501", message: "permission denied" } });
    await expect(markBillDelivered(client, "o1", "b1", now)).rejects.toThrow(/permission denied/);
  });
});

describe("sale bill dispatch: counts and merge", () => {
  const row = (id: string, order_date: string, dispatch_status: DispatchOrderRow["dispatch_status"]) =>
    ({ id, order_date, dispatch_status }) as DispatchOrderRow;

  it("counts each step", () => {
    expect(countDispatchRows([row("a", "", "pending"), row("b", "", "pending"), row("c", "", "delivered")])).toEqual({
      packing: 0,
      pending: 2,
      in_process: 0,
      delivered: 1,
    });
  });

  it("merges orders and bills newest first", () => {
    const merged = mergeDispatchRows(
      [row("so1", "2026-12-02", "pending"), row("so2", "2026-12-04", "pending")],
      [row("b1", "2026-12-03T10:00:00+05:30", "pending")],
    );
    expect(merged.map((r) => r.id)).toEqual(["so2", "b1", "so1"]);
  });
});
