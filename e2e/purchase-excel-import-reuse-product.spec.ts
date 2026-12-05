import * as XLSX from "xlsx";
import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Purchase Excel import (Dec 2026): a bill imported, deleted because details were missing, and
 * imported again from a corrected file made a second "DIVIDE" product master (the first file had
 * no category / style). The import now reuses the product with that name, fills the details the
 * master is missing, and reuses its sizes by barcode.
 */
const divide = {
  id: "p-divide", organization_id: E2E_ORG_ID, product_name: "DIVIDE", brand: "CAMPUS",
  category: null, style: null, color: null, hsn_code: null, default_sale_price: 0, deleted_at: null,
};
const divideBlk = {
  id: "v-blk-7", product_id: "p-divide", organization_id: E2E_ORG_ID, size: "7", color: "BLK/RED",
  barcode: "8905701111117", mrp: 0, sale_price: 0, pur_price: 900, stock_qty: 0, active: true, deleted_at: null,
};

function sheet(rows: Array<Record<string, unknown>>): Buffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Purchase");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

test("re-importing a corrected file uses the existing product master and fills its missing details", async ({ page, backend }) => {
  backend.addRows("products", [divide]).addRows("product_variants", [divideBlk]);
  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  await page.getByRole("button", { name: /Import\s+Excel/ }).filter({ visible: true }).first().click({ timeout: 60_000 });

  const row = (color: string, size: string, barcode: string) => ({
    "Product Name": "Divide", Brand: "CAMPUS", Category: "GENTS SPORTS SHOES", Style: "GENTS", Color: color,
    "HSN Code": "6404", Size: size, Barcode: barcode, "Purchase Price": 900, "Sale Price": 1071.85, MRP: 1649, Quantity: 2,
  });
  await page.locator("#excel-upload").setInputFiles({
    name: "divide.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: sheet([row("BLK/RED", "7", "8905701111117"), row("WHT/NAVY", "8", "8905701111124")]),
  });
  await page.getByRole("button", { name: /^Import 2 Rows$/ }).click();
  await expect(page.locator("tr.purchase-bill-line-row").filter({ visible: true })).toHaveCount(2, { timeout: 60_000 });

  // No second DIVIDE master.
  expect(backend.calls.filter((c) => c.kind === "insert" && c.name === "products")).toHaveLength(0);
  // The master gets the category, style and HSN it was missing; its brand stays.
  const updates = backend.calls.filter((c) => c.kind === "update" && c.name === "products");
  expect(updates).toHaveLength(1);
  expect(updates[0].body).toEqual({ category: "GENTS SPORTS SHOES", style: "GENTS", hsn_code: "6404" });
  // The new colour is added to DIVIDE itself.
  const variantInserts = backend.calls.filter((c) => c.kind === "insert" && c.name === "product_variants");
  const inserted = variantInserts.flatMap((c) => (Array.isArray(c.body) ? c.body : [c.body])) as Array<Record<string, unknown>>;
  expect(inserted.every((v) => v.product_id === "p-divide")).toBe(true);
  expect(inserted.map((v) => v.barcode)).toContain("8905701111124");
});
