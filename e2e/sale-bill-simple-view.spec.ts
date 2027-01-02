import { test, expect } from "./support/test";
import type { Page } from "@playwright/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, e2eOrganization } from "./support/mockBackend";

/**
 * Sale Bill (Tausif, 1 Jan 2027): company name before Home, Simple view sizes as "6/1, 7/2"
 * text, MRP − Rate column, and the line being worked on shaded end to end in every view.
 */
const customer = { id: "cust-1", organization_id: E2E_ORG_ID, customer_name: "INFINITY SHOES PMT CHOWK", phone: "9852631478", opening_balance: 0, deleted_at: null };
const ARTICLES = [
  { id: "p1", name: "CAMP RIDDERR", mrp: 1499, rate: 927.94, sizes: { "BT.GRN/BLK": { 10: 1 }, "D.GREY/BLK": { 6: 1, 7: 1, 8: 1, 9: 2, 10: 1 }, "N.NAVY/RED": { 6: 1, 7: 1, 8: 12, 9: 1, 10: 1 } } },
  { id: "p2", name: "6016023-WOODLAND", mrp: 2995, rate: 1979.7, sizes: { CAMEL: { 41: 1, 42: 1, 43: 1 } } },
  { id: "p3", name: "HAMLEY-DHL", mrp: 190, rate: 123.5, sizes: { BLUE: { 5: 2, 6: 2, 7: 2, 8: 2, 9: 2 } } },
] as { id: string; name: string; mrp: number; rate: number; sizes: Record<string, Record<string, number>> }[];

const products: Record<string, unknown>[] = [], variants: Record<string, unknown>[] = [], items: Record<string, unknown>[] = [];
for (const a of ARTICLES) {
  const product = { id: a.id, organization_id: E2E_ORG_ID, product_name: a.name, brand: null, category: "SHOES", style: null, color: null, hsn_code: "6403", gst_per: 5, uom: "NOS", product_type: "goods", status: "active", deleted_at: null };
  products.push(product);
  for (const [color, sizes] of Object.entries(a.sizes)) for (const [size, qty] of Object.entries(sizes)) {
    const id = `${a.id}-${color}-${size}`, barcode = String(700000 + variants.length);
    variants.push({ id, product_id: a.id, organization_id: E2E_ORG_ID, size, color, barcode, sale_price: a.rate, mrp: a.mrp, pur_price: 100, stock_qty: 50, active: true, deleted_at: null, products: product });
    items.push({ id: `si-${id}`, sale_id: "sale-1", product_id: a.id, variant_id: id, product_name: a.name, size, barcode, color, quantity: qty, unit_price: a.rate, mrp: a.mrp, discount_percent: 0, gst_percent: 5, line_total: a.rate * qty, hsn_code: "6403", discount_share: 0, deleted_at: null });
  }
}
const sale = {
  id: "sale-1", organization_id: E2E_ORG_ID, sale_number: "INV/26-27/2052", sale_type: "invoice", sale_date: new Date().toISOString(),
  customer_id: "cust-1", customer_name: customer.customer_name, customer_phone: customer.phone, gross_amount: 20000, discount_amount: 0,
  flat_discount_amount: 0, flat_discount_percent: 0, other_charges: 0, round_off: 0, net_amount: 20000, paid_amount: 0,
  payment_status: "pending", payment_method: "pay_later", deleted_at: null, is_cancelled: false, sale_items: items,
};
const PINK = "rgb(249, 168, 212)";

for (const width of [1366, 1600, 1820]) {
  test(`company name, 6/1 sizes, MRP diff and shaded line at ${width}px`, async ({ page, backend }) => {
    Object.assign(backend.tables.settings[0], { sale_settings: { sale_bill_lines_view: "simple" } });
    backend.addRows("customers", [customer]).addRows("products", products).addRows("product_variants", variants).addRows("sales", [sale]);
    await page.setViewportSize({ width, height: 768 });
    await page.goto(`/${E2E_ORG_SLUG}/sales-invoice-dashboard`);
    await page.waitForLoadState("networkidle");
    await page.evaluate((url) => {
      window.history.pushState({ usr: { editInvoiceId: "sale-1" }, key: "e2e", idx: 1 }, "", url);
      window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
    }, `/${E2E_ORG_SLUG}/sales-invoice`);
    const row = page.getByTestId("sale-simple-row").filter({ hasText: "WOODLAND" });
    await expect(row).toBeVisible({ timeout: 60_000 });

    // Company name sits just before Home, and the top bar still fits the screen.
    const company = page.getByTestId("sale-shortcut-company").filter({ visible: true });
    await expect(company).toHaveText(String(e2eOrganization.name));
    const home = (await page.getByTestId("sale-shortcut-home").filter({ visible: true }).boundingBox())!;
    const companyBox = (await company.boundingBox())!;
    expect(companyBox.x + companyBox.width).toBeLessThanOrEqual(home.x);
    const print = (await page.locator(".entry-page-header-actions").filter({ visible: true }).boundingBox())!;
    expect(print.x + print.width).toBeLessThanOrEqual(width);

    // ... and the bill number beside it is not covered.
    const no = (await page.locator("header, .entry-page-header").filter({ visible: true }).getByText("INV/26-27/2052").first().boundingBox())!;
    expect(no.x + no.width).toBeLessThanOrEqual(companyBox.x);

    await expect(row.getByTestId("sale-simple-row-mrp-diff")).toHaveText("33.9%");

    // A two digit qty is not cut off.
    const qty12 = page.getByLabel("Qty CAMP RIDDERR N.NAVY/RED size 8");
    await expect(qty12).toHaveValue("12");
    expect(await qty12.evaluate((el: HTMLInputElement) => el.scrollWidth <= el.clientWidth)).toBe(true);

    // Text-sized lines, not input boxes.
    expect((await page.getByTestId("sale-simple-colour").first().boundingBox())!.height).toBeLessThan(width < 1500 ? 76 : 40);

    await row.getByTestId("sale-simple-row-amount").click();
    await expect(row).toHaveCSS("background-color", PINK);
    await page.mouse.move(5, 400);
    await page.screenshot({ path: test.info().outputPath(`simple-${width}.png`) });

    // Up / Down arrow keys move the pink line, one line at a time, and stop at the ends.
    const rows = page.getByTestId("sale-simple-row");
    const pinkRow = (at: number) => expect(rows.nth(at)).toHaveAttribute("data-row-selected", "true");
    await pinkRow(1);
    await page.keyboard.press("ArrowDown");
    await pinkRow(2);
    await page.keyboard.press("ArrowDown");
    await pinkRow(2);
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await pinkRow(0);
    await expect(page.locator('tr[data-row-selected="true"]')).toHaveCount(1);
    // From the empty scan box the colour moves and the cursor stays for the next scan.
    const scan = page.getByPlaceholder("Scan barcode...").filter({ visible: true });
    await scan.click();
    await page.keyboard.press("ArrowDown");
    await pinkRow(1);
    await expect(scan).toBeFocused();
    // In a qty / rate box the value does not change; the cursor goes to the next line's box.
    await page.getByLabel("Qty 6016023-WOODLAND CAMEL size 41").click();
    await page.keyboard.press("ArrowUp");
    await pinkRow(0);
    await expect(page.getByLabel("Qty 6016023-WOODLAND CAMEL size 41")).toHaveValue("1");
    await expect(page.getByLabel("Qty HAMLEY-DHL BLUE size 5")).toBeFocused();
    await page.getByLabel("Rate HAMLEY-DHL").click();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByLabel("Rate 6016023-WOODLAND")).toBeFocused();
    await expect(page.getByLabel("Rate HAMLEY-DHL")).toHaveValue("123.5");

    // Dividing lines between colour and sizes stand under each other.
    const lefts = await page.getByTestId("sale-simple-sizes").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
    expect(new Set(lefts).size).toBe(1);

    // Qty is still typed in place.
    await page.getByLabel("Qty 6016023-WOODLAND CAMEL size 41").fill("3");
    await expect(row.getByTestId("sale-simple-row-qty")).toHaveText("5");

    const views = page.getByTestId("sale-lines-view").filter({ visible: true });
    // Simple chosen in Settings: no Size wise button (Tausif, 1 Jan 2027).
    await expect(views.getByRole("radio")).toHaveText(["Barcode wise", "Simple"]);
    await views.getByRole("radio", { name: "Barcode wise" }).click();
    const line = page.locator("tr[data-line-barcode]").filter({ hasText: "WOODLAND" }).first();
    await line.locator("td").first().click();
    await expect(line).toHaveCSS("background-color", PINK);
    await page.mouse.move(5, 400);
    await page.screenshot({ path: test.info().outputPath(`barcode-${width}.png`) });
  });
}

/** Cells and boxes whose text does not fit (shown cut off). */
const cutOff = (page: Page) =>
  page.locator("table:visible th, table:visible td, table:visible input, .sale-bill-details-section input, [data-testid='sale-bill-footer'] input").evaluateAll((els) =>
    els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => `${el.tagName} ${(el as HTMLInputElement).value ?? el.textContent} ${el.scrollWidth}>${el.clientWidth}`),
  );

test("bigger text at 1820px (zoomed out shop screen): nothing cut off, big amounts too", async ({ page, backend }) => {
  Object.assign(backend.tables.settings[0], { sale_settings: { sale_bill_lines_view: "simple" } });
  const big = { ...products[0], id: "p9", product_name: "1033111Y15-RED CHIEF" };
  const bigVariant = { ...variants[0], id: "v9", product_id: "p9", barcode: "790009", color: "N.NAVY/RED", size: "10", mrp: 12995, sale_price: 10642.95, products: big };
  const bigItem = { ...items[0], id: "si-9", product_id: "p9", variant_id: "v9", product_name: big.product_name, barcode: "790009", color: "N.NAVY/RED", size: "10", mrp: 12995, unit_price: 10642.95, quantity: 24, gst_percent: 18, discount_percent: 12.55, line_total: 223373.8 };
  backend.addRows("customers", [customer]).addRows("products", [...products, big]).addRows("product_variants", [...variants, bigVariant]).addRows("sales", [{ ...sale, sale_items: [...items, bigItem] }]);
  await page.setViewportSize({ width: 1820, height: 825 });
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice-dashboard`);
  await page.waitForLoadState("networkidle");
  await page.evaluate((url) => {
    window.history.pushState({ usr: { editInvoiceId: "sale-1" }, key: "e2e", idx: 1 }, "", url);
    window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
  }, `/${E2E_ORG_SLUG}/sales-invoice`);
  const table = page.getByTestId("sale-simple-lines");
  await expect(table.getByTestId("sale-simple-row")).toHaveCount(4, { timeout: 60_000 });
  for (const cell of ["sale-simple-row-amount", "sale-simple-row-mrp-diff"]) {
    await expect(table.getByTestId(cell).first()).toHaveCSS("font-size", "19px");
  }
  await expect(table.getByLabel("Rate 1033111Y15-RED CHIEF")).toHaveCSS("font-size", "19px");
  // Colour and size / qty one step smaller than first built (Tausif, 2 Jan 2027).
  await expect(table.locator(".sale-simple-colour-name").first()).toHaveCSS("font-size", "19px");
  await expect(table.locator("input.sale-simple-qty").first()).toHaveCSS("font-size", "20px");
  expect.soft(await cutOff(page)).toEqual([]);
  await page.screenshot({ path: test.info().outputPath("big-simple.png") });
  const save = (await page.getByTestId("sale-bill-footer").getByRole("button", { name: /Save/ }).boundingBox())!;
  expect.soft(save.x + save.width).toBeLessThanOrEqual(1820);
  // The toolbar stays one row.
  expect.soft((await page.locator(".sale-bill-toolbar").filter({ visible: true }).boundingBox())!.height).toBeLessThan(80);
  await page.getByTestId("sale-lines-view").filter({ visible: true }).getByRole("radio", { name: "Barcode wise" }).click();
  await expect(page.locator('tr[data-line-barcode="790009"]')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("big-barcode.png") });
  expect.soft(await cutOff(page)).toEqual([]);
});

test("size wise view: shaded line follows the arrow keys", async ({ page, backend }) => {
  Object.assign(backend.tables.settings[0], { sale_settings: { sale_bill_lines_view: "size_grid" } });
  backend.addRows("customers", [customer]).addRows("products", products).addRows("product_variants", variants).addRows("sales", [sale]);
  await page.setViewportSize({ width: 1600, height: 768 });
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice-dashboard`);
  await page.waitForLoadState("networkidle");
  await page.evaluate((url) => {
    window.history.pushState({ usr: { editInvoiceId: "sale-1" }, key: "e2e", idx: 1 }, "", url);
    window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
  }, `/${E2E_ORG_SLUG}/sales-invoice`);
  const gridRow = page.getByTestId("sale-size-grid-row").filter({ hasText: "WOODLAND" });
  await gridRow.locator("td").nth(1).click();
  await expect(gridRow).toHaveCSS("background-color", PINK);
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("sale-size-grid-row").nth(2)).toHaveAttribute("data-row-selected", "true");
  await page.keyboard.press("ArrowUp");
  await page.mouse.move(5, 400);
  await page.screenshot({ path: test.info().outputPath(`size-wise.png`) });
  // Bigger text on the zoomed out shop screen: nothing cut off.
  await page.setViewportSize({ width: 1820, height: 825 });
  await expect(gridRow.locator("td").nth(1)).toHaveCSS("font-size", "19px");
  await page.screenshot({ path: test.info().outputPath(`size-wise-1820.png`) });
  expect(await cutOff(page)).toEqual([]);
});

test("new bill: a long company name leaves the page name, NEW and the buttons readable", async ({ page, backend }) => {
  const name = "SHREE VENKATESHWARA SHOES TRADING CO";
  const org = { ...e2eOrganization, name };
  backend.tables.organizations = [org];
  for (const m of backend.tables.organization_members) m.organizations = org;
  backend.addRows("sales", [{ ...sale, sale_items: [] }]);
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
  const company = page.getByTestId("sale-shortcut-company").filter({ visible: true });
  await expect(company).toHaveText(name, { timeout: 60_000 });
  const actions = page.locator(".entry-page-header-actions").filter({ visible: true });
  const leading = page.locator(".entry-page-header-leading").filter({ visible: true });
  for (const width of [1366, 1600, 1820, 1920, 2100]) {
    await page.setViewportSize({ width, height: 768 });
    await page.waitForTimeout(300);
    const box = (await actions.boundingBox())!;
    expect.soft(box.x + box.width, `buttons inside the screen at ${width}`).toBeLessThanOrEqual(width);
    expect.soft(await leading.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `NEW not cut at ${width}`).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`h-${width}.png`), clip: { x: 0, y: 0, width, height: 90 } });
  }
});
