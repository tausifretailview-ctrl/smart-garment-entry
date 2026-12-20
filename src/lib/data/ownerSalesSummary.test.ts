import { describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

import { fetchOwnerSalesSummary, parseOwnerSalesSummary } from "./ownerSalesSummary";

describe("owner Sales tab totals from the database (SQL 205)", () => {
  it("turns the jsonb answer into numbers and lists", () => {
    const s = parseOwnerSalesSummary({
      total: "1500.5", count: 3, qty: "7", cash: 1000, upi: "500.5", card: null,
      top_products: [{ name: "SHIRT", size: "M", qty: "4", revenue: "800" }],
      top_customers: [{ name: "", bills: 2, total: "900" }],
      brands: [{ name: null, total: 1500.5 }],
    });
    expect(s).toMatchObject({ total: 1500.5, count: 3, qty: 7, cash: 1000, upi: 500.5, card: 0 });
    expect(s.topProducts).toEqual([{ name: "SHIRT", size: "M", qty: 4, revenue: 800 }]);
    expect(s.topCustomers[0].name).toBe("Walk-in");
    expect(s.brands[0].name).toBe("Unknown");
  });

  it("returns null while the function is not installed, so the screen falls back", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    await expect(fetchOwnerSalesSummary("org", "a", "b")).resolves.toBeNull();
  });

  it("throws other errors", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: "57014", message: "statement timeout" } });
    await expect(fetchOwnerSalesSummary("org", "a", "b")).rejects.toBeTruthy();
  });
});
