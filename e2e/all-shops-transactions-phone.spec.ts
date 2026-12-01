import { devices } from "@playwright/test";
import { test, expect } from "./support/test";
import { E2E_ORG_SLUG } from "./support/mockBackend";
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

test("owner of one shop: no All Shops card", async ({ page, backend }) => {
  backend.addRows("products", []).addRows("product_variants", []).addRows("sales", []).addRows("purchase_bills", []).addRows("voucher_entries", []);
  await page.goto(`/${E2E_ORG_SLUG}/mobile-dashboard`);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("home-all-shops")).toHaveCount(0);
});
