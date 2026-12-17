import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, type MockBackend } from "./support/mockBackend";

/**
 * Patel R Choice (Dec 2026): five shops closed the day every night but the owner got no message,
 * because nobody pressed All Shops → "Day close to owner". With Settings → POS "Send day close to
 * owner on WhatsApp" on, Account Tally → Close the day sends the shop's slip by itself.
 */
const sale = (id: string, over: Record<string, unknown>) => ({
  id, organization_id: E2E_ORG_ID, sale_number: `POS/26-27/${id}`, sale_type: "pos", sale_date: new Date().toISOString(),
  customer_id: null, payment_status: "completed", is_cancelled: false, deleted_at: null, sale_return_adjust: 0, refund_amount: 0,
  cash_amount: 0, card_amount: 0, upi_amount: 0, discount_amount: 0, flat_discount_amount: 0, points_redeemed_amount: 0,
  gross_amount: 0, round_off: 0, ...over,
});

function setup(backend: MockBackend, auto: boolean) {
  backend.keepInserts("daily_tally_snapshot");
  backend.addRows("daily_tally_snapshot", []);
  backend.addRows("sales", [sale("1", { payment_method: "cash", net_amount: 1500, paid_amount: 1500, cash_amount: 1500 })]);
  backend.tables.settings[0].sale_settings = auto ? { day_close_owner_whatsapp: true } : {};
  backend.tables.settings[0].owner_phone = "98200 03259";
  backend.addRows("whatsapp_api_settings", [
    { organization_id: E2E_ORG_ID, send_provider: "builtin", is_active: true, builtin_status: "connected" },
  ]);
}

async function closeTheDay(page: import("@playwright/test").Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/account-tally`);
  const fiveHundreds = page.getByLabel("Number of ₹500 notes").filter({ visible: true });
  await expect(fiveHundreds).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("should be ₹1,500.00").filter({ visible: true })).toBeVisible({ timeout: 30_000 });
  await fiveHundreds.fill("3");
  await page.getByRole("button", { name: "Close the day" }).filter({ visible: true }).first().click();
}

test("Close the day sends this shop's day close to the owner's WhatsApp by itself", async ({ page, backend }) => {
  setup(backend, true);
  const sent: Array<Record<string, unknown>> = [];
  await page.route("**/functions/v1/send-whatsapp", async (route) => {
    sent.push(JSON.parse(route.request().postData() || "{}"));
    await route.fulfill({ json: { success: true } });
  });
  await closeTheDay(page);

  await expect(page.getByText("Day close sent to the owner's WhatsApp (…3259).")).toBeVisible({ timeout: 30_000 });
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({
    organizationId: E2E_ORG_ID,
    phone: "9820003259",
    messageType: "text",
    templateType: "owner_day_close",
    useWappConnect: true,
  });
  const message = String(sent[0].message);
  expect(message.split("\n")[0]).toMatch(/^\*Day close · .+\*$/);
  expect(message).toMatch(/CLOSED \d{1,2}:\d{2} (AM|PM)/);
  expect(message).toContain("Cash counted OK"); // cash tallied: shown once, no Expected/Counted lines
  expect(message).toMatch(/Sales +1,500 \(1\)/);
  expect(message).not.toContain("ALL SHOPS");
  await page.screenshot({ path: test.info().outputPath("owner-day-close-auto.png") });
});

test("with the setting off, Close the day sends nothing", async ({ page, backend }) => {
  setup(backend, false);
  let sends = 0;
  await page.route("**/functions/v1/send-whatsapp", async (route) => {
    sends += 1;
    await route.fulfill({ json: { success: true } });
  });
  await closeTheDay(page);
  await expect.poll(() => backend.calls.filter((c) => c.kind === "upsert" && c.name === "daily_tally_snapshot").length).toBe(1);
  await page.waitForTimeout(1500);
  expect(sends).toBe(0);
  await expect(page.getByText(/Day close (sent|not sent) to the owner/)).toHaveCount(0);
});
