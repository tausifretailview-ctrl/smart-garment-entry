import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, type MockBackend } from "./support/mockBackend";

/**
 * Patel R Choice (Dec 2026): Reports → Products Sold, like their old software's report — each
 * shop's products under their category with MRP value, net, saving %, cost, actual margin % and
 * supplier margin %, and a one-line-per-shop summary for the owner of several shops.
 */
const SHOP_B = "33333333-3333-4333-8333-333333333333";
const at = (h: number) => {
  const d = new Date();
  d.setHours(h, 0, 0, 0);
  return d.toISOString();
};
const sale = (id: string, org: string, no: string) => ({
  id, organization_id: org, sale_number: no, sale_type: "pos", sale_date: at(11), created_at: at(11),
  customer_name: "Walk-in", payment_method: "cash", payment_status: "completed", is_cancelled: false,
  deleted_at: null, gross_amount: 0, discount_amount: 0, flat_discount_amount: 0, points_redeemed_amount: 0,
  sale_return_adjust: 0,
});
const item = (id: string, saleId: string, productId: string, variantId: string, name: string, qty: number, mrp: number, net: number) => ({
  id, sale_id: saleId, product_id: productId, variant_id: variantId, product_name: name, quantity: qty, mrp,
  unit_price: net / qty, line_total: net, net_after_discount: net, discount_percent: 0, discount_share: 0,
  round_off_share: 0, gst_percent: 5, is_dc_item: false, barcode: `BC-${variantId}`, size: "40", color: null,
  salesman: null, hsn_code: null, deleted_at: null,
});

function setup(backend: MockBackend) {
  backend.honourInFilters("sale_items", "sale_return_items");
  backend.onRpc("get_sibling_shops", () => [{ id: SHOP_B, name: "PRCL", slug: "patel-r-choice-prcl" }]);
  backend
    .addRows("sales", [sale("sa1", E2E_ORG_ID, "POS/26-27/7"), sale("sb1", SHOP_B, "POS/26-27/41")])
    .addRows("sale_items", [
      // Old software's line: MRP 3,696 · net 3,597 · cost 2,301.08 → 2.68 / 36.03 / 37.74 %.
      item("l1", "sa1", "p1", "v1", "JOHN PHILIPS", 4, 924, 3597),
      item("l2", "sa1", "p2", "v2", "ALLEN JEANS", 1, 1999, 1799),
      item("l3", "sb1", "p1", "v3", "JOHN PHILIPS", 1, 924, 924),
    ])
    .addRows("sale_returns", [])
    .addRows("purchase_items", [])
    .addRows("product_variants", [
      { id: "v1", organization_id: E2E_ORG_ID, product_id: "p1", pur_price: 575.27, mrp: 924 },
      // No purchase cost on record: counted as 0 and marked *.
      { id: "v2", organization_id: E2E_ORG_ID, product_id: "p2", pur_price: 0, mrp: 1999 },
      { id: "v3", organization_id: SHOP_B, product_id: "p1", pur_price: 600, mrp: 924 },
    ])
    .addRows("products", [
      { id: "p1", product_name: "JOHN PHILIPS", brand: "JOHN PHILIPS", category: "SHIRT", style: "JP-101", product_type: "goods" },
      { id: "p2", product_name: "ALLEN JEANS", brand: "ALLEN SOLLY", category: "JEANS", style: null, product_type: "goods" },
    ]);
}

test("Products Sold: this shop by category, then all shops with a shop summary, search and Excel", async ({ page, backend }) => {
  setup(backend);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/products-sold`);
  const view = page.getByTestId("products-sold-page").filter({ visible: true });
  const rows = view.getByTestId("products-sold-row");
  await expect(rows).toHaveCount(2, { timeout: 60_000 });

  // Categories A–Z; the product's style is its code, else the barcode.
  await expect(view.getByTestId("products-sold-group")).toHaveText(["JEANS", "SHIRT"]);
  await expect(rows.nth(0)).toContainText("ALLEN JEANS");
  await expect(rows.nth(0)).toContainText("BC-v2");
  await expect(rows.nth(0)).toContainText("*");
  const john = rows.nth(1);
  for (const text of ["JP-101", "3,696.00", "3,597.00", "99.00", "2.68", "2,301.08", "36.03", "37.74"]) {
    await expect(john).toContainText(text);
  }
  await expect(view.getByTestId("products-sold-shop-total")).toContainText("5,396.00");
  await expect(view.getByTestId("products-sold-shop-summary")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("products-sold-this-shop.png") });

  // All shops: one summary line per shop and the grand total, then each shop's products.
  await view.getByTestId("products-sold-shops").click();
  await page.getByRole("option", { name: "All shops (2)" }).click();
  const summary = view.getByTestId("products-sold-shop-summary");
  await expect(summary).toHaveCount(2);
  await expect(summary.nth(0)).toContainText("5,396.00");
  await expect(summary.nth(1)).toContainText("PRCL");
  await expect(summary.nth(1)).toContainText("924.00");
  await expect(view.getByTestId("products-sold-grand-total")).toContainText("6,320.00");
  await expect(rows).toHaveCount(3);
  await page.screenshot({ path: test.info().outputPath("products-sold-all-shops.png") });

  // Search keeps matching products in every shop.
  await view.getByTestId("products-sold-search").fill("philips");
  await expect(rows).toHaveCount(2);
  await expect(view.getByTestId("products-sold-grand-total")).toContainText("4,521.00");
  await view.getByTestId("products-sold-search").fill("");

  // Group by brand.
  await view.getByTestId("products-sold-group-by").click();
  await page.getByRole("option", { name: "By brand" }).click();
  await expect(view.getByTestId("products-sold-group").first()).toHaveText("ALLEN SOLLY");

  // Excel.
  const download = page.waitForEvent("download");
  await view.getByTestId("products-sold-excel").click();
  expect((await download).suggestedFilename()).toMatch(/^products-sold-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.xlsx$/);
});
