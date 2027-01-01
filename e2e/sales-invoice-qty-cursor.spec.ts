import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Settings → Sale "Cursor to Qty after adding a product": after a product is added (Browse list
 * or barcode), the cursor is in its Qty, ready to type; Enter saves it and goes back to where
 * the product was picked.
 */

const product = {
  id: "p1",
  organization_id: E2E_ORG_ID,
  product_name: "COTTON SHIRT",
  brand: "ACME",
  category: "SHIRTS",
  style: null,
  color: "BLUE",
  hsn_code: "6205",
  gst_per: 5,
  uom: "NOS",
  product_type: "goods",
  status: "active",
  deleted_at: null,
};
const variant = {
  id: "v1",
  product_id: "p1",
  organization_id: E2E_ORG_ID,
  size: "M",
  color: "BLUE",
  barcode: "100001",
  sale_price: 999,
  mrp: 999,
  pur_price: 500,
  stock_qty: 10,
  active: true,
  deleted_at: null,
  products: product,
};

test("Sales invoice: cursor goes to Qty after adding, Enter returns to search", async ({ page, backend }) => {
  backend.addRows("products", [product]).addRows("product_variants", [variant]);
  // As the shop in the report: Size Grid off (inline entry), cursor-to-Qty on.
  backend.tables.settings[0].sale_settings = { sale_focus_qty_after_add: true, enable_size_grid_sales: false };

  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
  const scan = page.getByPlaceholder("Scan barcode...").filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });

  // Barcode: Qty is open for typing; 3 + Enter saves it and goes back to the barcode box.
  await scan.fill("100001");
  await scan.press("Enter");
  const line = page.locator("tr", { hasText: "100001" });
  await expect(line).toHaveCount(1);
  const qty = line.locator("input.sale-qty-box");
  await expect(qty).toBeFocused();
  await page.keyboard.type("3");
  await page.keyboard.press("Enter");
  await expect(scan).toBeFocused();
  await expect(line).toContainText("2997.00");

  // Browse list: picking keeps the cursor in Qty (the list used to take it back on close),
  // and Enter reopens the list.
  await page.getByPlaceholder("Browse products by name, brand, category, size...").click();
  const listSearch = page.getByPlaceholder("Search by name, barcode, brand, style...");
  await listSearch.fill("COTTON");
  await page.getByRole("option", { name: /COTTON SHIRT/ }).first().click();
  await expect(qty).toBeFocused();
  await page.keyboard.type("5");
  await page.keyboard.press("Enter");
  await expect(listSearch).toBeVisible();
  await expect(line).toContainText("4995.00");
});

test("Default qty 0: the added line starts empty, Enter waits for a qty; payment buttons can be hidden", async ({ page, backend }) => {
  backend.addRows("products", [product]).addRows("product_variants", [variant]);
  backend.tables.settings[0].sale_settings = {
    sale_focus_qty_after_add: true,
    sale_focus_qty_default: 0,
    sale_hide_payment_buttons: true,
    enable_size_grid_sales: false,
  };

  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
  const scan = page.getByPlaceholder("Scan barcode...").filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });

  await scan.fill("100001");
  await scan.press("Enter");
  const line = page.locator("tr", { hasText: "100001" });
  const qty = line.locator("input.sale-qty-box");
  await expect(qty).toBeFocused();
  await expect(qty).toHaveValue("");

  // Enter on the empty Qty: the cursor stays there.
  await page.keyboard.press("Enter");
  await expect(qty).toBeFocused();
  await expect(qty).toHaveValue("");

  await page.keyboard.type("4");
  await page.keyboard.press("Enter");
  await expect(scan).toBeFocused();
  await expect(qty).toHaveValue("4");
  await expect(line).toContainText("3996.00");
  // Nothing puts 1 over it afterwards (leaving the box restores 1 only to an empty qty).
  await page.waitForTimeout(800);
  await expect(qty).toHaveValue("4");

  // No Cash / UPI / Mix, and F1 does nothing.
  await expect(page.getByRole("button", { name: /^Cash/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^UPI/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Mix/ })).toHaveCount(0);
  await page.locator("body").press("F1");
  await expect(page.getByText("Invoice Saved!")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Save Invoice/ }).filter({ visible: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("sale-qty-default-0.png") });
});

test("Settings → Sale: Default qty shows under Cursor to Qty; Hide payment buttons toggle", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = { sale_focus_qty_after_add: false };
  await page.goto(`/${E2E_ORG_SLUG}/sale-settings`);
  await page.getByRole("tab", { name: /^Sale/i }).first().click({ timeout: 60_000 });
  const toggle = page.locator("#sale_focus_qty_after_add");
  await expect(toggle).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("sale-focus-qty-default")).toHaveCount(0);
  await toggle.click();
  const def = page.getByTestId("sale-focus-qty-default");
  await expect(def).toHaveValue("1");
  await def.fill("0");
  await expect(def).toHaveValue("0");
  await expect(page.locator("#sale_hide_payment_buttons")).toBeVisible();
  await def.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath("sale-settings-qty-default.png") });
});
