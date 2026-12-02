import { devices } from "@playwright/test";
import { test, expect } from "./support/test";
import { E2E_ORG_SLUG } from "./support/mockBackend";
import { setupOwnerDayClose as setup } from "./support/ownerDayCloseFixture";

/** Owner phone app → All Shops → Day close to owner (Dec 2026). */
test.use({ ...devices["Pixel 7"] });

test("All Shops: no shop on Ezzy ERP WhatsApp - the slip opens in WhatsApp to send", async ({ page, backend }) => {
  setup(backend, { ezzyWhatsApp: false });
  backend.addRows("products", []).addRows("product_variants", []).addRows("suppliers", []);
  await page.addInitScript(() => {
    (window as unknown as { __opened: string[] }).__opened = [];
    window.open = ((url?: string | URL) => {
      (window as unknown as { __opened: string[] }).__opened.push(String(url));
      return null;
    }) as typeof window.open;
  });
  await page.goto(`/${E2E_ORG_SLUG}/owner-all-shops`);
  await page.getByTestId("owner-day-close-open").filter({ visible: true }).click({ timeout: 60_000 });
  const dialog = page.getByTestId("owner-day-close-dialog");
  await expect(dialog.getByTestId("owner-day-close-from")).toContainText("No shop is on Ezzy ERP WhatsApp");
  await expect(dialog.getByTestId("owner-day-close-preview")).toContainText("1 of 3 closed");
  await expect(dialog.getByTestId("owner-day-close-send")).toHaveCount(0);
  // Fits the phone: the dialog does not scroll sideways (the slip box scrolls on its own if needed).
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  // The button stays on screen though the slip is long.
  await expect(dialog.getByTestId("owner-day-close-wa-me")).toBeInViewport();
  await page.waitForTimeout(400); // dialog fade-in
  await page.screenshot({ path: test.info().outputPath("owner-day-close-phone.png") });

  await dialog.getByTestId("owner-day-close-wa-me").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).toHaveLength(1);
  const url = await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened[0]);
  expect(url).toContain("https://wa.me/919820011122?text=");
  expect(decodeURIComponent(url.split("text=")[1])).toContain("Day close · all shops");
  expect(backend.calls.filter((c) => c.kind === "function" && c.name === "send-whatsapp")).toHaveLength(0);
});
