import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Sale Order size window (Tausif, 29 Dec 2026): the compact colour × size window of the Sale Bill,
 * with + Size / + Colour; the lines have no BOX / UOM columns.
 */
const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "SHIRT", brand: "TRENZO", category: "SHIRT", style: null, color: "",
  hsn_code: "6205", gst_per: 18, uom: "NOS", product_type: "goods", status: "active", deleted_at: null, size_group_id: null,
};
const sizes = ["S", "M", "L", "XL", "XXL"];
const variants = sizes.map((size, i) => ({
  id: `v-${size}`, product_id: "p1", organization_id: E2E_ORG_ID, size, color: "", barcode: `20000363${i}`,
  sale_price: 650, mrp: 900, pur_price: 400, stock_qty: [63, 5, 4, 2, 4][i], active: true, deleted_at: null, products: product,
}));

test("picking a product opens the Sale Bill style size window; qty goes on the order; no BOX / UOM columns", async ({ page, backend }) => {
  backend.addRows("products", [product]).addRows("product_variants", variants);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(`/${E2E_ORG_SLUG}/sale-order-entry`);
  const search = page.getByPlaceholder("Search Products (No Stock Restriction)").filter({ visible: true });
  await expect(search).toBeVisible({ timeout: 60_000 });
  await search.click();
  await page.keyboard.type("SHIRT");
  await page.getByRole("option").first().click({ timeout: 30_000 });

  const dlg = page.getByTestId("sale-matrix-dialog");
  await expect(dlg).toBeVisible({ timeout: 30_000 });
  await expect(dlg).toContainText("SHIRT");
  await expect(dlg.getByTestId("sale-matrix-stock")).toHaveText(["Stk 63", "Stk 5", "Stk 4", "Stk 2", "Stk 4"]);
  await dlg.getByLabel("— size S qty").fill("3");
  await dlg.getByLabel("— size M qty").fill("2");
  await page.screenshot({ path: test.info().outputPath("sale-order-size-window.png") });
  await dlg.getByTestId("sale-matrix-confirm").click();
  await expect(dlg).toHaveCount(0);

  const lines = page.locator("table.sale-order-lines");
  await expect(lines.locator("thead th")).not.toContainText(["Box"]);
  await expect(lines.locator("thead")).not.toContainText("UOM");
  await expect(lines.locator("thead")).not.toContainText("Box");
  await expect(lines.locator("tbody tr", { hasText: "200003630" })).toHaveCount(1);
  await expect(lines.locator("tbody tr", { hasText: "200003631" })).toHaveCount(1);
  await page.screenshot({ path: test.info().outputPath("sale-order-lines.png") });
});
