import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID, type MockBackend } from "./support/mockBackend";

/**
 * Dec 2026: SHOES-KS-2026 is one product saved with size group "1-6" and sizes 1-11; the shop also
 * has a "7-11" group. Size Stock and the Field Sales search showed all 11 sizes as one result.
 * With Settings → "Show each size group of a product as its own search result" it is two results,
 * "1-6" and "7-11", and each shows only its own sizes.
 */
const sizeGroups = [
  { id: "g16", organization_id: E2E_ORG_ID, group_name: "1-6", sizes: ["1", "2", "3", "4", "5", "6"], created_at: "2026-01-01T00:00:00Z" },
  { id: "g711", organization_id: E2E_ORG_ID, group_name: "7-11", sizes: ["7", "8", "9", "10", "11"], created_at: "2026-01-02T00:00:00Z" },
];
const shoe = {
  id: "p-shoe", organization_id: E2E_ORG_ID, product_name: "SHOES-KS-2026", brand: "EZZY", category: "FOOTWEAR", style: null,
  color: null, hsn_code: "6404", gst_per: 5, image_url: null, product_type: "goods", status: "active", size_group_id: "g16", deleted_at: null,
};
const sizes = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"];
const variants = sizes.map((size) => ({
  id: `v-${size}`, organization_id: E2E_ORG_ID, product_id: shoe.id, size, color: null, barcode: `9000${size}`,
  mrp: 1500, pur_price: 900, sale_price: 1350, stock_qty: 2, active: true, deleted_at: null,
}));

function seed(backend: MockBackend) {
  Object.assign(backend.tables.settings[0], { sale_settings: { stock_search_split_size_groups: true } });
  backend
    .addRows("size_groups", sizeGroups)
    .addRows("products", [{ ...shoe, product_variants: variants }])
    .addRows("product_variants", variants.map((v) => ({ ...v, products: shoe })));
}

test("Size Stock: a product with sizes of two size groups is two results, each with its own sizes", async ({ page, backend }) => {
  seed(backend);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}`);
  const open = page.getByRole("button", { name: /Size Stock/ }).filter({ visible: true }).first();
  await expect(open).toBeVisible({ timeout: 60_000 });
  await open.click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Size Stock" });
  await dialog.getByRole("textbox").first().fill("SHOES");
  const results = dialog.getByRole("option").filter({ hasText: "SHOES-KS-2026" });
  await expect(results).toHaveCount(2);
  await expect(results.nth(0)).toContainText("1-6");
  await expect(results.nth(1)).toContainText("7-11");

  await results.nth(1).click();
  const table = dialog.locator("table");
  await expect(table.locator("thead th")).toHaveText(["PRODUCT", "7", "8", "9", "10", "11", "STOCK"], { ignoreCase: true });
  await expect(table.locator("tbody tr").first()).toContainText("10"); // 5 sizes × 2

  await dialog.getByRole("button", { name: "Change product" }).click();
  await dialog.getByRole("textbox").first().fill("SHOES");
  await dialog.getByRole("option").filter({ hasText: "SHOES-KS-2026" }).filter({ hasText: "1-6" }).click();
  await expect(table.locator("thead th")).toHaveText(["PRODUCT", "1", "2", "3", "4", "5", "6", "STOCK"], { ignoreCase: true });
});

test("Size Stock: a size group and the option set after the app loaded are used when Size Stock opens", async ({ page, backend }) => {
  // The app loads with only group 1-6 and the option off (both cached for 5 minutes) ...
  backend.addRows("size_groups", [sizeGroups[0]]).addRows("products", [{ ...shoe, product_variants: variants }])
    .addRows("product_variants", variants.map((v) => ({ ...v, products: shoe })));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}`);
  const open = page.getByRole("button", { name: /Size Stock/ }).filter({ visible: true }).first();
  await expect(open).toBeVisible({ timeout: 60_000 });
  await open.click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Size Stock" });
  await dialog.getByRole("textbox").first().fill("SHOES");
  await expect(dialog.getByRole("option").filter({ hasText: "SHOES-KS-2026" })).toHaveCount(1);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  // ... then group 7-11 is made and the option switched on, on another device.
  backend.addRows("size_groups", [sizeGroups[1]]);
  Object.assign(backend.tables.settings[0], { sale_settings: { stock_search_split_size_groups: true } });
  await open.click();
  await dialog.getByRole("textbox").first().fill("SHOES");
  const results = dialog.getByRole("option").filter({ hasText: "SHOES-KS-2026" });
  await expect(results).toHaveCount(2);
  await expect(results.nth(1)).toContainText("7-11");
});

test.describe("Field Sales", () => {
  test.use({ viewport: { width: 360, height: 760 } });

  test("search shows SHOES-KS-2026 · 1-6 and · 7-11; each size sheet and order card keeps to its group", async ({ page, backend }) => {
    seed(backend);
    backend
      .addRows("employees", [{ id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "JAVED BHAI", field_sales_access: true, status: "active", deleted_at: null }])
      .addRows("customers", [{ id: "c1", organization_id: E2E_ORG_ID, customer_name: "RAJ FOOTWEAR", phone: "9822012345", address: "Main Road", opening_balance: 0, deleted_at: null, status: "active" }])
      .addRows("sale_orders", [])
      .addRows("sale_order_items", []);
    backend.onRpc("peek_sale_order_number", () => "SO/26-27/1");
    backend.onRpc("generate_sale_order_number", () => "SO/26-27/1");

    await page.goto(`/${E2E_ORG_SLUG}/salesman`);
    await expect(page.getByTestId("fs-home")).toBeVisible({ timeout: 60_000 });
    await page.getByTestId("fs-nav-new-order").click();
    await page.getByTestId("fs-customer-card").click();
    const customers = page.getByTestId("fs-customer-sheet");
    await customers.getByPlaceholder("Name or phone number").fill("RAJ");
    await customers.getByText("RAJ FOOTWEAR").click();

    const search = page.getByTestId("fs-product-search");
    await search.fill("SHOES");
    const results = page.getByTestId("fs-product-result");
    await expect(results).toHaveCount(2);
    await expect(results.filter({ hasText: "1-6" })).toContainText("6 sizes");
    await expect(results.filter({ hasText: "7-11" })).toContainText("5 sizes");

    // 7-11: five boxes, one set.
    await results.filter({ hasText: "7-11" }).click();
    const sheet = page.getByTestId("size-qty-sheet");
    await expect(sheet.getByTestId("size-box")).toHaveCount(5);
    await expect(sheet.getByTestId("size-box").first()).toContainText("7");
    await sheet.getByRole("button", { name: "+1 each size" }).click();
    await expect(sheet.getByTestId("size-total-qty")).toHaveText("5 pcs");
    await sheet.getByTestId("size-confirm").click();

    // 1-6: six boxes, one set.
    await search.fill("SHOES");
    await page.getByTestId("fs-product-result").filter({ hasText: "1-6" }).click();
    await expect(sheet.getByTestId("size-box")).toHaveCount(6);
    await sheet.getByRole("button", { name: "+1 each size" }).click();
    await sheet.getByTestId("size-confirm").click();

    const cards = page.getByTestId("fs-order-group");
    await expect(cards).toHaveCount(2);
    await expect(cards.filter({ hasText: "SHOES-KS-2026 · 7-11" })).toContainText("5 pcs");
    await expect(cards.filter({ hasText: "SHOES-KS-2026 · 1-6" })).toContainText("6 pcs");

    // Editing the 7-11 card leaves the 1-6 lines alone.
    await cards.filter({ hasText: "7-11" }).getByRole("button", { name: "Edit sizes" }).click();
    await expect(sheet.getByTestId("size-box")).toHaveCount(5);
    await sheet.getByTestId("size-confirm").click();
    await expect(cards).toHaveCount(2);
    await expect(cards.filter({ hasText: "1-6" })).toContainText("6 pcs");
    await expect(page.getByTestId("fs-order-total")).toHaveText("₹14,850"); // 11 × 1,350
  });
});
