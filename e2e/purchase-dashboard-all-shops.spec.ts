import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Patel R Choice main admin (Dec 2026): on the Purchase Bills dashboard the owner picks "All shops"
 * and sees every shop's purchase bills in one list, newest first, with the shop of each bill.
 * Another shop's bill is view-only here ("Open in shop").
 */
const SHOP_B = "33333333-3333-4333-8333-333333333333";

const bill = (id: string, no: string, supplier: string, at: string, net: number) => ({
  id,
  software_bill_no: no,
  supplier_name: supplier,
  supplier_invoice_no: `INV-${no}`,
  bill_date: at.slice(0, 10),
  bill_entry_at: at,
  created_at: at,
  gross_amount: net,
  discount_amount: 0,
  gst_amount: 0,
  net_amount: net,
  paid_amount: 0,
  payment_status: "unpaid",
  total_qty: 5,
  total_items: 1,
  is_dc_purchase: false,
  is_cancelled: false,
  is_locked: false,
});

const shopBills: Record<string, ReturnType<typeof bill>[]> = {
  [E2E_ORG_ID]: [bill("pb-a2", "PB-A2", "Alpha Textiles", "2026-12-03T10:00:00Z", 2000), bill("pb-a1", "PB-A1", "Alpha Textiles", "2026-12-01T10:00:00Z", 1000)],
  [SHOP_B]: [bill("pb-b1", "PB-B1", "Bravo Fabrics", "2026-12-02T10:00:00Z", 5000)],
};

test("Purchase Bills: All shops lists every shop's bills with the shop; other shops' bills are view-only", async ({ page, backend }) => {
  backend.addRows("sales", [{ id: "e2e-bill-1", organization_id: E2E_ORG_ID }]);
  backend.onRpc("get_sibling_shops", () => [{ id: SHOP_B, name: "PATEL R CHOICE-PRCL", slug: "patel-r-choice-prcl" }]);
  const asked: Array<{ org: string; limit: number }> = [];
  backend.onRpc("get_purchase_bills_dashboard_page", (args) => {
    const org = String(args.p_org_id);
    asked.push({ org, limit: Number(args.p_limit) });
    const rows = shopBills[org] ?? [];
    const total = rows.reduce((n, b) => n + b.net_amount, 0);
    return {
      bills: rows.slice(Number(args.p_offset ?? 0), Number(args.p_offset ?? 0) + Number(args.p_limit)),
      total_count: rows.length,
      summary: { total_count: rows.length, total_amount: total, paid_amount: 0, unpaid_amount: total, partial_amount: 0 },
    };
  });

  await page.goto(`/${E2E_ORG_SLUG}/purchase-bills`);
  const visible = (l: import("@playwright/test").Locator) => l.filter({ visible: true });
  const picker = visible(page.getByTestId("shop-scope-picker"));
  const rows = visible(page.locator(".purchase-dashboard-table tbody tr"));
  await expect(picker).toBeVisible({ timeout: 60_000 });
  await expect(visible(page.getByTestId("purchase-bills-count"))).toContainText("2 bills", { timeout: 30_000 });
  await expect(rows.filter({ hasText: "PB-B1" })).toHaveCount(0);
  // One filter row: no Compact / Comfortable switch, and column Reset lives in the Columns menu.
  const filterRow = visible(page.getByTestId("purchase-dashboard-filter-row"));
  await expect(filterRow.getByRole("button", { name: /Comfortable|Compact/ })).toHaveCount(0);
  await expect(filterRow.getByRole("button", { name: /^Reset$/ })).toHaveCount(0);
  await filterRow.getByRole("button", { name: "Columns" }).click();
  await expect(page.getByTestId("erp-columns-reset")).toBeVisible();
  await page.keyboard.press("Escape");

  await picker.click();
  await page.getByRole("option", { name: "All shops (2)" }).click();
  await expect(visible(page.getByTestId("purchase-bills-count"))).toContainText("3 bills", { timeout: 30_000 });
  // Newest first across shops: A2 (3 Dec), B1 (2 Dec), A1 (1 Dec).
  await expect(rows.nth(0)).toContainText("PB-A2");
  await expect(rows.nth(1)).toContainText("PB-B1");
  await expect(rows.nth(2)).toContainText("PB-A1");
  await expect(rows.nth(1)).toContainText("PATEL R CHOICE-PRCL");
  await expect(rows.nth(1).getByTestId("purchase-bill-open-in-shop")).toBeVisible();
  await expect(rows.nth(1).getByRole("checkbox")).toHaveCount(0);
  await expect(rows.nth(0).getByTestId("purchase-bill-open-in-shop")).toHaveCount(0);
  await expect(rows.nth(0).getByTitle("Record Payment")).toBeVisible();
  expect(new Set(asked.slice(-2).map((a) => a.org))).toEqual(new Set([E2E_ORG_ID, SHOP_B]));

  // Kept on this computer for this screen.
  await page.reload();
  await expect(visible(page.getByTestId("shop-scope-picker"))).toContainText("All shops", { timeout: 60_000 });
  await expect(visible(page.getByTestId("purchase-bills-count"))).toContainText("3 bills", { timeout: 30_000 });
});
