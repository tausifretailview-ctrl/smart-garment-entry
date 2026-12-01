import { describe, expect, it, vi } from "vitest";
import { checkPointsAvailable, isMissingSyncPointsRpc, syncSalePoints } from "./customerPoints";

const balanceDb = (balance: unknown, error: { message?: string } | null = null) => ({
  from: () => ({
    select: () => ({ eq: () => ({ single: async () => ({ data: error ? null : { points_balance: balance }, error }) }) }),
    update: () => ({ eq: async () => ({ error: null }) }),
    insert: async () => ({ error: null }),
  }),
});

describe("points to use on a bill are checked against the balance now", () => {
  it("refuses when another bill used the points meanwhile", async () => {
    // The screen showed 1,000; another shop used 700 a minute ago.
    expect(await checkPointsAvailable(balanceDb(300), "c1", 1000)).toEqual({ ok: false, balance: 300, short: 700 });
    expect(await checkPointsAvailable(balanceDb(1000), "c1", 1000)).toEqual({ ok: true, balance: 1000, short: 0 });
  });

  it("an edited bill only needs the points it did not already use", async () => {
    // The bill used 300 when first saved (no longer in the balance); it now uses 300 or 500.
    expect((await checkPointsAvailable(balanceDb(0), "c1", 300, 300)).ok).toBe(true);
    expect(await checkPointsAvailable(balanceDb(100), "c1", 500, 300)).toEqual({ ok: false, balance: 100, short: 100 });
    expect((await checkPointsAvailable(balanceDb(200), "c1", 500, 300)).ok).toBe(true);
  });

  it("no points on the bill, or a failed read, never stops billing", async () => {
    expect((await checkPointsAvailable(balanceDb(0), "c1", 0)).ok).toBe(true);
    expect((await checkPointsAvailable(balanceDb(0, { message: "offline" }), "c1", 400)).ok).toBe(true);
  });
});

describe("a bill's points are corrected after an edit", () => {
  it("sends the bill's figures to the database step", async () => {
    const rpc = vi.fn(async () => ({ data: { earned_change: -400 }, error: null }));
    const done = await syncSalePoints({ rpc }, { organizationId: "o", saleId: "s", customerId: "c", earned: 0, redeemed: 300, reason: "bill POS/1 edited" });
    expect(done).toBe(true);
    expect(rpc).toHaveBeenCalledWith("sync_customer_points_for_sale", {
      p_organization_id: "o", p_sale_id: "s", p_customer_id: "c", p_earned: 0, p_redeemed: 300, p_reason: "bill POS/1 edited", p_step: "edit",
    });
  });

  it("changes nothing where the database step is not installed; other errors are reported", async () => {
    const missing = { rpc: async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.sync_customer_points_for_sale in the schema cache" } }) };
    expect(await syncSalePoints(missing, { organizationId: "o", saleId: "s", customerId: "c", earned: 1, redeemed: 0, reason: "x" })).toBe(false);
    expect(isMissingSyncPointsRpc({ message: "permission denied" })).toBe(false);
    const broken = { rpc: async () => ({ data: null, error: { message: "permission denied" } }) };
    await expect(syncSalePoints(broken, { organizationId: "o", saleId: "s", customerId: "c", earned: 1, redeemed: 0, reason: "x" })).rejects.toBeTruthy();
  });
});
