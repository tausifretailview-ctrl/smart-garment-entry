import { test, expect } from "./support/test";
import { E2E_ORG_SLUG } from "./support/mockBackend";
import { SHOP_C, setupOwnerDayClose as setup } from "./support/ownerDayCloseFixture";

/**
 * Patel R Choice (Dec 2026): the owner gets every shop's day close on WhatsApp, laid out like the
 * thermal day-close slip, sent through a shop's Ezzy ERP WhatsApp to the Owner WhatsApp Number of
 * Company Profile.
 */
test("All Shops (Windows): day close of every shop goes to the owner through Ezzy ERP WhatsApp", async ({ page, backend }) => {
  setup(backend, { ezzyWhatsApp: true });
  const sent: Array<Record<string, unknown>> = [];
  await page.route("**/functions/v1/send-whatsapp", async (route) => {
    sent.push(JSON.parse(route.request().postData() || "{}"));
    await route.fulfill({ json: { success: true } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/all-shops`);
  await expect(page.getByTestId("all-shops-row").filter({ visible: true })).toHaveCount(3, { timeout: 60_000 });

  await page.getByTestId("owner-day-close-open").filter({ visible: true }).click();
  const dialog = page.getByTestId("owner-day-close-dialog");
  await expect(dialog.getByTestId("owner-day-close-to")).toContainText("+919820011122");
  await expect(dialog.getByTestId("owner-day-close-to")).toContainText("Company Profile of PRCL");
  await expect(dialog.getByTestId("owner-day-close-from")).toContainText("PRCM · Ezzy ERP WhatsApp");
  const preview = dialog.getByTestId("owner-day-close-preview");
  await expect(preview).toContainText("1 of 3 closed");
  await expect(preview).toContainText("SHORT");
  await expect(preview).toContainText("Reason: change given wrong");
  await expect(preview).toContainText("COUNTED, NOT CLOSED");
  await expect(preview).toContainText("Not closed: PRCL, PRCM");
  await expect(dialog.getByTestId("owner-day-close-wa-me")).toHaveCount(0);
  await page.waitForTimeout(400); // dialog fade-in
  await page.screenshot({ path: test.info().outputPath("owner-day-close-dialog.png") });

  await dialog.getByTestId("owner-day-close-send").click();
  await expect(dialog).toBeHidden();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ organizationId: SHOP_C, phone: "9820011122", templateType: "owner_day_close", useWappConnect: true });
  const message = String(sent[0].message);
  expect(message.startsWith("*Day close · all shops*")).toBe(true);
  expect(message).toContain("```");
  expect(message).toMatch(/Counted cash +3,970/);
  expect(message).toMatch(/To owner +2,470/);
  expect(message).toMatch(/Sales +19,000 \(13\)/);
  expect(message).toContain("Closed by: sudakar");
  expect(message).not.toContain("@gmail.com");
});

test("All Shops (Windows): a failed send says why and offers WhatsApp by hand", async ({ page, backend }) => {
  setup(backend, { ezzyWhatsApp: true });
  await page.route("**/functions/v1/send-whatsapp", (route) =>
    route.fulfill({ status: 400, json: { success: false, error: "Ezzy ERP WhatsApp is not linked. Scan the QR again." } }),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/all-shops`);
  await page.getByTestId("owner-day-close-open").filter({ visible: true }).click({ timeout: 60_000 });
  const dialog = page.getByTestId("owner-day-close-dialog");
  await expect(dialog.getByTestId("owner-day-close-preview")).toContainText("1 of 3 closed");
  await dialog.getByTestId("owner-day-close-send").click();
  await expect(dialog.getByTestId("owner-day-close-error")).toContainText("not linked");
  await expect(dialog.getByTestId("owner-day-close-wa-me")).toBeVisible();
  await expect(dialog.getByTestId("owner-day-close-send")).toHaveText(/Try again/);
});
