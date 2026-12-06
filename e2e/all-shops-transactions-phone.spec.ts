import { devices } from "@playwright/test";
import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";
import { ownerOfThreeShopsWithShortNames, setupAllShopsTxns as setup } from "./support/allShopsTxnFixture";

const SHOP_B = "33333333-3333-4333-8333-333333333333";
const SHOP_C = "44444444-4444-4444-8444-444444444444";

/**
 * Patel R Choice (Dec 2026): the owner's phone app shows every shop's transactions in one list
 * (Home → All Shops), without switching shop.
 */
test.use({ ...devices["Pixel 7"] });


test("owner app: Home → All Shops shows each shop's day and every shop's transactions", async ({ page, backend }) => {
  setup(backend);
  backend.addRows("products", []).addRows("product_variants", []).addRows("suppliers", []);
  await page.goto(`/${E2E_ORG_SLUG}/mobile-dashboard`);
  const card = page.getByTestId("home-all-shops").filter({ visible: true });
  await expect(card).toContainText("All Shops · 3 shops", { timeout: 60_000 });
  await card.click();
  await expect(page).toHaveURL(/\/owner-all-shops$/);

  const screen = page.getByTestId("owner-all-shops");
  await expect(screen.getByTestId("owner-all-shops-card")).toHaveCount(3);
  await expect(screen.getByTestId("owner-all-shops-card").nth(1)).toContainText("₹5,867");
  const rows = screen.getByTestId("txn-row");
  await expect(rows).toHaveCount(5);
  await expect(rows.first()).toContainText("PRCL");
  await expect(screen).not.toContainText("SOMEONE ELSE");
  // No sideways scroll on the phone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath("phone-all-shops.png") });

  // Tapping a shop's card shows that shop only.
  await screen.getByTestId("owner-all-shops-card").nth(2).click();
  await expect(rows).toHaveCount(2); // its purchase and the transfer it receives
  await expect(rows.first()).toContainText("SPYKAR LIFESTYLE");

  // More menu has the entry too.
  await page.goto(`/${E2E_ORG_SLUG}/mobile-more`);
  await expect(page.getByRole("button", { name: /All Shops/ }).filter({ visible: true })).toBeVisible({ timeout: 30_000 });
});

test("owner app: the shop cards follow the period picked (Yesterday, This month); tapping a card keeps it", async ({ page, backend }) => {
  setup(backend);
  backend.addRows("products", []).addRows("product_variants", []).addRows("suppliers", []);
  const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const now = new Date();
  const today = ymd(now);
  const yesterday = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const asked: Array<{ from: string; to: string }> = [];
  // Each period has its own figures: today 2,124, yesterday 3,300, a longer period 41,000.
  backend.onRpc("get_erp_dashboard_stats", (args) => {
    const from = String(args.p_start_date);
    const to = String(args.p_end_date);
    asked.push({ from, to });
    const own = String(args.p_org_id) === E2E_ORG_ID;
    const sales = from === today && to === today ? 2124 : from === yesterday && to === yesterday ? 3300 : 41000;
    return own ? { total_sales: sales, invoice_count: 2, cash_collection: sales } : { total_sales: 0, invoice_count: 0, cash_collection: 0 };
  });

  await page.goto(`/${E2E_ORG_SLUG}/owner-all-shops`);
  const screen = page.getByTestId("owner-all-shops");
  const first = screen.getByTestId("owner-all-shops-card").first();
  await expect(first).toContainText("₹2,124", { timeout: 60_000 });
  await expect(screen).toContainText("today ₹2,124 sales");

  await screen.getByRole("tab", { name: "Yesterday" }).click();
  await expect(first).toContainText("₹3,300");
  await expect(screen).toContainText("yesterday ₹3,300 sales");
  await expect(screen.getByTestId("owner-all-shops-period")).toContainText("Sales · yesterday");
  expect(asked.some((a) => a.from === yesterday && a.to === yesterday)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("phone-all-shops-yesterday.png") });

  // Tapping a card shows that shop's list and stays on Yesterday (it went back to Today before).
  await first.click();
  await expect(screen.getByRole("tab", { name: "Yesterday" })).toHaveAttribute("aria-selected", "true");
  await expect(first).toContainText("₹3,300");

  await screen.getByRole("tab", { name: "This month" }).click();
  await expect(screen).toContainText(/this month ₹(41,000|2,124) sales/);
  if (now.getDate() > 1) await expect(first).toContainText("₹41,000");
});

test("owner app: All Shops shows purchases, dues, stock, day close and transfers; Open shop switches shop", async ({ page, backend }) => {
  ownerOfThreeShopsWithShortNames(backend);
  backend.addRows("products", []).addRows("product_variants", []).addRows("suppliers", []);
  const stats: Record<string, Record<string, number>> = {
    [E2E_ORG_ID]: { total_sales: 2124, invoice_count: 1, cash_collection: 2124, total_purchase: 0, purchase_count: 0, total_receivables: 1200, total_stock_value: 300000, total_stock_qty: 410 },
    [SHOP_B]: { total_sales: 5867, invoice_count: 1, cash_collection: 0, total_purchase: 0, purchase_count: 0, total_receivables: 5867, total_stock_value: 150000, total_stock_qty: 205 },
    [SHOP_C]: { total_sales: 0, invoice_count: 0, cash_collection: 0, total_purchase: 45000, purchase_count: 1, total_receivables: 0, total_stock_value: 90000, total_stock_qty: 120 },
  };
  backend.onRpc("get_erp_dashboard_stats", (args) => stats[String(args.p_org_id)] ?? {});
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  backend.addRows("daily_tally_snapshot", [
    // This shop: closed, ₹92 short. Shop B: cash counted only. Shop C: nothing saved today.
    {
      id: "c1", organization_id: E2E_ORG_ID, tally_date: today, expected_cash: 4062, physical_cash: 3970, deposit_to_bank: 1000, leave_in_drawer: 500,
      denomination_data: { accountTally: { version: 1, closedAt: new Date().toISOString(), closedBy: "sudakar@gmail.com" } },
    },
    { id: "c2", organization_id: SHOP_B, tally_date: today, expected_cash: 800, physical_cash: 800, deposit_to_bank: 0, leave_in_drawer: 800, denomination_data: { counts: { 500: 1 } } },
  ]);

  await page.goto(`/${E2E_ORG_SLUG}/owner-all-shops`);
  const screen = page.getByTestId("owner-all-shops");
  const cards = screen.getByTestId("owner-all-shops-card");
  await expect(cards).toHaveCount(3, { timeout: 60_000 });

  // Each card: closed or not, and transfers waiting (this shop sent 12 pcs to the third shop).
  await expect(cards.nth(0).getByTestId("owner-all-shops-card-close")).toContainText(/^Closed · /);
  await expect(cards.nth(1).getByTestId("owner-all-shops-card-close")).toHaveText("Counted, not closed");
  await expect(cards.nth(2).getByTestId("owner-all-shops-card-close")).toHaveText("Not closed");
  await expect(cards.nth(0).getByTestId("owner-all-shops-card-transfers")).toHaveText("Transfers: 1 in transit");
  await expect(cards.nth(2).getByTestId("owner-all-shops-card-transfers")).toHaveText("Transfers: 1 to accept");
  await expect(cards.nth(1).getByTestId("owner-all-shops-card-transfers")).toHaveCount(0);

  // The total of the three shops.
  const detail = screen.getByTestId("owner-all-shops-detail");
  await expect(detail.getByTestId("owner-all-shops-detail-title")).toHaveText("Total · 3 shops");
  await expect(detail.getByTestId("owner-all-shops-sales")).toContainText("₹7,991");
  await expect(detail.getByTestId("owner-all-shops-purchases")).toContainText("₹45,000");
  await expect(detail.getByTestId("owner-all-shops-cash")).toContainText("₹2,124");
  await expect(detail.getByTestId("owner-all-shops-dues")).toContainText("₹7,067");
  await expect(detail.getByTestId("owner-all-shops-stock")).toContainText("₹5,40,000");
  await expect(detail.getByTestId("owner-all-shops-stock")).toContainText("735 pcs");
  await expect(detail.getByTestId("owner-all-shops-day-close")).toContainText("1 of 3 shops closed");
  await expect(detail.getByTestId("owner-all-shops-transfers")).toContainText("1 waiting to be accepted · 12 pcs");
  await expect(detail.getByTestId("owner-all-shops-open")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath("phone-all-shops-total.png"), fullPage: true });

  // This shop's card: its day close in full; no "Open shop" (it is the shop open now).
  await cards.nth(0).click();
  await expect(detail.getByTestId("owner-all-shops-day-close")).toContainText("short ₹92");
  await expect(detail.getByTestId("owner-all-shops-day-close")).toContainText("Owner ₹2,470 · Bank ₹1,000 · Kept ₹500");
  await expect(detail).toContainText("THIS SHOP");
  await expect(detail.getByTestId("owner-all-shops-open")).toHaveCount(0);

  // The third shop: its own figures. Purchases shows its purchase bills in the list.
  await cards.nth(2).click();
  await expect(detail.getByTestId("owner-all-shops-detail-title")).toHaveText("PRCM");
  await expect(detail.getByTestId("owner-all-shops-purchases")).toContainText("₹45,000");
  await expect(detail.getByTestId("owner-all-shops-purchases")).toContainText("1 bill");
  await expect(detail.getByTestId("owner-all-shops-stock")).toContainText("₹90,000");
  await expect(detail.getByTestId("owner-all-shops-day-close")).toContainText("Not closed");
  await expect(detail.getByTestId("owner-all-shops-transfers")).toContainText("1 to accept");
  await detail.getByTestId("owner-all-shops-purchases").click();
  const rows = screen.getByTestId("txn-row");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("SPYKAR LIFESTYLE");
  await expect(cards.nth(2)).toHaveClass(/border-sky-500/);
  await page.screenshot({ path: test.info().outputPath("phone-all-shops-one-shop.png"), fullPage: true });

  // Open shop: the app is now in that shop.
  await detail.getByTestId("owner-all-shops-open").click();
  await expect(page).toHaveURL(/\/p-rchoice-prcm(\/|$)/, { timeout: 30_000 });
  await expect(page.getByText("Now in PRCM")).toBeVisible();
});

test("owner app: a shop that cannot be read is named, and left out of the total", async ({ page, backend }) => {
  setup(backend);
  backend.addRows("products", []).addRows("product_variants", []).addRows("suppliers", []);
  await page.route(/\/rest\/v1\/rpc\/get_erp_dashboard_stats/, (route) => {
    const body = route.request().postDataJSON() as { p_org_id?: string };
    if (body?.p_org_id !== SHOP_B) return route.fallback();
    return route.fulfill({ status: 500, json: { message: "boom" } });
  });
  await page.goto(`/${E2E_ORG_SLUG}/owner-all-shops`);
  const screen = page.getByTestId("owner-all-shops");
  const cards = screen.getByTestId("owner-all-shops-card");
  await expect(cards.nth(1)).toContainText("Could not read", { timeout: 60_000 });
  const detail = screen.getByTestId("owner-all-shops-detail");
  await expect(detail.getByTestId("owner-all-shops-sales")).toContainText("₹2,124");
  await expect(detail.getByTestId("owner-all-shops-unread")).toContainText("Total is without PRCL");
  await cards.nth(1).click();
  await expect(detail.getByTestId("owner-all-shops-unread")).toContainText("Could not read this shop");
});

test("owner of one shop: no All Shops card", async ({ page, backend }) => {
  backend.addRows("products", []).addRows("product_variants", []).addRows("sales", []).addRows("purchase_bills", []).addRows("voucher_entries", []);
  await page.goto(`/${E2E_ORG_SLUG}/mobile-dashboard`);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("home-all-shops")).toHaveCount(0);
});
