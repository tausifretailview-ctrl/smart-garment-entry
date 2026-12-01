import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Patel R Choice (Dec 2026): on WhatsApp Message Logs the owner checks every shop's WhatsApp
 * messages, not only the shop that is open.
 */
const SHOP_B = "33333333-3333-4333-8333-333333333333";
const log = (id: string, org: string, phone: string, status: string, minsAgo: number) => ({
  id, organization_id: org, phone_number: phone, template_type: "sales_invoice", status, provider: "builtin",
  message: `*PATEL R CHOICE* bill ${id}`, error_message: status === "failed" ? "not on WhatsApp" : null, wamid: null,
  created_at: new Date(Date.now() - minsAgo * 60_000).toISOString(), provider_response: null,
});

test("owner of several shops: This shop, All my shops, or one shop; Shop column; retry only here", async ({ page, backend }) => {
  backend.onRpc("get_sibling_shops", () => [{ id: SHOP_B, name: "PRCL", slug: "patel-r-choice-prcl" }]);
  backend.addRows("whatsapp_logs", [
    log("a1", E2E_ORG_ID, "919890163259", "read", 30),
    log("b1", SHOP_B, "919822012345", "delivered", 20),
    log("b2", SHOP_B, "919800000001", "failed", 10),
  ]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/whatsapp-logs`);
  const rows = page.getByTestId("whatsapp-log-row").filter({ visible: true });
  await expect(rows).toHaveCount(1, { timeout: 60_000 });
  await expect(page.getByTestId("whatsapp-log-shop")).toHaveCount(0);

  await page.getByTestId("whatsapp-logs-shops").filter({ visible: true }).click();
  await page.getByRole("option", { name: "All my shops (2)" }).click();
  await expect(rows).toHaveCount(3);
  await expect(rows.filter({ hasText: "919822012345" }).getByTestId("whatsapp-log-shop")).toHaveText("PRCL");
  await expect(rows.filter({ hasText: "919890163259" }).getByTestId("whatsapp-log-shop")).toHaveText("E2E Demo Shop");
  await page.screenshot({ path: test.info().outputPath("whatsapp-logs-all-shops.png") });

  await page.getByTestId("whatsapp-logs-shops").filter({ visible: true }).click();
  await page.getByRole("option", { name: "PRCL" }).click();
  await expect(rows).toHaveCount(2);
  // The failed message of the other shop: view only, no Retry from this shop's WhatsApp.
  const failed = rows.filter({ hasText: "919800000001" });
  await expect(failed).toContainText("Failed");
  await expect(failed.getByRole("button")).toHaveCount(1);
});

test("owner of one shop: no shop picker", async ({ page, backend }) => {
  backend.addRows("whatsapp_logs", [log("a1", E2E_ORG_ID, "919890163259", "failed", 30)]);
  await page.goto(`/${E2E_ORG_SLUG}/whatsapp-logs`);
  const rows = page.getByTestId("whatsapp-log-row").filter({ visible: true });
  await expect(rows).toHaveCount(1, { timeout: 60_000 });
  await expect(page.getByTestId("whatsapp-logs-shops")).toHaveCount(0);
  // This shop's failed message can still be retried.
  await expect(rows.first().getByRole("button")).toHaveCount(2);
});
