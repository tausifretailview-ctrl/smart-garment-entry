import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * Patel R Choice review (Nov 2026): a shop manager could open User Rights and change anyone's
 * rights, their own and the owner's included. A manager now sets staff logins' rights only.
 */
const OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CASHIER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

test("a manager sees only staff logins on User Rights", async ({ page, backend }) => {
  backend.tables.organization_members[0].role = "manager";
  backend.tables.user_roles[0].role = "manager";
  backend.addRows("organization_members", [
    { id: "m-owner", organization_id: E2E_ORG_ID, user_id: OWNER, role: "admin" },
    { id: "m-cashier", organization_id: E2E_ORG_ID, user_id: CASHIER, role: "user" },
  ]);
  await page.route("**/functions/v1/get-users", (route) =>
    route.fulfill({
      json: {
        users: [
          { id: E2E_USER_ID, email: "manager@e2e.test" },
          { id: OWNER, email: "owner@e2e.test" },
          { id: CASHIER, email: "cashier2@e2e.test" },
        ],
      },
    }),
  );
  await page.goto(`/${E2E_ORG_SLUG}/user-rights`);
  await expect(page.getByTestId("user-rights-manager-note").filter({ visible: true })).toBeVisible({ timeout: 60_000 });
  await page.getByRole("combobox").filter({ visible: true }).first().click();
  const options = page.getByRole("option");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText("cashier2@e2e.test");
  await page.screenshot({ path: test.info().outputPath("user-rights-manager.png") });
});
