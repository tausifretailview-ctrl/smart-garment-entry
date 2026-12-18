import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Dec 2026: a shop wants to pick Landscape or Portrait each time it prints from Sales Invoices.
 * Settings → Sale → Print format → "Choose format when printing" (off by default) + a second format.
 */
const product = {
  id: "p-rc", organization_id: E2E_ORG_ID, product_name: "RC 5001", style: "LEATHER", brand: "RED CHEIF", category: "CHAPPAL",
  color: "BROWN", deleted_at: null,
};
const item = {
  id: "si-1", sale_id: "sale-4", product_id: "p-rc", variant_id: "v-rc-10", product_name: "RC 5001-LEATHER-RED CHEIF-CHAPPAL",
  size: "10", color: "BROWN", barcode: "500110", quantity: 5, unit_price: 1168.3, mrp: 0, discount_percent: 0, gst_percent: 5,
  line_total: 6133.58, hsn_code: "6403", discount_share: 0, deleted_at: null,
};
const sale = {
  id: "sale-4", organization_id: E2E_ORG_ID, sale_number: "INV/26-27/4", sale_type: "invoice", tax_type: "exclusive",
  sale_date: new Date().toISOString(), created_at: new Date().toISOString(), customer_id: null, customer_name: "CASH",
  customer_phone: "9021706040", gross_amount: 5841.5, discount_amount: 0, flat_discount_amount: 0, flat_discount_percent: 0,
  other_charges: 0, round_off: 0.42, net_amount: 6134, paid_amount: 6134, payment_status: "completed", payment_method: "cash",
  delivery_status: "delivered", total_qty: 5, sale_return_adjust: 0, credit_applied: 0, is_cancelled: false, deleted_at: null,
  sale_items: [item],
};

async function openPrint(page: import("@playwright/test").Page) {
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice-dashboard`);
  const row = page.locator("tr", { hasText: "INV/26-27/4" }).first();
  await expect(row).toBeVisible({ timeout: 60_000 });
  await row.getByTitle("Print Invoice").click();
}

test("Choose format when printing: picker offers Portrait and Landscape, preview uses the one picked", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = {
    sales_bill_format: "a4",
    invoice_template: "wholesale-size-a4",
    ask_print_format: true,
    alt_invoice_template: "wholesale-size-a4-landscape",
  };
  backend.addRows("products", [product]).addRows("sales", [sale]).addRows("sale_items", [item]);

  await openPrint(page);
  const picker = page.getByTestId("print-format-picker");
  await expect(picker).toBeVisible({ timeout: 30_000 });
  await expect(picker).toContainText("Portrait (standing)");
  await expect(picker).toContainText("Landscape (sideways)");

  await picker.getByTestId("print-format-choice-wholesale-size-a4-landscape").click();
  const preview = page.getByRole("dialog").filter({ hasText: "ORIGINAL FOR BUYER" });
  await expect(preview).toBeVisible({ timeout: 30_000 });
  await expect(preview.getByTestId("wholesale-size-a4-landscape").first()).toBeVisible();
  await page.screenshot({ path: "test-results/print-format-landscape.png" });

  await page.keyboard.press("Escape");
  await expect(preview).toBeHidden();
  await openPrint(page);
  await expect(picker).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: "test-results/print-format-picker.png" });
  await page.keyboard.press("1");
  await expect(preview).toBeVisible({ timeout: 30_000 });
  await expect(preview.getByTestId("wholesale-size-a4").first()).toBeVisible();
  await expect(preview.getByTestId("wholesale-size-a4-landscape")).toHaveCount(0);
});

test("Choose format when printing is off by default: Print goes straight to the preview", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = { sales_bill_format: "a4", invoice_template: "wholesale-size-a4" };
  backend.addRows("products", [product]).addRows("sales", [sale]).addRows("sale_items", [item]);

  await openPrint(page);
  const preview = page.getByRole("dialog").filter({ hasText: "ORIGINAL FOR BUYER" });
  await expect(preview).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("print-format-picker")).toHaveCount(0);
});
