import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * GST Sale/Purchase register (Dec 2026): "Export Failed — Failed to generate GST register" on
 * every export. The sale-returns read embedded customers(gst_number), but sale_returns has no
 * foreign key to customers, so the database refused it (PGRST200). The return customer's GSTIN is
 * now read from customers on its own.
 */
test("Export to Excel works with a sale return, and the return carries its customer's GSTIN", async ({ page, backend }) => {
  const day = new Date().toISOString();
  backend
    .addRows("customers", [{ id: "c1", organization_id: E2E_ORG_ID, customer_name: "MILAN SHOES", gst_number: "27ABCDE1234F1Z5", deleted_at: null }])
    .addRows("sales", [])
    .addRows("sale_returns", [
      {
        id: "sr1", organization_id: E2E_ORG_ID, return_number: "SR/26-27/7", return_date: day.slice(0, 10), customer_name: "MILAN SHOES",
        customer_id: "c1", net_amount: 1050, gst_amount: 50, linked_sale_id: null, deleted_at: null,
      },
    ])
    .addRows("sale_return_items", [{ id: "sri1", return_id: "sr1", gst_percent: 5, line_total: 1050, is_dc_item: false }])
    .addRows("purchase_bills", [])
    .addRows("purchase_returns", []);

  // As the live database does: an embed with no foreign key refuses the whole read.
  await page.route(/\/rest\/v1\/sale_returns\?/, async (route) => {
    if (decodeURIComponent(route.request().url()).includes("customers(")) {
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ code: "PGRST200", message: "Could not find a relationship between 'sale_returns' and 'customers' in the schema cache" }),
      });
      return;
    }
    await route.fallback();
  });

  await page.goto(`/${E2E_ORG_SLUG}/gst-register`);
  const exportButton = page.getByRole("button", { name: "Export to Excel" }).filter({ visible: true });
  await expect(exportButton).toBeVisible({ timeout: 60_000 });
  const download = page.waitForEvent("download");
  await exportButton.click();
  await expect(page.getByText(/GST Register exported with .* 1 sale returns/).filter({ visible: true }).first()).toBeVisible();
  expect((await download).suggestedFilename()).toMatch(/^Sale_Purchase_Register_.*\.xlsx$/);

  expect(backend.readsOf("sale_returns").every((r) => !r.query.includes("customers("))).toBe(true);
  expect(backend.readsOf("customers").some((r) => r.query.includes("gst_number") && r.query.includes("c1"))).toBe(true);
});
