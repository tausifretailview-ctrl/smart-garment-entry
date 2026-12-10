import { describe, expect, it } from "vitest";
import { checkBillPointsAvailable, notEnoughPointsMessage, pointsAlreadyOnBill, type BillPointsDb } from "./customerPoints";

/** Bill POS/26-27/72 (PRCW): balance 800, 1,100 points went through. */
function fakeDb(balance: number, history: Array<{ points: number; transaction_type: string; description?: string }> = []): BillPointsDb {
  return {
    from: (table) => ({
      select: () => ({
        eq: () => ({
          eq: () => Promise.resolve({ data: table === "customer_points_history" ? history : null, error: null }),
          single: () => Promise.resolve({ data: { points_balance: balance }, error: null }),
        }),
      }),
    }),
  };
}

describe("checkBillPointsAvailable", () => {
  it("stops a new bill using more points than the balance", async () => {
    const res = await checkBillPointsAvailable(fakeDb(800), { customerId: "c", points: 1100 });
    expect(res).toMatchObject({ ok: false, balance: 800, short: 300 });
    expect(notEnoughPointsMessage(res)).toContain("only 800 points");
  });

  it("allows up to the balance", async () => {
    expect((await checkBillPointsAvailable(fakeDb(800), { customerId: "c", points: 800 })).ok).toBe(true);
  });

  it("edit: points the bill already used count as available", async () => {
    const db = fakeDb(0, [{ points: -800, transaction_type: "redeemed" }]);
    expect((await checkBillPointsAvailable(db, { customerId: "c", points: 800, saleId: "s" })).ok).toBe(true);
    expect((await checkBillPointsAvailable(db, { customerId: "c", points: 900, saleId: "s" })).ok).toBe(false);
  });

  it("no customer or no points: nothing to check", async () => {
    expect((await checkBillPointsAvailable(fakeDb(0), { customerId: null, points: 500 })).ok).toBe(true);
    expect((await checkBillPointsAvailable(fakeDb(0), { customerId: "c", points: 0 })).ok).toBe(true);
  });
});

describe("pointsAlreadyOnBill", () => {
  it("adds redeem corrections and ignores earn rows", async () => {
    const db = fakeDb(0, [
      { points: -500, transaction_type: "redeemed" },
      { points: -100, transaction_type: "adjusted", description: "Redeem correction: bill edited" },
      { points: 50, transaction_type: "adjusted", description: "Earn correction" },
      { points: 30, transaction_type: "earned" },
    ]);
    expect(await pointsAlreadyOnBill(db, "s", "c")).toBe(600);
  });
});
