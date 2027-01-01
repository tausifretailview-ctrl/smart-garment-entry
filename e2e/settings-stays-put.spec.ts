import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID, e2eOrganization } from "./support/mockBackend";

/**
 * Patel R Choice (Nov 2026): Settings sometimes "reloaded" itself and came back on the Company tab
 * (an Optional menu switched on reloaded the whole app; a Settings window idle in the background
 * was dropped), and Settings → Website opened the Dashboard for shop admins with saved User Rights.
 */
test("switching an Optional menu does not reload Settings; it stays on User Rights", async ({ page, backend }) => {
  backend.keepInserts("organizations");
  await page.route("**/functions/v1/get-users", (route) => route.fulfill({ json: { users: [] } }));
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  await page.getByRole("tab", { name: /User Rights/ }).filter({ visible: true }).click({ timeout: 60_000 });
  const section = page.getByTestId("optional-menus-settings").filter({ visible: true });
  await expect(section).toBeVisible();
  await section.locator("#optional-menu-masters").click();
  await expect
    .poll(() => backend.calls.filter((c) => c.kind === "update" && c.name === "organizations").length)
    .toBeGreaterThan(0);
  await page.waitForTimeout(2500); // the shop list is read again after the save
  await expect(page.getByText("Loading organization…")).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /User Rights/ }).filter({ visible: true })).toHaveAttribute("data-state", "active");
  await expect(section).toBeVisible();
});

test("Sale Settings reopens on the last tab used; switched off it opens on Sale", async ({ page, backend }) => {
  void backend; // the fake shop backend (signed in)
  await page.goto(`/${E2E_ORG_SLUG}/sale-settings`);
  const tab = (name: RegExp) => page.getByRole("tab", { name }).filter({ visible: true });
  await tab(/^POS$/).click({ timeout: 60_000 });
  await page.reload();
  await expect(tab(/^POS$/)).toHaveAttribute("data-state", "active", { timeout: 60_000 });
  await page.screenshot({ path: test.info().outputPath("settings-last-tab.png") });

  await page.getByTestId("settings-remember-tab").filter({ visible: true }).click();
  await page.reload();
  await expect(tab(/^Sale$/)).toHaveAttribute("data-state", "active", { timeout: 60_000 });
});

test("Sale Settings page: Sale, POS, Sale Order, Quotation tabs; Settings keeps the rest", async ({ page, backend }) => {
  void backend;
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/sale-settings`);
  const tab = (name: RegExp) => page.getByRole("tab", { name }).filter({ visible: true });
  await expect(tab(/^Sale$/)).toHaveAttribute("data-state", "active", { timeout: 60_000 });
  await expect(page.getByRole("heading", { name: "Sale Settings" }).filter({ visible: true })).toBeVisible();
  await expect(tab(/^Company$/)).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("sale-settings-sale.png") });

  await tab(/^Sale Order$/).click();
  await expect(page.locator("#sale_order_ask_qty_dialog").filter({ visible: true })).toBeVisible();
  await expect(page.locator("#dispatch_sale_bills").filter({ visible: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("sale-settings-sale-order.png") });

  await tab(/^Quotation$/).click();
  await expect(page.locator("#quotation_print_template").filter({ visible: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("sale-settings-quotation.png") });

  await tab(/^POS$/).click();
  await page.screenshot({ path: test.info().outputPath("sale-settings-pos.png") });

  // Full view: no top menu bar on Sale Settings (same as Settings).
  await expect(page.getByRole("menubar")).toHaveCount(0);
  for (const [name, shot, id] of [
    [/^Sale Return$/, "sale-settings-sale-return.png", "#sale_return_use_original_price"],
    [/^E-way & E-invoice$/, "sale-settings-eway-einvoice.png", null],
    [/^CRM$/, "sale-settings-crm.png", "#credit_control_limit"],
    [/^Discount Scheme$/, "sale-settings-discount-scheme.png", "#pos_category_tier_pricing"],
  ] as const) {
    await tab(name).click();
    if (id) await expect(page.locator(id).filter({ visible: true })).toBeVisible();
    await page.waitForTimeout(400); // tab fade-in
    await page.screenshot({ path: test.info().outputPath(shot) });
  }

  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  await expect(tab(/^Company$/)).toBeVisible({ timeout: 60_000 });
  await expect(tab(/^Sale$/)).toHaveCount(0);
  await expect(tab(/^POS$/)).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("settings-general.png") });
});

test("Website opens for a shop admin whose User Rights do not list it", async ({ page, backend }) => {
  const org = { ...e2eOrganization, settings: { optional_menus: { website: true } } };
  backend.tables.organizations = [org];
  backend.tables.organization_members = backend.tables.organization_members.map((m) => ({ ...m, organizations: org }));
  backend.addRows("user_permissions", [
    {
      organization_id: E2E_ORG_ID,
      user_id: E2E_USER_ID,
      permissions: { menu: { pos_sales: true, settings_view: true }, mainMenu: { sales: true, settings: true, dashboard: true }, special: {} },
    },
  ]);
  await page.goto(`/${E2E_ORG_SLUG}/website`);
  await page.waitForTimeout(3000);
  await expect(page).toHaveURL(new RegExp(`/${E2E_ORG_SLUG}/website`));
});

test("Save keeps what another login saved meanwhile and writes only this screen's change", async ({ page, backend }) => {
  backend.keepInserts("settings");
  Object.assign(backend.tables.settings[0], {
    id: "settings-1",
    business_name: "E2E SHOP",
    sale_settings: { points_rounding: "slab" },
    report_settings: {},
  });
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  const name = page.locator("#business_name").filter({ visible: true });
  await expect(name).toHaveValue("E2E SHOP", { timeout: 60_000 });

  // Meanwhile the owner copies settings from the main shop and the card machine is switched on.
  Object.assign(backend.tables.settings[0], {
    sale_settings: { points_rounding: "slab_999", pine_labs_enabled: true },
    report_settings: { gst_filing: { filed: ["2026-10"] } },
  });

  await name.fill("E2E SHOP NEW NAME");
  await page.getByRole("button", { name: "Save Settings" }).filter({ visible: true }).click();
  await expect
    .poll(() => backend.calls.filter((c) => c.kind === "update" && c.name === "settings").length, { timeout: 15_000 })
    .toBeGreaterThan(0);
  const written = backend.calls.filter((c) => c.kind === "update" && c.name === "settings").at(-1)!.body as Record<string, unknown>;
  expect(written.business_name).toBe("E2E SHOP NEW NAME");
  // Columns this screen did not change are not written at all.
  expect(written).not.toHaveProperty("sale_settings");
  expect(written).not.toHaveProperty("report_settings");
  const row = backend.tables.settings[0] as Record<string, unknown>;
  expect(row.sale_settings).toEqual({ points_rounding: "slab_999", pine_labs_enabled: true });
  expect(row.report_settings).toEqual({ gst_filing: { filed: ["2026-10"] } });
});
