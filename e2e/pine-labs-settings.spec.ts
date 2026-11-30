import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Settings → Payment → Pine Labs card machine: the admin enters the shop's Merchant ID, Store ID,
 * machine POS ID and the Security Token (saved through a function, never shown again).
 */
test("admin switches the Pine Labs machine on: ids saved, token sent once, POS flag set", async ({ page, backend }) => {
  Object.assign(backend.tables.settings[0], { id: "set-main", sale_settings: { branch_code: "PRCM" } });
  backend.keepInserts("pine_labs_settings", "settings").addRows("pine_labs_settings", []);
  let tokenSaved = false;
  backend.onRpc("pine_labs_token_saved", () => tokenSaved);
  backend.onRpc("save_pine_labs_token", () => {
    tokenSaved = true;
    return null;
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  await page.getByRole("tab", { name: /Payment/ }).filter({ visible: true }).first().click({ timeout: 60_000 });
  const card = page.getByTestId("pine-labs-settings").filter({ visible: true });
  await card.scrollIntoViewIfNeeded({ timeout: 30_000 });

  // Switching on without the ids or the token is refused.
  await card.locator("#pine_labs_enabled").click();
  await card.getByTestId("pine-labs-save").click();
  await expect(page.getByRole("alertdialog").filter({ hasText: "Merchant ID and Store ID" })).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: "OK" }).click();

  await card.locator("#pine_labs_merchant_id").fill("665500");
  await card.locator("#pine_labs_store_id").fill("1064120");
  await card.locator("#pine_labs_client_id").fill("21 66993x");
  await expect(card.locator("#pine_labs_client_id")).toHaveValue("2166993");
  await card.locator("#pine_labs_token").fill("70D7509C-TEST-TOKEN");
  await page.screenshot({ path: test.info().outputPath("pine-labs-settings.png") });
  await card.getByTestId("pine-labs-save").click();
  await expect(page.getByText("Pine Labs card machine saved and switched on")).toBeVisible();

  expect(backend.tables.pine_labs_settings[0]).toMatchObject({
    organization_id: E2E_ORG_ID, enabled: true, environment: "uat", merchant_id: "665500", store_id: "1064120", client_id: "2166993", auto_cancel_minutes: 5,
  });
  expect(backend.rpcCalls("save_pine_labs_token")).toEqual([{ p_organization_id: E2E_ORG_ID, p_security_token: "70D7509C-TEST-TOKEN" }]);
  // The token never lands in a table the browser can read.
  expect(JSON.stringify(backend.tables.pine_labs_settings)).not.toContain("70D7509C");
  expect(JSON.stringify(backend.tables.settings)).not.toContain("70D7509C");
  expect(backend.tables.settings[0].sale_settings).toEqual({ branch_code: "PRCM", pine_labs_enabled: true });
  // The box is emptied and says a token is saved.
  await expect(card.locator("#pine_labs_token")).toHaveValue("");
  await expect(card.locator("#pine_labs_token")).toHaveAttribute("placeholder", /saved/);
});

test("before SQL 92 the card says so", async ({ page, backend }) => {
  void backend;
  await page.route(/\/rest\/v1\/pine_labs_settings/, (route) =>
    route.fulfill({
      status: 404,
      json: { code: "PGRST205", message: "Could not find the table 'public.pine_labs_settings' in the schema cache" },
      headers: { "access-control-allow-origin": "*" },
    }),
  );
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  await page.getByRole("tab", { name: /Payment/ }).filter({ visible: true }).first().click({ timeout: 60_000 });
  await expect(page.getByTestId("pine-labs-settings").filter({ visible: true })).toContainText("needs SQL 92", { timeout: 30_000 });
});
