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

/** No real print dialog in the test browser; count what react-to-print sends to print. */
async function stubPrint(page: import("@playwright/test").Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __printed: string[] };
    w.__printed = [];
    window.print = () => {};
    const desc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "contentWindow")!;
    Object.defineProperty(HTMLIFrameElement.prototype, "contentWindow", {
      get() {
        const cw = desc.get!.call(this) as Window | null;
        if (cw) {
          cw.print = () => {
            const doc = cw.document;
            const css = Array.from(doc.querySelectorAll("style")).map((st) => st.textContent || "").join("\n");
            const layout = doc.querySelector('[data-testid="wholesale-size-a4-landscape"]')
              ? "landscape"
              : doc.querySelector('[data-testid="wholesale-size-a4"]')
                ? "portrait"
                : "other";
            w.__printed.push(`${layout}|${/size:\s*A4 landscape/.test(css) ? "A4 landscape" : "A4 portrait"}`);
          };
        }
        return cw;
      },
    });
  });
}

async function openPrint(page: import("@playwright/test").Page) {
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice-dashboard`);
  const row = page.locator("tr", { hasText: "INV/26-27/4" }).first();
  await expect(row).toBeVisible({ timeout: 60_000 });
  await row.getByTitle("Print Invoice").click();
}

test("Choose format when printing: picker offers Portrait and Landscape, then prints directly in the one picked", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = {
    sales_bill_format: "a4",
    invoice_template: "wholesale-size-a4",
    ask_print_format: true,
    alt_invoice_template: "wholesale-size-a4-landscape",
  };
  backend.addRows("products", [product]).addRows("sales", [sale]).addRows("sale_items", [item]);
  await stubPrint(page);
  const printed = () => page.evaluate(() => (window as unknown as { __printed: string[] }).__printed);

  await openPrint(page);
  const picker = page.getByTestId("print-format-picker");
  await expect(picker).toBeVisible({ timeout: 30_000 });
  await expect(picker).toContainText("Portrait (standing)");
  await expect(picker).toContainText("Landscape (sideways)");
  await page.screenshot({ path: "test-results/print-format-picker.png" });

  // Landscape: no Print Preview window, straight to print on a sideways A4.
  await picker.getByTestId("print-format-choice-wholesale-size-a4-landscape").click();
  await expect.poll(printed, { timeout: 30_000 }).toEqual(["landscape|A4 landscape"]);
  await expect(page.getByRole("dialog").filter({ hasText: "Print Preview" })).toHaveCount(0);

  // Key 1: the shop's own portrait layout.
  await page.locator("tr", { hasText: "INV/26-27/4" }).first().getByTitle("Print Invoice").click();
  await expect(picker).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("1");
  await expect.poll(printed, { timeout: 30_000 }).toEqual(["landscape|A4 landscape", "portrait|A4 portrait"]);
  await expect(page.getByRole("dialog").filter({ hasText: "Print Preview" })).toHaveCount(0);
});

test("Choose format when printing is off by default: Print goes straight to print, no preview", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = { sales_bill_format: "a4", invoice_template: "wholesale-size-a4" };
  backend.addRows("products", [product]).addRows("sales", [sale]).addRows("sale_items", [item]);

  await stubPrint(page);
  await openPrint(page);
  const printed = () => page.evaluate(() => (window as unknown as { __printed: string[] }).__printed);
  await expect.poll(printed, { timeout: 30_000 }).toEqual(["portrait|A4 portrait"]);
  await expect(page.getByTestId("print-format-picker")).toHaveCount(0);
  await expect(page.getByRole("dialog").filter({ hasText: "Print Preview" })).toHaveCount(0);
});
