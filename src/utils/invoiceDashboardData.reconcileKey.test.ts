import { describe, expect, it } from "vitest";
import {
  invoiceDashboardReconcileSourceKey,
  resolveInvoiceDashboardDisplayRows,
} from "./invoiceDashboardData";

const row = {
  id: "s1",
  sale_number: "INV/1",
  net_amount: 1000,
  gross_amount: 1000,
  tax_type: "inclusive",
  paid_amount: 0,
  payment_status: "pending",
  sale_return_adjust: 0,
};

describe("invoiceDashboardReconcileSourceKey", () => {
  it("changes when a bill is edited to exclusive GST and only its Net amount changes", () => {
    const before = invoiceDashboardReconcileSourceKey([row]);
    const after = invoiceDashboardReconcileSourceKey([
      { ...row, net_amount: 1050, gross_amount: 1050, tax_type: "exclusive" },
    ]);
    expect(after).not.toBe(before);
  });

  it("still changes on a receipt and stays the same for the same rows", () => {
    expect(invoiceDashboardReconcileSourceKey([row])).toBe(invoiceDashboardReconcileSourceKey([{ ...row }]));
    expect(invoiceDashboardReconcileSourceKey([{ ...row, paid_amount: 500, payment_status: "partial" }])).not.toBe(
      invoiceDashboardReconcileSourceKey([row]),
    );
  });

  it("is empty for no rows", () => {
    expect(invoiceDashboardReconcileSourceKey([])).toBe("");
    expect(invoiceDashboardReconcileSourceKey(undefined)).toBe("");
  });

  it("shows the fresh page rows while the new reconcile runs", () => {
    const edited = { ...row, net_amount: 1050, tax_type: "exclusive" };
    const rows = resolveInvoiceDashboardDisplayRows({
      dashboardPage: { invoices: [edited], totalCount: 1, sourceRows: [edited] } as never,
      reconciledPageInvoices: undefined,
      reconcileSourceKey: invoiceDashboardReconcileSourceKey([edited]),
    });
    expect(rows[0].net_amount).toBe(1050);
  });
});
