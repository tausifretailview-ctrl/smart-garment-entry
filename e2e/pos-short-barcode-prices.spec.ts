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
  await page.keyboard.press("ArrowDown");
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
