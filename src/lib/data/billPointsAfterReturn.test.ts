import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { billEarnAfterReturns, syncBillPointsAfterReturn, type BillPointsDb } from "./billPointsAfterReturn";

const scheme = { enable_points_system: true, points_ratio_amount: 1000, points_per_ratio: 100, points_rounding: "slab_999", min_purchase_for_points: 3000, max_points_per_bill: 10000 };

function fakeDb(bill: Record<string, unknown> | null, returns: number[]) {
  const rpc = vi.fn(async () => ({ data: {}, error: null }));
  const chain = (table: string) => {
    const result = table === "sales" ? { data: bill, error: null } : { data: returns.map((n) => ({ net_amount: n })), error: null };
    const f: Record<string, unknown> = {
      eq: () => f,
      is: () => f,
      maybeSingle: async () => result,
      then: (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve),
    };
    return f;
  };
  return { db: { from: (t: string) => ({ select: () => chain(t) }), rpc } as unknown as BillPointsDb, rpc };
}

describe("a bill's earned points after goods come back", () => {
  it("earns on what the customer kept", () => {
    const bill = { net_amount: 4999, payment_method: "cash", points_redeemed_amount: 0 };
    expect(billEarnAfterReturns(bill, 0, scheme)).toBe(500);
    expect(billEarnAfterReturns(bill, 1000, scheme)).toBe(400); // 3,999 kept
    expect(billEarnAfterReturns(bill, 2500, scheme)).toBe(0); // under the ₹3,000 minimum
    expect(billEarnAfterReturns(bill, 9999, scheme)).toBe(0);
  });

  it("a credit bill and a bill that used points earn nothing", () => {
    expect(billEarnAfterReturns({ net_amount: 5000, payment_method: "pay_later" }, 0, scheme)).toBe(0);
    expect(billEarnAfterReturns({ net_amount: 5000, payment_method: "cash", points_redeemed_amount: 300 }, 0, scheme)).toBe(0);
  });

  it("sends the bill's new figure, leaving the points used on it alone", async () => {
    const { db, rpc } = fakeDb({ id: "s1", customer_id: "c1", net_amount: 4999, payment_method: "cash", points_redeemed_amount: 0 }, [600, 400]);
    expect(await syncBillPointsAfterReturn(db, { organizationId: "o", saleNumber: " POS/26-27/8 ", reason: "goods returned SR/1", saleSettings: scheme })).toBe("synced");
    expect(rpc).toHaveBeenCalledWith("sync_customer_points_for_sale", {
      p_organization_id: "o", p_sale_id: "s1", p_customer_id: "c1", p_earned: 400, p_redeemed: null, p_reason: "goods returned SR/1", p_step: "return",
    });
  });

  it("does nothing for a walk-in bill, an unknown bill, or a shop without points", async () => {
    const walkIn = fakeDb({ id: "s1", customer_id: null, net_amount: 4999 }, []);
    expect(await syncBillPointsAfterReturn(walkIn.db, { organizationId: "o", saleNumber: "POS/1", reason: "x", saleSettings: scheme })).toBe("skipped");
    const unknown = fakeDb(null, []);
    expect(await syncBillPointsAfterReturn(unknown.db, { organizationId: "o", saleNumber: "POS/1", reason: "x", saleSettings: scheme })).toBe("skipped");
    const off = fakeDb({ id: "s1", customer_id: "c1", net_amount: 4999 }, []);
    expect(await syncBillPointsAfterReturn(off.db, { organizationId: "o", saleNumber: "POS/1", reason: "x", saleSettings: { enable_points_system: false } })).toBe("skipped");
    expect(walkIn.rpc).not.toHaveBeenCalled();
    expect(off.rpc).not.toHaveBeenCalled();
  });
});
