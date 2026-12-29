import type { Page } from "@playwright/test";
import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID, type MockBackend } from "./support/mockBackend";

/**
 * Official WhatsApp API on the Bulk WhatsApp page (Dec 2026): a shop connects its own number in Meta's
 * window, writes an offer, and sends it once Meta approved it. The linked number (QR) stays as it was.
 * Meta's script and the whatsapp-official function are answered here.
 */
const URL_PATH = `/${E2E_ORG_SLUG}/bulk-whatsapp`;
const SHOTS = process.env.OFFICIAL_WA_SHOTS;
test.use({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: SHOTS ? 2 : 1, timezoneId: "Asia/Kolkata", locale: "en-IN" });
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

type Row = Record<string, unknown>;
const POSTER = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const approved = (over: Row = {}): Row => ({
  id: "t1", name: "festival_sale", language: "en", category: "MARKETING", status: "APPROVED", reason: null, headerType: "IMAGE", headerText: null,
  body: "Hi {name}, our {festival} sale is on! Get {offer} on the whole shop till {last_day}. Come with your family.",
  footer: "Reply STOP to stop these messages", buttons: [{ type: "PHONE_NUMBER", text: "Call us", value: "+919876543210" }],
  format: "named", params: ["name", "festival", "offer", "last_day"], unsupported: null, ...over,
});

/** What the server knows; `calls` is everything the page asked it. */
async function officialServer(page: Page, start: { available?: boolean; connected?: boolean; isAdmin?: boolean; templates?: Row[] } = {}) {
  const server = { available: true, connected: false, isAdmin: true, templates: [] as Row[], calls: [] as Row[], ...start };
  const of = (action: string) => server.calls.filter((c) => c.action === action);
  await page.route("**/functions/v1/**", async (route) => {
    const fn = new URL(route.request().url()).pathname.split("/").pop();
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 200 });
    const body = (route.request().postDataJSON() ?? {}) as Row;
    if (fn === "bulk-whatsapp") return route.fulfill({ json: { success: true, status: "disconnected" } });
    if (fn !== "whatsapp-official") return route.fulfill({ json: {} });
    server.calls.push(body);
    if (body.action === "status") {
      return route.fulfill({
        json: server.available
          ? {
              available: true, isAdmin: server.isAdmin, appId: "123", configId: "456", version: "v27.0", usedToday: 0,
              account: server.connected
                ? { phone: "+91 98765 43210", name: "Demo Fashion", wabaId: "W1", quality: "GREEN", messagingLimit: "TIER_250", onBusinessApp: true, connected: true, note: null, tokenExpiresAt: null, delivered: false }
                : null,
            }
          : { available: false },
      });
    }
    if (body.action === "connect") return route.fulfill({ json: { success: true, next: "pin", phoneNumberId: "P1", wrongPin: false } });
    if (body.action === "finish") {
      server.connected = true;
      return route.fulfill({ json: { success: true, next: "done" } });
    }
    if (body.action === "templates") return route.fulfill({ json: { success: true, templates: server.templates, media: {} } });
    if (body.action === "template-create") {
      const draft = body.draft as Row;
      server.templates.push(approved({ id: "t2", name: "festival_sale", status: "PENDING", body: draft.body }));
      return route.fulfill({ json: { success: true, id: "t2", status: "PENDING", name: "festival_sale" } });
    }
    if (body.action === "create") return route.fulfill({ json: { success: true, campaignId: "c1", total: 2, unsubscribed: 1, alreadySent: 0 } });
    return route.fulfill({ json: { success: true } });
  });
  await page.route("**/storage/v1/object/**", (route) =>
    route.request().method() === "GET" ? route.fulfill({ contentType: "image/png", body: POSTER }) : route.fulfill({ json: { Key: "x" } }),
  );
  // Meta's script: the window "opens", the shop picks a number, and a code comes back.
  await page.route("https://connect.facebook.net/**", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      headers: { "access-control-allow-origin": "*" },
      body: `window.FB = { init(o) { window.__fbInit = o; }, login(done, o) { window.__fbLogin = o;
        window.dispatchEvent(new MessageEvent("message", { origin: "https://evil.example", data: JSON.stringify({ type: "WA_EMBEDDED_SIGNUP", event: "FINISH", data: { waba_id: "BAD" } }) }));
        window.dispatchEvent(new MessageEvent("message", { origin: "https://www.facebook.com", data: JSON.stringify({ type: "WA_EMBEDDED_SIGNUP", event: "FINISH", data: { waba_id: "W1", phone_number_id: "P1", business_id: "B1" } }) }));
        done({ authResponse: { code: "CODE" } }); } }; window.fbAsyncInit();`,
    }),
  );
  return { server, of };
}

function shop(backend: MockBackend) {
  backend.tables.organizations[0].name = "Demo Fashion";
  Object.assign(backend.tables.settings[0], { business_name: "Demo Fashion", sale_settings: { bulk_whatsapp_enabled: true } });
  backend.addRows("bulk_whatsapp_campaigns", [
    { id: "c0", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, name: "New stock", status: "completed", status_note: null, total_count: 240, sent_count: 236, delivered_count: 229, read_count: 174, failed_count: 4, created_at: new Date(Date.now() - 2 * 86_400_000).toISOString(), completed_at: null, sender_number: "919876543210" },
  ]);
}

test("nothing changes for a shop while the official API is not open", async ({ page, backend }) => {
  shop(backend);
  const { of } = await officialServer(page, { available: false });
  await page.goto(URL_PATH);
  await expect(page.getByText("My WhatsApp", { exact: true })).toBeVisible();
  await expect.poll(() => of("status").length).toBeGreaterThan(0);
  await expect(page.getByRole("radiogroup", { name: "Send from" })).toHaveCount(0);
  await expect(page.getByPlaceholder(/Diwali sale starts today/)).toBeVisible();
});

test("connect in Meta's window, answer the old PIN, write an offer for approval", async ({ page, backend }) => {
  shop(backend);
  const { of } = await officialServer(page);
  await page.goto(URL_PATH);
  await page.getByRole("radio", { name: /Official WhatsApp API/ }).click();
  await expect(page.getByText("My WhatsApp", { exact: true })).toHaveCount(0);
  const connect = page.getByRole("button", { name: "Connect official WhatsApp API" });
  await expect(connect).toBeEnabled();
  await shot(page, "1-connect");
  await connect.click();
  await expect(page.getByText("This number already has a 6-digit WhatsApp PIN")).toBeVisible();
  // The answer of another site's window is not believed.
  expect(of("connect")[0]).toMatchObject({ code: "CODE", wabaId: "W1", phoneNumberId: "P1", organizationId: E2E_ORG_ID });
  expect(await page.evaluate(() => (window as unknown as { __fbLogin: Row }).__fbLogin)).toMatchObject({ config_id: "456", response_type: "code" });
  await page.getByPlaceholder("6-digit PIN").fill("123456");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Connected · +91 98765 43210")).toBeVisible();
  expect(of("finish")[0]).toMatchObject({ phoneNumberId: "P1", pin: "123456" });

  await page.getByRole("button", { name: "New offer", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Send to Meta for approval" }).click();
  await expect(dialog.getByText("Write the message")).toBeVisible();
  await dialog.getByRole("button", { name: "Festival sale" }).click();
  await dialog.getByLabel("Attach a sample").setInputFiles({ name: "poster.webp", mimeType: "image/webp", buffer: POSTER });
  await expect(page.getByText("Pick a JPG or PNG photo")).toBeVisible();
  await page.getByRole("button", { name: "OK" }).click();
  await dialog.getByLabel("Attach a sample").setInputFiles({ name: "diwali.png", mimeType: "image/png", buffer: POSTER });
  await dialog.getByLabel("Call button text").fill("Call us");
  await dialog.getByLabel("Call button number").fill("9876543210");
  await shot(page, "3-new-offer");
  await dialog.getByRole("button", { name: "Send to Meta for approval" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Meta is checking")).toBeVisible();
  expect(of("template-create")[0]).toMatchObject({
    draft: { headerType: "IMAGE", footer: "Reply STOP to stop these messages", buttons: [{ type: "PHONE_NUMBER", text: "Call us", value: "9876543210" }] },
    media: { type: "image/png", name: "diwali.png" },
  });
});

test("send an approved offer; the linked number's checks stay out of it", async ({ page, backend }) => {
  shop(backend);
  const { of } = await officialServer(page, {
    connected: true,
    templates: [approved(), approved({ id: "t3", name: "loan_offer", status: "REJECTED", reason: "Meta found the words abusive or misleading", headerType: "NONE", params: ["name"], body: "Hi {name}, money in 5 minutes today." })],
  });
  await page.goto(URL_PATH);
  await page.getByRole("radio", { name: /Official WhatsApp API/ }).click();
  await expect(page.getByRole("radio", { name: /Loan offer/ })).toBeDisabled();
  await page.getByRole("radio", { name: /Festival sale/ }).click();
  await page.getByPlaceholder(/9876543210/).fill("Meena Patil 9812300001\n9812300002\n9812300003");
  await page.getByRole("button", { name: "Add numbers" }).click();
  await expect(page.getByText("Fill in {festival}, {offer}, {last_day}")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save to WhatsApp" })).toHaveCount(0);
  await page.getByLabel("{festival}").fill("New Year");
  await page.getByLabel("{offer}").fill("flat 20% off");
  await page.getByLabel("{last_day}").fill("Sunday");
  await expect(page.getByRole("button", { name: /Send to 3 numbers/ })).toBeDisabled();
  await page.getByLabel("Attach poster").setInputFiles({ name: "newyear.png", mimeType: "image/png", buffer: POSTER });
  await expect(page.getByText("Hi Meena Patil, our New Year sale is on! Get flat 20% off on the whole shop till Sunday.")).toBeVisible();
  await shot(page, "2-send");
  await page.getByRole("button", { name: /Send to 3 numbers/ }).click();
  await page.getByRole("button", { name: "Start sending" }).click();
  await expect(page.getByText(/Sending to 2 numbers\. 1 unsubscribed left out/)).toBeVisible();
  expect(of("create")[0]).toMatchObject({
    templateName: "festival_sale", language: "en", values: { festival: "New Year", offer: "flat 20% off", last_day: "Sunday" }, media: { name: "newyear.png" }, startAt: null,
    recipients: [{ phone: "919812300001", name: "Meena Patil" }, { phone: "919812300002" }, { phone: "919812300003" }],
  });
  // Next visit opens the same way of sending, and the QR way is one tap back.
  await page.reload();
  await expect(page.getByRole("radio", { name: /Official WhatsApp API/ })).toBeChecked();
  await page.getByRole("radio", { name: /My WhatsApp \(QR\)/ }).click();
  await expect(page.getByRole("button", { name: "Link my WhatsApp" })).toBeVisible();
});

test("staff see it but cannot connect", async ({ page, backend }) => {
  shop(backend);
  await officialServer(page, { isAdmin: false });
  await page.goto(URL_PATH);
  await page.getByRole("radio", { name: /Official WhatsApp API/ }).click();
  await expect(page.getByText("Ask the owner or an admin of the shop to connect it.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Connect official WhatsApp API" })).toHaveCount(0);
});
