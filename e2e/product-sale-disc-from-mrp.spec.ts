import { test, expect } from "./support/test";
import { E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Add New Product with MRP on: typing the Sale Price fills Sale Disc % worked back from MRP
 * (MRP 1500, Sale 1300 → 13.33), and typing a Sale Disc % still sets the Sale Price from MRP.
 */
test("Sale Disc % is worked back from MRP and Sale Price", async ({ page, backend }) => {
  backend.tables.settings[0].purchase_settings = { show_mrp: true };
  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  await page.getByRole("button", { name: /Add New Product/ }).first().click({ timeout: 60_000 });
  const mrp = page.locator("#default_mrp");
  const sale = page.locator("#default_sale_price");
  const disc = page.locator("#pricing_sale_disc");
  await expect(mrp).toBeVisible({ timeout: 60_000 });
  // The form resets once just after it opens and then puts the cursor in Product Name.
  await expect(page.locator("#product_name")).toBeFocused({ timeout: 15_000 });

  await expect(async () => {
    await mrp.fill("1500");
    await expect(mrp).toHaveValue(/^1500/, { timeout: 1_500 });
  }).toPass({ timeout: 20_000 });
  await sale.fill("1300");
  await expect(disc).toHaveValue("13.33");
  await expect(disc).toBeEnabled();

  // Same as MRP: no discount to show.
  await sale.fill("1500");
  await expect(disc).toHaveValue("");

  // The other way round still works: 20% off MRP 1500 = 1200.
  await disc.fill("20");
  await expect(sale).toHaveValue(/^1200(\.0+)?$/);
});
