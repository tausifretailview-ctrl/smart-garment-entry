import { devices } from "@playwright/test";
import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";
import { setupAllShopsTxns as setup } from "./support/allShopsTxnFixture";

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

test("owner of one shop: no All Shops card", async ({ page, backend }) => {
  backend.addRows("products", []).addRows("product_variants", []).addRows("sales", []).addRows("purchase_bills", []).addRows("voucher_entries", []);
  await page.goto(`/${E2E_ORG_SLUG}/mobile-dashboard`);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("home-all-shops")).toHaveCount(0);
});
