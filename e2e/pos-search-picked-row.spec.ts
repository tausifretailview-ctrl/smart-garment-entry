import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * POS search list (Dec 2026, Omega Super Mart: "not visible properly"): one dark picked row with
 * readable text, and it is always the row that Enter adds. ↓ used to leave the first row painted
 * too, and the mouse painted a row that Enter did not add.
 */
const product = (id: string, name: string) => ({
  id, organization_id: E2E_ORG_ID, product_name: name, brand: "JOY", category: "BODY LOTION", style: null, color: null,
  hsn_code: "3304", gst_per: 18, uom: "NOS", product_type: "goods", status: "active", deleted_at: null,
});
const products = [product("p1", "DAZZLE GLOW"), product("p2", "HSSAUP20"), product("p3", "HADN")];
const variants = products.map((p, i) => ({
  id: `v${i}`, product_id: p.id, organization_id: E2E_ORG_ID, size: "100", color: null, barcode: `890403541900${i}`,
  sale_price: [105, 136, 455][i], mrp: [120, 160, 535][i], pur_price: 80, stock_qty: 2, active: true, deleted_at: null, products: p,
}));

test("POS search: only the row that Enter adds is picked, after ↓ and with the mouse on another row", async ({ page, backend }) => {
  backend.addRows("products", products).addRows("product_variants", variants);
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  const scan = page.getByPlaceholder(/^Scan barcode or search/).filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  await scan.pressSequentially("lotion", { delay: 120 });

  const rows = page.locator("[data-pos-index]").filter({ visible: true });
  await expect(rows).toHaveCount(3, { timeout: 15_000 });
  const picked = page.locator("[data-pos-index][aria-selected=true]");
  await expect(picked).toHaveAttribute("data-pos-index", "0");

  await scan.press("ArrowDown");
  await rows.nth(2).hover();
  await expect(picked).toHaveCount(1);
  await expect(picked).toHaveAttribute("data-pos-index", "1");
  const bg = (i: number) => rows.nth(i).evaluate((el) => getComputedStyle(el).backgroundColor);
  await expect.poll(() => bg(1)).toBe("rgb(23, 37, 84)"); // blue-950
  expect(await bg(0)).not.toBe("rgb(23, 37, 84)");
  expect(await bg(2)).not.toBe("rgb(23, 37, 84)");
  await page.screenshot({ path: test.info().outputPath("pos-search-picked-row.png") });

  const price = (await picked.getByTestId("pos-search-row-price").textContent())!.replace("₹", "");
  await scan.press("Enter");
  const line = page.locator("[data-pos-cart-row]").filter({ visible: true });
  await expect(line).toHaveCount(1);
  await expect(line).toContainText(`₹${price}.00`);
});

test("POS search: clicking a row adds that row", async ({ page, backend }) => {
  backend.addRows("products", products).addRows("product_variants", variants);
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  const scan = page.getByPlaceholder(/^Scan barcode or search/).filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  await scan.pressSequentially("lotion", { delay: 120 });
  await page.locator("[data-pos-index]", { hasText: "HADN" }).filter({ visible: true }).click();
  await expect(page.locator("[data-pos-cart-row]").filter({ visible: true })).toContainText("₹455.00");
});
