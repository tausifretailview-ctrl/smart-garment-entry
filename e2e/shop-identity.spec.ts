import { test, expect } from "./support/test";
import { E2E_ORG_SLUG, E2E_USER_ID, e2eOrganization } from "./support/mockBackend";

/**
 * Patel R Choice (Nov 2026): two shops were both named "PATEL RCHOICE PRCAMEN"; staff added in
 * one could not sign in at the other's login page. The bottom bar and the shop switcher show the
 * shop number and login link, so same-named shops are told apart.
 */
test("bottom bar and shop switcher show each shop's number and login link", async ({ page, backend }) => {
  const twin = { ...e2eOrganization, id: "55555555-5555-4555-8555-555555555555", slug: "e2e-demo-shop-2", organization_number: 42 };
  backend.addRows("organizations", [twin]).addRows("organization_members", [
    { id: "m2", organization_id: twin.id, user_id: E2E_USER_ID, role: "admin", organizations: twin },
  ]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}`);
  await expect(page.getByTestId("status-shop-identity").filter({ visible: true })).toHaveText(`Shop #1 · /${E2E_ORG_SLUG}`, { timeout: 60_000 });

  await page.getByRole("button", { name: "Switch organization" }).filter({ visible: true }).first().click();
  const ids = page.getByTestId("org-switcher-identity").filter({ visible: true });
  await expect(ids).toHaveCount(2);
  await expect(ids).toHaveText([`Shop #1 · /${E2E_ORG_SLUG}`, "Shop #42 · /e2e-demo-shop-2"]);
  await page.screenshot({ path: test.info().outputPath("shop-identity.png") });
});

test("a long shop name in the title bar does not cover the menu", async ({ page, backend }) => {
  const long = "PATEL RCHOICE PRCAMEN WHOLESALE AND RETAIL";
  backend.tables.organizations[0].name = long;
  backend.tables.organization_members[0].organizations = { ...backend.tables.organization_members[0].organizations as object, name: long };
  const twin = { ...backend.tables.organizations[0], id: "55555555-5555-4555-8555-555555555555", slug: "prcamen-2", organization_number: 42 };
  backend.addRows("organizations", [twin]).addRows("organization_members", [
    { id: "m2", organization_id: twin.id, user_id: E2E_USER_ID, role: "admin", organizations: twin },
  ]);
  for (const width of [1366, 1600, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/${E2E_ORG_SLUG}`);
    const switcher = page.getByRole("button", { name: "Switch organization" }).filter({ visible: true }).first();
    await expect(switcher).toBeVisible({ timeout: 60_000 });
    const help = page.getByRole("menuitem", { name: /^Help/ }).or(page.getByRole("button", { name: /^Help$/ })).filter({ visible: true }).first();
    const menuBox = (await help.boundingBox())!;
    const shopBox = (await switcher.boundingBox())!;
    // The menu may scroll when the bar is full, but never paints over the shop name.
    const menuEnd = await page.evaluate(() => {
      const bar = document.querySelector('[role="menubar"]')?.parentElement as HTMLElement | null;
      return bar ? bar.getBoundingClientRect().right : 0;
    });
    expect(shopBox.x, `at ${width}px the shop name starts after the menu`).toBeGreaterThanOrEqual(Math.min(menuEnd, menuBox.x + menuBox.width) - 1);
    if (width >= 1920) expect(shopBox.width, `at ${width}px the shop name has room`).toBeGreaterThanOrEqual(200);
    if (width >= 1600) {
      // and the whole menu shows (nothing scrolled out of view)
      const clipped = await page.evaluate(() => {
        const bar = document.querySelector('[role="menubar"]')?.parentElement as HTMLElement | null;
        return bar ? bar.scrollWidth - bar.clientWidth : -1;
      });
      expect(clipped, `at ${width}px the whole menu shows`).toBeLessThanOrEqual(1);
    }
    // The account menu (avatar) is still on screen.
    const avatar = page.locator(".erp-titlebar button.rounded-full").filter({ visible: true }).last();
    const a = (await avatar.boundingBox())!;
    expect(a.x + a.width, `at ${width}px the account menu is on screen`).toBeLessThanOrEqual(width);
    await page.screenshot({ path: test.info().outputPath(`titlebar-${width}.png`), clip: { x: 0, y: 0, width, height: 70 } });
  }
});
