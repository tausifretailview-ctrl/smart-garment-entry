import { describe, expect, it, vi } from "vitest";
import {
  addDaysYmd,
  closedDaysFromSnapshots,
  dateFromYmd,
  fetchClosedDaysFrom,
  fetchPendingCloseDays,
  pendingCloseCandidates,
  formatBillDay,
  posBillDayAfterClose,
} from "./posDayClose";

const closedRow = (d: string) => ({ tally_date: d, denomination_data: { accountTally: { closedAt: `${d}T19:18:00+05:30` } } });

describe("POS close day", () => {
  it("only Account Tally's 'Close the day' closes a day (the POS cash tally save does not)", () => {
    const days = closedDaysFromSnapshots([
      closedRow("2026-11-30"),
      { tally_date: "2026-12-01", denomination_data: { denomCounts: { 500: 2 }, coinsBulk: 0 } },
      { tally_date: "2026-12-02", denomination_data: null },
    ]);
    expect([...days]).toEqual(["2026-11-30"]);
  });

  it("today closed → bills go to the next open day; off, open or emergency → today", () => {
    const closed = new Set(["2026-11-30"]);
    const on = { pos_close_day_enabled: true };
    expect(posBillDayAfterClose(on, "2026-11-30", closed)).toBe("2026-12-01");
    expect(posBillDayAfterClose({}, "2026-11-30", closed)).toBeNull();
    expect(posBillDayAfterClose(on, "2026-12-01", closed)).toBeNull();
    expect(posBillDayAfterClose({ ...on, pos_close_day_override_date: "2026-11-30" }, "2026-11-30", closed)).toBeNull();
    // Yesterday's emergency switch does not carry over.
    expect(posBillDayAfterClose({ ...on, pos_close_day_override_date: "2026-11-29" }, "2026-11-30", closed)).toBe("2026-12-01");
    // Tomorrow already closed too: the day after.
    expect(posBillDayAfterClose(on, "2026-11-30", new Set(["2026-11-30", "2026-12-01"]))).toBe("2026-12-02");
  });

  it("dates across month and year ends", () => {
    expect(addDaysYmd("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysYmd("2027-02-28", 1)).toBe("2027-03-01");
    expect(formatBillDay("2026-12-01")).toBe("01 Dec 2026");
    const d = dateFromYmd("2026-12-01");
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 11, 1]);
  });

  it("reads the shop's snapshots from today on; a failed read closes nothing", async () => {
    const gte = vi.fn().mockResolvedValue({ data: [closedRow("2026-11-30")], error: null });
    const eq = vi.fn(() => ({ gte }));
    const db = { from: () => ({ select: () => ({ eq }) }) };
    expect([...(await fetchClosedDaysFrom(db, "org", "2026-11-30"))]).toEqual(["2026-11-30"]);
    expect(eq).toHaveBeenCalledWith("organization_id", "org");
    expect(gte).toHaveBeenCalledWith("tally_date", "2026-11-30");
    const bad = { from: () => ({ select: () => ({ eq: () => ({ gte: vi.fn().mockResolvedValue({ data: null, error: { message: "x" } }) }) }) }) };
    expect((await fetchClosedDaysFrom(bad, "org", "2026-11-30")).size).toBe(0);
  });

  it("pending close: unclosed past days after the first close, last 7 days only", () => {
    const closed = new Set(["2026-12-05", "2026-12-07", "2026-12-09"]);
    expect(pendingCloseCandidates("2026-12-11", closed)).toEqual(["2026-12-06", "2026-12-08", "2026-12-10"]);
    // Never closed: nothing is pending (feature just switched on).
    expect(pendingCloseCandidates("2026-12-11", new Set())).toEqual([]);
    // Older than 7 days is not nagged about.
    expect(pendingCloseCandidates("2026-12-11", new Set(["2026-11-01"]))).toEqual([
      "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10",
    ]);
  });

  it("pending close: only days with bills (IST day bounds), per shop", async () => {
    const snaps = [closedRow("2026-12-08")];
    const salesCalls: Array<[string, string]> = [];
    const chain = (table: string) => {
      const filters: Record<string, string> = {};
      const q: any = {
        eq: (c: string, v: string) => ((filters[c] = v), q),
        is: () => q,
        gte: (c: string, v: string) => ((filters[`gte:${c}`] = v), q),
        lt: () => Promise.resolve({ data: snaps, error: null }),
        lte: (c: string, v: string) => {
          salesCalls.push([filters["gte:sale_date"], v]);
          // Bills on 09 Dec only; 10 Dec (Sunday) had none.
          return Promise.resolve({ count: filters["gte:sale_date"].startsWith("2026-12-09") ? 4 : 0, error: null });
        },
      };
      return { select: () => (table === "sales" || table === "daily_tally_snapshot" ? q : q) };
    };
    const db = { from: chain };
    expect(await fetchPendingCloseDays(db, "shop-1", "2026-12-11")).toEqual(["2026-12-09"]);
    expect(salesCalls).toContainEqual(["2026-12-09T00:00:00.000+05:30", "2026-12-09T23:59:59.999+05:30"]);
  });
});
