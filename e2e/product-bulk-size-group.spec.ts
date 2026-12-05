import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Footwear shop (Dec 2026): 1,627 products with no size group. Product Master → select products →
 * "Change size group" puts them in a group, or makes a new group from their sizes (KD-7 kids lot →
 * KIDS 5–11). The group then names that lot's section in the Field Sales size sheet.
 */
const catalogRow = (id: string, name: string) => ({
  product_id: id, product_name: name, product_type: "goods", category: "FOOTWEAR", brand: "DHL", style: "", color: "",
  hsn_code: "6402", gst_per: 5, default_pur_price: 90, default_sale_price: 123.5, status: "active", size_group_id: "",
  total_stock: 70, variant_count: 7,
});
const variant = (productId: string, size: string) => ({
  id: `${productId}-${size}`, organization_id: E2E_ORG_ID, product_id: productId, size, color: "RED", active: true, deleted_at: null,
});

test("Product Master: selected products → Change size group → new group from their sizes", async ({ page, backend }) => {
  backend.onRpc("get_product_catalog_page", () => [catalogRow("p-kids", "KD-7"), catalogRow("p-kids-blue", "KD-7 BLUE")]);
  backend.onRpc("get_product_dashboard_stats", () => ({ total_items: 2, total_stock_qty: 140, purchase_value: 0, sale_value: 0 }));
  backend
    .addRows("size_groups", [{ id: "g-610", organization_id: E2E_ORG_ID, group_name: "6-10", sizes: ["6", "7", "8", "9", "10"], created_at: "2026-01-01T00:00:00Z" }])
    .addRows("product_variants", [
      ...["5", "6", "7", "8", "9", "10", "11"].map((s) => variant("p-kids", s)),
      ...["5", "11", "6"].map((s) => variant("p-kids-blue", s)),
    ]);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/products`);
  const rows = page.locator("tr").filter({ hasText: "KD-7" }).filter({ visible: true });
  await expect(rows.first()).toBeVisible({ timeout: 60_000 });
  await rows.nth(0).getByRole("checkbox").click();
  await rows.nth(1).getByRole("checkbox").click();
  await page.getByTestId("bulk-size-group-button").filter({ visible: true }).first().click();

  const dialog = page.getByTestId("bulk-size-group-dialog");
  await expect(dialog).toContainText("2 products selected");

  // An existing group that lacks some of their sizes: the products and sizes are listed.
  await dialog.getByTestId("bulk-size-group-select").click();
  await page.getByRole("option", { name: /^6-10/ }).click();
  await expect(dialog.getByTestId("bulk-size-group-outside")).toContainText("2 products have sizes not in 6-10");
  await expect(dialog.getByTestId("bulk-size-group-outside")).toContainText("KD-7: 5, 11");

  // A new group made from their sizes, in size order.
  await dialog.getByTestId("bulk-size-group-select").click();
  await page.getByRole("option", { name: /New size group/ }).click();
  await expect(dialog.getByTestId("bulk-size-group-new-sizes")).toHaveText("Sizes: 5, 6, 7, 8, 9, 10, 11");
  await expect(dialog.getByTestId("bulk-size-group-save")).toBeDisabled();
  await dialog.getByTestId("bulk-size-group-name").fill("6-10");
  await expect(dialog).toContainText('"6-10" already exists');
  await dialog.getByTestId("bulk-size-group-name").fill("kids");
  await expect(dialog.getByTestId("bulk-size-group-name")).toHaveValue("KIDS");
  await dialog.getByTestId("bulk-size-group-save").click();

  await expect.poll(() => backend.calls.filter((c) => c.kind === "update" && c.name === "products").length).toBe(1);
  const created = backend.calls.find((c) => c.kind === "insert" && c.name === "size_groups")!.body as Record<string, unknown>;
  expect(created).toMatchObject({ organization_id: E2E_ORG_ID, group_name: "KIDS", sizes: ["5", "6", "7", "8", "9", "10", "11"] });
  const update = backend.calls.find((c) => c.kind === "update" && c.name === "products")!.body as Record<string, unknown>;
  expect(update.size_group_id).toMatch(/^size_groups-/);
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Size group changed").first()).toBeVisible();
});
