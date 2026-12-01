import { describe, expect, it } from "vitest";
import { toShopDayClose } from "./allShopsDayClose";

describe("All Shops: a shop's day close", () => {
  it("reads a day closed in Account Tally", () => {
    const c = toShopDayClose({
      tally_date: "2026-11-30", expected_cash: 4062, physical_cash: 3970, deposit_to_bank: 1000, leave_in_drawer: 500,
      denomination_data: { accountTally: { closedAt: "2026-11-30T16:20:02.635Z", closedBy: "sudakar@gmail.com" } },
    });
    expect(c).toMatchObject({
      date: "2026-11-30", closed: true, closedBy: "sudakar@gmail.com", expected: 4062, counted: 3970,
      difference: -92, toOwner: 2470, toBank: 1000, keptInDrawer: 500,
    });
  });

  it("a count saved without closing is not a close; no row is nothing", () => {
    expect(toShopDayClose({ tally_date: "2026-11-30", expected_cash: 100, physical_cash: 100, denomination_data: { counts: { 100: 1 } } })?.closed).toBe(false);
    expect(toShopDayClose(null)).toBeNull();
    expect(toShopDayClose({})).toBeNull();
  });
});
