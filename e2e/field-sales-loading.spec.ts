import { devices } from "@playwright/test";
import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * Field Sales "sometimes not loading" (Dec 2026). On a weak signal a screen's file took long to
 * download and the whole app turned into the grey desktop loading page, drawn under the status
 * bar. Also the salesman's phone downloaded the shop's Dashboard and POS at every start.
 */
test.use({ ...devices["Pixel 7"] });

const salesman = { id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "NARAYAN", field_sales_access: true, status: "active", deleted_at: null };

test.beforeEach(async ({ backend }) => {
  backend.addRows("employees", [salesman]).addRows("sale_orders", []).addRows("customers", []).addRows("products", []).addRows("product_variants", []);
});

test("a screen whose file is slow loads inside the app: header and bottom bar stay", async ({ page }) => {
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/src\/pages\/salesman\/SalesmanCustomers\.tsx/, async (route) => {
    await held;
    await route.continue();
  });

  await page.goto(`/${E2E_ORG_SLUG}/salesman`);
  const app = page.getByTestId("field-sales-app");
  await expect(app).toBeVisible({ timeout: 60_000 });
  const nav = app.getByRole("button", { name: "Customers", exact: true }).last();
  await nav.click();

  // The file has not arrived: the app is still there with a small loader in the middle.
  const loading = page.getByTestId("field-sales-page-loading");
  await expect(loading).toBeVisible();
  await expect(app).toBeVisible();
  await expect(app.getByRole("button", { name: "New Order", exact: true }).last()).toBeVisible();
  await expect(app.getByText("NARAYAN").first()).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("field-sales-page-loading.png") });

  release();
  await expect(loading).toHaveCount(0, { timeout: 30_000 });
  await expect(page).toHaveURL(/\/salesman\/customers$/);
  await expect(app).toBeVisible();
});

test("the app's own screens are downloaded in the background; the shop's POS and Dashboard are not", async ({ page }) => {
  const requested: string[] = [];
  page.on("request", (req) => {
    const path = new URL(req.url()).pathname;
    if (path.startsWith("/src/pages/")) requested.push(path);
  });
  await page.goto(`/${E2E_ORG_SLUG}/salesman`);
  await expect(page.getByTestId("field-sales-app")).toBeVisible({ timeout: 60_000 });

  // Without a tap: New Order, Customers, Orders and Outstanding arrive by themselves.
  for (const file of ["SalesmanOrderEntry", "SalesmanCustomers", "SalesmanOrders", "SalesmanOutstanding"]) {
    await expect.poll(() => requested.some((p) => p.includes(`/salesman/${file}.tsx`)), { timeout: 20_000 }).toBe(true);
  }
  expect(requested.filter((p) => /\/src\/pages\/(POSSales|Index|Dashboard)\.tsx/.test(p))).toEqual([]);
});

test("while the app itself opens: a phone loading screen, not the desktop page skeleton", async ({ page }) => {
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/src\/layouts\/SalesmanLayout\.tsx/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`/${E2E_ORG_SLUG}/salesman`);
  const opening = page.getByTestId("field-sales-opening");
  await expect(opening).toBeVisible({ timeout: 60_000 });
  await expect(opening).toContainText("Opening Field Sales");
  release();
  await expect(page.getByTestId("field-sales-app")).toBeVisible({ timeout: 60_000 });
  await expect(opening).toHaveCount(0);
});
