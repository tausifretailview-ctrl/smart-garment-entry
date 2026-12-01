import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Settings → Company → Copy settings to other shops (Patel R Choice, Nov 2026): the owner sends
 * this shop's saved settings to the other shops; each shop's own branch code / series stay.
 */
const SHOP_B = "33333333-3333-4333-8333-333333333333";
const SHOP_C = "44444444-4444-4444-8444-444444444444";

test("owner copies Sale & POS and points to one shop; that shop keeps its branch code and series", async ({ page, backend }) => {
  backend.onRpc("get_sibling_shops", () => [
    { id: SHOP_B, name: "PATEL RCHOICE PRCL", slug: "patel-rchoice-prcl" },
    { id: SHOP_C, name: "PATEL RCHOICE PRCW", slug: "patel-rchoice-prcw-1" },
  ]);
  Object.assign(backend.tables.settings[0], {
    id: "set-main",
    business_name: "PATEL R CHOICE",
    sale_settings: { pos_bill_format: "a5", points_rounding: "slab", max_points_per_bill: 10000, branch_code: "MAIN", pos_series_start: "M/1" },
  });
  backend.keepInserts("settings").addRows("settings", [
    { id: "set-b", organization_id: SHOP_B, sale_settings: { pos_bill_format: "thermal", branch_code: "PRCL", pos_series_start: "PRCL/1" } },
    { id: "set-c", organization_id: SHOP_C, sale_settings: { pos_bill_format: "thermal", branch_code: "PRCW" } },
  ]);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  const card = page.getByTestId("copy-settings-card").filter({ visible: true });
  // Content first, then scroll with a retry: scrollIntoViewIfNeeded alone fails when Settings is
  // mounted again while loading (see centralised-settings.spec.ts).
  await expect(card.getByTestId("copy-settings-shops")).toContainText("PATEL RCHOICE PRCL", { timeout: 60_000 });
  await expect(async () => card.scrollIntoViewIfNeeded({ timeout: 5_000 })).toPass({ timeout: 60_000 });

  await card.getByLabel("Sale & POS").check();
  await card.getByLabel("PATEL RCHOICE PRCW").uncheck();
  await card.getByRole("button", { name: "Copy to 1 shop" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Sale & POS");
  await expect(dialog).toContainText("PATEL RCHOICE PRCL (/patel-rchoice-prcl)");
  await expect(dialog).not.toContainText("PRCW");
  await page.screenshot({ path: test.info().outputPath("copy-settings.png") });
  await dialog.getByRole("button", { name: "Yes, copy" }).click();
  await expect(page.getByText("Settings copied to 1 shop.")).toBeVisible();

  const b = backend.tables.settings.find((r) => r.organization_id === SHOP_B)!;
  expect(b.sale_settings).toEqual({
    pos_bill_format: "a5",
    points_rounding: "slab",
    max_points_per_bill: 10000,
    branch_code: "PRCL",
    pos_series_start: "PRCL/1",
  });
  const c = backend.tables.settings.find((r) => r.organization_id === SHOP_C)!;
  expect(c.sale_settings).toEqual({ pos_bill_format: "thermal", branch_code: "PRCW" });
  expect(backend.tables.settings.find((r) => r.organization_id === E2E_ORG_ID)!.sale_settings).toMatchObject({ branch_code: "MAIN" });
});
