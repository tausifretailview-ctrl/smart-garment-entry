import { describe, expect, it } from "vitest";
import {
  creditTermsPatch,
  readCustomerCreditControlConfig,
  resolveCustomerCreditControl,
  summarizeOverdueBills,
  type OpenBillRow,
} from "./customerCreditControl";

const noIndustrial = { enabled: false, credit_limit_action: "warn" as const, auto_due_date: true };

describe("resolveCustomerCreditControl", () => {
  it("is off for a shop that set nothing", () => {
    const c = resolveCustomerCreditControl(noIndustrial, readCustomerCreditControlConfig({}));
    expect(c).toMatchObject({ fieldsVisible: false, limitAction: "off", overdueAction: "off", autoDueDate: false });
  });

  it("shows the fields when either check is on, without Industrial mode", () => {
    const c = resolveCustomerCreditControl(
      noIndustrial,
      readCustomerCreditControlConfig({ customer_credit_control: { overdue_action: "block" } }),
    );
    expect(c).toMatchObject({ fieldsVisible: true, industrial: false, limitAction: "off", overdueAction: "block" });
  });

  it("keeps Industrial mode's limit action unless the Sale setting is set", () => {
    const ind = { enabled: true, credit_limit_action: "block" as const, auto_due_date: true };
    expect(resolveCustomerCreditControl(ind, {}).limitAction).toBe("block");
    expect(resolveCustomerCreditControl(ind, { limit_action: "off" }).limitAction).toBe("off");
    expect(resolveCustomerCreditControl(ind, {}).autoDueDate).toBe(true);
  });

  it("ignores unknown values", () => {
    expect(readCustomerCreditControlConfig({ customer_credit_control: { limit_action: "x" } })).toEqual({
      limit_action: undefined,
      overdue_action: undefined,
    });
  });
});

describe("summarizeOverdueBills", () => {
  const today = new Date(2026, 11, 21, 10);
  const bill = (id: string, date: string, net: number, paid = 0, extra: Partial<OpenBillRow> = {}): OpenBillRow => ({
    id,
    sale_number: id.toUpperCase(),
    sale_date: date,
    net_amount: net,
    paid_amount: paid,
    sale_return_adjust: 0,
    ...extra,
  });

  it("counts bills unpaid past bill date + credit days", () => {
    const s = summarizeOverdueBills(
      [bill("a", "2026-11-01", 1000, 200), bill("b", "2026-12-15", 500)],
      30,
      { today },
    );
    expect(s).toEqual({ count: 1, amount: 800, maxDays: 20, oldestBillNo: "A" });
  });

  it("is not overdue on the last due day", () => {
    expect(summarizeOverdueBills([bill("a", "2026-11-21", 1000)], 30, { today }).count).toBe(0);
  });

  it("does nothing without credit days", () => {
    expect(summarizeOverdueBills([bill("a", "2025-01-01", 1000)], null, { today }).count).toBe(0);
  });

  it("uses receipts against the bill and sale return adjust", () => {
    expect(summarizeOverdueBills([bill("a", "2026-10-01", 1000, 0, { voucher_paid: 1000 })], 30, { today }).count).toBe(0);
    expect(summarizeOverdueBills([bill("a", "2026-10-01", 1000, 400, { sale_return_adjust: 600 })], 30, { today }).count).toBe(0);
  });

  it("never goes above the party balance (on-account receipts)", () => {
    expect(summarizeOverdueBills([bill("a", "2026-10-01", 1000)], 30, { today, balanceCap: 300 }).amount).toBe(300);
    expect(summarizeOverdueBills([bill("a", "2026-10-01", 1000)], 30, { today, balanceCap: 0 }).count).toBe(0);
  });

  it("skips the bill being edited", () => {
    expect(summarizeOverdueBills([bill("a", "2026-10-01", 1000)], 30, { today, skipBillId: "a" }).count).toBe(0);
  });
});

describe("creditTermsPatch", () => {
  const t = { credit_limit: 5000, credit_days: 30, contact_person: null, pan_number: null };
  it("writes only limit and days outside Industrial mode", () => {
    expect(creditTermsPatch(t, false)).toEqual({ credit_limit: 5000, credit_days: 30 });
    expect(creditTermsPatch(t, true)).toEqual(t);
  });
});
