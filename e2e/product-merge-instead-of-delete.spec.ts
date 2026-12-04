import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Duplicate / misspelt product names (Dec 2026: "C2" next to "FLEXI C2"): a product that was on
 * bills cannot be deleted. The "cannot delete" pop-up now offers "Merge into another product":
 * find the right product, and Merge Products moves this one's sizes, stock and bill history into it.
 */
const catalogRow = (id: string, name: string, stock: number) => ({
  product_id: id, product_name: name, product_type: "goods", category: "CLOTH", brand: "FLEXI", style: "", color: "",
  hsn_code: "5208", gst_per: 5, default_pur_price: 100, default_sale_price: 130, status: "active", size_group_id: "",
  total_stock: stock, variant_count: 1,
});
const product = (id: string, name: string, stock: number) => ({
  id, organization_id: E2E_ORG_ID, product_name: name, brand: "FLEXI", category: "CLOTH", style: "", color: "",
  deleted_at: null,
  product_variants: [{ id: `v-${id}`, size: "None", color: "", barcode: `B${id}`, stock_qty: stock, deleted_at: null }],
});

test("Delete refused (product on bills) → Merge into another product → merged into the one picked", async ({ page, backend }) => {
  backend.onRpc("get_product_catalog_page", () => [catalogRow("p-c2", "C2", 0), catalogRow("p-flexi-c2", "FLEXI C2", 103)]);
  backend.onRpc("get_product_dashboard_stats", () => ({ total_items: 2, total_stock_qty: 103, purchase_value: 0, sale_value: 0 }));
  backend.onRpc("get_product_relations", () => [
    { relation_type: "Purchase Bills", record_count: 1, sample_references: ["PUR/26-27/2"] },
    { relation_type: "Sales", record_count: 2, sample_references: ["POS/26-27/40", "POS/26-27/41"] },
  ]);
  backend.onRpc("merge_products", () => ({ variants_moved: 1, variants_merged: 0 }));
  backend.addRows("products", [product("p-flexi-c2", "FLEXI C2", 103), product("p-c2", "C2", 0)]);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/products`);
  const row = page.locator("tr").filter({ hasText: "C2" }).filter({ hasNotText: "FLEXI C2" }).filter({ visible: true }).first();
  await expect(row).toBeVisible({ timeout: 60_000 });
  await row.getByRole("checkbox").click();
  await page.getByRole("button", { name: /^Delete/ }).filter({ visible: true }).first().click();

  const refused = page.getByRole("alertdialog");
  await expect(refused).toContainText("cannot be deleted");
  await expect(refused).toContainText("PUR/26-27/2");
  await expect(refused).toContainText("Merge into another product");
  await page.screenshot({ path: test.info().outputPath("delete-refused-merge.png") });
  await refused.getByTestId("relation-merge-into").click();

  const picker = page.getByTestId("merge-into-picker");
  await expect(picker).toContainText("C2 — its sizes, stock and bill history");
  await picker.getByTestId("merge-into-search").fill("FLEXI");
  const option = picker.getByTestId("merge-into-option");
  // The product being merged is never offered as the one to keep.
  await expect(option).toHaveCount(1);
  await expect(option).toContainText("FLEXI C2");
  await expect(option).toContainText("stock 103");
  await option.click();

  const merge = page.getByRole("dialog").filter({ hasText: "Merge Products" });
  await expect(merge).toBeVisible();
  // The picked product is the one kept.
  await expect(merge.locator("button").filter({ hasText: "FLEXI C2" })).toContainText("Keep");
  await expect(merge.locator("button").filter({ hasText: /^C2/ })).toContainText("Will merge");
  await merge.getByRole("button", { name: "Confirm Merge" }).click();

  await expect.poll(() => backend.rpcCalls("merge_products").length).toBe(1);
  expect(backend.rpcCalls("merge_products")[0]).toEqual({
    p_target_product_id: "p-flexi-c2",
    p_source_product_id: "p-c2",
  });
});
