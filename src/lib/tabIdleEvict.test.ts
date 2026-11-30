import { describe, expect, it } from "vitest";
import { isIdleEvictableDashboardPath, READ_ONLY_IDLE_UNMOUNT_MS } from "@/lib/tabIdleEvict";
import { resolveNextSupplierInvoiceNumber } from "@/utils/purchaseSupplierInvoiceNumber";

describe("read-only tab idle eviction", () => {
  it("unmounts reports after 4 minutes and keeps live bills and the settings forms", () => {
    expect(READ_ONLY_IDLE_UNMOUNT_MS).toBe(4 * 60 * 1000);
    expect(isIdleEvictableDashboardPath("stock-report")).toBe(true);
    // Forms with unsaved edits stay: an idle Settings window must not come back on Company.
    expect(isIdleEvictableDashboardPath("settings")).toBe(false);
    expect(isIdleEvictableDashboardPath("user-rights")).toBe(false);
    expect(isIdleEvictableDashboardPath("sales-report")).toBe(true);
    expect(isIdleEvictableDashboardPath("purchase-entry")).toBe(false);
    expect(isIdleEvictableDashboardPath("pos-sales")).toBe(false);
    expect(isIdleEvictableDashboardPath("sales-invoice")).toBe(false);
    // Sales / POS dashboards stay mounted. Chrome auto-shrink only drops reports.
    expect(isIdleEvictableDashboardPath("sales-invoice-dashboard")).toBe(false);
    expect(isIdleEvictableDashboardPath("pos-dashboard")).toBe(false);
  });
});

describe("supplier invoice peek stays the number source", () => {
  it("uses the server peek and does not invent the next serial from the scan", () => {
    expect(resolveNextSupplierInvoiceNumber("42", ["99", "100"])).toBe("42");
    expect(resolveNextSupplierInvoiceNumber(null, ["7", "8"])).toBe("9");
  });
});
