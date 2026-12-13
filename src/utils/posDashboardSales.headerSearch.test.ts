import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchPosDashboardPage, type PosDashboardFilters } from "./posDashboardSales";

/**
 * POS dashboard search uses the indexed header search (search_sales_header_ids) when it
 * answers: the bill list is then filtered by id, never by `ilike` text through Row Level
 * Security (which reads every bill of the shop).
 */
const rows = [
  { id: "00000000-0000-0000-0000-000000000001", sale_number: "POS/26-27/1", customer_name: "Ramesh", sale_date: "2026-12-01T10:00:00Z" },
  { id: "00000000-0000-0000-0000-000000000002", sale_number: "POS/26-27/2", customer_name: "Suresh", sale_date: "2026-12-02T10:00:00Z" },
  { id: "00000000-0000-0000-0000-000000000003", sale_number: "POS/26-27/3", customer_name: "Ramesh", sale_date: "2026-12-03T10:00:00Z" },
].map((r) => ({ ...r, customer_id: null, net_amount: 100, paid_amount: 100, payment_status: "completed", is_cancelled: false }));

function fakeClient(rpcIds: string[] | "missing") {
  const textFilters: string[] = [];
  const rpcCalls: Array<Record<string, unknown>> = [];
  const client = {
    rpc: (name: string, args: Record<string, unknown>) => {
      if (name !== "search_sales_header_ids") return Promise.resolve({ data: [], error: null });
      rpcCalls.push(args);
      if (rpcIds === "missing") return Promise.resolve({ data: null, error: { code: "PGRST202", message: "not found" } });
      return Promise.resolve({ data: rpcIds.map((sale_id) => ({ sale_id })), error: null });
    },
    from(table: string) {
      let ids: string[] | null = null;
      let text: string | null = null;
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "order", "gte", "lte", "gt", "neq", "not", "abortSignal", "limit"]) {
        q[m] = () => q;
      }
      q.or = (f: string) => {
        if (table === "sales") textFilters.push(f);
        text = f;
        return q;
      };
      q.in = (col: string, v: string[]) => {
        if (col === "id") ids = v;
        return q;
      };
      const pick = () => {
        if (table !== "sales") return [];
        let hit = ids ? rows.filter((r) => ids!.includes(r.id)) : rows;
        if (text && /ramesh/i.test(text)) hit = hit.filter((r) => /ramesh/i.test(r.customer_name));
        return hit;
      };
      q.range = () => q;
      q.maybeSingle = () => Promise.resolve({ data: null, error: null });
      q.then = (resolve: (v: unknown) => void, reject?: (e: unknown) => void) =>
        Promise.resolve({ data: pick(), error: null, count: pick().length }).then(resolve, reject);
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, textFilters, rpcCalls };
}

const filters: PosDashboardFilters = {
  organizationId: "org-hs",
  search: "Ramesh",
  startDate: "",
  endDate: "",
  paymentMethodFilter: "all",
  paymentStatusFilter: [],
  saleTypeFilter: "all",
  refundFilter: "all",
  creditNoteFilter: "all",
  userFilter: "all",
  cancelFilter: "all",
};

describe("POS dashboard customer search through the indexed header search", () => {
  it("lists the matching bills by id, with no text filter on the bill list", async () => {
    const { client, textFilters, rpcCalls } = fakeClient([rows[0].id, rows[2].id]);
    const page = await fetchPosDashboardPage(client, { ...filters, organizationId: "org-hs-a" }, {
      page: 1,
      pageSize: 50,
      reconcile: false,
    });
    expect(rpcCalls[0]).toMatchObject({ p_search: "Ramesh", p_sale_types: ["pos", "delivery_challan"], p_with_salesman: false });
    expect(textFilters.filter((f) => f.includes("ilike"))).toEqual([]);
    expect(new Set(page.sales.map((s: { id: string }) => s.id))).toEqual(new Set([rows[0].id, rows[2].id]));
  });

  it("no match shows no bills", async () => {
    const { client } = fakeClient([]);
    const page = await fetchPosDashboardPage(client, { ...filters, organizationId: "org-hs-b", search: "Nobody" }, {
      page: 1,
      pageSize: 50,
      reconcile: false,
    });
    expect(page.sales).toEqual([]);
  });

  // Last: a missing function is remembered for the rest of the session.
  it("without the database function it keeps the old text search", async () => {
    const { client, textFilters } = fakeClient("missing");
    const page = await fetchPosDashboardPage(client, { ...filters, organizationId: "org-hs-c" }, {
      page: 1,
      pageSize: 50,
      reconcile: false,
    });
    expect(textFilters.some((f) => f.includes("customer_name.ilike"))).toBe(true);
    expect(new Set(page.sales.map((s: { id: string }) => s.id))).toEqual(new Set([rows[0].id, rows[2].id]));
  });
});
