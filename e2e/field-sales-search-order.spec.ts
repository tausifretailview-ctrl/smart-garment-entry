import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * Field Sales (Dec 2026, shoe shop): searching 5102 listed 1945 and 2011 first (their barcodes
 * hold 5102) and the article 5102 third. The typed article now comes first.
 */
test.use({ viewport: { width: 360, height: 760 } });

const customer = { id: "c1", organization_id: E2E_ORG_ID, customer_name: "SURESH SHOE PALACE", phone: null, address: "", opening_balance: 0, deleted_at: null, status: "active" };
const article = (id: string, name: string, barcode: string, stock: number) => {
  const product = {
    id: `p-${id}`, organization_id: E2E_ORG_ID, product_name: name, brand: "RED CHIEF", category: "GENT'S SHOE", style: null,
    color: null, gst_per: 5, size_group_id: null, image_url: null, product_type: "goods", status: "active", deleted_at: null,
  };
  const variant = {
    id: `v-${id}`, product_id: product.id, organization_id: E2E_ORG_ID, size: "8", color: "BLACK", barcode, mrp: 2595,
    sale_price: 1495.5, pur_price: 1000, stock_qty: stock, active: true, deleted_at: null, products: product,
  };
  return { product, variant };
};
// In the order the server sends them (barcode hits first, most stock first).
const rows = [
  article("1945", "1945", "8905102001945", 12),
  article("2011", "2011", "8905102002011", 2),
  article("5102", "5102", "8901111222333", 28),
  article("7051025", "7051025", "8909999000001", 4),
];

test("Field Sales: search 5102 shows the article 5102 first", async ({ page, backend }) => {
  backend
    .addRows("employees", [{ id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "RAHUL", field_sales_access: true, status: "active", deleted_at: null }])
    .addRows("customers", [customer]).addRows("sale_orders", []).addRows("sale_order_items", [])
    .addRows("products", rows.map((r) => r.product))
    .addRows("product_variants", rows.map((r) => r.variant));
  backend.onRpc("peek_sale_order_number", () => "SO/26-27/1");

  await page.goto(`/${E2E_ORG_SLUG}/salesman/order/new`);
  await page.getByTestId("fs-customer-card").click({ timeout: 60_000 });
  const customers = page.getByTestId("fs-customer-sheet");
  await customers.getByPlaceholder("Name or phone number").fill("SURESH");
  await customers.getByText("SURESH SHOE PALACE").click();

  await page.getByTestId("fs-product-search").fill("5102");
  const results = page.getByTestId("fs-product-results").locator("button");
  await expect(results).toHaveCount(4);
  await expect(results.first()).toContainText("5102");
  await expect(results.first()).toContainText("28 in stock");
  // Then the name that contains 5102, then the barcode-only matches in stock order.
  await expect(results.nth(1)).toContainText("7051025");
  await expect(results.nth(2)).toContainText("1945");
  await expect(results.nth(3)).toContainText("2011");
  await page.screenshot({ path: test.info().outputPath("field-sales-search-order.png") });
});
