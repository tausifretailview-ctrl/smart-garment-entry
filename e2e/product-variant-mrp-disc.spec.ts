import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Add New Product with MRP on and a size group: the Variant Details table runs
 * Pur Price → MRP → Sale Disc % → Sale Price, like the form above it. A Sale Disc % typed on a
 * size sets its Sale Price from MRP, and changing a size's MRP keeps its discount.
 */
const sizeGroup = { id: "g1", organization_id: E2E_ORG_ID, group_name: "18-20", sizes: ["18", "20"], deleted_at: null };

test("Variant Details: MRP → Sale Disc % → Sale Price per size", async ({ page, backend }) => {
  backend.tables.settings[0].product_settings = { default_size_group: "g1" };
  backend.tables.settings[0].purchase_settings = { show_mrp: true, cursor_after_size_qty: "pur_price" };
  backend.addRows("size_groups", [sizeGroup]);

  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  await page.getByRole("button", { name: /Add New Product/ }).first().click({ timeout: 60_000 });
  await expect(page.locator("#product_name")).toBeFocused({ timeout: 60_000 });

  const mrp = page.locator("#default_mrp");
  await expect(async () => {
    await mrp.fill("2000");
    await expect(mrp).toHaveValue(/^2000/, { timeout: 1_500 });
  }).toPass({ timeout: 20_000 });
  await page.locator("#pricing_sale_disc").fill("10");
  await expect(page.locator("#default_sale_price")).toHaveValue(/^1800(\.0+)?$/);

  await page.locator("#size-qty-18").fill("2");
  await page.locator("#size-qty-18").press("Enter");
  await page.locator("#size-qty-20").fill("1");
  await page.locator("#size-qty-20").press("Enter");
  await expect(page.locator('[id^="variant-pur-price-"]').first()).toBeFocused();

  // Column order: Pur Price, MRP, Sale Disc %, Sale Price.
  const variantTable = page.locator("table").filter({ has: page.locator("#variant-mrp-0") });
  const headers = (await variantTable.locator("thead th").allTextContents()).map((t) => t.replace("*", "").trim());
  const at = (name: string) => headers.indexOf(name);
  expect(at("MRP")).toBeGreaterThan(at("Pur Price"));
  expect(at("Sale Disc %")).toBe(at("MRP") + 1);
  expect(at("Sale Price")).toBe(at("Sale Disc %") + 1);

  const mrp0 = page.locator("#variant-mrp-0");
  const disc0 = page.locator("#variant-sale-disc-0");
  const sale0 = page.locator("#variant-sale-price-0");
  await expect(mrp0).toHaveValue(/^2000/);
  await expect(sale0).toHaveValue(/^1800/);
  await expect(disc0).toHaveValue("10");

  // 25% off MRP 2000 = 1500, and the box keeps what was typed.
  await disc0.fill("25");
  await expect(sale0).toHaveValue(/^1500(\.0+)?$/);
  await expect(disc0).toHaveValue("25");

  // New MRP 2400 keeps 25% → 1800.
  await mrp0.fill("2400");
  await expect(sale0).toHaveValue(/^1800(\.0+)?$/);
  await expect(disc0).toHaveValue("25");

  // Typing the Sale Price works the discount back: 2400 → 1920 = 20%.
  await sale0.fill("1920");
  await expect(disc0).toHaveValue("20");

  // The other size is untouched.
  await expect(page.locator("#variant-sale-price-1")).toHaveValue(/^1800/);
});
