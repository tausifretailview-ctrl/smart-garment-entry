import { devices } from "@playwright/test";
import { test, expect } from "./support/test";
import { E2E_ORG_SLUG } from "./support/mockBackend";
import { ownerOfThreeShopsWithShortNames as ownerOfThreeShops } from "./support/allShopsTxnFixture";

/**
 * Owner phone app before the Play Store release (Dec 2026):
 *  - a login with several shops can switch shop on the phone (Home, top bar and Menu);
 *  - the Menu shows a staff login only the pages it may open;
 *  - Privacy Policy / Terms / Delete account are public pages, linked from the Menu;
 *  - a long page scrolls to its last row, with one header and one bottom bar.
 */
test.use({ ...devices["Pixel 7"] });

test("Switch shop from Home and from the Menu", async ({ page, backend }) => {
  ownerOfThreeShops(backend);
  backend.addRows("products", []).addRows("product_variants", []).addRows("suppliers", []);
  await page.goto(`/${E2E_ORG_SLUG}/mobile-dashboard`);

  const switchButton = page.getByTestId("owner-shop-switch-button").first();
  await expect(switchButton).toBeVisible({ timeout: 60_000 });
  await switchButton.click();
  const sheet = page.getByTestId("owner-shop-switcher");
  await expect(sheet.getByTestId("owner-shop-option")).toHaveCount(3);
  // The open shop is marked; short names are used.
  await expect(sheet.locator('[aria-current="true"]')).toHaveCount(1);
  await expect(sheet).toContainText("PRCM");
  await page.screenshot({ path: test.info().outputPath("owner-shop-switcher.png") });

  await sheet.getByTestId("owner-shop-option").filter({ hasText: "PATEL RCHOICE PRCL" }).click();
  await expect(page).toHaveURL(/\/patel-r-choice-prcl\/mobile-dashboard/, { timeout: 30_000 });
  await expect(page.getByText("Now in PATEL RCHOICE PRCL").first()).toBeVisible();
  await expect(page.getByTestId("owner-shop-switch-button").first()).toContainText("PATEL RCHOICE PRCL");

  // The Menu has the same switch.
  await page.goto(`/patel-r-choice-prcl/mobile-more`);
  await page.getByRole("button", { name: "Switch shop" }).click();
  await expect(page.getByTestId("owner-shop-switcher").getByTestId("owner-shop-option")).toHaveCount(3);
});

test("One shop: no switch, shop name is plain text", async ({ page, backend }) => {
  backend.addRows("products", []).addRows("product_variants", []).addRows("suppliers", []);
  await page.goto(`/${E2E_ORG_SLUG}/mobile-more`);
  await expect(page.getByRole("button", { name: "Sign Out" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Switch shop" })).toHaveCount(0);
  await expect(page.getByTestId("owner-shop-switch-button")).toHaveCount(0);
});

const ADMIN_ROWS = ["App Settings", "Backup", "Purchase Bill", "GST Reports", "Payments"];

test("Menu: the owner sees the admin pages", async ({ page, backend }) => {
  backend.addRows("products", []).addRows("product_variants", []).addRows("suppliers", []);
  await page.goto(`/${E2E_ORG_SLUG}/mobile-more`);
  await expect(page.getByRole("button", { name: "Sign Out" })).toBeVisible({ timeout: 60_000 });
  for (const label of ADMIN_ROWS) {
    await expect(page.getByRole("button", { name: label, exact: true })).toBeVisible();
  }
});

test("Menu: a staff login does not see pages it cannot open", async ({ page, backend }) => {
  backend.addRows("products", []).addRows("product_variants", []).addRows("suppliers", []);
  backend.tables.organization_members[0].role = "user";
  backend.tables.user_roles[0].role = "user";
  await page.goto(`/${E2E_ORG_SLUG}/mobile-more`);
  await expect(page.getByRole("button", { name: "Sign Out" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "POS Bill", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Help & Support", exact: true })).toBeVisible();
  for (const label of ADMIN_ROWS) {
    await expect(page.getByRole("button", { name: label, exact: true })).toHaveCount(0);
  }
});

test("Privacy Policy, Terms and Delete account pages open from the Menu", async ({ page, backend }) => {
  backend.addRows("products", []).addRows("product_variants", []).addRows("suppliers", []);
  await page.goto(`/${E2E_ORG_SLUG}/mobile-more`);
  await page.getByRole("button", { name: "Privacy Policy" }).click();
  await expect(page).toHaveURL(/\/privacy-policy$/);
  const privacy = page.getByTestId("legal-page-privacy");
  await expect(privacy.getByRole("heading", { name: "Privacy Policy" })).toBeVisible();
  // What Google Play checks for: location use is described, and the owner app has none.
  await expect(privacy).toContainText("Location in the Field Sales app");
  await expect(privacy).toContainText("The EzzyERP owner app does not collect location.");
  await expect(privacy).toContainText("support@ezzyerp.in");
  await page.screenshot({ path: test.info().outputPath("privacy-policy.png"), fullPage: true });

  await privacy.getByRole("link", { name: "Delete your account and data" }).click();
  await expect(page.getByTestId("legal-page-delete")).toContainText("Requests are completed within 30 days");
  await page.getByTestId("legal-page-delete").getByRole("link", { name: "Terms of Use" }).click();
  await expect(page.getByTestId("legal-page-terms").getByRole("heading", { name: "Terms of Use" })).toBeVisible();

  // Back (the header arrow) returns towards the app.
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByTestId("legal-page-delete")).toBeVisible();
});

test("Stock Report: a long list scrolls to the last row; one header, one bottom bar", async ({ page, backend }) => {
  backend.addRows("products", []).addRows("product_variants", []).addRows("suppliers", []);
  const rows = Array.from({ length: 80 }, (_, i) => ({
    variant_id: `v${i}`, product_name: `SHIRT ${String(i + 1).padStart(2, "0")}`, brand: "B", category: "C", style: "",
    product_type: "goods", uom: "NOS", size: "M", color: "", barcode: `9000${i}`, sale_price: 200, pur_price: 100,
    opening_qty: 0, current_stock: 5, purchase_qty: 5, sales_qty: 0, purchase_return_qty: 0, sale_return_qty: 0, total_rows: 80,
  }));
  backend.onRpc("get_stock_report", () => rows);
  await page.goto(`/${E2E_ORG_SLUG}/stock-report`);
  await expect(page.getByRole("heading", { name: "Stock Report" })).toBeVisible({ timeout: 60_000 });
  const searchAll = page.getByRole("button", { name: "Search All Stock" });
  if (await searchAll.count()) await searchAll.click();
  await expect(page.getByText("SHIRT 01", { exact: true })).toBeVisible({ timeout: 30_000 });

  // The page's own header only (no shop bar above it) and one bottom bar.
  await expect(page.locator("header")).toHaveCount(0);
  await expect(page.locator("nav")).toHaveCount(1);

  // Row 80 was cut off and could not be reached before; now the page scrolls to it.
  const last = page.getByText("SHIRT 80", { exact: true });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath("stock-report-last-row.png") });
});

test("Profile: the whole page can be reached by scrolling", async ({ page, backend }) => {
  backend.addRows("products", []).addRows("product_variants", []).addRows("suppliers", []);
  await page.setViewportSize({ width: 412, height: 520 });
  await page.goto(`/${E2E_ORG_SLUG}/profile`);
  await expect(page.getByRole("heading", { name: "User Profile" })).toBeVisible({ timeout: 60_000 });
  const scrolls = await page.evaluate(() => {
    const main = Array.from(document.querySelectorAll("main")).pop()!;
    main.scrollTop = main.scrollHeight;
    return { moved: main.scrollTop, extra: main.scrollHeight - main.clientHeight };
  });
  expect(scrolls.extra).toBeGreaterThan(0);
  expect(scrolls.moved).toBeGreaterThan(0);
});
