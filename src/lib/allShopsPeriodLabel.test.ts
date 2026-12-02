import { describe, expect, it } from "vitest";
import { allShopsPeriodLabel } from "./allShopsPeriodLabel";

describe("All Shops period label (owner phone header and cards)", () => {
  it("names the picked period", () => {
    expect(allShopsPeriodLabel({ period: "today", from: "2026-12-02", to: "2026-12-02" })).toBe("today");
    expect(allShopsPeriodLabel({ period: "yesterday", from: "2026-12-01", to: "2026-12-01" })).toBe("yesterday");
    expect(allShopsPeriodLabel({ period: "month", from: "2026-12-01", to: "2026-12-02" })).toBe("this month");
    expect(allShopsPeriodLabel({ period: "last_month", from: "2026-11-01", to: "2026-11-30" })).toBe("last month");
  });
  it("dates as dd/mm", () => {
    expect(allShopsPeriodLabel({ period: "custom", from: "2026-11-01", to: "2026-11-15" })).toBe("01/11 – 15/11");
    expect(allShopsPeriodLabel({ period: "custom", from: "2026-11-05", to: "2026-11-05" })).toBe("05/11");
  });
});
