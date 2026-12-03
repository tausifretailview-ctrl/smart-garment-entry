import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, e2eOrganization } from "./support/mockBackend";

/**
 * Settings → Website (Dec 2026):
 * - Catalogue: Stock filter All / In stock / Out of stock (rows cannot be dragged while filtered).
 * - Add products: the in-stock unpublished products in one load (only variants with stock are read).
 */
const product = (id: string, product_name: string) => ({
  id, organization_id: E2E_ORG_ID, product_name, brand: null, category: "2PC", image_url: null, default_sale_price: 999, deleted_at: null,
});
const variant = (id: string, product_id: string, size: string, stock_qty: number) => ({
  id, product_id, organization_id: E2E_ORG_ID, size, color: null, barcode: `9${id}`, sale_price: 999, stock_qty, deleted_at: null,
});

test("Website: Catalogue stock filter; Add products lists in-stock unpublished products", async ({ page, backend }) => {
  const org = { ...e2eOrganization, settings: { optional_menus: { website: true } } };
  backend.tables.organizations = [org];
  backend.tables.organization_members = backend.tables.organization_members.map((m) => ({ ...m, organizations: org }));
  backend
    .addRows("website_products", [
      { id: "w1", organization_id: E2E_ORG_ID, product_id: "p1", variant_id: null, is_active: true, display_order: 1, display_price: 999 },
      { id: "w2", organization_id: E2E_ORG_ID, product_id: "p2", variant_id: null, is_active: true, display_order: 2, display_price: 999 },
      { id: "w3", organization_id: E2E_ORG_ID, product_id: "p3", variant_id: null, is_active: true, display_order: 3, display_price: 999 },
    ])
    .addRows("products", [
      product("p1", "SILK KURTA"), product("p2", "DENIM JACKET"), product("p3", "COTTON SET"),
      product("p4", "LINEN SHIRT"), product("p5", "WOOL COAT"),
    ])
    .addRows("product_variants", [
      variant("v11", "p1", "M", 3), variant("v12", "p1", "L", 0),
      variant("v21", "p2", "M", 0),
      variant("v31", "p3", "S", 1),
      variant("v41", "p4", "L", 4), variant("v42", "p4", "XL", 0),
      variant("v51", "p5", "M", 0),
    ]);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/website`);
  await page.getByRole("tab", { name: "Catalogue" }).filter({ visible: true }).first().click({ timeout: 60_000 });

  const rows = page.getByTestId("website-catalogue-row").filter({ visible: true });
  await expect(rows).toHaveCount(3);
  const filter = page.getByTestId("website-catalogue-stock-filter").filter({ visible: true });
  await expect(filter.locator("option")).toHaveText(["All (3)", "In stock (2)", "Out of stock (1)"]);

  await filter.selectOption("out_of_stock");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("DENIM JACKET");
  await expect(page.getByText("Filtered by stock: show All to drag rows into a new order").filter({ visible: true })).toBeVisible();

  await filter.selectOption("in_stock");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("SILK KURTA");
  await expect(rows.nth(1)).toContainText("COTTON SET");
  await page.screenshot({ path: test.info().outputPath("website-catalogue-in-stock.png") });

  await filter.selectOption("all");
  await expect(rows).toHaveCount(3);

  // Add products: only the unpublished product with stock, with the sizes in stock.
  await page.getByRole("tab", { name: "Add products" }).filter({ visible: true }).first().click();
  const addRows = page.getByTestId("website-add-row").filter({ visible: true });
  await expect(addRows).toHaveCount(1, { timeout: 30_000 });
  await expect(addRows.first()).toContainText("LINEN SHIRT");
  await expect(addRows.first()).toContainText("L");
  await expect(addRows.first()).not.toContainText("XL");
  await expect(page.getByText(/1 in-stock unpublished product shown/).filter({ visible: true })).toBeVisible();
  // Only variants with stock were read for the list.
  const variantReads = backend.reads.filter((r) => r.table === "product_variants" && r.query.includes("stock_qty=gt.0"));
  expect(variantReads.length).toBeGreaterThan(0);
});
