import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * DEEJAY & SONS (Dec 2026): HASLEY ADV NAVY/RED has sizes 6–10 at two MRPs and sizes 11–12 at a
 * third. The size sheet showed "6X10" twice with each MRP and rate. With Settings → Field Sales
 * "size groups only, no MRP or rate", the sheet shows one section per size group, a size at two
 * MRPs is one box, and no price is shown; each piece still books at its own lot's rate.
 */
const customer = { id: "c1", organization_id: E2E_ORG_ID, customer_name: "RAJ FOOTWEAR", phone: "9822012345", address: "Main Road", opening_balance: 0, deleted_at: null, status: "active" };
const product = {
  id: "p-hasley", organization_id: E2E_ORG_ID, product_name: "HASLEY ADV", brand: "CAMPUS", category: "GENTS SPORTS SHOES", style: "GENTS",
  color: "NAVY/RED", gst_per: 5, image_url: null, product_type: "goods", status: "active", deleted_at: null, size_group_id: "g-610", default_sale_price: 841.67,
};
const v = (id: string, size: string, rate: number, mrp: number, stock: number) => ({
  id, product_id: product.id, organization_id: E2E_ORG_ID, size, color: "NAVY/RED", barcode: `b-${id}`,
  sale_price: rate, mrp, pur_price: 600, stock_qty: stock, active: true, deleted_at: null, products: product,
});
const variants = [
  v("a6", "6", 841.67, 1499, 12), v("a9", "9", 841.67, 1499, 29), v("a10", "10", 841.67, 1499, 39),
  v("b6", "6", 909.35, 1399, 1), v("b7", "7", 909.35, 1399, 45), v("b8", "8", 909.35, 1399, 29), v("b9", "9", 909.35, 1399, 4),
  v("c11", "11", 1006.85, 1549, 2), v("c12", "12", 1006.85, 1549, 3),
];

test.use({ viewport: { width: 360, height: 760 } });

test("Field Sales size sheet by size group only: no prices, a size at two MRPs is one box", async ({ page, backend }) => {
  Object.assign(backend.tables.settings[0], { sale_settings: { field_sales_size_sheet_by_group: true } });
  backend
    .addRows("employees", [{ id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "JAVED BHAI", field_sales_access: true, status: "active", deleted_at: null }])
    .addRows("customers", [customer]).addRows("sale_orders", []).addRows("sale_order_items", [])
    .addRows("size_groups", [
      { id: "g-610", organization_id: E2E_ORG_ID, group_name: "6X10", sizes: ["6", "7", "8", "9", "10"], created_at: "2026-01-01T00:00:00Z" },
      { id: "g-1114", organization_id: E2E_ORG_ID, group_name: "11X14", sizes: ["11", "12", "13", "14"], created_at: "2026-01-01T00:00:00Z" },
    ])
    .addRows("products", [product]).addRows("product_variants", variants);
  backend.onRpc("peek_sale_order_number", () => "SO/26-27/1");
  backend.onRpc("generate_sale_order_number", () => "SO/26-27/1");

  await page.goto(`/${E2E_ORG_SLUG}/salesman`);
  await expect(page.getByTestId("fs-home")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("fs-nav-new-order").click();
  await page.getByTestId("fs-customer-card").click();
  const customers = page.getByTestId("fs-customer-sheet");
  await customers.getByPlaceholder("Name or phone number").fill("RAJ");
  await customers.getByText("RAJ FOOTWEAR").click();

  await page.getByTestId("fs-product-search").fill("HASLEY");
  await page.getByTestId("fs-product-results").getByText("HASLEY ADV").first().click();

  const sheet = page.getByTestId("size-qty-sheet");
  const sections = sheet.getByTestId("size-lot-section");
  await expect(sections).toHaveCount(2);
  await expect(sections.nth(0).getByTestId("size-lot-label")).toHaveText("6X10");
  // Sizes 11 and 12 are not in 6X10: they go to 11X14.
  await expect(sections.nth(1).getByTestId("size-lot-label")).toHaveText("11X14");
  // 6-12, plus 13 and 14 of 11X14 that have no size line yet (shown as No stock).
  await expect(sheet.getByTestId("size-box")).toHaveCount(9);
  await expect(sections.nth(1).getByTestId("size-box").filter({ hasText: "13" })).toContainText("No stock");
  await expect(sheet.getByTestId("size-lot-price")).toHaveCount(0);
  await expect(sheet).not.toContainText("MRP");
  await expect(sheet).not.toContainText("₹");
  const six = sections.nth(0).getByTestId("size-box").first();
  await expect(six).toContainText("6");
  await expect(six).toContainText("13 left"); // 12 + 1

  // 14 of size 6: each lot up to its stock (12 + 1), the extra piece on the cheaper lot.
  await sections.nth(0).getByLabel("Quantity NAVY/RED size 6").fill("14");
  await sections.nth(1).getByRole("button", { name: "+1 each size" }).click();
  await expect(sheet.getByTestId("size-total-qty")).toHaveText("16 pcs");
  await sheet.getByTestId("size-confirm").click();

  await page.getByTestId("fs-order-footer").getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => backend.calls.filter((c) => c.kind === "insert" && c.name === "sale_order_items").length).toBe(1);
  const lines = backend.calls.find((c) => c.kind === "insert" && c.name === "sale_order_items")!.body as Array<Record<string, unknown>>;
  expect(lines.map((l) => [l.variant_id, l.order_qty, l.unit_price])).toEqual(
    expect.arrayContaining([["a6", 13, 841.67], ["b6", 1, 909.35], ["c11", 1, 1006.85], ["c12", 1, 1006.85]]),
  );
  expect(lines).toHaveLength(4);
});
