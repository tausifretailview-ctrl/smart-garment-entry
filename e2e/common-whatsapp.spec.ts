import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Common WhatsApp for a shop group (SQL 106, Dec 2026): Patel R Choice's six shops each linked
 * WhatsApp by their own QR and all were unlinked together. One switch in Centralised settings
 * makes every shop send through the main shop's login; the other shops' pages say so instead of
 * asking for a QR.
 */
const SHOP_B = "33333333-3333-4333-8333-333333333333";
const SHOP_C = "44444444-4444-4444-8444-444444444444";

const group = {
  id: "g1",
  name: "PATEL",
  main_organization_id: E2E_ORG_ID,
  share_customers: true,
  share_suppliers: false,
  share_points: true,
  shops: [
    { id: E2E_ORG_ID, name: "MAIN SHOP", slug: E2E_ORG_SLUG, is_main: true },
    { id: SHOP_B, name: "P RCHOICE-PRCM", slug: "prcm", is_main: false },
    { id: SHOP_C, name: "P RCHOICE-PRCB", slug: "prcb", is_main: false },
  ],
};
const info = (over: Record<string, unknown> = {}) => ({
  share_whatsapp: false,
  is_main: true,
  uses_main: false,
  main_organization_id: E2E_ORG_ID,
  main_name: "MAIN SHOP",
  main_on_builtin: true,
  main_status: "connected",
  main_number: "919876543210",
  can_switch: true,
  shops: 3,
  ...over,
});

/** Answers the WhatsApp server function and keeps what the page asked it. */
async function mockGatewayProxy(
  page: import("@playwright/test").Page,
  asked: Array<Record<string, unknown>>,
  /** An older WhatsApp server function that does not know Common WhatsApp. */
  old = false,
) {
  await page.route(/\/functions\/v1\/whatsapp-gateway-proxy/, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    asked.push(body);
    const json =
      body.action === "config"
        ? { configured: true, reachable: true }
        : body.action === "group-unlink-own-logins"
          ? old
            ? { error: "Unknown action" }
            : { success: true, unlinked: asked.filter((b) => b.action === "group-unlink-own-logins").length > 1 ? 2 : 0, failed: [] }
          : { success: true, status: "connected", connectedNumber: "919876543210", sharedWith: [], commonLogin: true };
    await route.fulfill({ status: "error" in json ? 400 : 200, json, headers: { "access-control-allow-origin": "*" } });
  });
}

test("owner switches Common WhatsApp on: all shops use the main shop's login and their own logins are unlinked", async ({ page, backend }) => {
  let on = false;
  const asked: Array<Record<string, unknown>> = [];
  backend.onRpc("get_sibling_shops", () => [
    { id: SHOP_B, name: "P RCHOICE-PRCM", slug: "prcm" },
    { id: SHOP_C, name: "P RCHOICE-PRCB", slug: "prcb" },
  ]);
  backend.onRpc("get_org_group", () => group);
  backend.onRpc("get_org_group_whatsapp", () => info({ share_whatsapp: on }));
  backend.onRpc("set_org_group_whatsapp", (args) => {
    on = args.p_share === true;
    return info({ share_whatsapp: on });
  });
  await mockGatewayProxy(page, asked);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  const card = page.getByTestId("centralised-settings").filter({ visible: true });
  const row = card.getByTestId("common-whatsapp");
  await expect(row.getByTestId("common-whatsapp-status")).toHaveText("MAIN SHOP is linked (+91 98765 43210).", { timeout: 60_000 });
  const toggle = row.getByRole("switch");
  await expect(toggle).not.toBeChecked();

  await toggle.click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Use one WhatsApp login for all shops?");
  await expect(dialog).toContainText("All 3 shops send from MAIN SHOP's WhatsApp (+91 98765 43210).");
  await expect(dialog).toContainText("The other shops' own WhatsApp logins are unlinked now.");
  await expect(dialog).toContainText("Customer replies come to MAIN SHOP's WhatsApp inbox.");
  await page.screenshot({ path: test.info().outputPath("common-whatsapp-confirm.png") });
  // Nothing is changed until the owner says yes.
  expect(backend.rpcCalls("set_org_group_whatsapp")).toHaveLength(0);
  await dialog.getByRole("button", { name: "Yes, one login for all" }).click();

  await expect.poll(() => backend.rpcCalls("set_org_group_whatsapp")).toEqual([{ p_organization_id: E2E_ORG_ID, p_share: true }]);
  // The WhatsApp server is asked twice through the main shop: once before the switch (is it
  // updated? nothing is unlinked while the switch is off), then to unlink the other shops' logins.
  await expect.poll(() => asked.filter((b) => b.action === "group-unlink-own-logins")).toEqual([
    { action: "group-unlink-own-logins", organizationId: E2E_ORG_ID },
    { action: "group-unlink-own-logins", organizationId: E2E_ORG_ID },
  ]);
  await expect(page.getByText("Common WhatsApp is on. Every shop now sends from the main shop's WhatsApp.")).toBeVisible();
  await expect(toggle).toBeChecked();
  // The other group settings were not saved by this switch.
  expect(backend.rpcCalls("save_org_group")).toHaveLength(0);

  // Off again: asked first, and no unlinking this time.
  await toggle.click();
  await expect(dialog).toContainText("Each of them must link its own WhatsApp again");
  await dialog.getByRole("button", { name: "Yes, switch off" }).click();
  await expect.poll(() => backend.rpcCalls("set_org_group_whatsapp").length).toBe(2);
  expect(backend.rpcCalls("set_org_group_whatsapp")[1]).toEqual({ p_organization_id: E2E_ORG_ID, p_share: false });
  await expect(toggle).not.toBeChecked();
  expect(asked.filter((b) => b.action === "group-unlink-own-logins")).toHaveLength(2);
});

test("the WhatsApp server is not updated yet: the switch stays off and nothing is changed", async ({ page, backend }) => {
  const asked: Array<Record<string, unknown>> = [];
  backend.onRpc("get_sibling_shops", () => [{ id: SHOP_B, name: "P RCHOICE-PRCM", slug: "prcm" }]);
  backend.onRpc("get_org_group", () => group);
  backend.onRpc("get_org_group_whatsapp", () => info());
  await mockGatewayProxy(page, asked, true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  const row = page.getByTestId("centralised-settings").filter({ visible: true }).getByTestId("common-whatsapp");
  await expect(row.getByTestId("common-whatsapp-status")).toBeVisible({ timeout: 60_000 });
  await row.getByRole("switch").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Yes, one login for all" }).click();
  // Errors are shown in a box the user closes.
  const error = page.getByRole("alertdialog", { name: "Error" });
  await expect(error).toContainText("The WhatsApp server is not updated for Common WhatsApp yet");
  await expect(error).toContainText("Nothing was changed");
  await error.getByRole("button", { name: "OK" }).click();
  // Shops would be shown as linked while their messages went to their own unlinked logins.
  expect(backend.rpcCalls("set_org_group_whatsapp")).toHaveLength(0);
  await expect(row.getByRole("switch")).not.toBeChecked();
});

test("the main shop is not on Ezzy ERP WhatsApp yet: the switch cannot be turned on and says why", async ({ page, backend }) => {
  backend.onRpc("get_sibling_shops", () => [{ id: SHOP_B, name: "P RCHOICE-PRCM", slug: "prcm" }]);
  backend.onRpc("get_org_group", () => group);
  backend.onRpc("get_org_group_whatsapp", () => info({ main_on_builtin: false, main_status: null, main_number: null }));
  await mockGatewayProxy(page, []);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  const row = page.getByTestId("centralised-settings").filter({ visible: true }).getByTestId("common-whatsapp");
  await expect(row.getByTestId("common-whatsapp-status")).toHaveText("MAIN SHOP is not on Ezzy ERP WhatsApp yet.", { timeout: 60_000 });
  await expect(row.getByRole("switch")).toBeDisabled();
});

test("before SQL 106 the card says to run it, and the rest of the group settings still work", async ({ page, backend }) => {
  backend.onRpc("get_sibling_shops", () => [{ id: SHOP_B, name: "P RCHOICE-PRCM", slug: "prcm" }]);
  backend.onRpc("get_org_group", () => group);
  // The database does not have the function yet.
  await page.route(/\/rest\/v1\/rpc\/get_org_group_whatsapp/, (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 404,
          json: { code: "PGRST202", message: "Could not find the function public.get_org_group_whatsapp(p_organization_id) in the schema cache" },
          headers: { "access-control-allow-origin": "*" },
        })
      : route.fallback(),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  const card = page.getByTestId("centralised-settings").filter({ visible: true });
  await expect(card.getByTestId("org-group-shops")).toContainText("P RCHOICE-PRCM", { timeout: 60_000 });
  await expect(card.getByTestId("common-whatsapp-sql")).toContainText("needs SQL 106");
  await expect(card.getByRole("button", { name: "Save centralised settings" })).toBeEnabled();
});

test("another shop of the group: its WhatsApp page shows the common login, with no QR and no Disconnect", async ({ page, backend }) => {
  const asked: Array<Record<string, unknown>> = [];
  backend.addRows("whatsapp_api_settings", [
    {
      id: "w1", organization_id: E2E_ORG_ID, is_active: true, send_provider: "builtin", api_provider: "third_party",
      builtin_status: "connected", builtin_connected_number: "919876543210", auto_send_invoice: true,
    },
  ]);
  backend.onRpc("get_org_group_whatsapp", () =>
    info({ share_whatsapp: true, is_main: false, uses_main: true, main_organization_id: SHOP_B, main_name: "PATEL R CHOICE", can_switch: false }),
  );
  await mockGatewayProxy(page, asked);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  await page.getByRole("tab", { name: /WhatsApp/ }).filter({ visible: true }).first().click({ timeout: 60_000 });
  const notice = page.getByTestId("common-whatsapp-member").filter({ visible: true });
  await expect(notice).toContainText("This shop uses the common WhatsApp login of PATEL R CHOICE", { timeout: 60_000 });
  await expect(notice).toContainText("PATEL R CHOICE is linked (+91 98765 43210).");
  await expect(notice).toContainText("Connected through the main shop");
  await page.screenshot({ path: test.info().outputPath("common-whatsapp-member.png") });
  // Nothing to link or unlink in this shop.
  await expect(page.getByRole("button", { name: /Connect WhatsApp|Refresh QR/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Disconnect" })).toHaveCount(0);
  expect(asked.filter((b) => b.action === "start" || b.action === "logout")).toHaveLength(0);
});
