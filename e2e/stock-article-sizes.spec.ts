import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Stock Report → Article sizes (Dec 2026, wholesale footwear): each article by MRP and colour with
 * its sizes as size/qty and the colour's total, like the shop's old desktop software.
 */
const product = (id: string, product_name: string) => ({ id, organization_id: E2E_ORG_ID, product_name, brand: "DHL", deleted_at: null });
const dot = product("p-dot", "DHL DOT");
const ortho = product("p-ortho", "Doctor Ortho");
let n = 0;
const v = (p: ReturnType<typeof product>, mrp: number, color: string, size: string, stock_qty: number) => ({
  id: `v${++n}`, organization_id: E2E_ORG_ID, product_id: p.id, mrp, color, size, stock_qty, deleted_at: null, products: p,
});

test("Article sizes: article → MRP → colour, sizes as 5/7, 6/9 with totals; zero stock left out", async ({ page, backend }) => {
  backend.addRows("products", [dot, ortho]);
  backend.addRows("product_variants", [
    v(dot, 280, "BLUE", "5", 7), v(dot, 280, "BLUE", "6", 9), v(dot, 280, "BLUE", "9", 2),
    v(dot, 280, "MAROON", "5", 3),
    v(dot, 280, "BLUSH", "6", 0),
    v(ortho, 300, "BLACK", "5", 14), v(ortho, 300, "BLACK", "6", 29),
  ]);
  backend.onRpc("get_stock_report_filter_options", () => ({
    rawProducts: [dot, ortho].map((p) => ({ id: p.id, product_name: p.product_name, brand: p.brand, category: "", style: "" })),
    variantRows: [],
    supplierPairs: [],
  }));
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(`/${E2E_ORG_SLUG}/stock-report?tab=articlesizes`);
  const tab = page.getByTestId("article-size-stock");
  await expect(tab.getByTestId("article-size-row")).toHaveCount(3, { timeout: 60_000 });
  const rows = tab.getByTestId("article-size-row");
  await expect(rows.nth(0)).toContainText("DHL DOT");
  await expect(rows.nth(0)).toContainText("280.00");
  await expect(rows.nth(0)).toContainText("BLUE");
  await expect(rows.nth(0).getByTestId("article-size-sizes")).toHaveText("5/76/99/2");
  await expect(rows.nth(0)).toContainText("18");
  await expect(rows.nth(1).getByTestId("article-size-sizes")).toHaveText("5/3");
  await expect(rows.nth(2)).toContainText("Doctor Ortho");
  await expect(rows.nth(2).getByTestId("article-size-sizes")).toHaveText("5/146/29");
  await expect(tab).not.toContainText("BLUSH");
  // Brand has its own column.
  await expect(tab.getByTestId("article-size-brand-cell").first()).toHaveText("DHL");
  await expect(tab.getByTestId("article-size-summary")).toContainText("2 articles");
  await expect(tab.getByTestId("article-size-summary")).toContainText("64 pcs in stock");
  await page.screenshot({ path: test.info().outputPath("article-sizes.png") });

  // PDF (KS Footwear, Dec 2026): a colourful A4 file of the same view downloads.
  const download = page.waitForEvent("download");
  await tab.getByTestId("article-size-pdf").click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^Article_Sizes_Stock_.*\.pdf$/);

  // Picking a brand applies at once (no Show needed): the read asks for that brand.
  await tab.getByTestId("article-size-brand").click();
  await page.getByRole("option", { name: "DHL" }).click();
  await expect
    .poll(() => backend.reads.filter((r) => r.table === "product_variants" && r.query.includes("products.brand=eq.DHL")).length)
    .toBeGreaterThan(0);
  await expect(tab.getByTestId("article-size-summary")).toContainText("Brand: DHL");
});
