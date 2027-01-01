import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID, type MockBackend } from "./support/mockBackend";
import type { Page } from "@playwright/test";

/**
 * Field Sales → Purchase (Tausif, 1 Jan 2027): a salesman with the right adds a purchase bill on
 * the phone: supplier from the drop-down, product search, qty of each size, a new product, Save.
 * Save is one call (save_phone_purchase, SQL 246); the barcodes come back from the database.
 */
const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "TENIS 401", brand: "RELAXO", category: "SHOES", style: "SPORTS", color: null,
  hsn_code: "6404", gst_per: 5, purchase_gst_percent: 5, sale_gst_percent: 5, size_group_id: "g1", image_url: null, product_type: "goods",
  status: "active", deleted_at: null, default_pur_price: 300, default_sale_price: 450, uom: "PAIR",
};
const variants = ["6", "7", "8"].map((size, i) => ({
  id: `v-${size}`, product_id: "p1", organization_id: E2E_ORG_ID, size, color: "BLACK", barcode: `1000${i + 1}`,
  sale_price: 450, mrp: 599, pur_price: 300, stock_qty: i * 4, active: true, deleted_at: null, created_at: "2026-12-01T00:00:00Z",
}));

const saved = (args: Record<string, unknown>) => {
  const items = args.p_items as Array<Record<string, unknown>>;
  const products = args.p_products as Array<Record<string, unknown>>;
  const bill = args.p_bill as Record<string, unknown>;
  return {
    id: "b9", software_bill_no: "PUR/26-27/42", supplier_id: "s1", supplier_name: "RELAXO FOOTWEAR", supplier_invoice_no: "RF-77",
    bill_date: bill.bill_date, net_amount: bill.net_amount, total_qty: items.reduce((s, i) => s + Number(i.qty), 0), already_saved: false,
    items: items.map((i, n) => ({
      product_name: String(products.find((p) => p.key === i.product_key)?.product_name ?? "TENIS 401"),
      brand: "RELAXO", color: i.color, size: i.size, barcode: `2000${n + 1}`, qty: i.qty, pur_price: i.pur_price, sale_price: i.sale_price, mrp: i.mrp, line_total: i.line_total,
    })),
  };
};

function shop(backend: MockBackend, sale: Record<string, unknown> = { field_sales_purchase_entry: true }, purchase: Record<string, unknown> = { show_mrp: true, default_tax_rate: 5 }) {
  Object.assign(backend.tables.settings[0], { sale_settings: sale, purchase_settings: purchase });
  backend
    .addRows("employees", [{ id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "JAVED BHAI", field_sales_access: true, field_purchase_access: true, status: "active", deleted_at: null }])
    .addRows("suppliers", [
      { id: "s2", organization_id: E2E_ORG_ID, supplier_name: "BATA INDIA", phone: "9800000002", deleted_at: null },
      { id: "s1", organization_id: E2E_ORG_ID, supplier_name: "RELAXO FOOTWEAR", phone: "9800000001", deleted_at: null },
    ])
    .addRows("size_groups", [{ id: "g1", organization_id: E2E_ORG_ID, group_name: "GENTS 6-10", sizes: ["6", "7", "8", "9", "10"] }])
    .addRows("products", [product])
    .addRows("product_variants", variants);
  backend.onRpc("can_add_phone_purchase", () => true);
  backend.onRpc("phone_purchase_bills", () => [
    { id: "b1", software_bill_no: "PUR/26-27/41", supplier_name: "BATA INDIA", supplier_invoice_no: "B-9", bill_date: "2026-12-30", net_amount: 12600, total_qty: 24, total_items: 6, created_at: "2026-12-30T08:00:00Z", is_cancelled: false },
  ]);
  backend.onRpc("save_phone_purchase", saved);
}

const noSideScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test.use({ viewport: { width: 360, height: 760 } });

test("a salesman with the right adds a purchase bill size by size, with a new product", async ({ page, backend }) => {
  shop(backend);
  await page.goto(`/${E2E_ORG_SLUG}/salesman`);
  await page.getByTestId("fs-quick-purchase").click({ timeout: 60_000 });
  await expect(page.getByTestId("pp-bill-row")).toContainText("BATA INDIA");
  await page.getByTestId("pp-new").click();

  // Supplier: drop-down of the shop's suppliers.
  await page.getByTestId("pp-supplier-open").click();
  await expect(page.getByTestId("pp-supplier-list")).toContainText("BATA INDIA");
  await page.getByTestId("pp-supplier-search").fill("rel");
  await page.getByTestId("pp-supplier-list").getByText("RELAXO FOOTWEAR").click();
  await page.getByTestId("pp-invoice-no").fill("rf-77");

  // An old product: every size with its stock, the size group's other sizes as New.
  await page.getByTestId("pp-search").fill("tenis");
  await expect(page.getByTestId("pp-result")).toContainText("TENIS 401");
  await page.getByTestId("pp-result").click();
  const sheet = page.getByTestId("pp-article-sheet");
  await expect(sheet.getByTestId("pp-size-BLACK-7")).toContainText("Stock 4");
  await expect(sheet.getByTestId("pp-size-BLACK-9")).toContainText("New");
  await expect(sheet.getByTestId("pp-rate-pur")).toHaveValue("300");
  await sheet.getByTestId("pp-size-BLACK-7").getByRole("textbox").fill("6");
  await sheet.getByTestId("pp-size-BLACK-8").getByRole("button", { name: /^More/ }).click();
  await sheet.getByTestId("pp-size-BLACK-9").getByRole("textbox").fill("3");
  await expect(sheet.getByTestId("pp-article-qty")).toHaveText("10 pcs");
  await noSideScroll(page);
  await sheet.getByTestId("pp-article-done").click();
  await expect(page.getByTestId("pp-article")).toContainText("7 × 6");

  // A new product, saved with the bill.
  await page.getByTestId("pp-new-product").click();
  await sheet.getByTestId("pp-new-name").fill("jogger 1201");
  await sheet.getByTestId("pp-rate-pur").fill("200");
  await sheet.getByTestId("pp-rate-sale").fill("350");
  await sheet.getByRole("button", { name: "GENTS 6-10" }).click();
  await sheet.getByRole("button", { name: "2", exact: true }).click();
  await expect(sheet.getByTestId("pp-article-qty")).toHaveText("10 pcs");
  await sheet.getByTestId("pp-article-done").click();

  // 10 × 300 + 10 × 200 + 5% GST.
  await expect(page.getByTestId("pp-total-qty")).toContainText("20 pcs");
  await expect(page.getByTestId("pp-net")).toHaveText("₹5,250");
  await noSideScroll(page);
  await page.getByTestId("pp-save").click();

  await expect(page.getByTestId("pp-saved-no")).toHaveText("PUR/26-27/42");
  await expect(page.getByTestId("pp-saved-lines")).toContainText("20001");
  const [call] = backend.rpcCalls("save_phone_purchase");
  expect(call.p_organization_id).toBe(E2E_ORG_ID);
  expect(call.p_bill).toMatchObject({ supplier_id: "s1", supplier_invoice_no: "RF-77", gst_amount: 250, net_amount: 5250 });
  expect(call.p_items).toHaveLength(8);
  // Nothing was written except by that one call.
  expect(backend.calls.filter((c) => c.kind !== "rpc" && ["products", "product_variants", "purchase_bills", "purchase_items", "suppliers"].includes(c.name))).toEqual([]);

  // New bill starts empty.
  await page.getByTestId("pp-new-bill").click();
  await expect(page.getByTestId("pp-save")).toBeDisabled();
  await expect(page.getByTestId("pp-supplier-open")).toContainText("Pick supplier");
});

test("the bill stays on the phone, a lost answer never saves it twice, and the same supplier bill is asked", async ({ page, backend }) => {
  shop(backend);
  await page.goto(`/${E2E_ORG_SLUG}/salesman/purchase/new`);
  await page.getByTestId("pp-supplier-open").click({ timeout: 60_000 });
  await page.getByTestId("pp-supplier-list").getByText("RELAXO FOOTWEAR").click();
  await page.getByTestId("pp-search").fill("tenis");
  await page.getByTestId("pp-result").click();
  await page.getByTestId("pp-size-BLACK-6").getByRole("textbox").fill("12");
  await page.getByTestId("pp-article-done").click();
  await expect(page.getByTestId("pp-total-qty")).toContainText("12 pcs");

  // The phone closes the app: the bill is there again.
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.getByTestId("pp-total-qty")).toContainText("12 pcs", { timeout: 60_000 });
  await expect(page.getByTestId("pp-supplier-open")).toContainText("RELAXO FOOTWEAR");

  // 1st Save: no answer. 2nd: the database says the supplier bill is already there.
  const sent: Array<Record<string, Record<string, unknown>>> = [];
  let n = 0;
  await page.route("**/rest/v1/rpc/save_phone_purchase", async (route) => {
    sent.push(route.request().postDataJSON());
    n += 1;
    if (n === 1) return route.abort("connectionreset");
    if (n === 2) {
      return route.fulfill({
        status: 400,
        json: { code: "P0001", message: "Bill no RF-77 of RELAXO FOOTWEAR is already saved as PUR/26-27/40.", hint: "same_supplier_invoice", details: null },
      });
    }
    return route.fulfill({ json: saved(route.request().postDataJSON()) });
  });
  await page.getByTestId("pp-save").click();
  await expect(page.getByText("No answer from the shop")).toBeVisible();
  await page.getByRole("button", { name: /ok/i }).click();
  await page.getByTestId("pp-save").click();
  await expect(page.getByText("This supplier bill is already saved")).toBeVisible();
  await page.getByRole("button", { name: "Save again" }).click();
  await expect(page.getByTestId("pp-saved")).toBeVisible();
  // Every attempt carries the same bill time, so the database can tell it is one bill.
  expect(new Set(sent.map((s) => s.p_bill.bill_entry_at)).size).toBe(1);
  expect(sent.map((s) => s.p_bill.allow_same_invoice === true)).toEqual([false, false, true]);
});

test("without the right there is no Purchase tile, and the page says whom to ask", async ({ page, backend }) => {
  shop(backend);
  backend.onRpc("can_add_phone_purchase", () => false);
  await page.goto(`/${E2E_ORG_SLUG}/salesman`);
  await expect(page.getByTestId("fs-home")).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => backend.rpcCalls("can_add_phone_purchase").length).toBeGreaterThan(0);
  await expect(page.getByTestId("fs-quick-purchase")).toHaveCount(0);
  await page.goto(`/${E2E_ORG_SLUG}/salesman/purchase/new`);
  await expect(page.getByTestId("pp-no-right")).toContainText("Ask the owner", { timeout: 60_000 });
});

test("Settings → Sale Order: the switch shows the salesmen, and a tick is saved on the employee", async ({ page, backend }) => {
  shop(backend, { field_sales_purchase_entry: true });
  backend.keepInserts("employees").addRows("employees", [
    { id: "e2", organization_id: E2E_ORG_ID, employee_name: "SAMEER KHAN", field_sales_access: true, field_purchase_access: false, status: "active", deleted_at: null },
  ]);
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  await page.getByRole("button", { name: "Sale Settings" }).click({ timeout: 60_000 });
  await page.getByRole("tab", { name: "Sale Order" }).click();
  const box = page.getByTestId("field-purchase-salesmen").filter({ visible: true });
  await expect(box).toContainText("SAMEER KHAN");
  await expect(box.getByLabel("JAVED BHAI")).toBeChecked();
  await expect(box.getByLabel("SAMEER KHAN")).not.toBeChecked();
  await box.getByLabel("SAMEER KHAN").click();
  await expect(box.getByLabel("SAMEER KHAN")).toBeChecked();
  expect(backend.calls.filter((c) => c.kind === "update" && c.name === "employees").map((c) => c.body)).toEqual([{ field_purchase_access: true }]);
});
