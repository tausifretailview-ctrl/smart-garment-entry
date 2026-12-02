import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Size Stock (Ctrl+G), Dec 2026: searching footwear article "1990" also listed Hybrid-113 (HSN
 * 6404 19 90) and 4199021 (barcode …19901), above the article. Only name / style / brand matches
 * are listed when there are any.
 */
const product = (id: string, product_name: string, brand: string, style: string, hsn_code: string, barcode: string) => {
  const row = {
    id, organization_id: E2E_ORG_ID, product_name, brand, style, category: "FOOTWEAR", color: "BLACK", hsn_code,
    size_group_id: null, deleted_at: null,
  };
  const variant = { id: `v-${id}`, organization_id: E2E_ORG_ID, product_id: id, size: "8", color: "BLACK", barcode, mrp: 1999, pur_price: 900, sale_price: 1499, stock_qty: 4, deleted_at: null };
  return { row: { ...row, product_variants: [variant] }, variant: { ...variant, products: row } };
};
const items = [
  product("p-1990", "1990", "RED CHIEF", "GENT'S SHOE MOC", "64039990", "100000001"),
  product("p-hyb", "Hybrid-113", "WELCOME", "LADIES SHOES", "64041990", "100000002"),
  product("p-slip", "4199021", "WOODLAND FF", "SLIPPER", "64021990", "200019901"),
];

test("Size Stock: '1990' lists only article 1990, not products whose HSN or barcode contains 1990", async ({ page, backend }) => {
  backend.addRows("products", items.map((i) => i.row));
  backend.addRows("product_variants", items.map((i) => i.variant));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}`);
  await expect(page.getByRole("button", { name: /Size Stock/ }).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: /Size Stock/ }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Size Stock" });
  await dialog.getByRole("textbox").first().fill("1990");
  await expect(dialog).toContainText("RED CHIEF");
  await expect(dialog).not.toContainText("Hybrid-113");
  await expect(dialog).not.toContainText("4199021");
});
