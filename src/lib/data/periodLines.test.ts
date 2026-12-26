import { beforeEach, describe, expect, it, vi } from "vitest";

/** A stand-in server that, like the real one, answers at most 1,000 rows per request. */
const tables: Record<string, Array<Record<string, unknown>>> = {};

function query(table: string) {
  let rows = [...(tables[table] ?? [])];
  let range: [number, number] = [0, 999];
  const q: Record<string, unknown> = {
    select: () => q,
    eq: (col: string, v: unknown) => ((rows = rows.filter((r) => r[col] === v)), q),
    is: (col: string, v: unknown) => ((rows = rows.filter((r) => (r[col] ?? null) === v)), q),
    not: (col: string, _op: string, v: unknown) => ((rows = rows.filter((r) => (r[col] ?? null) !== v)), q),
    or: () => q,
    in: (col: string, v: unknown[]) => ((rows = rows.filter((r) => v.includes(r[col]))), q),
    gte: (col: string, v: string) => ((rows = rows.filter((r) => String(r[col]) >= v)), q),
    lte: (col: string, v: string) => ((rows = rows.filter((r) => String(r[col]) <= v)), q),
    order: () => q,
    range: (from: number, to: number) => ((range = [from, to]), q),
    then: (ok: (v: unknown) => unknown) =>
      Promise.resolve({ data: rows.slice(range[0], Math.min(range[1] + 1, range[0] + 1000)), error: null }).then(ok),
  };
  return q;
}
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => query(t) } }));

import { fetchSaleLinesOfPeriod } from "./periodLines";
import { fetchArticleSizeStockForProductIds } from "@/utils/fetchArticleSizeStock";

beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k];
});

describe("reads past 1,000 rows", () => {
  it("adds up every sale line of a period, without cancelled or other-shop bills", async () => {
    tables.sales = Array.from({ length: 1500 }, (_, i) => ({
      id: `s${i}`, organization_id: i < 1400 ? "org" : "other", is_cancelled: i === 0, sale_date: "2026-12-10",
    }));
    tables.sale_items = Array.from({ length: 6000 }, (_, i) => ({ id: `l${i}`, sale_id: `s${i % 1500}`, quantity: 1 }));
    const lines = await fetchSaleLinesOfPeriod<{ quantity: number }>({
      organizationId: "org", startIso: "2026-12-01", endIso: "2026-12-31", columns: "quantity", skipCancelled: true,
    });
    expect(lines.length).toBe(1399 * 4);
  });

  it("counts the stock of every size row of the ordered articles", async () => {
    tables.products = Array.from({ length: 60 }, (_, i) => ({ id: `p${i}`, organization_id: "org", product_name: `PUL${i}`, brand: "RLX", style: "" }));
    tables.product_variants = Array.from({ length: 1440 }, (_, i) => ({
      id: `v${i}`, organization_id: "org", product_id: `p${Math.floor(i / 24)}`, color: "TAN", size: String((i % 6) + 4), stock_qty: 1, active: true,
    }));
    const { sizeWiseByGroup } = await fetchArticleSizeStockForProductIds("org", tables.products.map((p) => String(p.id)));
    let total = 0;
    for (const sizes of sizeWiseByGroup.values()) for (const qty of sizes.values()) total += qty;
    expect(total).toBe(1440);
  });
});
