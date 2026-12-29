import { describe, expect, it } from "vitest";
import { pdcByDate, pdcDueBucket, pdcDueLabel, summarisePdc, validatePdcInput, type PdcCheque } from "./pdcCheques";

const today = new Date(2026, 11, 29, 15, 0);
const cheque = (over: Partial<PdcCheque>): PdcCheque => ({
  id: Math.random().toString(36),
  organization_id: "o",
  customer_id: "c",
  cheque_number: "100200",
  cheque_date: "2026-12-29",
  amount: 1000,
  bank_name: null,
  received_date: "2026-12-20",
  status: "pending",
  notes: null,
  source: "office",
  received_by_name: null,
  created_at: "",
  deposited_at: null,
  cleared_at: null,
  cleared_voucher_number: null,
  bounced_at: null,
  bounce_reason: null,
  ...over,
});

describe("pdc cheques", () => {
  it("buckets open cheques by date against today", () => {
    expect(pdcDueBucket(cheque({ cheque_date: "2026-12-28" }), today)).toBe("overdue");
    expect(pdcDueBucket(cheque({ cheque_date: "2026-12-29" }), today)).toBe("today");
    expect(pdcDueBucket(cheque({ cheque_date: "2027-01-05" }), today)).toBe("week");
    expect(pdcDueBucket(cheque({ cheque_date: "2027-01-06" }), today)).toBe("later");
    expect(pdcDueBucket(cheque({ cheque_date: "2026-12-01", status: "cleared" }), today)).toBe("closed");
    expect(pdcDueBucket(cheque({ cheque_date: "2026-12-01", status: "deposited" }), today)).toBe("overdue");
  });

  it("summarises amounts; cleared and cancelled are left out, bounced counted apart", () => {
    const s = summarisePdc(
      [
        cheque({ cheque_date: "2026-12-27", amount: 500 }),
        cheque({ cheque_date: "2026-12-29", amount: 700 }),
        cheque({ cheque_date: "2027-01-02", amount: 300 }),
        cheque({ cheque_date: "2027-02-01", amount: 900 }),
        cheque({ status: "cleared", amount: 5000 }),
        cheque({ status: "cancelled", amount: 5000 }),
        cheque({ status: "bounced", amount: 250 }),
      ],
      today,
    );
    expect(s.overdue).toEqual({ count: 1, amount: 500 });
    expect(s.today).toEqual({ count: 1, amount: 700 });
    expect(s.week).toEqual({ count: 1, amount: 300 });
    expect(s.open).toEqual({ count: 4, amount: 2400 });
    expect(s.bounced).toEqual({ count: 1, amount: 250 });
  });

  it("groups open cheques per day for the calendar", () => {
    const m = pdcByDate([
      cheque({ cheque_date: "2027-01-02", amount: 100 }),
      cheque({ cheque_date: "2027-01-02", amount: 50 }),
      cheque({ cheque_date: "2027-01-03", status: "cleared" }),
    ]);
    expect(m.get("2027-01-02")).toEqual({ count: 2, amount: 150 });
    expect(m.has("2027-01-03")).toBe(false);
  });

  it("labels the due date", () => {
    expect(pdcDueLabel(cheque({ cheque_date: "2026-12-26" }), today)).toBe("3d past date");
    expect(pdcDueLabel(cheque({ cheque_date: "2026-12-29" }), today)).toBe("Due today");
    expect(pdcDueLabel(cheque({ cheque_date: "2026-12-30" }), today)).toBe("Tomorrow");
    expect(pdcDueLabel(cheque({ status: "cleared" }), today)).toBe("");
  });

  it("validates the form", () => {
    const ok = { customer_id: "c", cheque_number: "1", cheque_date: "2027-01-01", amount: 10 };
    expect(validatePdcInput(ok)).toBeNull();
    expect(validatePdcInput({ ...ok, customer_id: "" })).toMatch(/customer/);
    expect(validatePdcInput({ ...ok, cheque_number: " " })).toMatch(/cheque number/);
    expect(validatePdcInput({ ...ok, amount: 0 })).toMatch(/amount/);
  });
});
