import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Sale Bill → Size wise view with a Sale Order No. picked (Dec 2026): each size shows the
 * ordered quantity ("of 6"), green when the bill matches the order and red when not; a size the
 * order has but the bill not yet shows "0 of 4"; Qty and Total show billed / ordered.
 */
const customer = { id: "cust-1", organization_id: E2E_ORG_ID, customer_name: "MILAN SHOES", phone: "9820567827", opening_balance: 0, deleted_at: null };
const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "MR50", brand: "A WALK", category: "SHOES", style: null, color: "BK",
  hsn_code: "6403", gst_per: 5, uom: "NOS", product_type: "goods", status: "active", deleted_at: null,
};
const variant = (id: string, size: string, barcode: string) => ({
  id, product_id: "p1", organization_id: E2E_ORG_ID, size, color: "BK", barcode, sale_price: 499, mrp: 699, pur_price: 300,
  stock_qty: 20, active: true, deleted_at: null, products: product,
});
const order = {
  id: "so-1", organization_id: E2E_ORG_ID, order_number: "SO/26-27/2017", order_date: "2026-11-25", customer_id: "cust-1",
  customer_name: "MILAN SHOES", customer_phone: "9820567827", net_amount: 7485, gross_amount: 7485, gst_amount: 0,
  salesman: "RAJU", status: "pending", deleted_at: null, created_at: "2026-11-25T09:00:00Z", sale_order_items: [],
};
const orderLine = (id: string, variantId: string, size: string, barcode: string, qty: number, extra: Record<string, unknown> = {}) => ({
  id, order_id: "so-1", variant_id: variantId, product_id: "p1", product_name: "MR50", barcode, size, color: "BK",
  order_qty: qty, fulfilled_qty: 0, pending_qty: qty, deleted_at: null, ...extra,
});

test("size wise view: ordered qty per size, green when matching, red when not", async ({ page, backend }) => {
  backend
    .addRows("customers", [customer])
    .addRows("products", [product])
    .addRows("product_variants", [variant("v8", "8", "200008"), variant("v9", "9", "200009"), variant("v10", "10", "200010")])
    .addRows("employees", [{ id: "e1", organization_id: E2E_ORG_ID, employee_name: "RAJU", status: "active", deleted_at: null }])
    .addRows("sale_orders", [order])
    .addRows("sale_order_items", [
      orderLine("o8", "v8", "8", "200008", 2),
      orderLine("o9", "v9", "9", "200009", 3),
      orderLine("o10", "v10", "10", "200010", 4),
      // Another article of the order, not on the bill at all.
      orderLine("ox", "w7", "7", "300007", 5, { product_id: "p2", product_name: "MR60", color: "TAN" }),
    ]);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
  const scan = page.getByPlaceholder("Scan barcode...").filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  await page.getByRole("combobox").filter({ hasText: /Search customer by name, phone/ }).click();
  await page.getByPlaceholder("Search by name, phone, email...").fill("MILAN");
  await page.getByRole("option", { name: /MILAN SHOES/ }).click();
  await page.getByTestId("sale-bill-order-no").click();
  await page.getByRole("option", { name: /SO\/26-27\/2017/ }).click();

  // Size 8 twice (as ordered), size 9 once (short); size 10 not scanned. Each scan finishes
  // before the next (as a cashier's scanner does; a scan typed during a lookup is not queued).
  const scanOne = async (code: string, qty: string) => {
    await scan.fill(code);
    await scan.press("Enter");
    await expect(page.locator("tr", { hasText: code }).locator("input.sale-qty-box")).toHaveValue(qty);
  };
  await scanOne("200008", "1");
  await scanOne("200008", "2");
  await scanOne("200009", "1");

  await page.getByTestId("sale-lines-view").filter({ visible: true }).getByRole("radio", { name: "Size wise" }).click();
  const grid = page.getByTestId("sale-size-grid").filter({ visible: true });
  await expect(grid).toBeVisible();
  // Size 10 has a column although no line has it yet.
  await expect(grid.getByTestId("sale-size-grid-size")).toHaveText(["8", "9", "10"]);

  const cell = (size: string) => grid.getByTestId(`sale-size-grid-cell-${size}`).first();
  await expect(cell("8")).toHaveAttribute("data-order-tone", "match");
  await expect(cell("8").getByTestId("sale-size-grid-order-note")).toHaveText("of 2");
  await expect(cell("9")).toHaveAttribute("data-order-tone", "short");
  await expect(cell("9").getByTestId("sale-size-grid-order-note")).toHaveText("of 3");
  await expect(cell("9")).toHaveAttribute("title", "Ordered 3 · billed 1 · 2 short");
  await expect(cell("10")).toHaveAttribute("data-order-tone", "short");
  await expect(cell("10")).toContainText("0");
  await expect(cell("10").getByTestId("sale-size-grid-order-note")).toHaveText("of 4");

  const row = grid.getByTestId("sale-size-grid-row").first();
  await expect(row.getByTestId("sale-size-grid-row-qty")).toHaveText("3/9");
  await expect(row.getByTestId("sale-size-grid-row-qty")).toHaveClass(/bg-red-600/);
  await expect(grid.getByTestId("sale-size-grid-order-missing")).toContainText("MR60 TAN (7×5)");
  await expect(grid.getByTestId("sale-size-grid-total-qty")).toHaveText("3/14");
  await page.screenshot({ path: test.info().outputPath("size-grid-order-qty.png") });

  // Size 9 raised to the order's 3: green.
  await grid.getByLabel(/^Qty MR50.* size 9$/).fill("3");
  await expect(cell("9")).toHaveAttribute("data-order-tone", "match");
  await expect(row.getByTestId("sale-size-grid-row-qty")).toHaveText("5/9");
  // Above the order: red again.
  await grid.getByLabel(/^Qty MR50.* size 8$/).fill("4");
  await expect(cell("8")).toHaveAttribute("data-order-tone", "extra");
  await expect(cell("8")).toHaveAttribute("title", "Ordered 2 · billed 4 · 2 extra");
});

test("size wise view without a sale order: no order marks", async ({ page, backend }) => {
  backend.addRows("customers", [customer]).addRows("products", [product]).addRows("product_variants", [variant("v8", "8", "200008")]);
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
  const scan = page.getByPlaceholder("Scan barcode...").filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  await scan.fill("200008");
  await scan.press("Enter");
  await expect(page.locator("tr", { hasText: "200008" })).toHaveCount(1);
  await page.getByTestId("sale-lines-view").filter({ visible: true }).getByRole("radio", { name: "Size wise" }).click();
  const grid = page.getByTestId("sale-size-grid").filter({ visible: true });
  await expect(grid.getByTestId("sale-size-grid-row-qty")).toHaveText("1");
  await expect(grid.getByTestId("sale-size-grid-order-note")).toHaveCount(0);
  await expect(grid.getByTestId("sale-size-grid-cell-8")).not.toHaveAttribute("data-order-tone");
});

test("barcode wise view: the QTY box is green when the order's quantity is billed, red when not", async ({ page, backend }) => {
  backend
    .addRows("customers", [customer])
    .addRows("products", [product, { ...product, id: "p3", product_name: "CAP" }])
    .addRows("product_variants", [
      variant("v8", "8", "200008"),
      variant("v9", "9", "200009"),
      { ...variant("c1", "FREE", "500001"), product_id: "p3", products: { ...product, id: "p3", product_name: "CAP" } },
    ])
    .addRows("employees", [{ id: "e1", organization_id: E2E_ORG_ID, employee_name: "RAJU", status: "active", deleted_at: null }])
    .addRows("sale_orders", [order])
    .addRows("sale_order_items", [orderLine("o8", "v8", "8", "200008", 2), orderLine("o9", "v9", "9", "200009", 3)]);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
  const scan = page.getByPlaceholder("Scan barcode...").filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  await page.getByRole("combobox").filter({ hasText: /Search customer by name, phone/ }).click();
  await page.getByPlaceholder("Search by name, phone, email...").fill("MILAN");
  await page.getByRole("option", { name: /MILAN SHOES/ }).click();
  await page.getByTestId("sale-bill-order-no").click();
  await page.getByRole("option", { name: /SO\/26-27\/2017/ }).click();

  for (const code of ["200008", "200009", "500001"]) {
    await scan.fill(code);
    await scan.press("Enter");
    await expect(page.locator("tr", { hasText: code })).toHaveCount(1);
  }
  const qtyCell = (code: string) => page.locator("tr", { hasText: code }).locator("td.sale-col-qty");
  const qtyBox = (code: string) => page.locator("tr", { hasText: code }).locator("input.sale-qty-box");

  // Size 8: 1 of 2 → red; size 9: 1 of 3 → red; CAP is not in the order → red.
  await expect(qtyCell("200008")).toHaveAttribute("data-order-tone", "short");
  await expect(qtyBox("200008")).toHaveClass(/bg-red-50/);
  await expect(qtyCell("500001")).toHaveAttribute("data-order-tone", "extra");
  await expect(page.locator("tr", { hasText: "500001" }).getByTestId("sale-line-order-qty")).toContainText("no order");

  // Size 8 raised to the order's 2: green, and the ORDER QTY cell says "matches" in green.
  await qtyBox("200008").fill("2");
  await qtyBox("200008").press("Tab");
  await expect(qtyCell("200008")).toHaveAttribute("data-order-tone", "match");
  await expect(qtyBox("200008")).toHaveClass(/bg-emerald-50/);
  const orderCell = page.locator("tr", { hasText: "200008" }).getByTestId("sale-line-order-qty");
  await expect(orderCell).toContainText("matches");
  await expect(orderCell.getByText("matches")).toHaveClass(/text-emerald-600/);
  // Size 9 is still short: red, and its note is red too.
  await expect(page.locator("tr", { hasText: "200009" }).getByTestId("sale-line-order-qty").getByText("2 short")).toHaveClass(/text-red-600/);
  await page.screenshot({ path: test.info().outputPath("barcode-view-order-colours.png") });
});
