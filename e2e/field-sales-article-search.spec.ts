import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * Field Sales (Nov 2026): a shop whose Excel import saved every size as its own product
 * ("1990 (2945) 8 BROWN", …) saw one search result per size. The article is now one result and
 * one size sheet with its colours, like the Windows search; each size still saves as its own
 * product.
 */
test.use({ viewport: { width: 360, height: 760 } });

const customer = { id: "c1", organization_id: E2E_ORG_ID, customer_name: "SHREE GANESH FOOTWEAR", phone: "9822012345", address: "Laxmi Road", opening_balance: 0, deleted_at: null, status: "active" };
const sizes: Array<[string, string, number, number]> = [
  ["BROWN", "7", 2945, 10],
  ["BROWN", "8", 2945, 14],
  ["BROWN", "9", 2945, 13],
  ["TAN", "6", 2845, 12],
  ["TAN", "10", 2845, 10],
];
const products = sizes.map(([color, size, mrp]) => ({
  id: `p-${color}-${size}`, organization_id: E2E_ORG_ID, product_name: `1990 (${mrp}) ${size} ${color}`, brand: "RED CHIEF",
  category: "GENT'S SHOE MOC", style: null, color, gst_per: 5, size_group_id: null, image_url: null, product_type: "goods",
  status: "active", deleted_at: null,
}));
const variants = sizes.map(([color, size, mrp, stock], i) => ({
  id: `v-${color}-${size}`, product_id: products[i].id, organization_id: E2E_ORG_ID, size, color, barcode: `1990${i}`,
  mrp, sale_price: Math.round(mrp * 0.5763 * 100) / 100, pur_price: 1000, stock_qty: stock, active: true, deleted_at: null, products: products[i],
}));
// Another article whose name starts the same: must not join.
const other = {
  id: "p-19905", organization_id: E2E_ORG_ID, product_name: "19905 (999) 8 BLACK", brand: "RED CHIEF", category: "GENT'S SHOE MOC",
  style: null, color: "BLACK", gst_per: 5, size_group_id: null, image_url: null, product_type: "goods", status: "active", deleted_at: null,
};

test("Field Sales: an article saved size by size is one result and one size sheet; lines keep their own product", async ({ page, backend }) => {
  backend
    .addRows("employees", [{ id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "JAVED BHAI", field_sales_access: true, status: "active", deleted_at: null }])
    .addRows("customers", [customer]).addRows("sale_orders", []).addRows("sale_order_items", [])
    .addRows("products", [...products, other])
    .addRows("product_variants", [
      ...variants,
      { id: "v-19905", product_id: "p-19905", organization_id: E2E_ORG_ID, size: "8", color: "BLACK", barcode: "19905", mrp: 999, sale_price: 600, pur_price: 300, stock_qty: 5, active: true, deleted_at: null, products: other },
    ]);
  backend.onRpc("peek_sale_order_number", () => "SO/26-27/9");
  backend.onRpc("generate_sale_order_number", () => "SO/26-27/9");

  await page.goto(`/${E2E_ORG_SLUG}/salesman/order/new`);
  await page.getByTestId("fs-customer-card").click({ timeout: 60_000 });
  const customers = page.getByTestId("fs-customer-sheet");
  await customers.getByPlaceholder("Name or phone number").fill("GAN");
  await customers.getByText("SHREE GANESH FOOTWEAR").click();

  await page.getByTestId("fs-product-search").fill("1990");
  const results = page.getByTestId("fs-product-results");
  // One result for article 1990 (both MRPs, both colours), not one per size; 19905 stays apart.
  await expect(results.locator("button")).toHaveCount(2);
  const article = results.locator("button").filter({ hasText: /^1990RED CHIEF/ });
  await expect(article).toContainText("5 sizes");
  await expect(article).toContainText("59 in stock");
  await page.screenshot({ path: test.info().outputPath("field-sales-article-search.png") });
  await article.click();

  const sheet = page.getByTestId("size-qty-sheet");
  await expect(sheet).toContainText("1990");
  await expect(sheet.getByTestId("size-colour-card")).toHaveCount(2);
  await expect(sheet.getByTestId("size-box")).toHaveCount(5);
  await sheet.getByLabel("Quantity BROWN size 8").fill("2");
  await sheet.getByLabel("Quantity TAN size 6").fill("1");
  await page.screenshot({ path: test.info().outputPath("field-sales-article-sheet.png") });
  await sheet.getByTestId("size-confirm").click();

  // One order card for the article.
  const group = page.getByTestId("fs-order-group");
  await expect(group).toHaveCount(1);
  await expect(group).toContainText("1990");
  await expect(group).toContainText("3 pcs");

  await page.getByTestId("fs-order-footer").getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => backend.calls.filter((c) => c.kind === "insert" && c.name === "sale_order_items").length).toBe(1);
  const lines = backend.calls.find((c) => c.kind === "insert" && c.name === "sale_order_items")!.body as Array<Record<string, unknown>>;
  expect(lines.map((l) => [l.product_id, l.product_name, l.size, l.color, l.order_qty]).sort()).toEqual([
    ["p-BROWN-8", "1990 (2945) 8 BROWN", "8", "BROWN", 2],
    ["p-TAN-6", "1990 (2845) 6 TAN", "6", "TAN", 1],
  ]);
});
