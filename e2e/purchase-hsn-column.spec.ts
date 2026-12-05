import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * Purchase Entry (Dec 2026): the lines table has an HSN column (before GST %), as Sale Bill has.
 * It shows each line's HSN; a line without one shows "—", and a double-click opens the Edit
 * panel to fill it in.
 */
const shoe = { id: "p1", organization_id: E2E_ORG_ID, product_name: "CAMP ELOY", hsn_code: "6404", gst_per: 5, deleted_at: null };
const shoeVariant = { id: "v1", product_id: "p1", organization_id: E2E_ORG_ID, size: "6", barcode: "8905701035585", stock_qty: 4, deleted_at: null, active: true };
const sock = { id: "p2", organization_id: E2E_ORG_ID, product_name: "COTTON SOCKS", hsn_code: "", gst_per: 5, deleted_at: null };
const sockVariant = { id: "v2", product_id: "p2", organization_id: E2E_ORG_ID, size: "FREE", barcode: "100002", stock_qty: 1, deleted_at: null, active: true };

const line = (temp_id: string, product_id: string, sku_id: string, product_name: string, size: string, barcode: string, hsn_code: string) => ({
  temp_id, product_id, sku_id, product_name, size, qty: 2, pur_price: 250, sale_price: 499, mrp: 599, gst_per: 5,
  hsn_code, barcode, discount_percent: 0, line_total: 500, color: "",
});

test("HSN column before GST % shows each line's HSN; double-click opens the Edit panel", async ({ page, backend }) => {
  backend.addRows("products", [shoe, sock]).addRows("product_variants", [shoeVariant, sockVariant]);
  await page.addInitScript(
    ({ key, draft }) => {
      if (sessionStorage.getItem("__e2e_seeded")) return;
      sessionStorage.setItem("__e2e_seeded", "1");
      sessionStorage.setItem(key, JSON.stringify(draft));
    },
    {
      key: `purchaseEntryState:${E2E_ORG_ID}:${E2E_USER_ID}`,
      draft: {
        lineItems: [
          line("t1", "p1", "v1", "CAMP ELOY", "6", "8905701035585", "6404"),
          line("t2", "p2", "v2", "COTTON SOCKS", "FREE", "100002", ""),
        ],
        billData: { supplier_id: "", supplier_name: "", supplier_invoice_no: "" },
        entryMode: "inline",
        savedAt: Date.now(),
      },
    },
  );
  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  const rows = page.locator("tr.purchase-bill-line-row");
  await expect(rows).toHaveCount(2, { timeout: 60_000 });

  const headings = (await page.locator("table.erp-entry-lines-table thead th").allTextContents()).map((t) => t.trim());
  // The shop's label from Settings → product fields ("HSN Code" by default).
  const hsnAt = headings.indexOf("HSN CODE");
  expect(hsnAt).toBeGreaterThan(0);
  expect(headings[hsnAt + 1]).toBe("GST %");

  await expect(rows.nth(0).locator("td.pur-col-hsn")).toHaveText("6404");
  await expect(rows.nth(1).locator("td.pur-col-hsn")).toHaveText("—");
  await page.screenshot({ path: test.info().outputPath("purchase-hsn-column.png") });

  await rows.nth(0).locator("td.pur-col-hsn").dblclick();
  const panel = page.getByRole("dialog");
  await expect(panel).toBeVisible();
  await expect(panel.getByText(/HSN/).first()).toBeVisible();
});
