import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * Field Sales, Jindal Trading (Dec 2026):
 *  - "Unsaved Sale Order Found" came back again and again (after Back, and over the order being
 *    typed, every time the order saved itself as a draft);
 *  - the catalogue showed one article several times (one card per price), each with some sizes.
 */
const salesman = { id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "NARAYAN", field_sales_access: true, status: "active", deleted_at: null };
const customer = { id: "c1", organization_id: E2E_ORG_ID, customer_name: "NAVRANG SHOES", phone: "9822012345", address: "Old Panvel", opening_balance: 0, deleted_at: null, status: "active" };
const draftLine = {
  id: "i1",
  product: { id: "p1", product_name: "959", brand: "RED CHIEF", category: "FOOTWEAR", gst_per: 5, image_url: null },
  variant: { id: "v1", product_id: "p1", size: "7", color: "TAN", barcode: "B1", mrp: 2795, sale_price: 1611, stock_qty: 7 },
  quantity: 2,
  unit_price: 1611,
  discount_percent: 0,
  gst_percent: 5,
  line_total: 3222,
};
const draftRow = (orderItems: unknown[]) => ({
  id: "d1",
  organization_id: E2E_ORG_ID,
  draft_type: "salesman_sale_order",
  created_by: E2E_USER_ID,
  draft_data: { selectedCustomer: customer, orderItems, notes: "", orderNumber: "" },
  updated_at: new Date().toISOString(),
});

test.use({ viewport: { width: 360, height: 760 } });

function setup(backend: import("./support/mockBackend").MockBackend) {
  backend
    .addRows("employees", [salesman])
    .addRows("customers", [customer])
    .addRows("sale_orders", [])
    .addRows("sale_order_items", [])
    .addRows("products", [])
    .addRows("product_variants", []);
  backend.onRpc("peek_sale_order_number", () => "SO/26-27/12");
}

const draftQuestion = (page: import("@playwright/test").Page) => page.getByRole("alertdialog").filter({ hasText: "Unsaved Sale Order Found" });

test("the draft question is asked once; the order saving itself does not bring it back", async ({ page, backend }) => {
  setup(backend);
  backend.addRows("drafts", [draftRow([draftLine])]);
  await page.goto(`/${E2E_ORG_SLUG}/salesman/order/new`);
  await expect(draftQuestion(page)).toBeVisible({ timeout: 60_000 });
  await draftQuestion(page).getByRole("button", { name: "Resume Draft" }).click();
  await expect(page.getByTestId("fs-order-entry")).toContainText("959");

  // The phone screen turns off and on: the order is saved as a draft (as before) ...
  const upserts = () => backend.calls.filter((c) => c.name === "drafts" && (c.kind === "upsert" || c.kind === "insert")).length;
  const before = upserts();
  await page.evaluate(() => {
    const set = (v: string) => Object.defineProperty(document, "visibilityState", { value: v, configurable: true });
    set("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    set("visible");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(upserts, { timeout: 10_000 }).toBeGreaterThan(before);
  // ... but the question does not come back over the order.
  await page.waitForTimeout(1500);
  await expect(draftQuestion(page)).toHaveCount(0);
});

test("closed with Back: not asked again in this session", async ({ page, backend }) => {
  setup(backend);
  backend.addRows("drafts", [draftRow([draftLine])]);
  await page.goto(`/${E2E_ORG_SLUG}/salesman/order/new`);
  await expect(draftQuestion(page)).toBeVisible({ timeout: 60_000 });
  await page.keyboard.press("Escape"); // the phone's Back closes the dialog
  await expect(draftQuestion(page)).toHaveCount(0);

  await page.goto(`/${E2E_ORG_SLUG}/salesman`);
  await expect(page.getByTestId("fs-home")).toBeVisible({ timeout: 60_000 });
  await page.goto(`/${E2E_ORG_SLUG}/salesman/order/new`);
  await expect(page.getByTestId("fs-order-entry")).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  await expect(draftQuestion(page)).toHaveCount(0);
});

test("a draft with only a customer (no products) is not asked about", async ({ page, backend }) => {
  setup(backend);
  backend.addRows("drafts", [draftRow([])]);
  await page.goto(`/${E2E_ORG_SLUG}/salesman/order/new`);
  await expect(page.getByTestId("fs-order-entry")).toBeVisible({ timeout: 60_000 });
  // The empty draft is removed quietly.
  await expect.poll(() => backend.calls.filter((c) => c.name === "drafts" && c.kind === "delete").length, { timeout: 10_000 }).toBeGreaterThan(0);
  await expect(draftQuestion(page)).toHaveCount(0);
});

test("catalogue: the same article at other prices is one card with every size", async ({ page, backend }) => {
  const PHOTO =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==";
  const p = (id: string, image: string | null) => ({
    id, organization_id: E2E_ORG_ID, product_name: "959", brand: "RED CHIEF", category: "FOOTWEAR", style: null, color: "TAN",
    image_url: image, default_sale_price: 1500, product_type: "goods", status: "active", deleted_at: null,
  });
  const v = (id: string, productId: string, size: string, stock: number, price: number) => ({
    id, product_id: productId, organization_id: E2E_ORG_ID, size, color: "TAN", barcode: `B${id}`, sale_price: price, mrp: 2795,
    pur_price: 900, stock_qty: stock, active: true, deleted_at: null,
  });
  backend
    .addRows("employees", [salesman])
    .addRows("products", [p("a1", PHOTO), p("a2", PHOTO), p("a3", null)])
    .addRows("product_variants", [
      v("v1", "a1", "7", 7, 1611),
      v("v2", "a2", "6", 10, 1553),
      v("v3", "a2", "11", 4, 1553),
      v("v4", "a3", "5", 3, 1426),
    ])
    .addRows("product_images", []);
  await page.goto(`/${E2E_ORG_SLUG}/salesman/catalogue`);
  const screen = page.getByTestId("fs-catalogue");
  await expect(screen.getByTestId("fs-catalogue-card")).toHaveCount(1, { timeout: 60_000 });
  const card = screen.getByTestId("fs-catalogue-card").first();
  await expect(card).toContainText("5, 6, 7, 11");
  await expect(card).toContainText("Stock 24");
  await expect(screen.getByTestId("fs-catalogue-count")).toHaveText("1 of 1 selected");
  await page.screenshot({ path: test.info().outputPath("fs-catalogue-one-card.png") });
});
