import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Sale Bill → Columns (Dec 2026): a user hides the columns they do not use (Barcode, Size) and
 * picks where new products go (bottom = in the order added). Saved for that user on this computer.
 */
const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "MR50", brand: "A WALK", category: "SHOES", style: null, color: "BK",
  hsn_code: "6403", gst_per: 5, uom: "NOS", product_type: "goods", status: "active", deleted_at: null,
};
const variant = (id: string, size: string, barcode: string) => ({
  id, product_id: "p1", organization_id: E2E_ORG_ID, size, color: "BK", barcode, sale_price: 499, mrp: 699, pur_price: 300,
  stock_qty: 20, active: true, deleted_at: null, products: product,
});

const headers = async (page: import("@playwright/test").Page) =>
  (await page.locator("thead th").allInnerTexts()).map((h) => h.replace(/\s+/g, " ").trim()).filter(Boolean);

test("hide Barcode and Size, new products at the bottom; kept after reload", async ({ page, backend }) => {
  backend.addRows("products", [product]).addRows("product_variants", [variant("v8", "8", "200008"), variant("v9", "9", "200009")]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
  const scan = page.getByPlaceholder("Scan barcode...").filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  const scanOne = async (code: string) => {
    await scan.fill(code);
    await scan.press("Enter");
    await expect(page.locator("tbody tr", { hasText: "MR50" }).filter({ hasText: code === "200008" ? "8" : "9" }).first()).toBeVisible();
  };
  await scanOne("200008");
  await scanOne("200009");

  // Default: newest on top, Barcode and Size shown.
  expect(await headers(page)).toEqual(expect.arrayContaining(["SIZE", "BARCODE"]));
  const firstRow = page.locator("tbody tr[role='row']").first();
  await expect(firstRow).toContainText("200009");

  // The Columns button sits after the search bars.
  await page.getByTestId("sale-columns-button").click();
  const panel = page.getByTestId("sale-columns-panel");
  await panel.getByLabel("Show Barcode").click();
  await panel.getByLabel("Show Size").click();
  await panel.getByTestId("sale-order-oldest-first").click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("sale-columns-button")).toContainText("2 hidden");

  const after = await headers(page);
  expect(after).not.toContain("BARCODE");
  expect(after).not.toContain("SIZE");
  expect(after).toEqual(expect.arrayContaining(["PRODUCT", "STOCK", "QTY", "PRICE", "TOTAL"]));
  // In the order added. A hidden Size column is not repeated under the product name.
  const rows = page.locator("tbody tr[role='row']");
  await expect(rows.first()).toHaveAttribute("data-line-barcode", "200008");
  await expect(rows.nth(1)).toHaveAttribute("data-line-barcode", "200009");
  await expect(rows.first().getByTestId("sale-line-product-name")).toHaveText("MR50-A WALK-SHOES");
  await expect(rows.first()).not.toContainText("Size 8");
  // The product name reads at the line's text size (17px, the same as the qty and price numbers; was 15px).
  expect(await rows.first().getByTestId("sale-line-product-name").evaluate((el) => getComputedStyle(el).fontSize)).toBe("17px");
  await page.screenshot({ path: test.info().outputPath("sale-bill-columns.png") });

  // Kept for this user after a reload.
  await page.reload();
  await expect(page.getByPlaceholder("Scan barcode...").filter({ visible: true })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("sale-columns-button")).toContainText("2 hidden");
  expect(await headers(page)).not.toContain("BARCODE");

  // Back to the usual layout in one click.
  await page.getByTestId("sale-columns-button").click();
  await page.getByRole("button", { name: "Show all columns, newest on top" }).click();
  await page.keyboard.press("Escape");
  expect(await headers(page)).toEqual(expect.arrayContaining(["SIZE", "BARCODE"]));
});
