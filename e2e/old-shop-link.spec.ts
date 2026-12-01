import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, type MockBackend } from "./support/mockBackend";

/**
 * Patel R Choice (Nov 2026): the old copies of the shops were suspended, but the browser kept
 * offering their links (the shorter address). Staff signing in there were refused, and the
 * message said "not a member of any shop" instead of naming their shop.
 */
const OLD_SHOP = { id: "99999999-9999-4999-8999-999999999999", name: "OLD COPY", slug: "old-shop" };

function shopsByLink(backend: MockBackend, oldSettings: Record<string, unknown>) {
  // Like the live database: the login info passes only a fixed list of settings on (no
  // moved_to_slug); the moved link comes from its own function.
  backend.onRpc("get_org_moved_to_slug", (args) =>
    String(args.p_slug ?? "").toLowerCase() === OLD_SHOP.slug ? (oldSettings.moved_to_slug ?? null) : null,
  );
  backend.onRpc("get_org_public_info", (args) => {
    const slug = String(args.p_slug ?? "").toLowerCase();
    if (slug === OLD_SHOP.slug) return { ...OLD_SHOP, settings: {} };
    if (slug === E2E_ORG_SLUG) return { id: E2E_ORG_ID, name: "E2E Demo Shop", slug: E2E_ORG_SLUG, settings: {} };
    return null;
  });
}

/** Start signed out (the fixture signs the cashier in before every page load). */
async function signedOut(page: import("@playwright/test").Page) {
  await page.addInitScript(() => {
    if (sessionStorage.getItem("e2e-signed-out")) return;
    sessionStorage.setItem("e2e-signed-out", "1");
    localStorage.removeItem("sb-e2e-mock-auth-token");
  });
}

test("an old shop link opens the present shop's login by itself", async ({ page, backend }) => {
  shopsByLink(backend, { moved_to_slug: E2E_ORG_SLUG });
  await signedOut(page);
  await page.goto(`/${OLD_SHOP.slug}`);
  await expect(page).toHaveURL(new RegExp(`/${E2E_ORG_SLUG}$`), { timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await expect(page.getByText("E2E Demo Shop").first()).toBeVisible();
  // The remembered shop is the present one, so "open the app" lands there next time.
  expect(await page.evaluate(() => localStorage.getItem("selectedOrgSlug"))).toBe(E2E_ORG_SLUG);
  await page.screenshot({ path: test.info().outputPath("old-link-opens-present-shop.png") });

  await page.getByLabel(/email/i).fill("cashier@e2e.test");
  await page.getByLabel(/password/i).first().fill("secret123456");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByTestId("org-auth-error")).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/${E2E_ORG_SLUG}(/|$)`));
});

test("a signed-in login opening the old link lands in its shop, still signed in", async ({ page, backend }) => {
  shopsByLink(backend, { moved_to_slug: E2E_ORG_SLUG });
  await page.goto(`/${OLD_SHOP.slug}`);
  await expect(page).toHaveURL(new RegExp(`/${E2E_ORG_SLUG}(/|$)`), { timeout: 60_000 });
  await page.waitForTimeout(1500);
  await expect(page.getByRole("alertdialog").filter({ hasText: "Access denied" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toHaveCount(0);
});

test("signing in at a shop this login is not in names its own shop, and keeps naming it", async ({ page, backend }) => {
  shopsByLink(backend, {}); // an old copy that was not marked as moved
  await signedOut(page);
  await page.goto(`/${OLD_SHOP.slug}`);
  await page.getByLabel(/email/i).fill("cashier@e2e.test");
  await page.getByLabel(/password/i).first().fill("secret123456");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const error = page.getByTestId("org-auth-error");
  await expect(error).toContainText("This login is not a member of this shop. Sign in at its shop:", { timeout: 30_000 });
  // The sign-out that follows the refusal must not replace it with "not in any shop".
  await page.waitForTimeout(4000);
  await expect(error).toContainText(`E2E Demo Shop (Shop #1) → ${new URL(page.url()).host}/${E2E_ORG_SLUG}`);
  await expect(error).not.toContainText("or of any shop");
  // The "Access denied" box (shown when the shop list loads first) says the same; close it.
  const denied = page.getByRole("alertdialog").filter({ hasText: "Access denied" });
  if (await denied.isVisible()) {
    await expect(denied).toContainText("Sign in at its shop:");
    await denied.getByRole("button", { name: "OK" }).click();
  }
  await expect(page.getByRole("button", { name: `Open E2E Demo Shop login (/${E2E_ORG_SLUG})` })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("refused-names-own-shop.png") });
});
