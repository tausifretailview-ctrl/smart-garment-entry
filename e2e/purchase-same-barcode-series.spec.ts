import type { Page } from "@playwright/test";
import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, type MockBackend } from "./support/mockBackend";

/**
 * Patel R Choice (Dec 2026): products were first bought by Excel import with the shop's own
 * barcodes (1050001004 …). With Settings → Purchase → Same barcode series ON, a repeat purchase
 * keeps that barcode — also when the product is picked by name. A new sale price is a second price
 * on the SAME barcode (a sibling row); the old stock keeps its price. No new barcode.
 */
const supplier = { id: "sup-1", organization_id: E2E_ORG_ID, supplier_name: "R K CREATION", deleted_at: null };
const product = {
  id: "p-olive", organization_id: E2E_ORG_ID, product_name: "BLUE OLIVES SHIRTS", brand: "BLUE OLIVES",
  category: "MENS", style: "ROUND NECK", color: "", hsn_code: "6109", gst_per: 5, purchase_gst_percent: 5,
  default_pur_price: 921.6, default_sale_price: 1599, size_group_id: null, uom: "NOS", requires_imei: false,
  status: "active", deleted_at: null, product_type: "goods",
};
const variant = {
  id: "v-1005", organization_id: E2E_ORG_ID, product_id: product.id, size: "None", color: "", barcode: "1050001005",
  barcode_source: "generated", pur_price: 921.6, sale_price: 1599, mrp: 0, stock_qty: 8, active: true, deleted_at: null,
  created_at: "2026-12-01T10:00:00Z", last_purchase_date: null, products: product,
};

async function pickByName(page: Page, backend: MockBackend, sameBarcodeSeries: boolean) {
  backend.tables.settings[0].purchase_settings = { same_barcode_series: sameBarcodeSeries };
  backend.addRows("suppliers", [supplier]).addRows("products", [product]).addRows("product_variants", [{ ...variant }]);
  // The first purchase (Excel import, PUR/26-27/3) of this barcode: it has stock history.
  backend.addRows("purchase_items", [{ id: "pi-1", bill_id: "bill-0", sku_id: variant.id, product_id: product.id, qty: 8, deleted_at: null }]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  await page.getByPlaceholder("SEARCH BY NAME, BRAND, CATEGORY OR STYLE...").filter({ visible: true }).fill("OLIVES", { timeout: 60_000 });
  const rows = page.locator(".purchase-search-dropdown").filter({ visible: true }).locator(":scope > div");
  await expect(rows).toHaveCount(1);
  await rows.first().locator("button").first().click();
  return page.locator("tr.purchase-bill-line-row").filter({ visible: true });
}

test("Same barcode series ON: picked by name, new sale price — same barcode, old stock keeps its price", async ({ page, backend }) => {
  backend.keepInserts("product_variants", "products");
  backend.onRpc("save_purchase_bill_with_items_atomic", (args) => ({
    ...(args.p_bill as Record<string, unknown>),
    id: "bill-1",
    software_bill_no: "PUR/26-27/4",
    organization_id: E2E_ORG_ID,
  }));
  const line = await pickByName(page, backend, true);
  await expect(line).toHaveCount(1);
  await expect(line).toContainText("1050001005");

  // New sale price on this purchase.
  const sale = line.locator("input.bg-blue-50");
  await sale.fill("1699");
  await sale.press("Tab");

  await page.locator("#supplier_name").click();
  await page.getByRole("option", { name: "R K CREATION" }).click();
  await page.locator("#supplier_invoice_no").fill("1190");
  await page.locator("footer.entry-page-footer").getByRole("button", { name: /Save Bill/ }).click();
  await expect(page.getByRole("dialog", { name: /Bill Saved Successfully/ })).toBeVisible();

  const { p_items } = backend.rpcCalls("save_purchase_bill_with_items_atomic")[0] as { p_items: Record<string, unknown>[] };
  expect(p_items).toHaveLength(1);
  expect(p_items[0]).toMatchObject({ barcode: "1050001005", sale_price: 1699 });

  // One sibling row for ₹1,699 with the SAME barcode; no barcode was generated.
  const inserted = backend.calls
    .filter((c) => c.kind === "insert" && c.name === "product_variants")
    .map((c) => (Array.isArray(c.body) ? c.body[0] : c.body) as Record<string, unknown>);
  expect(inserted).toHaveLength(1);
  expect(inserted[0]).toMatchObject({ barcode: "1050001005", sale_price: 1699, stock_qty: 0 });
  expect(p_items[0].sku_id).not.toBe("v-1005");
  expect(backend.rpcCalls("generate_next_barcode")).toHaveLength(0);
  expect(backend.rpcCalls("generate_next_barcodes")).toHaveLength(0);
  // The old row (8 pieces at ₹1,599) keeps its price (kept table: updates by id apply to it).
  expect(backend.tables.product_variants.find((r) => r.id === "v-1005")).toMatchObject({ sale_price: 1599, barcode: "1050001005" });
});

test("Save pressed while the new price is still syncing: one new row, not two", async ({ page, backend }) => {
  // The changed price syncs to its item ~0.6 s later and makes the ₹1,699 row. On a slow
  // connection Save was pressed meanwhile and the save made the same row again.
  backend.keepInserts("product_variants", "products");
  backend.delayWrites("products", 2500);
  backend.onRpc("save_purchase_bill_with_items_atomic", (args) => ({
    ...(args.p_bill as Record<string, unknown>),
    id: "bill-1",
    software_bill_no: "PUR/26-27/4",
    organization_id: E2E_ORG_ID,
  }));
  const line = await pickByName(page, backend, true);
  await page.locator("#supplier_name").click();
  await page.getByRole("option", { name: "R K CREATION" }).click();
  await page.locator("#supplier_invoice_no").fill("1191");

  const sale = line.locator("input.bg-blue-50");
  await sale.fill("1699");
  await sale.press("Tab");
  // The sync has started making the new row (its product insert is still on its way).
  await expect.poll(() => backend.calls.filter((c) => c.kind === "insert" && c.name === "products").length).toBe(1);
  await page.locator("footer.entry-page-footer").getByRole("button", { name: /Save Bill/ }).click();
  await expect(page.getByRole("dialog", { name: /Bill Saved Successfully/ })).toBeVisible({ timeout: 30_000 });

  const inserted = backend.calls.filter((c) => c.kind === "insert" && c.name === "product_variants");
  expect(inserted).toHaveLength(1);
  expect(backend.calls.filter((c) => c.kind === "insert" && c.name === "products")).toHaveLength(1);
  const { p_items } = backend.rpcCalls("save_purchase_bill_with_items_atomic")[0] as { p_items: Record<string, unknown>[] };
  const newRow = backend.tables.product_variants.find((r) => r.id !== "v-1005" && r.barcode === "1050001005");
  expect(p_items[0]).toMatchObject({ sku_id: newRow?.id, barcode: "1050001005", sale_price: 1699 });
});

test("Same barcode series ON: same price again — the same row, nothing new", async ({ page, backend }) => {
  backend.keepInserts("product_variants", "products");
  backend.onRpc("save_purchase_bill_with_items_atomic", (args) => ({
    ...(args.p_bill as Record<string, unknown>),
    id: "bill-2",
    software_bill_no: "PUR/26-27/5",
    organization_id: E2E_ORG_ID,
  }));
  const line = await pickByName(page, backend, true);
  await expect(line).toContainText("1050001005");
  await page.locator("#supplier_name").click();
  await page.getByRole("option", { name: "R K CREATION" }).click();
  await page.locator("#supplier_invoice_no").fill("1191");
  await page.locator("footer.entry-page-footer").getByRole("button", { name: /Save Bill/ }).click();
  await expect(page.getByRole("dialog", { name: /Bill Saved Successfully/ })).toBeVisible();
  const { p_items } = backend.rpcCalls("save_purchase_bill_with_items_atomic")[0] as { p_items: Record<string, unknown>[] };
  expect(p_items[0]).toMatchObject({ sku_id: "v-1005", barcode: "1050001005", sale_price: 1599 });
  expect(backend.calls.filter((c) => c.kind === "insert" && c.name === "product_variants")).toHaveLength(0);
});

test("Same barcode series OFF: picking the shop's own barcode by name still gives a new barcode", async ({ page, backend }) => {
  await pickByName(page, backend, false);
  await expect
    .poll(
      () =>
        backend.calls.filter((c) => c.kind === "insert" && c.name === "product_variants").length +
        backend.rpcCalls("generate_next_barcode").length +
        backend.rpcCalls("generate_next_barcodes").length,
    )
    .toBeGreaterThan(0);
});
