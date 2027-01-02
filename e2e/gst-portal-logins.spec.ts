import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Review B24 (Dec 2026): the GST e-invoice / e-way bill portal logins sat in the settings row,
 * which every user of the shop can read. Settings → Save now sends them to
 * save_portal_credentials (SQL 161) and writes settings without them; the boxes stay empty and
 * say a login is saved.
 */
const einvoice = { enabled: true, test_mode: false, auto_generate: false, api_email: "gst@shop.in" };

async function openEInvoice(page: import("@playwright/test").Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/sale-settings`);
  await page.getByRole("tab", { name: /E-way/ }).filter({ visible: true }).first().click({ timeout: 60_000 });
  const password = page.locator("#api_password").filter({ visible: true });
  await password.scrollIntoViewIfNeeded({ timeout: 30_000 });
  return password;
}

test("typed logins go to the locked store, not to settings; the boxes say they are saved", async ({ page, backend }) => {
  backend.keepInserts("settings");
  Object.assign(backend.tables.settings[0], { id: "settings-1", sale_settings: { branch_code: "KS", einvoice_settings: { ...einvoice } } });
  let saved: Record<string, boolean> = {};
  backend.onRpc("portal_credentials_status", () => saved);
  backend.onRpc("save_portal_credentials", () => {
    saved = { api_username: true, api_password: true, api_client_id: true, api_client_secret: true, api_keys_saved: true, ewb_api_keys_saved: false };
    return saved;
  });

  const password = await openEInvoice(page);
  await expect(password).toHaveAttribute("placeholder", "••••••••");
  await page.locator("#api_username").filter({ visible: true }).fill("KSFOOT_API");
  await password.fill("Secret@123");
  await page.locator("#api_client_id").filter({ visible: true }).fill("CLIENT-1");
  await page.locator("#api_client_secret").filter({ visible: true }).fill("CS-999");
  await page.getByRole("button", { name: "Save Settings" }).filter({ visible: true }).click();
  await expect(page.getByText("Settings saved successfully", { exact: true }).first()).toBeVisible();

  expect(backend.rpcCalls("save_portal_credentials")).toEqual([
    {
      p_organization_id: E2E_ORG_ID,
      p_values: { api_username: "KSFOOT_API", api_password: "Secret@123", api_client_id: "CLIENT-1", api_client_secret: "CS-999" },
    },
  ]);
  // Nothing readable by other users holds the logins.
  const writes = JSON.stringify(backend.calls.filter((c) => c.name === "settings"));
  for (const secret of ["Secret@123", "CS-999", "KSFOOT_API", "CLIENT-1"]) expect(writes).not.toContain(secret);
  expect(backend.tables.settings[0].sale_settings).toEqual({
    branch_code: "KS",
    einvoice_settings: { ...einvoice, api_keys_saved: true, ewb_api_keys_saved: false },
  });
  // The boxes are emptied and say a login is saved.
  await expect(password).toHaveValue("");
  await expect(password).toHaveAttribute("placeholder", /Saved/);
  await expect(page.locator("#api_client_secret").filter({ visible: true })).toHaveAttribute("placeholder", /Saved/);
});

test("logins still in settings (before SQL 162) are moved out on the next Save", async ({ page, backend }) => {
  backend.keepInserts("settings");
  Object.assign(backend.tables.settings[0], {
    id: "settings-1",
    sale_settings: { einvoice_settings: { ...einvoice, api_username: "OLD_USER", api_password: "OldPass", ewb_api_password: "EwbPass" } },
  });
  backend.onRpc("portal_credentials_status", () => ({ api_username: true, api_password: true, ewb_api_password: true }));
  backend.onRpc("save_portal_credentials", () => ({ api_username: true, api_password: true, ewb_api_password: true, api_keys_saved: false, ewb_api_keys_saved: false }));

  await openEInvoice(page);
  await page.getByRole("button", { name: "Save Settings" }).filter({ visible: true }).click();
  await expect(page.getByText("Settings saved successfully", { exact: true }).first()).toBeVisible();

  expect(backend.rpcCalls("save_portal_credentials")[0]).toEqual({
    p_organization_id: E2E_ORG_ID,
    p_values: { api_username: "OLD_USER", api_password: "OldPass", ewb_api_password: "EwbPass" },
  });
  expect(JSON.stringify(backend.tables.settings[0].sale_settings)).not.toMatch(/OldPass|EwbPass|OLD_USER/);
});

test("before SQL 161 the logins are saved in settings as before", async ({ page, backend }) => {
  backend.keepInserts("settings");
  Object.assign(backend.tables.settings[0], { id: "settings-1", sale_settings: { einvoice_settings: { ...einvoice } } });
  const missing = { code: "PGRST202", message: "Could not find the function public.save_portal_credentials" };
  await page.route(/\/rest\/v1\/rpc\/(save_portal_credentials|portal_credentials_status)/, (route) =>
    route.fulfill({ status: 404, json: missing, headers: { "access-control-allow-origin": "*" } }),
  );

  const password = await openEInvoice(page);
  await password.fill("Secret@123");
  await page.getByRole("button", { name: "Save Settings" }).filter({ visible: true }).click();
  await expect(page.getByText("Settings saved successfully", { exact: true }).first()).toBeVisible();
  expect((backend.tables.settings[0].sale_settings as { einvoice_settings: Record<string, unknown> }).einvoice_settings.api_password).toBe("Secret@123");
});
