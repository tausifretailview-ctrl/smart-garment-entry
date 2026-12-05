import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Arrow keys in list and report tables (Dec 2026: shops work from the keyboard, like their old
 * software). A clicked cell is highlighted and moves with the arrows like Excel; Space ticks the
 * row, Ctrl+C copies the cell, Shift+F10 opens the row's menu. Typing in a box is not taken over.
 */
const sale = (n: number) => ({
  id: `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`,
  organization_id: E2E_ORG_ID, sale_number: `INV/26-27/${n}`, sale_type: "invoice",
  sale_date: new Date(Date.now() - n * 60_000).toISOString(), created_at: new Date(Date.now() - n * 60_000).toISOString(),
  customer_id: null, customer_name: `CUSTOMER ${n}`, customer_phone: "9822000000", gross_amount: 1000, discount_amount: 0,
  flat_discount_amount: 0, net_amount: 1000, paid_amount: 0, payment_method: "pay_later", payment_status: "pending",
  delivery_status: "undelivered", salesman: null, total_qty: 1, sale_return_adjust: 0, credit_applied: 0,
  is_cancelled: false, shop_name: null, deleted_at: null,
});

test.use({ viewport: { width: 1366, height: 768 } });

test("Sale Bills list: arrows move a highlighted cell; Space ticks, Ctrl+C copies, Shift+F10 opens the menu", async ({ page, backend, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  backend.addRows("sales", Array.from({ length: 30 }, (_, i) => sale(i + 1)));
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice-dashboard`);
  await expect(page.getByText("INV/26-27/1", { exact: true }).first()).toBeVisible({ timeout: 60_000 });

  const active = page.locator("td[data-keynav-active]");
  const row = (n: number) => page.getByRole("row", { name: new RegExp(`INV/26-27/${n}\\b`) });

  await row(1).getByRole("cell").filter({ hasText: "CUSTOMER 1" }).click();
  await expect(active).toHaveCount(1);
  await expect(active).toContainText("CUSTOMER 1");

  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(active).toContainText("CUSTOMER 3");
  await page.keyboard.press("ArrowLeft");
  await expect(active).toContainText("INV/26-27/3");
  await page.keyboard.press("ArrowRight");
  await expect(active).toContainText("CUSTOMER 3");

  // Ctrl+C copies the cell's text.
  await page.keyboard.press("Control+c");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("CUSTOMER 3");
  await page.screenshot({ path: test.info().outputPath("table-arrow-keys.png") });

  // Space ticks the row's check box: the bulk bar shows it.
  await page.keyboard.press("Space");
  await expect(page.getByRole("region", { name: "Bulk invoice actions" })).toContainText("1 selected");
  await expect(row(3).getByRole("checkbox")).toBeChecked();

  // Shift+F10: the row's right-click menu, used with the keys too; Esc closes it (not Back).
  await page.keyboard.press("Shift+F10");
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "Open Invoice" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "Edit Invoice" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(page).toHaveURL(/\/sales-invoice-dashboard/);
  await expect(active).toBeFocused();

  // A long jump stays on screen.
  await page.keyboard.press("Control+End");
  await expect(active).toBeInViewport();
});

test("typing in the search box is not taken over by the table keys", async ({ page, backend }) => {
  backend.addRows("sales", Array.from({ length: 5 }, (_, i) => sale(i + 1)));
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice-dashboard`);
  await expect(page.getByText("INV/26-27/1", { exact: true }).first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole("row", { name: /INV\/26-27\/2\b/ }).getByRole("cell").filter({ hasText: "CUSTOMER 2" }).click();
  await expect(page.locator("td[data-keynav-active]")).toHaveCount(1);

  const search = page.getByPlaceholder(/search/i).first();
  await search.click();
  await expect(page.locator("td[data-keynav-active]")).toHaveCount(0); // a click outside ends it
  await search.fill("CUST");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("td[data-keynav-active]")).toHaveCount(0);
  await expect(search).toBeFocused();
});
