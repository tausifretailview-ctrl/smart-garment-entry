import { test, expect } from "./support/test";
import { E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Clean Dashboard (Settings → Company): home is a board of the chosen colour buttons, the top
 * menu bar and shortcut buttons are gone, and a shop admin picks the buttons on the home page.
 */
test("Clean Dashboard: chosen buttons on home, no top menu bar, choice is saved", async ({ page, backend }, testInfo) => {
  backend.keepInserts("settings");
  backend.tables.settings[0].sale_settings = { clean_dashboard: true };
  await page.setViewportSize({ width: 1600, height: 1045 });
  await page.addInitScript(() => window.localStorage.setItem("sidebar_locked", "false"));
  await page.goto(`/${E2E_ORG_SLUG}`);
  const board = page.getByTestId("clean-dashboard-board").filter({ visible: true });
  await expect(board).toBeVisible({ timeout: 60_000 });

  // Default buttons; pages not chosen stay off the board.
  await expect(board.getByRole("button", { name: "Sale Bill" })).toBeVisible();
  await expect(board.getByRole("button", { name: "Purchase Bill" })).toBeVisible();
  await expect(board.getByRole("button", { name: "POS Billing" })).toHaveCount(0);
  // Top menu bar and shortcut buttons are removed.
  await expect(page.locator(".erp-toolbar")).toHaveCount(0);
  await expect(page.getByRole("menubar")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("clean-home.png") });

  // Old top-bar shortcuts are buttons too: Size wise Stock opens its window over the home page.
  await expect(board.getByRole("button", { name: "Quick Stock" })).toBeVisible();
  await expect(board.getByRole("button", { name: "Quick Sale" })).toBeVisible();
  await board.getByRole("button", { name: "Size wise Stock" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.waitForTimeout(800);
  await page.screenshot({ path: testInfo.outputPath("clean-size-stock.png") });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // The shop picks its own buttons.
  await page.getByRole("button", { name: "Choose buttons" }).filter({ visible: true }).click();
  const dialog = page.getByRole("dialog", { name: "Choose home page buttons" });
  await dialog.getByLabel("POS Billing").check();
  await dialog.getByLabel("Sale Return", { exact: true }).uncheck();
  await page.screenshot({ path: testInfo.outputPath("clean-choose.png") });
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(board.getByRole("button", { name: "POS Billing" })).toBeVisible();
  await expect(board.getByRole("button", { name: "Sale Return", exact: true })).toHaveCount(0);
  const saved = backend.calls.filter((c) => c.name === "settings" && c.kind === "update").pop();
  expect(JSON.stringify(saved?.body)).toContain('"pos-sales":true');

  // A button opens its page, still without the top menu bar.
  await board.getByRole("button", { name: "Sales Register" }).click();
  await expect(page).toHaveURL(/sales-invoice-dashboard/);
  await expect(page.locator(".erp-toolbar")).toHaveCount(0);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: testInfo.outputPath("clean-page.png") });

  // Home in the title row brings the board back.
  await page.getByTestId("clean-home-button").click();
  await expect(board.getByRole("button", { name: "Sale Bill" })).toBeVisible();
});
