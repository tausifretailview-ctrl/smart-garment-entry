import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID, e2eOrganization } from "./support/mockBackend";
import type { MockBackend } from "./support/mockBackend";

/**
 * Jindal Trading + Deejay & Sons (Dec 2026, one owner): the same salesman books orders for both
 * shops. His login is in both shops with Field Sales on in each; the app header now shows the
 * shop with a switch, and the order is booked in the shop he switched to.
 */
const shop2 = { ...e2eOrganization, id: "55555555-5555-4555-8555-555555555555", name: "DEEJAY & SONS", slug: "deejay-sons", organization_number: 93 };
const customer = { id: "c2", organization_id: shop2.id, customer_name: "RAJ FOOTWEAR", phone: "9822099999", address: "MG Road", opening_balance: 0, deleted_at: null, status: "active" };
const product = { id: "p2", organization_id: shop2.id, product_name: "DJ501", brand: "DJ", category: "FOOTWEAR", style: null, color: null, gst_per: 5, size_group_id: null, image_url: null, product_type: "goods", status: "active", deleted_at: null, default_sale_price: 399 };
const variants = [6, 7].map((size) => ({
  id: `v2-${size}`, product_id: "p2", organization_id: shop2.id, size: String(size), color: "BLACK", barcode: `2000${size}`,
  sale_price: 399, mrp: 599, pur_price: 250, stock_qty: 10, active: true, deleted_at: null, products: product,
}));

test.use({ viewport: { width: 360, height: 760 } });

function addSecondShop(backend: MockBackend) {
  backend.addRows("organizations", [shop2]).addRows("organization_members", [
    { id: "m2", organization_id: shop2.id, user_id: E2E_USER_ID, role: "user", organizations: shop2 },
  ]);
}

test("a salesman of two shops switches shop in the header and books the order there", async ({ page, backend }) => {
  addSecondShop(backend);
  backend
    .addRows("employees", [
      { id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "JAVED BHAI", field_sales_access: true, status: "active", deleted_at: null },
      { id: "e2", organization_id: shop2.id, user_id: E2E_USER_ID, employee_name: "JAVED BHAI", field_sales_access: true, status: "active", deleted_at: null },
    ])
    .addRows("customers", [customer]).addRows("sale_orders", []).addRows("sale_order_items", [])
    .addRows("products", [product]).addRows("product_variants", variants);
  backend.onRpc("peek_sale_order_number", () => "SO/26-27/1");
  backend.onRpc("generate_sale_order_number", () => "SO/26-27/1");

  await page.goto(`/${E2E_ORG_SLUG}/salesman`);
  await expect(page.getByTestId("fs-home")).toBeVisible({ timeout: 60_000 });
  const switchShop = page.getByTestId("fs-switch-shop");
  await expect(switchShop).toContainText(String(e2eOrganization.name));

  await switchShop.click();
  const sheet = page.getByTestId("fs-shop-switcher");
  const options = sheet.getByTestId("fs-shop-option");
  await expect(options).toHaveCount(2);
  await expect(options.first()).toHaveAttribute("aria-current", "true");
  await expect(options.nth(1)).toContainText("DEEJAY & SONS");
  await expect(options.nth(1)).toContainText("Shop #93 · /deejay-sons");
  await page.screenshot({ path: test.info().outputPath("field-sales-switch-shop.png") });
  await options.nth(1).click();

  await expect(page).toHaveURL(/\/deejay-sons\/salesman$/);
  await expect(page.getByTestId("fs-home")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("fs-switch-shop")).toContainText("DEEJAY & SONS");

  // Book an order: it is saved in Deejay & Sons.
  await page.getByTestId("fs-nav-new-order").click();
  await page.getByTestId("fs-customer-card").click();
  const customers = page.getByTestId("fs-customer-sheet");
  await customers.getByPlaceholder("Name or phone number").fill("RAJ");
  await customers.getByText("RAJ FOOTWEAR").click();
  await page.getByTestId("fs-product-search").fill("DJ5");
  await page.getByTestId("fs-product-results").getByText("DJ501").click();
  const sizes = page.getByTestId("size-qty-sheet");
  await sizes.getByRole("button", { name: "More BLACK size 6" }).click();
  await sizes.getByTestId("size-confirm").click();
  await page.getByTestId("fs-order-footer").getByRole("button", { name: "Save", exact: true }).click();

  await expect.poll(() => backend.calls.filter((c) => c.kind === "insert" && c.name === "sale_orders").length).toBe(1);
  const insert = backend.calls.find((c) => c.kind === "insert" && c.name === "sale_orders")!;
  const row = (Array.isArray(insert.body) ? insert.body[0] : insert.body) as Record<string, unknown>;
  expect(row.organization_id).toBe(shop2.id);
  expect(row.customer_id).toBe("c2");
});

test("a salesman of one shop sees no shop switch", async ({ page, backend }) => {
  addSecondShop(backend); // a member of two shops, Field Sales in one only
  backend.addRows("employees", [
    { id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "JAVED BHAI", field_sales_access: true, status: "active", deleted_at: null },
  ]).addRows("sale_orders", []).addRows("customers", []);
  await page.goto(`/${E2E_ORG_SLUG}/salesman`);
  await expect(page.getByTestId("fs-home")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("field-sales-app").getByText(`Field Sales · ${e2eOrganization.name}`)).toBeVisible();
  await expect(page.getByTestId("fs-switch-shop")).toHaveCount(0);
});

test("opening a shop without Field Sales offers the salesman's own shops", async ({ page, backend }) => {
  addSecondShop(backend);
  backend.addRows("employees", [
    { id: "e2", organization_id: shop2.id, user_id: E2E_USER_ID, employee_name: "JAVED BHAI", field_sales_access: true, status: "active", deleted_at: null },
  ]).addRows("sale_orders", []).addRows("customers", []);
  await page.goto(`/${E2E_ORG_SLUG}/salesman`);
  const offer = page.getByTestId("fs-no-access-shops");
  await expect(offer).toBeVisible({ timeout: 60_000 });
  await offer.getByRole("button", { name: "Open DEEJAY & SONS" }).click();
  await expect(page).toHaveURL(/\/deejay-sons\/salesman$/);
  await expect(page.getByTestId("fs-home")).toBeVisible({ timeout: 30_000 });
});
