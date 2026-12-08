import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Rajhans (new shop, Dec 2026): Ezzy ERP WhatsApp linked and the page said Connected, but
 * "Enable WhatsApp API Integration" stayed greyed out. The shop had no WhatsApp settings row when
 * the number was linked, so the server could not save "connected" (it only updates the row); the
 * row made just after had no status, and the switch read only the saved status.
 */
async function mockGateway(page: import("@playwright/test").Page, asked: Array<Record<string, unknown>>) {
  await page.route(/\/functions\/v1\/whatsapp-gateway-proxy/, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    asked.push(body);
    const json =
      body.action === "config"
        ? { configured: true, reachable: true }
        : body.action === "groups"
          ? { success: true, groups: [] }
          : { success: true, status: "connected", connectedNumber: "919812345678", sharedWith: [] };
    await route.fulfill({ status: 200, json, headers: { "access-control-allow-origin": "*" } });
  });
}

test("new shop linked to Ezzy ERP WhatsApp: the Enable switch can be turned on and saved", async ({ page, backend }) => {
  const asked: Array<Record<string, unknown>> = [];
  backend
    .addRows("whatsapp_api_settings", [
      // What the link left behind: provider saved, no status, integration off.
      { id: "w-new", organization_id: E2E_ORG_ID, send_provider: "builtin", api_provider: "third_party", is_active: false, builtin_status: null },
    ])
    .keepInserts("whatsapp_api_settings");
  await mockGateway(page, asked);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  await page.getByRole("tab", { name: /WhatsApp/ }).filter({ visible: true }).first().click({ timeout: 60_000 });
  const toggle = page.locator("#is_active").filter({ visible: true });
  await toggle.scrollIntoViewIfNeeded({ timeout: 60_000 });
  await expect(toggle).toBeEnabled({ timeout: 30_000 });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  // The WhatsApp card's own Save Settings (the page header has one for the other tabs).
  await page.getByRole("button", { name: "Save Settings" }).filter({ visible: true }).last().click();
  await expect.poll(() => backend.tables.whatsapp_api_settings[0].is_active).toBe(true);
});

test("linking in a new shop asks for the status again once its settings row is made", async ({ page, backend }) => {
  const asked: Array<Record<string, unknown>> = [];
  backend.addRows("whatsapp_api_settings", [
    { id: "w-new", organization_id: E2E_ORG_ID, send_provider: "builtin", api_provider: "third_party", is_active: false, builtin_status: null },
  ]);
  await page.route(/\/functions\/v1\/whatsapp-gateway-proxy/, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    asked.push(body);
    const linked = asked.some((b) => b.action === "start");
    const json =
      body.action === "config"
        ? { configured: true, reachable: true }
        : body.action === "groups"
          ? { success: true, groups: [] }
          : linked
            ? { success: true, status: "connected", connectedNumber: "919812345678", sharedWith: [] }
            : { success: true, status: "disconnected", sharedWith: [] };
    await route.fulfill({ status: 200, json, headers: { "access-control-allow-origin": "*" } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  await page.getByRole("tab", { name: /WhatsApp/ }).filter({ visible: true }).first().click({ timeout: 60_000 });
  const toggle = page.locator("#is_active").filter({ visible: true });
  await toggle.scrollIntoViewIfNeeded({ timeout: 60_000 });
  await expect(toggle).toBeDisabled();
  await page.getByRole("button", { name: /Connect WhatsApp/ }).filter({ visible: true }).first().click();
  await expect(toggle).toBeEnabled({ timeout: 30_000 });
  // Provider saved (makes the row in a new shop), then the status asked again so the server saves it.
  await expect.poll(() => backend.calls.some((c) => c.kind === "rpc" && c.name === "set_whatsapp_send_provider")).toBe(true);
  await expect.poll(() => asked.filter((b) => b.action === "status").length).toBeGreaterThanOrEqual(2);
});
