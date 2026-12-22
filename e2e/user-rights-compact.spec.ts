import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/** User Rights (Dec 2026): compact page with switches; a click on the row's name toggles it. */
test("User Rights: a click on a screen or menu name switches it on and off", async ({ page, backend }) => {
  const MANAGER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  backend.addRows("organization_members", [{ id: "m-mgr", organization_id: E2E_ORG_ID, user_id: MANAGER, role: "manager" }]);
  backend.addRows("user_permissions", [{ organization_id: E2E_ORG_ID, user_id: MANAGER, permissions: { menu: { customer_master: true }, mainMenu: { master: true }, special: {}, columns: {}, limits: {} } }]);
  await page.route("**/functions/v1/get-users", (route) => route.fulfill({ json: { users: [{ id: MANAGER, email: "jindal@gmail.com" }] } }));
  await page.goto(`/${E2E_ORG_SLUG}/user-rights`);
  await page.getByRole("combobox").filter({ visible: true }).first().click({ timeout: 60_000 });
  await page.getByRole("option", { name: /jindal/ }).click();
  const sw = page.locator("#supplier_master");
  await expect(sw).toHaveAttribute("data-state", "unchecked");
  await page.getByText("Supplier Master", { exact: true }).click();
  await expect(sw).toHaveAttribute("data-state", "checked");
  await sw.click();
  await expect(sw).toHaveAttribute("data-state", "unchecked");
  await page.getByTestId("user-rights-menu-master").getByText("Master", { exact: true }).click();
  await expect(page.locator("#main-master")).toHaveAttribute("data-state", "unchecked");
});
