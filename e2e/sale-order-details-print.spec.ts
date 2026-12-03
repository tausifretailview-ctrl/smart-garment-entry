import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * Sale order "Order Details" print (Dec 2026, wholesale footwear): the order by article
 * ("PUL206 - (499.00) - (3X6)"), one row per colour with sizes as 3/2, 4/1, and a grand total.
 * On the Field Sales order screen (shown first) and in the Sale Order / Dispatch print dialog.
 */
const iso = (minsAgo: number) => new Date(Date.now() - minsAgo * 60000).toISOString();
const product = (id: string, name: string, sizeGroup: string | null) => ({
  id, organization_id: E2E_ORG_ID, product_name: name, brand: null, category: "FOOTWEAR", style: null, color: null, gst_per: 5,
  size_group_id: sizeGroup, image_url: null, product_type: "goods", status: "active", deleted_at: null,
});
const line = (id: string, orderId: string, productId: string, name: string, color: string, size: string, qty: number) => ({
  id, order_id: orderId, product_id: productId, variant_id: `v-${id}`, product_name: name, size, color, barcode: `9${id}`,
  order_qty: qty, pending_qty: qty, fulfilled_qty: 0, unit_price: 499, mrp: 699, discount_percent: 0, gst_percent: 5,
  line_total: 499 * qty, deleted_at: null, created_at: iso(10),
});
const order = (id: string, over: Record<string, unknown> = {}) => ({
  id, organization_id: E2E_ORG_ID, order_number: "SO/26-27/1975", customer_id: "c1", customer_name: "SHREE GANESH GARMENTS",
  customer_phone: "9822012345", customer_address: "Laxmi Road", net_amount: 2994, gross_amount: 2994, gst_amount: 142.57,
  discount_amount: 0, flat_discount_amount: 0, flat_discount_percent: 0, round_off: 0, tax_type: "inclusive",
  status: "pending", created_by: E2E_USER_ID, order_date: iso(10), expected_delivery_date: "2026-12-10", created_at: iso(10),
  deleted_at: null, notes: "Deliver before Sunday", acceptance_status: "accepted", customer_accepted: true, salesman: "JAVED",
  dispatch_status: "pending", dispatch_staff: null, dispatch_started_at: null, delivered_at: null, invoiced_sale_number: null, ...over,
});

function setup(backend: import("./support/mockBackend").MockBackend) {
  const lines = [
    line("l1", "o1", "p1", "PUL206", "BK", "4", 1),
    line("l2", "o1", "p1", "PUL206", "BK", "3", 2),
    line("l3", "o1", "p1", "PUL206", "TAN", "5", 1),
    line("l4", "o1", "p2", "TOM100", "NAVY", "7", 2),
  ];
  backend
    .addRows("employees", [{ id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "JAVED BHAI", field_sales_access: true, status: "active", deleted_at: null }])
    .addRows("size_groups", [{ id: "sg1", organization_id: E2E_ORG_ID, group_name: "3-6", sizes: ["3", "4", "5", "6"] }])
    .addRows("products", [product("p1", "PUL206", "sg1"), product("p2", "TOM100", null)])
    .addRows("sale_orders", [{ ...order("o1"), sale_order_items: lines }])
    .addRows("sale_order_items", lines);
}

async function expectOrderDetails(root: import("@playwright/test").Locator) {
  await expect(root).toContainText("Order Details");
  await expect(root).toContainText("SO/26-27/1975");
  await expect(root).toContainText("9822012345");
  await expect(root).toContainText("10/12/2026");
  await expect(root).toContainText("Deliver before Sunday");
  await expect(root.getByTestId("order-details-article")).toHaveText(["PUL206 - (499.00) - (3X6)", "TOM100 - (499.00)"]);
  const colours = root.getByTestId("order-details-colour");
  await expect(colours).toHaveCount(3);
  await expect(colours.nth(0)).toContainText("BK3/2, 4/131497.00");
  await expect(colours.nth(1)).toContainText("TAN5/11499.00");
  await expect(colours.nth(2)).toContainText("NAVY7/22998.00");
  await expect(root.getByTestId("order-details-total")).toContainText("Grand Total62994.00");
}

test.describe("phone", () => {
  test.use({ viewport: { width: 360, height: 760 } });

  test("Field Sales order screen shows Order details first; Bill view still there", async ({ page, backend }) => {
    setup(backend);
    await page.goto(`/${E2E_ORG_SLUG}/salesman/order/o1`);
    const details = page.getByTestId("order-details-print");
    await expect(details).toBeVisible({ timeout: 60_000 });
    await expectOrderDetails(details);
    await expect(page.getByTestId("fs-order-pdf")).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("field-sales-order-details.png"), fullPage: true });

    await page.getByTestId("fs-order-view-bill").click();
    await expect(details).toHaveCount(0);
    await expect(page.getByTestId("fs-order-view")).toContainText("Grand Total");
    await expect(page.getByTestId("fs-order-view")).toContainText("Size: 4 | BK");
  });
});

test("Dispatch print: Order Details style, remembered for the next print", async ({ page, backend }) => {
  setup(backend);
  await page.goto(`/${E2E_ORG_SLUG}/dispatch`);
  const row = page.getByTestId("dispatch-row").filter({ visible: true }).filter({ hasText: "SO/26-27/1975" });
  await row.getByRole("button", { name: "Download SO/26-27/1975" }).click({ timeout: 60_000 });

  const dialog = page.getByRole("alertdialog").filter({ hasText: "Print Sale Order" });
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  await dialog.getByRole("combobox").nth(1).click();
  await page.getByRole("option", { name: "Order Details (colour / size qty)" }).click();
  const details = dialog.getByTestId("order-details-print");
  await expectOrderDetails(details);
  await page.screenshot({ path: test.info().outputPath("dispatch-order-details.png") });

  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  await row.getByRole("button", { name: "Download SO/26-27/1975" }).click();
  await expect(page.getByRole("alertdialog").getByTestId("order-details-print")).toBeVisible({ timeout: 15_000 });
});
