import { test, expect } from "./support/test";
import { E2E_ORG_SLUG } from "./support/mockBackend";
import { ownerOfThreeShopsWithShortNames as ownerOfThreeShops } from "./support/allShopsTxnFixture";

/**
 * Patel R Choice (Dec 2026): shop names like "PATEL RCHOICE PRCAMEN" were cut off on the All Shops
 * cards and in the title bar. Settings → Company → Shop short names: "PRCM" shows in the app;
 * bills and messages keep the full name.
 */
test("Settings: the owner gives a shop a short name; its other settings are kept", async ({ page, backend }) => {
  ownerOfThreeShops(backend);
  backend.keepInserts("organizations");
  backend.tables.organizations[0].settings = { optional_menus: { school: false } };
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  await page.getByRole("tab", { name: /Company/ }).filter({ visible: true }).first().click({ timeout: 60_000 });

  const card = page.getByTestId("shop-short-names").filter({ visible: true });
  await card.scrollIntoViewIfNeeded();
  const inputs = card.getByTestId("shop-short-name-input");
  await expect(inputs).toHaveCount(3);
  await expect(card.getByLabel("Short name for PATEL RCHOICE PRCAMEN")).toHaveValue("PRCM");

  await card.getByLabel("Short name for E2E Demo Shop").fill("  DEMO  ");
  await card.getByRole("button", { name: "Save short names" }).click();
  await expect.poll(() => (backend.tables.organizations[0].settings as Record<string, unknown>).short_name).toBe("DEMO");
  expect((backend.tables.organizations[0].settings as Record<string, unknown>).optional_menus).toEqual({ school: false });
  // Only the shop that changed was written.
  expect(backend.calls.filter((c) => c.kind === "update" && c.name === "organizations")).toHaveLength(1);
  // The menu's shop label shows the short name; the full name stays in its tooltip.
  const label = page.locator(".erp-sidebar-org__name").first();
  await expect(label).toHaveText("DEMO");
  await expect(label).toHaveAttribute("title", "E2E Demo Shop");
  await page.screenshot({ path: test.info().outputPath("shop-short-names.png") });
});
