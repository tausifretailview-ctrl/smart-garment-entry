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
  // Close × is white on the dark header (Tausif, 29 Dec 2026: "window close sign not show").
  const close = dlg.getByRole("button", { name: "Close" });
  await expect(close).toBeVisible();
  await expect(close).toHaveCSS("color", "rgb(255, 255, 255)");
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

test("7 sizes × 5 colours: Stk and R (reserved) on one line under each box, window fits a 1366 screen", async ({ page, backend }) => {
  const art = { ...product, id: "p7", product_name: "PUL61", gst_per: 5, hsn_code: "64029990" };
  const colours = ["RED", "BK", "NAVY", "MR", "BLUE"];
  const sz = ["3", "4", "5", "6", "7", "8", "9"];
  const rows = colours.flatMap((c, ci) =>
    sz.map((s, si) => ({
      id: `v7-${c}-${s}`, product_id: "p7", organization_id: E2E_ORG_ID, size: s, color: c, barcode: `3000${ci}${si}`,
      sale_price: 216.65, mrp: ci === 0 ? 259.5 : 309.5, pur_price: 150, stock_qty: (ci * 7 + si * 3) % 29, active: true, deleted_at: null, products: art,
    })),
  );
  const reserved = rows.filter((_, i) => i % 3 !== 2).map((r, i) => ({
    id: `soi-${i}`, variant_id: r.id, order_id: `o-${i}`, pending_qty: 10 + ((i * 37) % 270), deleted_at: null,
    sale_orders: { order_number: `SO/${i}`, customer_name: "SHOP", status: "pending", deleted_at: null, organization_id: E2E_ORG_ID },
  }));
  backend.addRows("products", [art]).addRows("product_variants", rows).addRows("sale_order_items", reserved);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(`/${E2E_ORG_SLUG}/sale-order-entry`);
  const search = page.getByPlaceholder("Search Products (No Stock Restriction)").filter({ visible: true });
  await expect(search).toBeVisible({ timeout: 60_000 });
  await search.click();
  await page.keyboard.type("PUL61");
  await page.getByRole("option").first().click({ timeout: 30_000 });

  const dlg = page.getByTestId("sale-matrix-dialog");
  await expect(dlg).toBeVisible({ timeout: 30_000 });
  await expect(dlg.getByTestId("sale-matrix-reserved").first()).toBeVisible();
  // Stk and R share one line.
  const stk = await dlg.getByTestId("sale-matrix-stock").first().boundingBox();
  const res = await dlg.getByTestId("sale-matrix-reserved").first().boundingBox();
  expect(Math.abs((stk!.y + stk!.height / 2) - (res!.y + res!.height / 2))).toBeLessThan(4);
  const box = await dlg.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(1366);
  await page.screenshot({ path: test.info().outputPath("sale-order-size-window-7x5.png") });
});
