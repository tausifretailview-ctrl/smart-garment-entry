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

test("a shop admin copies a manager's rights to the managers of the other shops", async ({ page, backend }) => {
  const MANAGER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const OTHER_ORG = "33333333-3333-4333-8333-333333333333";
  const OTHER_MANAGER = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const otherOrg = { id: OTHER_ORG, name: "E2E Branch Shop", slug: "branch", organization_number: 2, is_suspended: false, settings: {} };
  backend.addRows("organizations", [otherOrg]);
  backend.onRpc("get_sibling_shops", () => [{ id: OTHER_ORG, name: "E2E Branch Shop", slug: "branch" }]);
  backend.addRows("organization_members", [
    { id: "m-mgr", organization_id: E2E_ORG_ID, user_id: MANAGER, role: "manager" },
    { id: "m-me-branch", organization_id: OTHER_ORG, user_id: E2E_USER_ID, role: "admin", organizations: otherOrg },
    { id: "m-mgr-branch", organization_id: OTHER_ORG, user_id: OTHER_MANAGER, role: "manager" },
  ]);
  backend.addRows("user_permissions", [
    { organization_id: E2E_ORG_ID, user_id: MANAGER, permissions: { menu: { pos_sales: true }, mainMenu: { sales: true }, special: {}, columns: {}, limits: { pos_discount_percent: 5 } } },
  ]);
  await page.route("**/functions/v1/get-users", (route) =>
    route.fulfill({ json: { users: [{ id: E2E_USER_ID, email: "owner@e2e.test" }, { id: MANAGER, email: "manager1@e2e.test" }] } }),
  );
  page.on("dialog", (d) => void d.accept());
  await page.goto(`/${E2E_ORG_SLUG}/user-rights`);
  await page.getByRole("combobox").filter({ visible: true }).first().click({ timeout: 60_000 });
  await page.getByRole("option", { name: /manager1@e2e\.test/ }).click();
  const card = page.getByTestId("copy-rights-card").filter({ visible: true });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card.getByTestId("copy-rights-shops")).toContainText("E2E Branch Shop");
  await page.screenshot({ path: test.info().outputPath("copy-rights-card.png"), fullPage: true });
  await card.getByTestId("copy-rights-button").click();
  await expect
    .poll(() => backend.calls.filter((c) => c.kind === "upsert" && c.name === "user_permissions").length, { timeout: 15_000 })
    .toBe(1);
  const rows = backend.calls.find((c) => c.kind === "upsert" && c.name === "user_permissions")!.body as Array<Record<string, unknown>>;
  // Only the other shop's manager, with the rights on screen.
  expect(rows.map((r) => `${r.organization_id}:${r.user_id}`)).toEqual([`${OTHER_ORG}:${OTHER_MANAGER}`]);
  expect((rows[0].permissions as { limits: { pos_discount_percent: number } }).limits.pos_discount_percent).toBe(5);
});
