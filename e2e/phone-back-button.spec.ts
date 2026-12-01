import { devices } from "@playwright/test";
import { test, expect } from "./support/test";
import { E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Phone Back (Dec 2026: "back feature not working"). The owner app's inner screens open as
 * history steps, and Back closes an open sheet before it leaves the page.
 */
test.use({ ...devices["Pixel 7"] });

test.beforeEach(async ({ backend }) => {
  backend
    .addRows("products", [])
    .addRows("product_variants", [])
    .addRows("customers", [])
    .addRows("suppliers", [])
    .addRows("sales", [])
    .addRows("sale_items", [])
    .addRows("purchase_bills", [])
    .addRows("purchase_items", [])
    .addRows("voucher_entries", []);
});

const back = (page: import("@playwright/test").Page) => page.evaluate(() => window.history.back());

test("Reports: phone Back closes the open report, then goes Home", async ({ page }) => {
  await page.goto(`/${E2E_ORG_SLUG}/mobile-dashboard`);
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("button", { name: "Reports" }).click({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/owner-reports$/);
  await page.getByRole("button", { name: /Item-wise Sale/ }).first().click();
  await expect(page).toHaveURL(/\/owner-reports\?report=item-wise-sales$/);

  await back(page);
  await expect(page).toHaveURL(/\/owner-reports$/);
  await expect(page.getByText("Tap a report to view details")).toBeVisible();

  await back(page);
  await expect(page).toHaveURL(/\/mobile-dashboard$/);
});

test("Reports: the screen's own arrow and phone Back agree (no extra step left behind)", async ({ page }) => {
  await page.goto(`/${E2E_ORG_SLUG}/mobile-dashboard`);
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("button", { name: "Reports" }).click({ timeout: 60_000 });
  await page.getByRole("button", { name: /Item-wise Sale/ }).first().click();
  await expect(page).toHaveURL(/report=item-wise-sales/);

  await page.getByRole("button", { name: "Go back" }).click();
  await expect(page).toHaveURL(/\/owner-reports$/);
  // One phone Back from the hub now goes Home: the arrow took its own step off.
  await back(page);
  await expect(page).toHaveURL(/\/mobile-dashboard$/);
});

test("Purchases: phone Back steps from the bill list to the purchase dashboard", async ({ page }) => {
  await page.goto(`/${E2E_ORG_SLUG}/mobile-dashboard`);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible({ timeout: 60_000 });
  await page.goto(`/${E2E_ORG_SLUG}/owner-purchases`);
  await page.getByRole("button", { name: /View All Bills/ }).click({ timeout: 60_000 });
  await expect(page.getByRole("heading", { name: "Purchase Bills" })).toBeVisible();
  await expect(page).toHaveURL(/\/owner-purchases\?view=bills$/);

  await back(page);
  await expect(page).toHaveURL(/\/owner-purchases$/);
  await expect(page.getByRole("button", { name: /View All Bills/ })).toBeVisible();
});

test("Sales: phone Back steps from the bill list to the sales dashboard", async ({ page }) => {
  await page.goto(`/${E2E_ORG_SLUG}/owner-sales`);
  await page.getByRole("button", { name: /View All Bills/ }).click({ timeout: 60_000 });
  await expect(page.getByRole("heading", { name: "Sales Bills" })).toBeVisible();
  await expect(page).toHaveURL(/\/owner-sales\?view=bills$/);

  await back(page);
  await expect(page).toHaveURL(/\/owner-sales$/);
  await expect(page.getByRole("button", { name: /View All Bills/ })).toBeVisible();
});

test("POS: phone Back closes the customer sheet and stays on the bill", async ({ page }) => {
  await page.goto(`/${E2E_ORG_SLUG}/mobile-dashboard`);
  await page.getByTestId("home-quick-actions").getByRole("button", { name: "New bill" }).click({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/mobile-pos$/);

  const sheet = page.getByRole("dialog", { name: "Customer" });
  await page.getByRole("button", { name: /Walk in Customer/ }).first().click();
  await expect(sheet).toBeVisible();

  await back(page);
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/mobile-pos$/);
  await expect(page.getByText("New sale")).toBeVisible();

  // Closed by its own control, the sheet leaves no step behind: one Back leaves POS.
  await page.getByRole("button", { name: /Walk in Customer/ }).first().click();
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Walk in Customer" }).click();
  await expect(sheet).toHaveCount(0);
  await back(page);
  await expect(page).toHaveURL(/\/mobile-dashboard$/);
});

test("bottom bar: Back from any tab returns Home, not through every tab visited", async ({ page }) => {
  await page.goto(`/${E2E_ORG_SLUG}/mobile-dashboard`);
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav).toBeVisible({ timeout: 60_000 });
  const homeStep = await page.evaluate(() => (window.history.state as { idx?: number } | null)?.idx ?? 0);

  await nav.getByRole("button", { name: "Sales" }).click();
  await expect(page).toHaveURL(/\/mobile-sales$/);
  await nav.getByRole("button", { name: "Reports" }).click();
  await expect(page).toHaveURL(/\/owner-reports$/);
  await back(page);
  await expect(page).toHaveURL(/\/mobile-dashboard$/);

  // The Home tab steps back to that Home instead of adding another one.
  await nav.getByRole("button", { name: "Reports" }).click();
  await expect(page).toHaveURL(/\/owner-reports$/);
  await nav.getByRole("button", { name: "Home" }).click();
  await expect(page).toHaveURL(/\/mobile-dashboard$/);
  expect(await page.evaluate(() => (window.history.state as { idx?: number } | null)?.idx ?? 0)).toBe(homeStep);
});

test("POS: saving a bill leaves no extra Back step (one Back leaves POS)", async ({ page, backend }) => {
  const shirt = {
    id: "p1", organization_id: "", product_name: "COTTON SHIRT", brand: "ACME", category: "SHIRTS", style: null,
    color: "BLUE", hsn_code: "6205", gst_per: 5, uom: "NOS", product_type: "goods", status: "active",
    deleted_at: null, default_sale_price: 999, image_url: null,
  };
  const { E2E_ORG_ID } = await import("./support/mockBackend");
  shirt.organization_id = E2E_ORG_ID;
  backend.addRows("products", [shirt]).addRows("product_variants", [
    { id: "v1", product_id: "p1", organization_id: E2E_ORG_ID, size: "M", color: "BLUE", barcode: "100001",
      sale_price: 999, mrp: 1199, pur_price: 500, stock_qty: 10, active: true, deleted_at: null, products: shirt },
  ]);
  backend.onRpc("save_sale_with_items_numbered", (args) => ({
    sale: { ...(args.p_sale as Record<string, unknown>), id: "sale-1", sale_number: "POS/26-27/1" },
    items_inserted: 1,
    settled: true,
  }));

  await page.goto(`/${E2E_ORG_SLUG}/mobile-dashboard`);
  await page.getByTestId("home-quick-actions").getByRole("button", { name: "New bill" }).click({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/mobile-pos$/);
  await page.getByPlaceholder("Search name or barcode").fill("COTTON");
  await page.getByRole("button", { name: /COTTON SHIRT/ }).first().click();
  await expect(page.getByText("Bill lines · 1")).toBeVisible();
  const steps = await page.evaluate(() => window.history.length);

  await page.getByRole("button", { name: "Cash", exact: true }).click();
  await expect.poll(() => backend.rpcCalls("save_sale_with_items_numbered").length, { timeout: 30_000 }).toBe(1);
  // Close whatever the save shows (bill sent / print) the way the user would.
  for (let i = 0; i < 3 && (await page.getByRole("dialog").count()) > 0; i++) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
  }
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/mobile-pos$/);
  expect(await page.evaluate(() => window.history.length)).toBeLessThanOrEqual(steps + 1);

  await back(page);
  await expect(page).toHaveURL(/\/mobile-dashboard$/);
});
