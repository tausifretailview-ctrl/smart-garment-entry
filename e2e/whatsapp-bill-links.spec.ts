import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * TRIO TRIBE (30 Dec 2026): Settings > WhatsApp > Links on WhatsApp bills. The Facebook box held an
 * Instagram link, and an older link saved only on the WhatsApp settings row could keep going out
 * after the owner changed the box. The page now warns about the wrong kind of link, shows what the
 * customer gets, and Save links copies the boxes onto the WhatsApp settings row.
 */
test("bill links: wrong-kind warning, preview, and Save links copies them to WhatsApp settings", async ({ page, backend }) => {
  backend.addRows("whatsapp_api_settings", [
    {
      id: "w1",
      organization_id: E2E_ORG_ID,
      send_provider: "builtin",
      api_provider: "third_party",
      is_active: true,
      builtin_status: "connected",
      social_links: { google_review: "https://g.page/r/OLD/review", instagram: "https://instagram.com/old_handle" },
    },
  ]).keepInserts("whatsapp_api_settings");
  await page.route(/\/functions\/v1\/whatsapp-gateway-proxy/, async (route) => {
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    const json =
      body.action === "config"
        ? { configured: true, reachable: true }
        : body.action === "groups"
          ? { success: true, groups: [] }
          : { success: true, status: "connected", connectedNumber: "919812345678", sharedWith: [] };
    await route.fulfill({ status: 200, json, headers: { "access-control-allow-origin": "*" } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  await page.getByRole("tab", { name: /WhatsApp/ }).filter({ visible: true }).first().click({ timeout: 60_000 });

  // Older links fill the empty boxes, so the page shows what is really sent.
  const review = page.locator("#google_review_link").filter({ visible: true });
  await expect(review).toHaveValue("https://g.page/r/OLD/review", { timeout: 60_000 });
  const insta = page.locator("#instagram_link").filter({ visible: true });
  await expect(insta).toHaveValue("https://instagram.com/old_handle");

  await insta.fill("https://www.instagram.com/the_triotribe?igsh=MWlq");
  const fb = page.locator("#facebook_link").filter({ visible: true });
  await fb.fill("https://www.instagram.com/the_triotribe?igsh=MWlq");
  await expect(page.getByTestId("facebook_link-problem").filter({ visible: true })).toContainText("Instagram link");
  await fb.fill("");
  await expect(page.getByTestId("facebook_link-problem")).toHaveCount(0);

  const preview = page.getByTestId("bill-links-preview").filter({ visible: true });
  await expect(preview).toContainText("Follow us on Instagram: https://www.instagram.com/the_triotribe?igsh=MWlq");
  await expect(preview).toContainText("Review us on Google: https://g.page/r/OLD/review");

  // Button Click Follow-up is for Meta template buttons only: not shown for Ezzy ERP WhatsApp.
  await expect(page.getByText("Button Click Follow-up")).toHaveCount(0);

  await page.getByRole("button", { name: "Save links" }).filter({ visible: true }).click();
  await expect
    .poll(() => (backend.tables.whatsapp_api_settings[0].social_links as Record<string, string>)?.instagram)
    .toBe("https://www.instagram.com/the_triotribe?igsh=MWlq");
  expect((backend.tables.whatsapp_api_settings[0].social_links as Record<string, string>).facebook).toBe("");
});
