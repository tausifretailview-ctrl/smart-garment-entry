import { describe, expect, it } from "vitest";
import { dayCloseShortLabel, toShopDayClose } from "@/lib/data/allShopsDayClose";
import { transfersWaitingText } from "@/lib/data/groupShops";

const part = (count: number) => ({ count, qty: count * 6, value: count * 3000 });

describe("phone All Shops: day close and transfers in a few words", () => {
  const closed = toShopDayClose({
    tally_date: "2026-12-05",
    expected_cash: 4062,
    physical_cash: 3970,
    deposit_to_bank: 1000,
    leave_in_drawer: 500,
    denomination_data: { accountTally: { version: 1, closedAt: "2026-12-05T15:40:00.000Z", closedBy: "owner@shop.in" } },
  });
  const counted = toShopDayClose({ tally_date: "2026-12-05", expected_cash: 800, physical_cash: 800, denomination_data: { counts: { 500: 1 } } });

  it("a closed day shows the time of the close in India", () => {
    expect(closed?.closed).toBe(true);
    const label = dayCloseShortLabel(closed, true);
    expect(label.tone).toBe("closed");
    expect(label.text).toMatch(/^Closed · 9:10\spm$/i);
  });

  it("a period of several days names the day, not the time", () => {
    expect(dayCloseShortLabel(closed, false)).toEqual({ text: "Closed · 05/12", tone: "closed" });
    expect(dayCloseShortLabel(counted, false)).toEqual({ text: "Counted, not closed · 05/12", tone: "counted" });
    expect(dayCloseShortLabel(null, false)).toEqual({ text: "No day closed", tone: "open" });
  });

  it("cash counted without a close is not a close; nothing saved is not closed", () => {
    expect(dayCloseShortLabel(counted, true)).toEqual({ text: "Counted, not closed", tone: "counted" });
    expect(dayCloseShortLabel(undefined, true)).toEqual({ text: "Not closed", tone: "open" });
  });

  it("transfers waiting: to accept and in transit, nothing when none", () => {
    expect(transfersWaitingText({ toAccept: part(2), inTransit: part(1) })).toBe("2 to accept · 1 in transit");
    expect(transfersWaitingText({ toAccept: part(0), inTransit: part(3) })).toBe("3 in transit");
    expect(transfersWaitingText({ toAccept: part(0), inTransit: part(0) })).toBe("");
    expect(transfersWaitingText(undefined)).toBe("");
  });
});
