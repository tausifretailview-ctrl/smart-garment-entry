import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Sale Bill lines view (Nov 2026): barcode wise (one line per barcode, the default) or size grid
 * (one row per article × colour, a qty column per size, like the Wholesale Size-wise invoice).
 */
const customer = { id: "cust-1", organization_id: E2E_ORG_ID, customer_name: "RAVI KUMAR", phone: "9876543210", opening_balance: 0, deleted_at: null };
const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "SHIRT-TEST-2", brand: "TRENZO", category: "SHIRT", style: null, color: "BLUE",
  hsn_code: "6205", gst_per: 18, uom: "NOS", product_type: "goods", status: "active", deleted_at: null,
};
const sizes = ["S", "M", "L", "XL"];
const variants = sizes.map((size, i) => ({
  id: `v-${size}`, product_id: "p1", organization_id: E2E_ORG_ID, size, color: "BLUE", barcode: `10000363${i}`,
  sale_price: 2650, mrp: 2650, pur_price: 1500, stock_qty: 20, active: true, deleted_at: null, products: product,
}));

async function scanAll(page: import("@playwright/test").Page, codes: string[]) {
  const scan = page.getByPlaceholder("Scan barcode...").filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  for (const code of codes) {
    await scan.fill(code);
    await scan.press("Enter");
    await expect(page.locator("tr", { hasText: code })).toHaveCount(1);
  }
}

test("switch to the size wise view: one row for the article, qty under each size, edit qty / rate, back to barcode wise", async ({ page, backend }) => {
  backend.addRows("customers", [customer]).addRows("products", [product]).addRows("product_variants", variants);
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
  await scanAll(page, ["100003630", "100003631", "100003633"]);

  const view = page.getByTestId("sale-lines-view").filter({ visible: true });
  await expect(view.getByRole("radio", { name: "Barcode wise" })).toHaveAttribute("aria-checked", "true");
  await view.getByRole("radio", { name: "Size wise" }).click();

  const grid = page.getByTestId("sale-size-grid").filter({ visible: true });
  await expect(grid).toBeVisible();
  await expect(grid.getByTestId("sale-size-grid-size")).toHaveText(["S", "M", "XL"]);
  const rows = grid.getByTestId("sale-size-grid-row");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("SHIRT-TEST-2");
  await expect(rows.first().getByTestId("sale-size-grid-row-qty")).toHaveText("3");
  await expect(rows.first().getByTestId("sale-size-grid-row-amount")).toHaveText("₹7,950.00");

  // 2 of size M.
  await grid.getByLabel("Qty SHIRT-TEST-2-TRENZO-SHIRT BLUE size M").fill("2");
  await expect(rows.first().getByTestId("sale-size-grid-row-qty")).toHaveText("4");
  await expect(grid.getByTestId("sale-size-grid-total")).toContainText("₹10,600.00");

  // A rate for every size of the row.
  await grid.getByLabel("Rate SHIRT-TEST-2-TRENZO-SHIRT BLUE").fill("2500");
  await expect(rows.first().getByTestId("sale-size-grid-row-amount")).toHaveText("₹10,000.00");
  await page.screenshot({ path: test.info().outputPath("sale-bill-size-grid.png") });

  // Back to barcode wise: the same lines, with the changes.
  await view.getByRole("radio", { name: "Barcode wise" }).click();
  await expect(grid).toHaveCount(0);
  const mLine = page.locator("tr", { hasText: "100003631" });
  await expect(mLine.locator("input.sale-qty-box")).toHaveValue("2");
  await expect(page.locator("tr", { hasText: "100003633" })).toContainText("2500");
});

test("Settings → Sale can open the bill size wise; removing a row takes off all its sizes", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = { sale_bill_lines_view: "size_grid" };
  backend.addRows("customers", [customer]).addRows("products", [product]).addRows("product_variants", variants);
  page.on("dialog", (d) => void d.accept());
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
  const view = page.getByTestId("sale-lines-view").filter({ visible: true });
  await expect(view.getByRole("radio", { name: "Size wise" })).toHaveAttribute("aria-checked", "true", { timeout: 60_000 });
  await expect(page.getByTestId("sale-size-grid-empty").filter({ visible: true })).toBeVisible();

  const scan = page.getByPlaceholder("Scan barcode...").filter({ visible: true });
  const grid = page.getByTestId("sale-size-grid").filter({ visible: true });
  // Scans go straight into the grid (the article's row counts them).
  for (const [i, code] of ["100003630", "100003632"].entries()) {
    await scan.fill(code);
    await scan.press("Enter");
    await expect(grid.getByTestId("sale-size-grid-row-qty")).toHaveText(String(i + 1));
  }
  await expect(grid.getByTestId("sale-size-grid-size")).toHaveText(["S", "L"]);
  await grid.getByRole("button", { name: "Remove SHIRT-TEST-2-TRENZO-SHIRT BLUE" }).click();
  await expect(page.getByTestId("sale-size-grid-empty").filter({ visible: true })).toBeVisible();
});

test("size columns stay narrow; many sizes scroll sideways with the product kept on the left", async ({ page, backend }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const many = Array.from({ length: 22 }, (_, i) => String(i + 1));
  const shoe = { ...product, id: "p2", product_name: "SHOES-SPARX", color: "BLACK", category: "SHOES" };
  const shoeVariants = many.map((size, i) => ({
    id: `s-${size}`, product_id: "p2", organization_id: E2E_ORG_ID, size, color: "BLACK", barcode: `2000${String(i).padStart(2, "0")}`,
    sale_price: 1000, mrp: 1000, pur_price: 600, stock_qty: 20, active: true, deleted_at: null, products: shoe,
  }));
  backend.tables.settings[0].sale_settings = { sale_bill_lines_view: "size_grid" };
  backend.addRows("customers", [customer]).addRows("products", [product, shoe]).addRows("product_variants", [...variants, ...shoeVariants]);
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
  const scan = page.getByPlaceholder("Scan barcode...").filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  const grid = page.getByTestId("sale-size-grid").filter({ visible: true });

  // Two sizes: narrow size columns, the product column takes the room; nothing to scroll.
  for (const [i, code] of ["100003630", "100003631"].entries()) {
    await scan.fill(code);
    await scan.press("Enter");
    await expect(grid.getByTestId("sale-size-grid-row-qty")).toHaveText(String(i + 1));
  }
  const scroller = page.locator(".sale-bill-lines-scroll").filter({ visible: true });
  for (const th of await grid.getByTestId("sale-size-grid-size").all()) {
    expect((await th.boundingBox())!.width).toBeLessThan(80);
  }
  expect(await scroller.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

  // 22 sizes of a shoe: the lines scroll sideways; # and Product stay in place.
  const shoeQty = grid.getByTestId("sale-size-grid-row").filter({ hasText: "SHOES-SPARX" }).getByTestId("sale-size-grid-row-qty");
  for (const [i, v] of shoeVariants.entries()) {
    await scan.fill(v.barcode);
    await scan.press("Enter");
    await expect(shoeQty).toHaveText(String(i + 1));
  }
  await expect(grid.getByTestId("sale-size-grid-size")).toHaveCount(24); // S, M + 1–22
  expect(await scroller.evaluate((el) => el.scrollWidth > el.clientWidth + 50)).toBe(true);
  const productCell = grid.getByTestId("sale-size-grid-row").filter({ hasText: "SHOES-SPARX" }).locator("td").nth(1);
  const before = (await productCell.boundingBox())!.x;
  await scroller.evaluate((el) => (el.scrollLeft = el.scrollWidth));
  await expect.poll(async () => (await productCell.boundingBox())!.x).toBe(before);
  await page.screenshot({ path: test.info().outputPath("sale-size-grid-scrolled.png") });
});
