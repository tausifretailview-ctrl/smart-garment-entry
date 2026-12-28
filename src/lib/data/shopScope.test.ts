import { describe, expect, it } from "vitest";
import { byTimeThenId, defaultShopScope, fetchMergedShopPage, fetchShopsHideDc, scopeShopIds, shopHasNoBills, shopScopeKey, sumNetProfitKpis, sumShopFigures } from "./shopScope";
import { emptyNetProfitKpis } from "@/utils/netProfitKpis";

describe("shop scope", () => {
  const group = ["a", "b", "c"];
  it("covers this shop, all shops or one shop; one shop's login always gets its own", () => {
    expect(scopeShopIds("this", "a", group)).toEqual(["a"]);
    expect(scopeShopIds("all", "a", group)).toEqual(["a", "b", "c"]);
    expect(scopeShopIds("b", "a", group)).toEqual(["b"]);
    expect(scopeShopIds("zz", "a", group)).toEqual(["a"]);
    expect(scopeShopIds("all", "a", ["a"])).toEqual(["a"]);
    expect(scopeShopIds("all", null, group)).toEqual([]);
  });

  it("keeps query keys unchanged for this shop alone", () => {
    expect(shopScopeKey("a", ["a"])).toBeNull();
    expect(shopScopeKey("a", ["a", "b"])).toBe("a,b");
    expect(shopScopeKey("a", ["b"])).toBe("b");
  });

  it("adds up number fields (also numbers sent as text) and skips empty shops", () => {
    const sum = sumShopFigures<Record<string, unknown>>([
      { total_sales: 100, invoice_count: "2", note: "x" },
      null,
      { total_sales: 50.5, invoice_count: 1, extra: 3 },
    ]);
    expect(sum).toEqual({ total_sales: 150.5, invoice_count: 3, note: "x", extra: 3 });
    expect(sumShopFigures([null, undefined])).toBeNull();
  });

  it("works margins out again from the added-up profit", () => {
    const a = { ...emptyNetProfitKpis(), net_sales: 1000, gross_profit: 300, margin_percent: 30, sr_adjusted: true, net_sales_after_sr: 900, gross_profit_after_sr: 250, margin_after_sr: 27.78 };
    const b = { ...emptyNetProfitKpis(), net_sales: 3000, gross_profit: 300, margin_percent: 10, sr_adjusted: true, net_sales_after_sr: 3000, gross_profit_after_sr: 300, margin_after_sr: 10 };
    const sum = sumNetProfitKpis([a, b])!;
    expect(sum.gross_profit).toBe(600);
    expect(sum.margin_percent).toBe(15);
    expect(sum.margin_after_sr).toBe(14.1);
    expect(sum.sr_adjusted).toBe(true);
    expect(sumNetProfitKpis([a, { ...b, sr_adjusted: false }])!.sr_adjusted).toBe(false);
  });

  it("hides DC per shop: this shop as on screen, others by their own setting", async () => {
    const rows: Record<string, { purchase_settings: unknown } | null> = {
      b: { purchase_settings: { dc_visibility_mode: "hide" } },
      c: { purchase_settings: null },
    };
    const read = async (id: string) => {
      if (id === "e") throw new Error("offline");
      return rows[id] ?? null;
    };
    const map = await fetchShopsHideDc(read, ["a", "b", "c", "d", "e"], "a", false);
    expect(Object.fromEntries(map)).toEqual({ a: false, b: true, c: false, d: false, e: false });
  });

  it("opens a head office (no bills of its own) on all shops unless a choice is saved", () => {
    expect(defaultShopScope(null, false)).toBe("this");
    expect(defaultShopScope(null, true)).toBe("all");
    expect(defaultShopScope("this", true)).toBe("this");
    expect(defaultShopScope("b", false)).toBe("b");
  });

  it("finds a shop with no sale or purchase bills; an error or a new shop counts as having bills", async () => {
    const now = new Date("2026-12-28T08:00:00Z");
    const dbWith = (rows: Record<string, unknown[]>, error: unknown = null, createdAt = "2026-10-01T00:00:00Z") => ({
      from: (t: string) => ({
        select: () => ({
          eq: () => ({
            is: () => ({ limit: async () => ({ data: rows[t] ?? [], error }) }),
            maybeSingle: async () => ({ data: { created_at: createdAt }, error }),
          }),
        }),
      }),
    });
    expect(await shopHasNoBills(dbWith({}) as never, "a", now)).toBe(true);
    expect(await shopHasNoBills(dbWith({ sales: [{ id: 1 }] }) as never, "a", now)).toBe(false);
    expect(await shopHasNoBills(dbWith({ purchase_bills: [{ id: 1 }] }) as never, "a", now)).toBe(false);
    expect(await shopHasNoBills(dbWith({}, { message: "x" }) as never, "a", now)).toBe(false);
    // Made today with no bills yet: a new shop, not a head office.
    expect(await shopHasNoBills(dbWith({}, null, "2026-12-28T06:00:00Z") as never, "a", now)).toBe(false);
  });

  it("merges several shops' pages in one order, exactly, with each row's shop", async () => {
    const shopRows: Record<string, Array<{ id: string; t: string }>> = {
      a: [{ id: "a3", t: "2026-12-03" }, { id: "a1", t: "2026-12-01" }],
      b: [{ id: "b4", t: "2026-12-04" }, { id: "b2", t: "2026-12-02" }, { id: "b0", t: "2026-11-30" }],
    };
    const asked: Array<[string, number]> = [];
    const fetchShop = async (org: string, limit: number) => {
      asked.push([org, limit]);
      return { rows: shopRows[org].slice(0, limit), totalCount: shopRows[org].length, summary: { total: shopRows[org].length * 10 } };
    };
    const order = byTimeThenId<{ id: string; t: string }>((r) => r.t, false);
    const p1 = await fetchMergedShopPage(["a", "b"], 1, 2, fetchShop, order);
    expect(p1.rows.map((r) => r.id)).toEqual(["b4", "a3"]);
    expect(p1.rows[0].organization_id).toBe("b");
    expect(p1.totalCount).toBe(5);
    expect(p1.summaries).toEqual([{ total: 20 }, { total: 30 }]);
    const p2 = await fetchMergedShopPage(["a", "b"], 2, 2, fetchShop, order);
    expect(p2.rows.map((r) => r.id)).toEqual(["b2", "a1"]);
    expect(asked.slice(-2)).toEqual([["a", 4], ["b", 4]]);
    const p3 = await fetchMergedShopPage(["a", "b"], 3, 2, fetchShop, order);
    expect(p3.rows.map((r) => r.id)).toEqual(["b0"]);
  });
});
