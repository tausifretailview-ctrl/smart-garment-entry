import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Owner of several shops (Nov 2026): All Shops shows each shop where the login is admin side by
 * side; stock transfers waiting to be accepted get a menu badge and their own cards.
 */
const SHOP_B = "33333333-3333-4333-8333-333333333333";
const SHOP_C = "44444444-4444-4444-8444-444444444444";
const transfer = (id: string, no: string, from: string, to: string, qty: number, value: number) => ({
  id, transfer_number: no, from_organization_id: from, to_organization_id: to, transfer_date: new Date().toISOString(),
  total_qty: qty, total_value: value, status: "pending", notes: null, created_at: new Date().toISOString(), cancelled_at: null,
});
const transfers = [
  transfer("t1", "ST/1", SHOP_B, E2E_ORG_ID, 10, 5000),
  transfer("t2", "ST/2", SHOP_C, E2E_ORG_ID, 2, 600),
  transfer("t3", "ST/3", E2E_ORG_ID, SHOP_C, 4, 1200),
];
const stats: Record<string, Record<string, number>> = {
  [E2E_ORG_ID]: { total_sales: 12000, invoice_count: 8, total_purchase: 5000, purchase_count: 1, cash_collection: 7000, total_receivables: 3000, total_stock_value: 90000, total_stock_qty: 400 },
  [SHOP_B]: { total_sales: 4500, invoice_count: 3, total_purchase: 0, purchase_count: 0, cash_collection: 4500, total_receivables: 0, total_stock_value: 30000, total_stock_qty: 150 },
  [SHOP_C]: { total_sales: 2500, invoice_count: 2, total_purchase: 1000, purchase_count: 1, cash_collection: 1000, total_receivables: 1500, total_stock_value: 20000, total_stock_qty: 90 },
};

function setup(backend: import("./support/mockBackend").MockBackend) {
  backend.onRpc("get_sibling_shops", () => [
    { id: SHOP_B, name: "PATEL R CHOICE-PRCL", slug: "patel-r-choice-prcl" },
    { id: SHOP_C, name: "P RCHOICE-PRCM", slug: "p-rchoice-prcm" },
  ]);
  backend.onRpc("get_erp_dashboard_stats", (args) => stats[String(args.p_org_id)] ?? {});
  backend.addRows("stock_transfers", transfers);
}

test("All Shops: each shop's day close - closed with cash and short, counted only, or not closed", async ({ page, backend }) => {
  setup(backend);
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  backend.addRows("daily_tally_snapshot", [
    // This shop: closed, ₹92 short, ₹2,470 to the owner, ₹1,000 to the bank, ₹500 kept.
    {
      id: "c1", organization_id: E2E_ORG_ID, tally_date: today, expected_cash: 4062, physical_cash: 3970, deposit_to_bank: 1000, leave_in_drawer: 500,
      denomination_data: { accountTally: { version: 1, closedAt: new Date().toISOString(), closedBy: "sudakar@gmail.com" } },
    },
    // Shop B: cash counted (from the POS pop-up) but the day not closed.
    { id: "c2", organization_id: SHOP_B, tally_date: today, expected_cash: 800, physical_cash: 800, deposit_to_bank: 0, leave_in_drawer: 800, denomination_data: { counts: { 500: 1 } } },
    // Shop C: nothing saved today.
  ]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/all-shops`);
  const rows = page.getByTestId("all-shops-row").filter({ visible: true });
  await expect(rows).toHaveCount(3, { timeout: 60_000 });
  const close = (n: number) => rows.nth(n).getByTestId("all-shops-day-close");
  await expect(close(0)).toContainText("Closed");
  await expect(close(0)).toContainText("Cash ₹3,970");
  await expect(close(0)).toContainText("short ₹92");
  await expect(close(0)).toContainText("Owner ₹2,470 · Bank ₹1,000 · Kept ₹500");
  await expect(close(0)).toContainText("sudakar@gmail.com");
  await expect(close(1)).toContainText("Counted, not closed");
  await expect(close(2)).toContainText("Not closed");
  await expect(page.getByTestId("all-shops-total").filter({ visible: true })).toContainText("1 of 3 closed");
  await page.screenshot({ path: test.info().outputPath("all-shops-day-close.png") });
});

test("All Shops: every shop side by side with the group total and transfers waiting", async ({ page, backend }) => {
  setup(backend);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/all-shops`);
  const rows = page.getByTestId("all-shops-row").filter({ visible: true });
  await expect(rows).toHaveCount(3, { timeout: 60_000 });
  await expect(rows.nth(0)).toContainText("THIS SHOP");
  await expect(rows.nth(1)).toContainText("PATEL R CHOICE-PRCL");
  await expect(rows.nth(0).getByTestId("all-shops-sales")).toHaveText("₹12,000");
  await expect(rows.nth(1).getByTestId("all-shops-sales")).toHaveText("₹4,500");
  await expect(page.getByTestId("all-shops-total").filter({ visible: true })).toContainText("₹19,000");
  await expect(page.getByTestId("all-shops-total").filter({ visible: true })).toContainText("₹1,40,000");
  // This shop: 2 to accept, 1 sent and in transit; shop B: 1 in transit; shop C: 1 of each.
  await expect(rows.nth(0).getByTestId("all-shops-transfers")).toContainText("2 to accept");
  await expect(rows.nth(0).getByTestId("all-shops-transfers")).toContainText("1 in transit");
  await expect(rows.nth(1).getByTestId("all-shops-transfers")).toHaveText("1 in transit");
  await expect(rows.nth(2).getByTestId("all-shops-transfers")).toHaveText("1 to accept1 in transit");
  await expect(page.getByTestId("all-shops-menu").filter({ visible: true })).toBeVisible();
  // Each period reads each shop's own figures.
  await page.getByRole("tab", { name: "This month" }).click();
  await expect.poll(() => new Set(backend.rpcCalls("get_erp_dashboard_stats").map((a) => a.p_org_id)).size).toBe(3);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: test.info().outputPath("all-shops.png") });
});

test("Stock transfer alerts: menu badge, To Receive and In transit cards that filter the list", async ({ page, backend }) => {
  setup(backend);
  // The mock backend sends no count: answer the badge's count read like the database.
  await page.route(/\/rest\/v1\/stock_transfers\?.*to_organization_id=eq\./, (route) => {
    if (route.request().method() !== "HEAD") return route.fallback();
    return route.fulfill({
      status: 200,
      body: "",
      headers: { "content-range": "*/2", "access-control-allow-origin": "*", "access-control-expose-headers": "content-range" },
    });
  });
  await page.goto(`/${E2E_ORG_SLUG}/stock-transfer`);
  await expect(page.getByTestId("transfers-to-accept-badge").filter({ visible: true })).toHaveText("2", { timeout: 60_000 });
  // A kept-open window tab can hold a hidden copy of the page: the one on screen.
  const toAccept = page.getByTestId("transfers-to-accept-card").filter({ visible: true });
  await expect(toAccept).toContainText("12 pcs");
  const inTransit = page.getByTestId("transfers-in-transit-card").filter({ visible: true });
  await expect(inTransit).toContainText("4 pcs");
  await inTransit.click();
  await expect(page.locator("tr", { hasText: "ST/3" }).filter({ visible: true })).toHaveCount(1);
  await expect(page.locator("tr", { hasText: "ST/1" }).filter({ visible: true })).toHaveCount(0);
  await toAccept.click();
  await expect(page.locator("tr", { hasText: "ST/1" }).filter({ visible: true })).toHaveCount(1);
  await expect(page.locator("tr", { hasText: "ST/3" }).filter({ visible: true })).toHaveCount(0);
});

test("one shop only: no All Shops menu, and the page says how to add the others", async ({ page, backend }) => {
  backend.onRpc("get_sibling_shops", () => []);
  await page.goto(`/${E2E_ORG_SLUG}/all-shops`);
  // A kept-open window tab can hold a second (hidden) copy of the page: the one on screen.
  await expect(page.getByTestId("all-shops-single").filter({ visible: true })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("all-shops-menu")).toHaveCount(0);
});
