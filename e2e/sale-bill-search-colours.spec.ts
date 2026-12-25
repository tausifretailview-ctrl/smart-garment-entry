import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, type MockBackend } from "./support/mockBackend";

/**
 * Sale Bill product search (Dec 2026): same colours as POS and Purchase Bill. One dark navy picked
 * row (↓ moves it), and its chips keep their dark text instead of turning white on a light chip.
 */
const NAVY = "rgb(23, 37, 84)"; // blue-950
const SLATE = "rgb(15, 23, 42)"; // slate-900

function setup(backend: MockBackend, wholesale: boolean) {
  backend.tables.settings[0].sale_settings = { sale_wholesale_search: wholesale };
  const sizeGroup = { id: "sg1", organization_id: E2E_ORG_ID, group_name: "MENS", sizes: ["S", "M", "L", "XL"] };
  backend.addRows("size_groups", [sizeGroup]);
  ["SHIRT ONE", "SHIRT TWO", "SHIRT THREE"].forEach((name, i) => {
    const product = {
      id: `p${i}`, organization_id: E2E_ORG_ID, product_name: name, brand: "ACME", category: "SHIRTS", style: "FORMAL",
      color: null, hsn_code: "6205", gst_per: 5, uom: "NOS", product_type: "goods", status: "active", deleted_at: null,
      size_group_id: sizeGroup.id, size_groups: sizeGroup,
    };
    backend.addRows("products", [product]).addRows("product_variants", [{
      id: `v${i}`, product_id: product.id, organization_id: E2E_ORG_ID, size: "XL", color: "RED", barcode: `89010000010${i}`,
      sale_price: 450 + i, mrp: 599, pur_price: 300, stock_qty: [8, 2, 13][i], active: true, deleted_at: null, products: product,
    }]);
  });
}

for (const wholesale of [false, true]) {
  test(`Sale Bill search${wholesale ? " (wholesale)" : ""}: one dark picked row with readable chips`, async ({ page, backend }) => {
    setup(backend, wholesale);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
    await page.getByPlaceholder("Browse products by name, brand, category, size...").filter({ visible: true }).click({ timeout: 60_000 });
    const search = page.getByPlaceholder("Search by name, barcode, brand, style...");
    await search.fill("SHIRT");
    const rows = page.locator("[cmdk-item]").filter({ hasText: "SHIRT" });
    await expect(rows).toHaveCount(3, { timeout: 15_000 });
    if (wholesale) await expect(page.getByTestId("sale-wholesale-search-row")).toHaveCount(3);
    await search.press("ArrowDown");

    const style = (i: number, prop: "backgroundColor" | "color", text?: RegExp) =>
      (text ? rows.nth(i).locator("span").filter({ hasText: text }).last() : rows.nth(i)).evaluate(
        (el, p) => getComputedStyle(el)[p], prop,
      );
    await expect.poll(() => style(1, "backgroundColor")).toBe(NAVY);
    expect(await style(0, "backgroundColor")).not.toBe(NAVY);
    expect(await style(1, "color", /SHIRT (ONE|TWO|THREE)/)).toBe("rgb(255, 255, 255)");
    await page.screenshot({ path: test.info().outputPath("sale-bill-search.png") });
    expect(await style(1, "color", /XL/)).toBe(SLATE);
  });
}
