import { describe, expect, it, vi } from "vitest";
import {
  fetchGroupShops,
  groupPeriodRange,
  sumShopStats,
  summarizePendingTransfers,
  toShopStats,
} from "./groupShops";

describe("All Shops dashboard and stock transfer alerts", () => {
  it("lists this shop first, then the other shops this login is admin of", async () => {
    const db = { from: vi.fn(), rpc: vi.fn().mockResolvedValue({ data: [{ id: "b", name: "PRCL", slug: "prcl" }, { id: "a", name: "MAIN", slug: "main" }], error: null }) };
    const shops = await fetchGroupShops(db, { id: "a", name: "MAIN", slug: "main" });
    expect(shops.map((s) => s.id)).toEqual(["a", "b"]);
    expect(db.rpc).toHaveBeenCalledWith("get_sibling_shops", { p_organization_id: "a" });
    const failing = { from: vi.fn(), rpc: vi.fn().mockResolvedValue({ data: null, error: { message: "x" } }) };
    expect((await fetchGroupShops(failing, { id: "a", name: "MAIN", slug: "main" })).map((s) => s.id)).toEqual(["a"]);
  });

  it("adds the shops' figures into a group total", () => {
    const a = toShopStats({ total_sales: "1000", invoice_count: 3, total_receivables: 500, total_stock_value: 9000, junk: 1 });
    const b = toShopStats({ total_sales: 250.5, invoice_count: 1, total_purchase: 800 });
    expect(sumShopStats([a, b, null])).toMatchObject({ total_sales: 1250.5, invoice_count: 4, total_purchase: 800, total_receivables: 500, total_stock_value: 9000 });
  });

  it("periods: today, yesterday, this month so far, last month", () => {
    const now = new Date(2026, 10, 29, 15, 0);
    expect(groupPeriodRange("today", now)).toEqual({ from: "2026-11-29", to: "2026-11-29" });
    expect(groupPeriodRange("yesterday", now)).toEqual({ from: "2026-11-28", to: "2026-11-28" });
    expect(groupPeriodRange("month", now)).toEqual({ from: "2026-11-01", to: "2026-11-29" });
    expect(groupPeriodRange("last_month", now)).toEqual({ from: "2026-10-01", to: "2026-10-31" });
    expect(groupPeriodRange("yesterday", new Date(2026, 11, 1))).toEqual({ from: "2026-11-30", to: "2026-11-30" });
  });

  it("waiting transfers: to accept (sent to this shop) and in transit (sent by it)", () => {
    const rows = [
      { id: "1", from_organization_id: "b", to_organization_id: "a", total_qty: 10, total_value: 5000 },
      { id: "2", from_organization_id: "c", to_organization_id: "a", total_qty: 2, total_value: 600 },
      { id: "3", from_organization_id: "a", to_organization_id: "b", total_qty: 4, total_value: 1200 },
      { id: "4", from_organization_id: "b", to_organization_id: "c", total_qty: 9, total_value: 9 },
    ];
    expect(summarizePendingTransfers(rows, "a")).toEqual({
      toAccept: { count: 2, qty: 12, value: 5600 },
      inTransit: { count: 1, qty: 4, value: 1200 },
    });
  });
});
