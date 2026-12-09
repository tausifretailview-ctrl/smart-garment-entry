import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * Field Sales order entry speed (Jindal Trading, Dec 2026): the customer search ran a search
 * and a dues calculation on every letter typed; the product search waited for one call after
 * another; and an older search's answer could arrive last and replace the newer results.
 */
const salesman = { id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "NARAYAN", field_sales_access: true, status: "active", deleted_at: null };
const customers = [
  { id: "c1", organization_id: E2E_ORG_ID, customer_name: "NAVRANG SHOES", phone: "9822012345", address: "Old Panvel", opening_balance: 0, deleted_at: null, status: "active" },
];
const product = (id: string, name: string) => ({
  id, organization_id: E2E_ORG_ID, product_name: name, brand: "RED CHIEF", category: "FOOTWEAR", style: null, color: "TAN", gst_per: 5,
  size_group_id: null, image_url: null, product_type: "goods", status: "active", deleted_at: null,
});
const p1 = product("p1", "959");
const p2 = product("p2", "851");
const variant = (id: string, p: ReturnType<typeof product>, size: string) => ({
  id, product_id: p.id, organization_id: E2E_ORG_ID, size, color: "TAN", barcode: `B${id}`, sale_price: 1500, mrp: 2795, pur_price: 900,
  stock_qty: 5, active: true, deleted_at: null, products: p,
});

function setup(backend: import("./support/mockBackend").MockBackend) {
  backend
    .addRows("employees", [salesman])
    .addRows("customers", customers)
    .addRows("sale_orders", [])
    .addRows("sale_order_items", [])
    .addRows("products", [p1, p2])
    .addRows("product_variants", [variant("v1", p1, "7"), variant("v2", p2, "8")])
    .addRows("product_color_images", []);
  backend.onRpc("peek_sale_order_number", () => "SO/26-27/12");
}

test.use({ viewport: { width: 360, height: 760 } });

test("customer search: one search after typing pauses, names before dues", async ({ page, backend }) => {
  setup(backend);
  let snapshotCalls = 0;
  // A slow dues calculation: the names must not wait for it.
  await page.route(/\/rest\/v1\/rpc\/get_customer_financial_snapshot_batch/, async (route) => {
    snapshotCalls += 1;
    await new Promise((r) => setTimeout(r, 1500));
    await route.fulfill({
      json: [{ customer_id: "c1", outstanding_dr: 4500, gross_outstanding_dr: 4500, advance_available: 0, cn_available_total: 0, cn_pending_count: 0, net_position: 4500 }],
      headers: { "access-control-allow-origin": "*" },
    });
  });
  await page.goto(`/${E2E_ORG_SLUG}/salesman/order/new`);
  await expect(page.getByTestId("fs-order-entry")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("fs-customer-card").click();
  const sheet = page.getByTestId("fs-customer-sheet");
  const customerSearches = () => backend.reads.filter((r) => r.table === "customers" && r.query.includes("or=(customer_name")).length;
  const before = customerSearches();
  await sheet.getByPlaceholder("Name or phone number").pressSequentially("NAVRANG", { delay: 40 });
  await expect(sheet.getByText("NAVRANG SHOES")).toBeVisible();
  // The name is there while the dues are still being worked out.
  await expect(sheet.getByTestId("fs-customer-due").first()).toHaveText("₹ …");
  await expect(sheet.getByTestId("fs-customer-due").first()).toHaveText("₹4,500", { timeout: 10_000 });
  // Seven letters typed quickly: one search and one dues calculation (it was six of each).
  expect(customerSearches() - before).toBe(1);
  expect(snapshotCalls).toBe(1);
});

test("product search: an older, slower answer does not replace the newer results", async ({ page, backend }) => {
  setup(backend);
  const cors = { "access-control-allow-origin": "*" };
  const all = [p1, p2];
  const variants = [variant("v1", p1, "7"), variant("v2", p2, "8")];
  // A small search server: names by the typed text; the search for "9" answers late.
  await page.route(/\/rest\/v1\/products\?/, async (route) => {
    const url = decodeURIComponent(route.request().url());
    const m = /product_name\.ilike\."?%([^%]*)%/.exec(url);
    if (!m) return route.fallback();
    if (m[1] === "9") await new Promise((r) => setTimeout(r, 2000));
    return route.fulfill({ json: all.filter((p) => p.product_name.includes(m[1])), headers: cors });
  });
  await page.route(/\/rest\/v1\/product_variants\?/, async (route) => {
    const url = decodeURIComponent(route.request().url());
    if (url.includes("barcode.ilike")) return route.fulfill({ json: [], headers: cors });
    const ids = /product_id=in\.\(([^)]*)\)/.exec(url)?.[1]?.split(",").map((x) => x.replace(/"/g, "")) ?? null;
    if (!ids) return route.fallback();
    return route.fulfill({ json: variants.filter((v) => ids.includes(v.product_id)), headers: cors });
  });
  await page.goto(`/${E2E_ORG_SLUG}/salesman/order/new`);
  await expect(page.getByTestId("fs-order-entry")).toBeVisible({ timeout: 60_000 });
  const search = page.getByTestId("fs-product-search");
  await search.fill("9");
  await page.waitForTimeout(450); // the "9" search starts
  await search.fill("85");
  const results = page.locator("[data-testid=fs-product-results] > div > button");
  await expect(results.first()).toContainText("851", { timeout: 10_000 });
  // After the late "9" answer has arrived, the list still shows the "85" search.
  await page.waitForTimeout(2500);
  await expect(results).toHaveCount(1);
  await expect(results.first()).toContainText("851");
});
