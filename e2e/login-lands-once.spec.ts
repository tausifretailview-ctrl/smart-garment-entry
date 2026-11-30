import { test, expect } from "./support/test";
import { E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Patel R Choice (Nov 2026): a manager signing in on the shop counter saw POS first and then the
 * Dashboard. The login form was on the POS address (the session had run out there); as soon as
 * the password was accepted POS was drawn, and the Dashboard came when the sign-in checks ended.
 */
test("signing in on the POS address goes straight to the Dashboard, POS is never drawn", async ({ page, backend }) => {
  void backend;
  await page.addInitScript(() => {
    if (sessionStorage.getItem("e2e-signed-out")) return;
    sessionStorage.setItem("e2e-signed-out", "1");
    localStorage.removeItem("sb-e2e-mock-auth-token");
  });
  // The sign-in checks take a moment, like on a shop connection.
  await page.route(/\/rest\/v1\/employees\?/, async (route) => {
    await new Promise((r) => setTimeout(r, 8000));
    await route.fallback();
  });
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  await page.getByLabel(/email/i).fill("cashier@e2e.test", { timeout: 60_000 });
  await page.getByLabel(/password/i).first().fill("secret123456");
  // Watch for the POS screen from now on.
  await page.evaluate(() => {
    const w = window as unknown as { __posDrawn?: boolean };
    w.__posDrawn = false;
    const seen = () => {
      if (document.querySelector('[placeholder="Enter customer name or phone"]')) w.__posDrawn = true;
    };
    new MutationObserver(seen).observe(document.body, { childList: true, subtree: true });
  });
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/${E2E_ORG_SLUG}$`), { timeout: 30_000 });
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => (window as unknown as { __posDrawn?: boolean }).__posDrawn)).toBe(false);
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toHaveCount(0);
});
