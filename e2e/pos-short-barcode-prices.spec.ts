import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Short barcodes with several prices (Nov 2026, Patel R Choice: barcodes like 195 or 1, each at
 * more than one sale price). Typing the code and pressing Enter used to add the first row of the
 * search list (any price, even a longer code like 1950); now the exact barcode wins and the
 * price window opens: ↓ / Enter picks the price.
 */
const shirt = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "CLASSICC SONG SHIRTS", brand: null, category: "CLOTHS/GARMENTS",
  style: "MENS COLLAR NECK T-SHIRT", color: null, hsn_code: "6205", gst_per: 5, uom: "NOS", product_type: "goods",
  status: "active", deleted_at: null,
};
const other = { ...shirt, id: "p2", product_name: "OTHER SHIRT" };
const v = (id: string, product: typeof shirt, barcode: string, price: number, stock = 10) => ({
  id, product_id: product.id, organization_id: E2E_ORG_ID, size: null, color: null, barcode,
  sale_price: price, mrp: price, pur_price: 300, stock_qty: stock, active: true, deleted_at: null, products: product,
});

test("barcode 195 at three prices: Enter opens the price window, ↓ Enter bills the second price", async ({ page, backend }) => {
  backend
    .addRows("products", [shirt, other])
    .addRows("product_variants", [
      v("a", shirt, "195", 1499, 18),
      v("b", shirt, "195", 1299, 5),
      v("c", shirt, "195", 999, 7),
      v("d", other, "1950", 500),
    ]);
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  const scan = page.getByPlaceholder(/^Scan barcode or search/).filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  await page.waitForLoadState("networkidle");

  // Typed by hand: the search list opens (it also shows 1950) before Enter.
  await scan.pressSequentially("195", { delay: 150 });
  await expect(page.getByText(/products? found/).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
  // While typing: the exact barcode's rows first, each with its price large.
  const exactTags = page.getByTestId("pos-search-exact-barcode").filter({ visible: true });
  await expect(exactTags).toHaveCount(3);
  const prices = await page.getByTestId("pos-search-row-price").filter({ visible: true }).allTextContents();
  expect(prices.slice(0, 3).sort()).toEqual(["₹1299", "₹1499", "₹999"]);
  if (prices.length > 3) expect(prices[3]).toBe("₹500"); // a longer code like 1950 only after them
  await page.screenshot({ path: test.info().outputPath("pos-195-typing.png") });
  await scan.press("Enter");

  const choices = page.getByTestId("mrp-tier-choices");
  await expect(choices).toBeVisible();
  await expect(choices.locator("[data-mrp-choice]")).toHaveCount(3);
  await expect(choices).not.toContainText("OTHER SHIRT");
  await page.screenshot({ path: test.info().outputPath("pos-195-prices.png") });
  // A cashier's pace: keys faster than a hand can type are taken as a scan and pick nothing.
  await page.waitForTimeout(450);
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(150);
  await page.keyboard.press("Enter");

  const line = page.locator("[data-pos-cart-row]").filter({ visible: true });
  await expect(line).toHaveCount(1);
  await expect(line).toContainText("₹1,299.00");
  await expect(line).not.toContainText("1,499");
});

test("a one-digit barcode with two prices opens the price window too (not the quick-service window)", async ({ page, backend }) => {
  backend.addRows("products", [shirt]).addRows("product_variants", [v("a", shirt, "1", 800), v("b", shirt, "1", 650)]);
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  const scan = page.getByPlaceholder(/^Scan barcode or search/).filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  await scan.fill("1");
  await scan.press("Enter");
  const choices = page.getByTestId("mrp-tier-choices");
  await expect(choices.locator("[data-mrp-choice]")).toHaveCount(2, { timeout: 15_000 });
  await choices.getByRole("button", { name: /650/ }).click();
  await expect(page.locator("[data-pos-cart-row]").filter({ visible: true })).toContainText("650");
});

test("barcode + sale price: '195 1499' or '195-1299' adds that item at once; a price it does not have adds nothing", async ({ page, backend }) => {
  backend
    .addRows("products", [shirt, other])
    .addRows("product_variants", [v("a", shirt, "195", 1499, 18), v("b", shirt, "195", 1299, 5), v("c", shirt, "195", 999, 7), v("d", other, "1950", 1499)]);
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  const scan = page.getByPlaceholder(/^Scan barcode or search/).filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  const rows = page.locator("[data-pos-cart-row]").filter({ visible: true });

  await scan.fill("195 1499");
  await scan.press("Enter");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("₹1,499.00");
  await expect(rows.first()).toContainText("CLASSICC SONG SHIRTS");
  await expect(page.getByTestId("mrp-tier-choices")).toHaveCount(0);

  await scan.fill("195-1299");
  await scan.press("Enter");
  await expect(rows).toHaveCount(2);
  await expect(page.locator("[data-pos-cart-row]", { hasText: "₹1,299.00" }).filter({ visible: true })).toHaveCount(1);

  // No item of 195 at ₹555: told so, and the price window offers its prices.
  await scan.fill("195 555");
  await scan.press("Enter");
  await expect(page.getByText("Barcode 195 has no item at ₹555").first()).toBeVisible();
  await expect(page.getByTestId("mrp-tier-choices").locator("[data-mrp-choice]")).toHaveCount(3);
});

test("barcode + price with one item at another price: nothing is added", async ({ page, backend }) => {
  backend.addRows("products", [shirt]).addRows("product_variants", [v("a", shirt, "5433", 899)]);
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  const scan = page.getByPlaceholder(/^Scan barcode or search/).filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  await scan.fill("5433 999");
  await scan.press("Enter");
  await expect(page.getByText("Barcode 5433 has no item at ₹999").first()).toBeVisible();
  await expect(page.locator("[data-pos-cart-row]").filter({ visible: true })).toHaveCount(0);
});

test("typed by hand, '195 1299' lists that item while typing (it said 'No products found'), and Enter adds it", async ({ page, backend }) => {
  backend.addRows("products", [shirt]).addRows("product_variants", [v("a", shirt, "195", 1499), v("b", shirt, "195", 1299), v("c", shirt, "195", 999)]);
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  const scan = page.getByPlaceholder(/^Scan barcode or search/).filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  await scan.pressSequentially("195 1299", { delay: 150 });
  const prices = page.getByTestId("pos-search-row-price").filter({ visible: true });
  await expect(prices).toHaveText(["₹1299"], { timeout: 15_000 });
  await expect(page.getByText("No products found")).toHaveCount(0);
  await scan.press("Enter");
  await expect(page.locator("[data-pos-cart-row]").filter({ visible: true })).toContainText("₹1,299.00");
});

test("many prices: the price window fits a 1366×768 screen, the list scrolls with ↓, and 1–9 pick a row", async ({ page, backend }) => {
  // Patel R Choice (Nov 2026): "JUST JEANS" at 10 prices ran off the screen and ↓ did not scroll.
  const jeans = { ...shirt, id: "pj", product_name: "JUST JEANS", style: "LADIES JEANS" };
  const prices = [1799, 1499, 1399, 1349, 1299, 1249, 1199, 1099, 999, 899];
  backend.addRows("products", [jeans]).addRows(
    "product_variants",
    prices.map((p, i) => ({ ...v(`j${i}`, jeans as typeof shirt, "195", p, 5 + i), size: "None" })),
  );
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  const scan = page.getByPlaceholder(/^Scan barcode or search/).filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  await scan.fill("195");
  await scan.press("Enter");

  const dialog = page.getByRole("dialog", { name: /Select (MRP|sale price)/ });
  await expect(dialog).toBeVisible();
  const rows = dialog.locator("[data-mrp-choice]");
  await expect(rows).toHaveCount(10);
  // The whole window is on screen, title included; the product is named once at the top.
  const box = (await dialog.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(768);
  await expect(dialog.getByRole("heading")).toBeInViewport();
  await expect(dialog.getByTestId("mrp-tier-product")).toHaveText("JUST JEANS · LADIES JEANS");
  await expect(dialog).toContainText("10 prices");
  await expect(rows.nth(0).getByTestId("mrp-tier-stock")).toHaveText("Stock 5");
  await expect(rows.nth(0)).not.toContainText("None");
  await page.screenshot({ path: test.info().outputPath("pos-many-prices.png") });

  // ↓ to the last price: the list scrolls so the highlighted row is on screen.
  for (let i = 0; i < 9; i++) await page.keyboard.press("ArrowDown");
  await expect(rows.nth(9)).toBeFocused();
  await expect(rows.nth(9)).toBeInViewport();
  await page.keyboard.press("Home");
  await expect(rows.nth(0)).toBeInViewport();

  // The next item scanned while the window is open (digits + Enter, as a scanner types) picks
  // nothing: it used to pick price no. 8 by its first digit.
  await page.waitForTimeout(200);
  await page.keyboard.type("8902345678901", { delay: 4 });
  await page.keyboard.press("Enter");
  await page.waitForTimeout(400);
  await expect(dialog).toBeVisible();
  await expect(page.locator("[data-pos-cart-row]").filter({ visible: true })).toHaveCount(0);
  await expect(dialog.getByTestId("mrp-tier-scan-ignored")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("pos-price-window-scan-ignored.png") });

  // 3 picks the third price.
  await page.keyboard.press("3");
  await expect(dialog).toHaveCount(0);
  const line = page.locator("[data-pos-cart-row]").filter({ visible: true });
  await expect(line).toHaveCount(1);
  await expect(line).toContainText("₹1,399.00");
});
