import { describe, expect, it } from "vitest";
import { summarizeDayPoints } from "./dayPoints";

describe("day points: issued and redeemed on the day's bills", () => {
  it("nets corrections per bill and counts bills", () => {
    const p = summarizeDayPoints([
      { sale_id: "a", transaction_type: "earned", points: 100 },
      { sale_id: "a", transaction_type: "redeemed", points: -500 },
      { sale_id: "b", transaction_type: "earned", points: 50 },
      { sale_id: "b", transaction_type: "adjusted", description: "Earn correction (edit)", points: 20 },
      { sale_id: "c", transaction_type: "earned", points: 40 },
      { sale_id: "c", transaction_type: "adjusted", description: "Earn correction (void)", points: -40 },
      { sale_id: "d", transaction_type: "adjusted", description: "Manual adjustment", points: 999 },
      { sale_id: null, transaction_type: "earned", points: 7 },
    ]);
    expect(p).toEqual({ issued: 170, issuedBills: 2, redeemed: 500, redeemedBills: 1 });
  });
  it("nothing read: zeros", () => {
    expect(summarizeDayPoints(null)).toEqual({ issued: 0, issuedBills: 0, redeemed: 0, redeemedBills: 0 });
  });
});
