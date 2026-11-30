import { test, expect } from "./support/test";
import { E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Patel R Choice (Nov 2026): shops were added again from Settings → Organizations with the same
 * names. Each became a second, empty shop with a "-1" link; managers added there were refused at
 * the shop's own link with no hint where they belong.
 */
test("a login opened at another shop's link is told which link is its own", async ({ page, backend }) => {
  backend.onRpc("get_org_public_info", (args) =>
    args.p_slug === "patel-rchoice-prcamen" ? { id: "x1", name: "PATEL RCHOICE PRCAMEN", slug: "patel-rchoice-prcamen", settings: {} } : null,
  );
  await page.goto("/patel-rchoice-prcamen");
  const dialog = page.getByRole("alertdialog").filter({ hasText: "Access denied for this organization URL" });
  await expect(dialog).toBeVisible({ timeout: 60_000 });
  await expect(dialog).toContainText("This login is not a member of this shop. Sign in at its shop:");
  await expect(dialog).toContainText(`E2E Demo Shop (Shop #1) → ${new URL(page.url()).host}/${E2E_ORG_SLUG}`);
  await page.screenshot({ path: test.info().outputPath("access-denied-links.png") });
});

test("adding a shop whose name already exists warns before making an empty copy", async ({ page, backend }) => {
  backend.onRpc("get_org_public_info", (args) =>
    args.p_slug === "patel-rchoice-prcamen" ? { id: "x1", name: "PATEL RCHOICE PRCAMEN", slug: "patel-rchoice-prcamen", settings: {} } : null,
  );
  await page.goto(`/${E2E_ORG_SLUG}/organization-management`);
  await page.getByRole("button", { name: "Add another organization" }).filter({ visible: true }).first().click({ timeout: 60_000 });
  const dialog = page.getByRole("dialog", { name: "Add another organization" });
  const name = dialog.getByLabel("Organization Name");
  const create = dialog.getByRole("button", { name: "Create organization" });

  // A shop in this login's own list.
  await name.fill("E2E Demo Shop");
  const warning = dialog.getByTestId("duplicate-shop-warning");
  await expect(warning).toContainText(`A shop named E2E Demo Shop already exists in your list (link /${E2E_ORG_SLUG})`);
  await expect(warning).toContainText("pick it in the shop switcher");
  await expect(create).toBeDisabled();
  await warning.getByLabel("Create a separate new shop anyway").check();
  await expect(create).toBeEnabled();

  // A shop this login is not in (found by its link).
  await name.fill("PATEL RCHOICE PRCAMEN");
  await expect(warning).toContainText("A shop named PATEL RCHOICE PRCAMEN already exists (link /patel-rchoice-prcamen)");
  await expect(warning).toContainText("new, empty shop with a different link (/patel-rchoice-prcamen-1)");
  await expect(warning).toContainText("Members → Add Existing User");
  await expect(create).toBeDisabled();
  await page.screenshot({ path: test.info().outputPath("duplicate-shop-warning.png") });

  // A new name: no warning.
  await name.fill("PATEL RCHOICE NEW BRANCH");
  await expect(warning).toHaveCount(0);
  await expect(create).toBeEnabled();
  expect(backend.rpcCalls("create_organization")).toHaveLength(0);
});
