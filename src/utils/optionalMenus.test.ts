import { describe, expect, it } from "vitest";
import { isOptionalMenuPathShown, resolveOptionalMenus } from "./optionalMenus";

const ALL_ON = {
  masters: true, employees: true, stock_tools: true, stock_alerts: true, data_checks: true,
  leads: true, customer_reports: true, website: true,
};

describe("optional menus", () => {
  it("an existing shop (no key) keeps every menu", () => {
    expect(resolveOptionalMenus({})).toEqual(ALL_ON);
    expect(resolveOptionalMenus(null).website).toBe(true);
  });

  it("a shop made before Employee / Leads / Reorder had their own switches keeps what it saw", () => {
    // SQL file 53 shops: five groups off, the newer keys missing.
    const m = resolveOptionalMenus({
      optional_menus: { masters: false, stock_tools: false, data_checks: false, customer_reports: true, website: false },
    });
    expect(m).toEqual({ ...ALL_ON, masters: false, employees: false, stock_tools: false, data_checks: false, website: false });
    expect(isOptionalMenuPathShown("/transporters", m)).toBe(false);
    expect(isOptionalMenuPathShown("/employees", m)).toBe(false);
    expect(isOptionalMenuPathShown("/salesman-locations", m)).toBe(false);
    expect(isOptionalMenuPathShown("/customer-reviews", m)).toBe(true);
    expect(isOptionalMenuPathShown("/website", m)).toBe(false);
    // Leads / Reorder / Expiry / Wastage were never hidden for them.
    expect(isOptionalMenuPathShown("/leads", m)).toBe(true);
    expect(isOptionalMenuPathShown("/reorder", m)).toBe(true);
    // Pages outside every group always show; query strings are ignored.
    expect(isOptionalMenuPathShown("/stock-report?tab=sizewise", m)).toBe(true);
    expect(isOptionalMenuPathShown("customer-audit-report?period=today", m)).toBe(true);
  });

  it("a new shop (SQL 169): everything off except Employee Master", () => {
    const m = resolveOptionalMenus({
      optional_menus: {
        masters: false, employees: true, stock_tools: false, stock_alerts: false, data_checks: false,
        leads: false, customer_reports: false, website: false,
      },
    });
    expect(isOptionalMenuPathShown("/employees", m)).toBe(true);
    expect(isOptionalMenuPathShown("/transporters", m)).toBe(false);
    for (const p of ["/leads", "/reorder", "/expiry-report", "/stock-wastage", "/duplicate-purchase-bills", "/customer-reconciliation"]) {
      expect(isOptionalMenuPathShown(p, m), p).toBe(false);
    }
  });

  it("Employee Master follows the old group only until it has its own switch", () => {
    expect(resolveOptionalMenus({ optional_menus: { masters: true, employees: false } }).employees).toBe(false);
    expect(resolveOptionalMenus({ optional_menus: { masters: false, employees: true } }).employees).toBe(true);
  });
});
