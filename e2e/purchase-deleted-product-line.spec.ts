import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * Purchase Entry (Dec 2026): "Cannot save — product was deleted" for BRA. A bill kept open (or
 * its draft brought back) after the product went to the Recycle Bin is refused. The shop now
 * sees which line and size, and can restore the product and save, or remove the lines.
 */
const supplier = { id: "sup-1", organization_id: E2E_ORG_ID, supplier_name: "ACME TEXTILES", deleted_at: null };
const deletedAt = "2026-12-01T10:00:00Z";
const bra = { id: "p1", organization_id: E2E_ORG_ID, product_name: "BRA", brand: "JULIET", deleted_at: deletedAt, deleted_by: E2E_USER_ID };
const braVariant = { id: "v1", product_id: "p1", organization_id: E2E_ORG_ID, size: "34B", color: "", barcode: "100034", stock_qty: 0, deleted_at: deletedAt, active: false };
const shirt = { id: "p2", organization_id: E2E_ORG_ID, product_name: "COTTON SHIRT", deleted_at: null };
const shirtVariant = { id: "v2", product_id: "p2", organization_id: E2E_ORG_ID, size: "M", barcode: "100001", stock_qty: 5, deleted_at: null, active: true };

const line = (temp_id: string, product_id: string, sku_id: string, product_name: string, size: string, barcode: string) => ({
  temp_id, product_id, sku_id, product_name, size, qty: 2, pur_price: 250, sale_price: 499, mrp: 599, gst_per: 5,
  hsn_code: "6212", barcode, discount_percent: 0, line_total: 500, color: "",
});

async function openBillWithBraDraft(page: import("@playwright/test").Page) {
  await page.addInitScript(
    ({ key, draft }) => {
      if (sessionStorage.getItem("__e2e_seeded")) return;
      sessionStorage.setItem("__e2e_seeded", "1");
      sessionStorage.setItem(key, JSON.stringify(draft));
    },
    {
      key: `purchaseEntryState:${E2E_ORG_ID}:${E2E_USER_ID}`,
      draft: {
        lineItems: [line("t1", "p1", "v1", "BRA", "34B", "100034"), line("t2", "p2", "v2", "COTTON SHIRT", "M", "100001")],
        billData: { supplier_id: "", supplier_name: "", supplier_invoice_no: "" },
        entryMode: "inline",
        savedAt: Date.now(),
      },
    },
  );
  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  await expect(page.locator("tr.purchase-bill-line-row")).toHaveCount(2, { timeout: 60_000 });
  await page.locator("#supplier_name").click();
  await page.getByRole("option", { name: "ACME TEXTILES" }).click();
  await page.locator("#supplier_invoice_no").fill("INV-77");
  await page.locator("footer.entry-page-footer").getByRole("button", { name: /Save Bill/ }).click();
  const dialog = page.getByTestId("purchase-deleted-lines-dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

test.beforeEach(async ({ backend }) => {
  // Fresh copies: a restore in one test must not carry into the next.
  backend.addRows("suppliers", [supplier]).addRows("products", [{ ...bra }, { ...shirt }]).addRows("product_variants", [{ ...braVariant }, { ...shirtVariant }]);
  backend.keepInserts("products");
  backend.keepInserts("product_variants");
  backend.onRpc("save_purchase_bill_with_items_atomic", (args) => ({
    ...(args.p_bill as Record<string, unknown>),
    id: "bill-1",
    software_bill_no: "PUR/26-27/1",
    organization_id: E2E_ORG_ID,
  }));
});

test("the refusal names the line and size; Restore and save puts BRA back and saves the bill", async ({ page, backend }) => {
  const dialog = await openBillWithBraDraft(page);
  await expect(dialog.getByTestId("purchase-deleted-lines")).toContainText("BRA · size 34B · 100034");
  await expect(dialog).toContainText("(product deleted)");
  expect(backend.rpcCalls("save_purchase_bill_with_items_atomic")).toHaveLength(0);
  await page.screenshot({ path: test.info().outputPath("purchase-deleted-line.png") });

  await dialog.getByRole("button", { name: "Restore and save" }).click();
  await expect(page.getByRole("dialog", { name: /Bill Saved Successfully/ })).toBeVisible({ timeout: 30_000 });
  expect(backend.tables.products.find((p) => p.id === "p1")?.deleted_at).toBeNull();
  expect(backend.tables.product_variants.find((v) => v.id === "v1")?.deleted_at).toBeNull();
  const saves = backend.rpcCalls("save_purchase_bill_with_items_atomic") as Array<{ p_items: Array<{ sku_id: string }> }>;
  expect(saves).toHaveLength(1);
  expect(saves[0].p_items.map((i) => i.sku_id).sort()).toEqual(["v1", "v2"]);
});

test("Remove these lines takes only BRA off the bill; nothing is restored", async ({ page, backend }) => {
  const dialog = await openBillWithBraDraft(page);
  await dialog.getByRole("button", { name: "Remove these lines" }).click();
  await expect(dialog).toHaveCount(0);
  const rows = page.locator("tr.purchase-bill-line-row");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("COTTON SHIRT");
  expect(backend.tables.products.find((p) => p.id === "p1")?.deleted_at).toBe(deletedAt);
  expect(backend.rpcCalls("save_purchase_bill_with_items_atomic")).toHaveLength(0);
});
