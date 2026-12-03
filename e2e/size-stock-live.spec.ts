import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * KS Footwear (Dec 2026): Size Stock left open on one screen showed 247 pairs of PUL82 while the
 * computer showed 238 — two bills had been saved since it opened. The pop-up now reloads when
 * stock changes (here: another browser tab saved a bill), with Refresh and the time it last
 * loaded; and the red Total row is readable (the app's zebra row colour painted over it).
 */
const product = {
  id: "p-pul82", organization_id: E2E_ORG_ID, product_name: "PUL82", brand: "RLX", style: "PUL", category: "LD",
  color: "BK", hsn_code: "6402", size_group_id: null, deleted_at: null,
};
const variant = (id: string, color: string, size: string, stock_qty: number) => ({
  id, organization_id: E2E_ORG_ID, product_id: product.id, size, color, barcode: `B-${id}`, mrp: 499, pur_price: 250,
  sale_price: 499, stock_qty, deleted_at: null, products: product,
});

test("Size Stock reloads when stock changes, has Refresh, and the Total row is readable", async ({ page, backend }) => {
  const rows = [variant("v1", "BK", "4", 12), variant("v2", "BK", "5", 17), variant("v3", "PEACH", "4", 16), variant("v4", "TAN", "4", 12)];
  backend.addRows("products", [{ ...product, product_variants: rows.map(({ products: _p, ...v }) => v) }]);
  backend.addRows("product_variants", rows);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}`);
  const open = page.getByRole("button", { name: /Size Stock/ }).filter({ visible: true }).first();
  await expect(open).toBeVisible({ timeout: 60_000 });
  await open.click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Size Stock" });
  await dialog.getByRole("textbox").first().fill("PUL82");
  await dialog.getByRole("option", { name: /PUL82/ }).first().click();
  const total = dialog.getByTestId("size-stock-grand-total");
  await expect(total).toHaveText("57");
  await expect(dialog.getByTestId("size-stock-updated")).toContainText("Updated");

  // The Total row's cells carry the red themselves (white on red, not white on the zebra row).
  const sizeTotal = dialog.getByTestId("size-stock-total-row").locator("td").nth(1);
  await expect(sizeTotal).toHaveText("40");
  const bg = await sizeTotal.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg).not.toBe("rgba(0, 0, 0, 0)");
  expect(bg).toMatch(/^rgb\(2[0-9]{2}, [0-9]{1,2}, [0-9]{1,2}\)$/); // red
  await page.screenshot({ path: test.info().outputPath("size-stock-live.png") });

  // A bill saved in another tab of this computer: 1 BK size 4 and 1 TAN size 4 sold.
  backend.tables.product_variants.find((r) => r.id === "v1")!.stock_qty = 11;
  backend.tables.product_variants.find((r) => r.id === "v4")!.stock_qty = 11;
  await page.evaluate((orgId) => {
    const newValue = JSON.stringify({ ts: Date.now(), organizationId: orgId });
    window.dispatchEvent(new StorageEvent("storage", { key: "ezzy_stock_freshness_v1", newValue }));
  }, E2E_ORG_ID);
  await expect(total).toHaveText("55");

  // Refresh button.
  backend.tables.product_variants.find((r) => r.id === "v3")!.stock_qty = 15;
  await dialog.getByTestId("size-stock-refresh").click();
  await expect(total).toHaveText("54");
});
