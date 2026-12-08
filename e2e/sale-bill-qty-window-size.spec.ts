import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Settings → Sale "Ask quantity after selecting a product" + "Ask size in the Qty window"
 * (Rajhans, Dec 2026): the Qty window has a Size box after the price, filled with the barcode's
 * size. A size typed there, and the description after it, go on the bill line; a line with its
 * own size stays apart from another line of the same barcode.
 */
const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "SHIRT-TEST-2", brand: "ACME", category: "SHIRTS",
  style: null, color: null, hsn_code: "6205", gst_per: 5, uom: "NOS", product_type: "goods", status: "active", deleted_at: null,
};
const variant = {
  id: "v1", product_id: "p1", organization_id: E2E_ORG_ID, size: "FREE", color: null, barcode: "00003634",
  sale_price: 2650, mrp: 2650, pur_price: 1500, stock_qty: 20, active: true, deleted_at: null, products: product,
};

async function addWithWindow(page: import("@playwright/test").Page, size: string | null, description: string) {
  const scan = page.getByPlaceholder("Scan barcode...").filter({ visible: true });
  await scan.fill("00003634");
  await scan.press("Enter");
  const dialog = page.getByRole("dialog").filter({ hasText: "SHIRT-TEST-2" });
  await expect(dialog).toBeVisible();
  // The window puts the cursor in Quantity a moment after it opens.
  await expect(dialog.locator("input").first()).toBeFocused();
  await page.keyboard.press("Enter"); // Qty 1
  await page.keyboard.press("Enter"); // price as it is
  const sizeBox = dialog.getByLabel("Size");
  if (size === null) {
    await expect(sizeBox).toHaveCount(0);
  } else {
    await expect(sizeBox).toBeFocused();
    await expect(sizeBox).toHaveValue("FREE");
    await page.keyboard.type(size);
    await page.keyboard.press("Enter");
  }
  await expect(dialog.getByPlaceholder("Design no, brand, barcode...")).toBeFocused();
  if (description) await page.keyboard.type(description);
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
}

test("Qty window: Size after the price, Enter to the description; each typed size is its own line", async ({ page, backend }) => {
  backend.addRows("products", [product]).addRows("product_variants", [variant]);
  backend.tables.settings[0].sale_settings = {
    sale_goods_ask_qty_dialog: true,
    sale_goods_ask_qty_size: true,
    enable_size_grid_sales: false,
  };
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
  await expect(page.getByPlaceholder("Scan barcode...").filter({ visible: true })).toBeVisible({ timeout: 60_000 });

  await addWithWindow(page, "XL", "DESIGN 45");
  const lines = page.locator("tr", { hasText: "00003634" });
  await expect(lines).toHaveCount(1);
  await expect(lines.first()).toContainText(/SHIRT-TEST-2.* — DESIGN 45/);
  await expect(lines.first()).toContainText("XL");

  // Same barcode, another size: a second line, not 2 pcs of XL.
  await addWithWindow(page, "XXL", "");
  await expect(lines).toHaveCount(2);
  await expect(lines.filter({ hasText: "XXL" })).toHaveCount(1);
  await expect(lines.filter({ hasText: "DESIGN 45" })).toHaveCount(1);
  await page.screenshot({ path: test.info().outputPath("sale-bill-typed-size.png") });
});

test("Qty window without the size switch: no Size box (price → description as before)", async ({ page, backend }) => {
  backend.addRows("products", [product]).addRows("product_variants", [variant]);
  backend.tables.settings[0].sale_settings = { sale_goods_ask_qty_dialog: true, enable_size_grid_sales: false };
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
  await expect(page.getByPlaceholder("Scan barcode...").filter({ visible: true })).toBeVisible({ timeout: 60_000 });
  await addWithWindow(page, null, "");
  await expect(page.locator("tr", { hasText: "00003634" })).toContainText("FREE");
});

test("Settings → Sale: 'Ask size in the Qty window' shows under 'Ask quantity…' when that is on", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = { sale_goods_ask_qty_dialog: true };
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  await page.getByRole("tab", { name: /^Sale$/ }).first().click();
  await expect(page.getByText("Ask size in the Qty window")).toBeVisible({ timeout: 30_000 });
});
