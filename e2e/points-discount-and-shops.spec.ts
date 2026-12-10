import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Customer points, Dec 2026 (Patel R Choice):
 *  1. Settings → Sale → Customer points: "No points on a bill with a discount".
 *  2. Centralised settings: shops of the group that give no points.
 */
const scheme = { enable_points_system: true, points_ratio_amount: 100, points_per_ratio: 1, points_rounding: "floor" };

const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "COTTON SHIRT", brand: "ACME", category: "SHIRTS", style: null,
  color: "BLUE", hsn_code: "6205", gst_per: 5, uom: "NOS", product_type: "goods", status: "active", deleted_at: null,
};
const variant = {
  id: "v1", product_id: "p1", organization_id: E2E_ORG_ID, size: "M", color: "BLUE", barcode: "100001",
  sale_price: 1000, mrp: 1000, pur_price: 500, stock_qty: 10, active: true, deleted_at: null, products: product,
};
const customer = { id: "cust-1", organization_id: E2E_ORG_ID, customer_name: "RAVI KUMAR", phone: "9876543210", points_balance: 50, deleted_at: null };

async function posWithCustomerAndItem(page: import("@playwright/test").Page) {
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  const name = page.getByPlaceholder("Enter customer name or phone").filter({ visible: true });
  await name.fill("RAVI", { timeout: 60_000 });
  await page.getByRole("option", { name: /RAVI KUMAR/ }).click();
  const scan = page.getByPlaceholder(/^Scan barcode or search/).filter({ visible: true });
  await scan.fill("100001");
  await scan.press("Enter");
  const line = page.locator("[data-pos-cart-row]", { hasText: "100001" }).filter({ visible: true });
  await expect(line).toHaveCount(1);
  return line;
}

test("Settings: the discount option and its 'below MRP' choice are saved", async ({ page, backend }) => {
  backend.keepInserts("settings");
  backend.tables.settings[0].sale_settings = { ...scheme };
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  await page.getByRole("tab", { name: /^Sale$/ }).filter({ visible: true }).first().click({ timeout: 60_000 });
  const option = page.locator("#no_points_on_discount").filter({ visible: true });
  await option.scrollIntoViewIfNeeded();
  await expect(option).not.toBeChecked();
  // The second choice only shows once the option is on.
  await expect(page.locator("#no_points_below_mrp")).toHaveCount(0);
  await option.click();
  const belowMrp = page.locator("#no_points_below_mrp").filter({ visible: true });
  await expect(belowMrp).not.toBeChecked();
  await page.screenshot({ path: test.info().outputPath("points-discount-option.png") });

  await page.getByRole("button", { name: /Save Settings/i }).filter({ visible: true }).first().click();
  await expect
    .poll(() => (backend.tables.settings[0].sale_settings as Record<string, unknown>).no_points_on_discount)
    .toBe(true);
  expect((backend.tables.settings[0].sale_settings as Record<string, unknown>).no_points_below_mrp).not.toBe(true);
});

test("POS: with the option on, a bill with a discount shows and earns no points", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = { ...scheme, no_points_on_discount: true };
  backend.addRows("products", [product]).addRows("product_variants", [variant]).addRows("customers", [customer]);
  backend.onRpc("save_sale_with_items_numbered", (args) => ({
    sale: { ...(args.p_sale as Record<string, unknown>), id: "sale-1", sale_number: "POS/26-27/1" },
    items_inserted: 1,
    settled: true,
  }));
  backend.onRpc("apply_customer_points", () => ({ applied: 0, duplicate: false }));

  const line = await posWithCustomerAndItem(page);
  // Full price: ₹1,000 at ₹100 = 1 point.
  await expect(page.getByText("+10 pending").filter({ visible: true })).toBeVisible();

  // 10% on the line: no points on this bill.
  const disc = line.getByRole("spinbutton").first();
  await disc.fill("10");
  await disc.press("Tab");
  await expect(line).toContainText("900.00");
  await expect(page.getByText(/\+\d+ pending/).filter({ visible: true })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("pos-discount-no-points.png") });

  await page.keyboard.press("F1");
  await expect(page.getByRole("alertdialog", { name: "Invoice Saved!" })).toBeVisible();
  expect(backend.rpcCalls("save_sale_with_items_numbered")).toHaveLength(1);
  // The bill is saved; nothing is added to the customer's points.
  await page.waitForTimeout(1500);
  expect(backend.rpcCalls("apply_customer_points")).toEqual([]);
});

test("POS: with the option on, a full-price bill still earns", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = { ...scheme, no_points_on_discount: true };
  backend.addRows("products", [product]).addRows("product_variants", [variant]).addRows("customers", [customer]);
  backend.onRpc("save_sale_with_items_numbered", (args) => ({
    sale: { ...(args.p_sale as Record<string, unknown>), id: "sale-1", sale_number: "POS/26-27/1" },
    items_inserted: 1,
    settled: true,
  }));
  backend.onRpc("apply_customer_points", (args) => ({ applied: args.p_points, duplicate: false }));

  await posWithCustomerAndItem(page);
  await expect(page.getByText("+10 pending").filter({ visible: true })).toBeVisible();
  await page.keyboard.press("F1");
  await expect(page.getByRole("alertdialog", { name: "Invoice Saved!" })).toBeVisible();
  await expect.poll(() => backend.rpcCalls("apply_customer_points").length).toBe(1);
  expect(backend.rpcCalls("apply_customer_points")[0]).toMatchObject({ p_customer_id: "cust-1", p_kind: "earned", p_points: 10, p_sale_id: "sale-1" });
});

test("POS: a shop set to give no points shows no pending points and earns nothing", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = { ...scheme, shop_earns_no_points: true };
  backend.addRows("products", [product]).addRows("product_variants", [variant]).addRows("customers", [customer]);
  backend.onRpc("save_sale_with_items_numbered", (args) => ({
    sale: { ...(args.p_sale as Record<string, unknown>), id: "sale-1", sale_number: "POS/26-27/1" },
    items_inserted: 1,
    settled: true,
  }));
  backend.onRpc("apply_customer_points", () => ({ applied: 0, duplicate: false }));

  await posWithCustomerAndItem(page);
  // The customer's balance still shows (it can be used here); nothing is pending.
  await expect(page.getByText(/50\s*pts/).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText(/\+\d+ pending/).filter({ visible: true })).toHaveCount(0);
  await page.keyboard.press("F1");
  await expect(page.getByRole("alertdialog", { name: "Invoice Saved!" })).toBeVisible();
  await page.waitForTimeout(1500);
  expect(backend.rpcCalls("apply_customer_points")).toEqual([]);
});

const SHOP_B = "33333333-3333-4333-8333-333333333333";
const SHOP_C = "44444444-4444-4444-8444-444444444444";

test("Centralised settings: the owner ticks the shops that give no points", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = { ...scheme };
  backend.keepInserts("settings").addRows("settings", [
    { id: "set-b", organization_id: SHOP_B, sale_settings: { ...scheme, branch_code: "PRCM" } },
    { id: "set-c", organization_id: SHOP_C, sale_settings: { enable_points_system: false } },
  ]);
  const shops = [
    { id: E2E_ORG_ID, name: "MAIN SHOP", slug: E2E_ORG_SLUG, is_main: true },
    { id: SHOP_B, name: "P RCHOICE-PRCM", slug: "prcm", is_main: false },
    { id: SHOP_C, name: "P RCHOICE-PRCB", slug: "prcb", is_main: false },
  ];
  backend.onRpc("get_sibling_shops", () => shops.slice(1));
  backend.onRpc("get_org_group", () => ({
    id: "g1", name: "PATEL R CHOICE", main_organization_id: E2E_ORG_ID,
    share_customers: true, share_suppliers: false, share_points: true, shops,
  }));

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  const picker = page.getByTestId("no-points-shops").filter({ visible: true });
  await expect(picker).toContainText("P RCHOICE-PRCM", { timeout: 60_000 });
  await expect(async () => picker.scrollIntoViewIfNeeded({ timeout: 5_000 })).toPass({ timeout: 60_000 });
  await expect(picker.getByTestId("no-points-shops-status")).toHaveText("Every shop gives points.");
  // A shop whose points scheme is off says so.
  await expect(picker.locator("label", { hasText: "P RCHOICE-PRCB" })).toContainText("points off");

  await picker.getByLabel("P RCHOICE-PRCM gives no points").click();
  await expect(picker.getByTestId("no-points-shops-status")).toHaveText("P RCHOICE-PRCM gives no points.");
  await expect(page.getByText("P RCHOICE-PRCM gives no points from now on. Points can still be used there.")).toBeVisible();
  const rowOf = (org: string) => backend.tables.settings.find((r) => r.organization_id === org)!.sale_settings as Record<string, unknown>;
  // Only that shop's own row is written, and its other settings are kept.
  expect(rowOf(SHOP_B)).toEqual({ ...scheme, branch_code: "PRCM", shop_earns_no_points: true });
  expect(rowOf(E2E_ORG_ID).shop_earns_no_points).toBeUndefined();
  expect(rowOf(SHOP_C).shop_earns_no_points).toBeUndefined();
  await page.screenshot({ path: test.info().outputPath("no-points-shops.png") });

  // Untick: the shop gives points again.
  await picker.getByLabel("P RCHOICE-PRCM gives no points").click();
  await expect(picker.getByTestId("no-points-shops-status")).toHaveText("Every shop gives points.");
  expect(rowOf(SHOP_B).shop_earns_no_points).toBe(false);
});

test("Settings → Sale: a shop that gives no points can give points again there (group deleted or shop left)", async ({ page, backend }) => {
  backend.keepInserts("settings");
  backend.tables.settings[0].sale_settings = { ...scheme, shop_earns_no_points: true };
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  await page.getByRole("tab", { name: /^Sale$/ }).filter({ visible: true }).first().click({ timeout: 60_000 });
  const note = page.getByTestId("shop-earns-no-points-note").filter({ visible: true });
  await note.scrollIntoViewIfNeeded();
  await expect(note).toContainText("does not give points");
  await page.getByTestId("shop-earns-points-again").filter({ visible: true }).click();
  await expect(page.getByTestId("shop-earns-no-points-note")).toHaveCount(0);
  await page.getByRole("button", { name: /Save Settings/i }).filter({ visible: true }).first().click();
  await expect
    .poll(() => (backend.tables.settings[0].sale_settings as Record<string, unknown>).shop_earns_no_points)
    .toBe(false);
});
