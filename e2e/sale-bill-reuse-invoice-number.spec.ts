import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Sale Bill → reuse a free invoice number (Dec 2026): a bill deleted from the middle of the
 * series leaves its number free; with Settings → Sale "Reuse free invoice numbers" on, a new
 * bill can take it.
 */
const fy = (() => {
  const ist = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const start = ist.getMonth() + 1 >= 4 ? ist.getFullYear() : ist.getFullYear() - 1;
  return `${String(start).slice(2)}-${String(start + 1).slice(2)}`;
})();
const no = (n: number) => `INV/${fy}/${n}`;
const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "MR50", brand: "A WALK", category: "SHOES", style: null, color: "BK",
  hsn_code: "6403", gst_per: 5, uom: "NOS", product_type: "goods", status: "active", deleted_at: null,
};
const variant = { id: "v8", product_id: "p1", organization_id: E2E_ORG_ID, size: "8", color: "BK", barcode: "200008", sale_price: 499, mrp: 699, pur_price: 300, stock_qty: 20, active: true, deleted_at: null, products: product };
const sale = (id: string, n: number, deleted: boolean, extra: Record<string, unknown> = {}) => ({
  id, organization_id: E2E_ORG_ID, sale_number: no(n), sale_type: "invoice", sale_date: "2026-11-20T10:00:00Z", created_at: "2026-11-20T10:00:00Z",
  customer_name: "RAVI KUMAR", net_amount: 2124, deleted_at: deleted ? "2026-11-21T10:00:00Z" : null, is_cancelled: false, ...extra,
});

const customer = { id: "cust-1", organization_id: E2E_ORG_ID, customer_name: "MILAN SHOES", phone: "9820567827", opening_balance: 0, deleted_at: null };

async function pickCustomer(page: import("@playwright/test").Page) {
  await page.getByRole("combobox").filter({ hasText: /Search customer by name, phone/ }).click();
  await page.getByPlaceholder("Search by name, phone, email...").fill("MILAN");
  await page.getByRole("option", { name: /MILAN SHOES/ }).click();
}

function setup(backend: import("./support/mockBackend").MockBackend, reuse: boolean) {
  backend.tables.settings[0].sale_settings = { ...(backend.tables.settings[0].sale_settings as object), reuse_invoice_numbers: reuse };
  backend
    .addRows("customers", [customer])
    .addRows("products", [product])
    .addRows("product_variants", [variant])
    .addRows("sales", [sale("s1", 1, false), sale("s2", 2, true), sale("s3", 3, false), sale("s4", 4, false)]);
}

test("Settings on: pick the deleted bill's number; the bill is saved under it", async ({ page, backend }) => {
  setup(backend, true);
  backend.onRpc("save_sale_with_items_atomic", (args) => ({
    sale: { ...(args.p_sale as Record<string, unknown>), id: "sale-new" },
    items_inserted: (args.p_items as unknown[]).length,
    settled: true,
  }));
  backend.onRpc("save_sale_with_items_numbered", () => {
    throw new Error("the series number must not be taken when a free number is picked");
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
  const invoiceNo = page.getByTestId("invoice-no").filter({ visible: true });
  await expect(invoiceNo).toHaveValue(no(5), { timeout: 60_000 });

  await page.getByTestId("free-invoice-numbers-button").filter({ visible: true }).click();
  const list = page.getByTestId("free-invoice-numbers");
  const free = list.getByTestId("free-invoice-number");
  await expect(free).toHaveCount(1);
  await expect(free.first()).toContainText(no(2));
  await expect(free.first()).toContainText("Deleted bill · RAVI KUMAR");
  await expect(free.first()).toContainText("₹2,124");
  await page.screenshot({ path: test.info().outputPath("free-invoice-numbers.png") });
  await free.first().click();
  await expect(invoiceNo).toHaveValue(no(2));
  await expect(page.getByTestId("invoice-no-reused").filter({ visible: true })).toBeVisible();

  await pickCustomer(page);
  const scan = page.getByPlaceholder("Scan barcode...").filter({ visible: true });
  await scan.fill("200008");
  await scan.press("Enter");
  await expect(page.locator("tr", { hasText: "200008" })).toHaveCount(1);
  await page.keyboard.press("Control+s");
  await expect(page.getByRole("alertdialog", { name: "Print Invoice?" })).toBeVisible();

  const saves = backend.rpcCalls("save_sale_with_items_atomic") as Array<{ p_sale: Record<string, unknown> }>;
  expect(saves).toHaveLength(1);
  expect(saves[0].p_sale.sale_number).toBe(no(2));
  expect(backend.rpcCalls("save_sale_with_items_numbered")).toHaveLength(0);
});

test("the picked number was taken meanwhile: the save stops and says so", async ({ page, backend }) => {
  setup(backend, true);
  await page.route(/\/rest\/v1\/rpc\/save_sale_with_items_atomic/, (route) =>
    route.fulfill({
      status: 409,
      json: { code: "23505", message: 'duplicate key value violates unique constraint "uq_sales_org_number_active"' },
      headers: { "access-control-allow-origin": "*" },
    }),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
  await expect(page.getByTestId("invoice-no").filter({ visible: true })).toHaveValue(no(5), { timeout: 60_000 });
  await page.getByTestId("free-invoice-numbers-button").filter({ visible: true }).click();
  await page.getByTestId("free-invoice-number").first().click();
  await pickCustomer(page);
  const scan = page.getByPlaceholder("Scan barcode...").filter({ visible: true });
  await scan.fill("200008");
  await scan.press("Enter");
  await expect(page.locator("tr", { hasText: "200008" })).toHaveCount(1);
  await page.keyboard.press("Control+s");
  await expect(page.getByText(`Invoice number ${no(2)} was taken by another bill just now.`, { exact: false }).first()).toBeVisible();
});

test("setting off (default): no free-number button", async ({ page, backend }) => {
  setup(backend, false);
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice`);
  await expect(page.getByTestId("invoice-no").filter({ visible: true })).toHaveValue(no(5), { timeout: 60_000 });
  await expect(page.getByTestId("free-invoice-numbers-button")).toHaveCount(0);
});

test("Settings → Sale: the switch is saved", async ({ page, backend }) => {
  backend.keepInserts("settings");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/sale-settings`);
  await page.getByRole("tab", { name: /^Sale$/ }).filter({ visible: true }).first().click({ timeout: 60_000 });
  const box = page.locator("#reuse_invoice_numbers").filter({ visible: true });
  await box.scrollIntoViewIfNeeded();
  await box.click();
  await page.getByRole("button", { name: /Save Settings/i }).filter({ visible: true }).first().click();
  await expect
    .poll(() => (backend.tables.settings[0].sale_settings as Record<string, unknown>).reuse_invoice_numbers)
    .toBe(true);
});
