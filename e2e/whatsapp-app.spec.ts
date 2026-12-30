import type { Page } from "@playwright/test";
import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID, type MockBackend } from "./support/mockBackend";

/**
 * WhatsApp phone app ("Ezzy Messages", Dec 2026): message logs, analysis, linking again with a
 * code when WhatsApp is logged out, waiting bills, the Inbox (customers' replies, answering, a new
 * message to a customer), and bulk messages for shops that have them.
 * Everything WhatsApp is answered here (whatsapp-gateway-proxy, send-whatsapp, bulk-whatsapp).
 */
const HOME = `/${E2E_ORG_SLUG}/whatsapp-app`;
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: "Asia/Kolkata", locale: "en-IN" });

const SHOTS = process.env.WA_APP_SHOTS;
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(500); // sheets slide in
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

const DAY = 86_400_000;
const istToday = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const day = (offset: number) => new Date(Date.parse(`${istToday()}T00:00:00Z`) + offset * DAY).toISOString().slice(0, 10);
/** A moment in India, `offset` days from today. */
const at = (offset: number, time: string) => new Date(`${day(offset)}T${time}:00+05:30`).toISOString();

type Row = Record<string, unknown>;
const OTHER_SHOP = "33333333-3333-4333-8333-333333333333";
const stat = (org: string, offset: number, sent: number, delivered: number, read: number, failed: number): Row => ({
  id: `st-${org.slice(0, 2)}-${offset}`, organization_id: org, stat_date: day(offset), total_count: sent + delivered + read + failed,
  sent_count: sent, delivered_count: delivered, read_count: read, failed_count: failed, pending_count: 0,
});
const log = (id: string, phone: string, status: string, created: string, extra: Row = {}): Row => ({
  id, organization_id: E2E_ORG_ID, phone_number: phone, status, template_type: "sales_invoice_pdf", provider: "builtin", created_at: created, sent_at: status === "failed" ? null : created,
  delivered_at: ["delivered", "read"].includes(status) ? created : null, read_at: status === "read" ? created : null, error_message: null, reference_id: null, reference_type: null,
  message: "Thank you for shopping with us.", provider_response: null, ...extra,
});
const waiting = (id: string, phone: string, created: string, sale: string, bill: string, name: string): Row =>
  log(id, phone, "failed", created, {
    reference_id: sale, reference_type: "sale", error_message: "WhatsApp not connected. Scan the QR again.",
    provider_response: { retry: { message: `Dear *${name}*,\nYour bill *${bill}* is ready.\nThank you.`, fileUrl: `https://e2e-mock.supabase.invalid/storage/v1/object/public/bills/${bill}.pdf`, filename: `${bill}.pdf` } },
  });
const sale = (id: string, no: string, name: string, amount: number): Row => ({ id, organization_id: E2E_ORG_ID, sale_number: no, customer_name: name, net_amount: amount });

const conversation = (id: string, phone: string, name: string | null, last: string): Row => ({ id, organization_id: E2E_ORG_ID, customer_phone: phone, customer_name: name, last_message_at: last, unread_count: 0, status: "active" });
const chatMessage = (id: string, chat: string, direction: string, when: string, text: string, extra: Row = {}): Row => ({
  id, organization_id: E2E_ORG_ID, conversation_id: chat, wamid: id, direction, message_type: "text", message_text: text, status: direction === "inbound" ? "received" : "read", sent_at: when, delivered_at: null, read_at: null, ...extra,
});

/** Chats on the shop's number, as the webhook and send-whatsapp save them (messages newest first). */
function inboxShop(backend: MockBackend) {
  backend
    .honourInFilters("whatsapp_conversations", "whatsapp_messages")
    .honourRangeFilters("whatsapp_messages")
    .keepInserts("whatsapp_messages", "whatsapp_conversations")
    .addRows("customers", [
      { id: "cm1", organization_id: E2E_ORG_ID, customer_name: "Meena Patil", phone: "9812300001", deleted_at: null, created_at: "2026-12-01T00:00:00Z" },
      { id: "cm2", organization_id: E2E_ORG_ID, customer_name: "Rohit Mehta", phone: "9812300002", deleted_at: null, created_at: "2026-11-01T00:00:00Z" },
      { id: "cm3", organization_id: E2E_ORG_ID, customer_name: "Sana Shaikh", phone: "9812300004", deleted_at: null, created_at: "2026-10-01T00:00:00Z" },
    ])
    .addRows("whatsapp_conversations", [
      conversation("v1", "919812300001", "meena", at(0, "16:12")),
      conversation("v2", "919812300002", null, at(0, "13:20")),
      conversation("v3", "919812300007", "Farida Textiles", at(-1, "18:02")),
      // Got a bill and never wrote: not a chat of the Inbox.
      conversation("v4", "919812300004", "Sana Shaikh", at(0, "14:50")),
    ])
    .addRows("whatsapp_messages", [
      chatMessage("g1", "v1", "inbound", at(0, "16:12"), "Can I change it for a smaller size tomorrow?"),
      chatMessage("g2", "v1", "inbound", at(0, "16:11"), "Kurti is very nice 👍"),
      chatMessage("g3", "v1", "outbound", at(0, "16:05"), "Dear *Meena Patil*,\nThank you for shopping at *Demo Fashion*.\nBill INV/26-27/1841, Rs. 3,450", { message_type: "document" }),
      chatMessage("g4", "v4", "outbound", at(0, "14:50"), "Dear *Sana Shaikh*, your bill is ready."),
      chatMessage("g5", "v2", "outbound", at(0, "13:20"), "Yes, the parcel goes out today.", { status: "delivered" }),
      chatMessage("g6", "v2", "inbound", at(0, "13:02"), "When will my parcel come?", { read_at: at(0, "13:19") }),
      chatMessage("g7", "v3", "inbound", at(-1, "18:02"), "[image]", { message_type: "image", read_at: at(-1, "18:30") }),
    ]);
}

/** The WhatsApp server: what is linked, and every call the app made to it. */
type Server = { shop: Row; bulk: Row; calls: { fn: string; body: Row }[]; of: (fn: string, action?: string) => Row[]; create: Row | null; /** The next message from the Inbox fails with this. */ refuse: string | null };

async function whatsAppServer(page: Page, backend: MockBackend, start: { shop?: Row; bulk?: Row } = {}): Promise<Server> {
  const server: Server = {
    shop: { status: "connected", connectedNumber: "919876500011", ...start.shop },
    bulk: { status: "connected", connectedNumber: "919876500022", ...start.bulk },
    calls: [],
    of: (fn, action) => server.calls.filter((c) => c.fn === fn && (!action || c.body.action === action)).map((c) => c.body),
    create: null,
    refuse: null,
  };
  await page.route("**/functions/v1/**", async (route) => {
    const fn = new URL(route.request().url()).pathname.split("/").pop()!;
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 200 });
    const body = (route.request().postDataJSON() ?? {}) as Row;
    server.calls.push({ fn, body });
    const link = (key: "shop" | "bulk", action: string) => {
      // As the real server: a QR is always there, a code once it was asked with a number.
      if (action === "start") server[key] = { status: "qr", qr: "data:image/gif;base64,R0lGODlhAQABAAAAACw=", pairingCode: body.phone ? "K7M2-PX9D" : ((server[key].pairingCode as string) ?? null) };
      if (action === "logout") server[key] = { status: "logged_out" };
      return server[key];
    };
    // The software owner's list of shops whose link is down.
    if (body.action === "platform-link-alerts") return route.fulfill({ json: { alerts: [{ organizationId: OTHER_SHOP, integrationOn: true }] } });
    if (fn === "whatsapp-gateway-proxy") return route.fulfill({ json: link("shop", String(body.action)) });
    if (fn === "send-whatsapp" && body.inboxReply) {
      if (server.refuse) {
        const error = server.refuse;
        server.refuse = null;
        return route.fulfill({ status: 400, json: { success: false, error } });
      }
      // As the real server: the chat and the message are saved there.
      const phone = String(body.phone).replace(/\D/g, "");
      const chats = (backend.tables.whatsapp_conversations ??= []);
      const from = { organization_id: body.organizationId };
      let chat = chats.find((c) => c.customer_phone === phone && c.organization_id === body.organizationId);
      if (!chat) chats.push((chat = { ...conversation(`v-${phone}`, phone, null, at(0, "16:30")), ...from }));
      chat.last_message_at = at(0, "16:30");
      const wamid = `sent-${server.calls.length}`;
      (backend.tables.whatsapp_messages ??= []).unshift(chatMessage(wamid, String(chat.id), "outbound", at(0, "16:30"), String(body.message), { wamid, ...from }));
      return route.fulfill({ json: { success: true, messageId: wamid } });
    }
    if (fn === "send-whatsapp") return route.fulfill({ json: { success: true } });
    if (fn === "bulk-whatsapp") {
      const action = String(body.action);
      if (action.startsWith("session-")) return route.fulfill({ json: link("bulk", action.slice(8)) });
      if (action === "check-numbers") {
        const phones = (body.phones ?? []) as string[];
        return route.fulfill({ json: { checked: phones, onWhatsApp: phones.filter((p) => !p.endsWith("0000")) } });
      }
      if (action === "create") {
        server.create = body;
        const total = (body.recipients as unknown[]).length;
        backend.addRows("bulk_whatsapp_campaigns", [campaign("c-new", String(body.name) || "Bulk message", "running", at(0, "16:30"), [total, 0, 0, 0, 0])]);
        return route.fulfill({ json: { campaignId: "c-new", total, unsubscribed: 0, alreadySent: 0 } });
      }
      const c = backend.tables.bulk_whatsapp_campaigns?.find((r) => r.id === body.campaignId);
      if (c && action === "pause") c.status = "paused";
      if (c && action === "resume") c.status = "running";
      if (c && action === "stop") c.status = "stopped";
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: {} });
  });
  return server;
}

const campaign = (id: string, name: string, status: string, created: string, [total, sent, delivered, read, failed]: number[], extra: Row = {}): Row => ({
  id, organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, name, sender_number: "919876500022", status, status_note: null, total_count: total, sent_count: sent,
  delivered_count: delivered, read_count: read, failed_count: failed, created_at: created, completed_at: status === "completed" ? created : null,
  message: "Hi {name}, new festive stock has come.\nShow this message for *10% off*.", media_url: null, media_type: null, media_name: null, ...extra,
});

function shop(backend: MockBackend, opts: { bulk?: boolean; role?: string } = {}) {
  backend.tables.organizations[0].name = "Demo Fashion";
  Object.assign(backend.tables.settings[0], {
    business_name: "Demo Fashion",
    sale_settings: opts.bulk ? { bulk_whatsapp_enabled: true } : {},
  });
  if (opts.role) {
    backend.tables.organization_members[0].role = opts.role;
    backend.tables.user_roles[0].role = opts.role;
  }
  // 60 days of totals; today is quieter so far.
  const stats: Row[] = [];
  for (let d = -59; d <= 0; d++) {
    const base = 34 + ((d * 17) % 13 + 13) % 13 + (d > -30 ? 9 : 0) + (new Date(`${day(d)}T00:00:00Z`).getUTCDay() === 0 ? 21 : 0);
    if (d === 0) stats.push(stat(E2E_ORG_ID, 0, 4, 11, 27, 3));
    else stats.push(stat(E2E_ORG_ID, d, Math.round(base * 0.08), Math.round(base * 0.3), Math.round(base * 0.62), d % 6 === 0 ? 4 : d % 5 === 0 ? 2 : 0));
  }
  backend
    .honourInFilters("whatsapp_logs", "bulk_whatsapp_recipients", "whatsapp_message_stats")
    .honourIlikeFilters("whatsapp_logs")
    .honourRangeFilters("whatsapp_logs", "whatsapp_message_stats")
    .exposeCounts("whatsapp_logs")
    .keepInserts("whatsapp_logs")
    .addRows("whatsapp_message_stats", stats)
    .addRows("whatsapp_api_settings", [
      { id: "was", organization_id: E2E_ORG_ID, is_active: true, send_provider: "builtin", builtin_status: "connected", builtin_connected_number: "919876500011" },
    ])
    .addRows("whatsapp_message_credits", [])
    .addRows("sales", [
      sale("s1", "INV/26-27/1841", "Meena Patil", 3450), sale("s2", "INV/26-27/1840", "Rohit Mehta", 12800), sale("s3", "INV/26-27/1838", "Walk in Customer", 999),
      sale("s4", "INV/26-27/1836", "Sana Shaikh", 5600), sale("s5", "INV/26-27/1829", "Kavita Bhanushali Designer Boutique", 48250), sale("w1", "INV/26-27/1832", "Imran Khan", 2200), sale("w2", "INV/26-27/1833", "Anita Joshi", 1750),
    ])
    .addRows("customers", [])
    .addRows("whatsapp_logs", [
      log("m1", "919812300001", "read", at(0, "16:05"), { reference_id: "s1", reference_type: "sale", read_at: at(0, "16:09"), message: "Dear *Meena Patil*,\nThank you for shopping at *Demo Fashion*.\nBill INV/26-27/1841, Rs. 3,450" }),
      log("m2", "919812300002", "delivered", at(0, "15:40"), { reference_id: "s2", reference_type: "sale" }),
      log("m3", "919812300003", "sent", at(0, "15:12"), { reference_id: "s3", reference_type: "sale" }),
      log("m4", "919812300004", "failed", at(0, "14:50"), { reference_id: "s4", reference_type: "sale", error_message: "Number is not on WhatsApp" }),
      log("m5", "919812300005", "read", at(-1, "19:20"), { reference_id: "s5", reference_type: "sale", template_type: "payment_reminder" }),
      log("m6", "919812300006", "read", at(-1, "12:20"), { template_type: "owner_day_close" }),
    ]);
  // The rest of the last 30 days, one row for each message in the totals (numbers without a bill).
  const named: Record<number, Row[]> = {};
  for (const l of backend.tables.whatsapp_logs) (named[-Math.round((Date.parse(`${istToday()}T00:00:00Z`) - Date.parse(`${String(l.created_at).slice(0, 10)}T00:00:00Z`)) / DAY)] ??= []).push(l);
  const kinds = ["sales_invoice_pdf", "sales_invoice_pdf", "sales_invoice_pdf", "payment_reminder", "sales_invoice_pdf", "quotation", "payment_receipt", "review_shopping"];
  const whys = ["Number is not on WhatsApp", "WhatsApp not connected. Scan the QR again.", "Number is not on WhatsApp", "fetch failed"];
  const rest: Row[] = [];
  for (const s of stats) {
    const d = Math.round((Date.parse(`${s.stat_date}T00:00:00Z`) - Date.parse(`${istToday()}T00:00:00Z`)) / DAY);
    if (d < -29) continue;
    for (const status of ["sent", "delivered", "read", "failed"]) {
      const have = (named[d] ?? []).filter((l) => l.status === status).length;
      for (let i = have; i < Number(s[`${status}_count`]); i++) {
        rest.push(log(`x${d}-${status}-${i}`, `9198${String(200000 + rest.length * 137).padStart(8, "0")}`, status, at(d, `${10 + (i % 4)}:${10 + (rest.length % 49)}`), { template_type: kinds[rest.length % kinds.length], ...(status === "failed" ? { error_message: whys[rest.length % whys.length] } : {}) }));
      }
    }
  }
  backend.addRows("whatsapp_logs", rest.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))));
  backend.onRpc("get_org_group_whatsapp", () => null);
  backend.onRpc("get_sibling_shops", () => []);
  backend.onRpc("get_org_public_info", () => ({ id: E2E_ORG_ID, name: "Demo Fashion", slug: E2E_ORG_SLUG, settings: {}, business_name: "Demo Fashion", bill_barcode_settings: {} }));
}

const open = async (page: Page, path = "", time = "16:30", home = HOME) => {
  await page.clock.setFixedTime(new Date(`${istToday()}T${time}:00+05:30`));
  await page.goto(`${home}${path}`);
};

test("owner: Home shows today, Messages finds a failed one with its reason, Analysis explains the month", async ({ page, backend }) => {
  shop(backend);
  await whatsAppServer(page, backend);
  await open(page);
  const home = page.getByTestId("wa-home");
  await expect(home.getByRole("heading", { level: 1 })).toHaveText(/42\s*messages sent today/, { timeout: 60_000 });
  await expect(page.getByTestId("wa-link-card")).toContainText("+91 98765 00011");
  await expect(page.getByTestId("wa-latest")).toContainText("Meena Patil");
  await shot(page, "01_home");
  // No bulk switch: Link takes its place in the bar.
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("button")).toHaveText(["Home", "Inbox", "Messages", "Analysis", "Link"]);

  await home.getByRole("button", { name: "3 Not sent", exact: true }).click();
  await expect(page).toHaveURL(/messages\?show=failed&days=today/);
  const list = page.getByTestId("wa-messages");
  await expect(list).toContainText("Sana Shaikh");
  await expect(list).not.toContainText("Meena Patil");
  await list.getByRole("button", { name: /Sana Shaikh/ }).click();
  await expect(page.getByTestId("wa-why")).toContainText("Not on WhatsApp");
  await shot(page, "03_message_failed");
  await page.goBack();
  await expect(page.getByTestId("wa-message-sheet")).toHaveCount(0);

  await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Messages" }).click();
  await list.getByRole("button", { name: /^All/ }).first().click();
  await expect(list).toContainText("Meena Patil");
  await shot(page, "02_messages");
  await list.getByRole("button", { name: /Meena Patil/ }).click();
  await expect(page.getByTestId("wa-bubble")).toContainText("Thank you for shopping at Demo Fashion");
  await shot(page, "04_message_read");
  await page.goBack();

  await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Analysis" }).click();
  await expect(page.getByTestId("wa-hero")).toContainText("more than the 30 days before");
  await expect(page.getByTestId("wa-reasons")).toContainText("Not on WhatsApp");
  await shot(page, "05_analysis");
  await page.getByTestId("wa-kinds").scrollIntoViewIfNeeded();
  await shot(page, "06_analysis_more");
});

test("logged out: a code links the phone again and the waiting bills go out once", async ({ page, backend }) => {
  shop(backend);
  Object.assign(backend.tables.whatsapp_api_settings[0], { builtin_status: "logged_out" });
  backend.addRows("whatsapp_logs", [
    waiting("w-1", "919812300011", at(-2, "13:10"), "w1", "INV/26-27/1832", "Imran Khan"),
    waiting("w-2", "919812300012", at(-2, "13:25"), "w2", "INV/26-27/1833", "Anita Joshi"),
  ]);
  const server = await whatsAppServer(page, backend, { shop: { status: "logged_out", connectedNumber: null } });
  await open(page);
  await expect(page.getByTestId("wa-link-card")).toContainText("WhatsApp is logged out", { timeout: 60_000 });
  await expect(page.getByTestId("wa-link-card")).toContainText("2 bills are waiting");
  await shot(page, "07_logged_out");

  await page.getByRole("button", { name: "Link with a code" }).click();
  // The number the shop had is filled in.
  await expect(page.getByLabel("WhatsApp number")).toHaveValue("98765 00011");
  await shot(page, "08_link");
  await page.getByRole("button", { name: "Get the code" }).click();
  await expect(page.getByTestId("wa-code-boxes")).toHaveText("K7M2PX9D");
  expect(server.of("whatsapp-gateway-proxy", "start")).toEqual([{ action: "start", organizationId: E2E_ORG_ID, phone: "9876500011" }]);
  await expect(page.getByRole("link", { name: /Copy code and open WhatsApp/ })).toHaveAttribute("href", "https://wa.me/settings/linked_devices");
  await shot(page, "09_code");

  // Another number, a QR code, and back to the code: each shows its own screen and stays there.
  await page.getByRole("button", { name: "Change number" }).click();
  await expect(page.getByTestId("wa-link-form")).toBeVisible();
  await page.getByRole("button", { name: "Show a QR code instead" }).click();
  await expect(page.getByRole("img", { name: "WhatsApp link QR code" })).toBeVisible();
  await page.getByRole("button", { name: "Link with a code instead" }).click();
  await page.waitForTimeout(3500); // longer than one look at the server
  await expect(page.getByTestId("wa-link-form")).toBeVisible();
  await page.getByRole("button", { name: "Get the code" }).click();
  await expect(page.getByTestId("wa-code-boxes")).toHaveText("K7M2PX9D");

  // The phone used the code.
  server.shop = { status: "connected", connectedNumber: "919876500011" };
  await expect(page.getByTestId("wa-linked")).toContainText("+91 98765 00011");
  expect(backend.rpcCalls("set_whatsapp_send_provider")).toEqual([{ p_organization_id: E2E_ORG_ID, p_send_provider: "builtin" }]);
  await shot(page, "10_linked");

  // Both waiting bills, exactly as saved.
  await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Home" }).click();
  await page.getByTestId("wa-waiting-note").click();
  await expect(page.getByTestId("wa-waiting-bill")).toHaveCount(2);
  await shot(page, "11_waiting");
  await page.getByRole("button", { name: "Send all 2" }).click();
  await expect(page.getByRole("status").filter({ hasText: "2 bills sent" })).toBeVisible({ timeout: 20_000 });
  const sent = server.of("send-whatsapp");
  expect(sent.map((s) => s.referenceId)).toEqual(["w1", "w2"]);
  expect(sent[0]).toMatchObject({ phone: "919812300011", manualResend: true, referenceType: "sale_waiting" });
});

function bulkShop(backend: MockBackend, opts: { role?: string } = {}) {
  shop(backend, { bulk: true, ...opts });
  const people = ["Aarti Desai", "Bharat Shah", "Chetna Rao", "Deepak Jain", "Esha Nair", "Farhan Ali"];
  backend
    .keepInserts("bulk_whatsapp_contact_lists", "bulk_whatsapp_templates")
    .addRows("customers", people.map((customer_name, i) => ({ id: `cu${i}`, organization_id: E2E_ORG_ID, customer_name, phone: `98123001${10 + i}`, deleted_at: null, created_at: "2026-01-01T00:00:00Z" })))
    .addRows("bulk_whatsapp_campaigns", [
      campaign("c-later", "New Year offer", "running", at(0, "11:00"), [320, 0, 0, 0, 0], { status_note: `Starts at ${at(2, "11:00")}` }),
      campaign("c-run", "Winter sale", "running", at(0, "15:30"), [180, 74, 61, 32, 3]),
      // Nothing of it has gone: the server says why.
      campaign("c-wait", "Trial offer", "running", at(0, "14:30"), [1, 0, 0, 0, 0], { status_note: "Daily limit reached; continues tomorrow" }),
      campaign("c-old", "Diwali offer", "completed", at(-20, "12:00"), [240, 228, 219, 171, 12]),
      campaign("c-older", "New sarees", "completed", at(-26, "12:00"), [150, 146, 139, 74, 4]),
    ])
    .addRows("bulk_whatsapp_recipients", [
      ...["Gauri Kulkarni", "Harsh Vora", "Isha Menon"].map((name, i) => ({ id: `r${i}`, campaign_id: "c-old", organization_id: E2E_ORG_ID, position: i + 1, phone: `91981230020${i}`, name, status: i === 0 ? "read" : i === 1 ? "delivered" : "failed", error: i === 2 ? "Send failed: timeout" : null, sent_at: at(-20, "12:10"), delivered_at: i < 2 ? at(-20, "12:11") : null, read_at: i === 0 ? at(-20, "12:30") : null })),
      { id: "r9", campaign_id: "c-old", organization_id: E2E_ORG_ID, position: 9, phone: "919812300110", name: "Aarti Desai", status: "read", error: null, sent_at: at(-20, "12:20"), delivered_at: at(-20, "12:21"), read_at: at(-20, "13:00") },
    ])
    .addRows("bulk_whatsapp_chats", [
      { id: "ch1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, phone: "919812300200", name: "Gauri Kulkarni", tags: [], unread_count: 2, last_message_at: at(0, "16:02"), last_message_preview: "Is this available in size M?", last_direction: "in" },
    ])
    .addRows("bulk_whatsapp_messages", [
      { id: "im1", chat_id: "ch1", direction: "in", body: "Is this available in size M?", media_type: null, status: "received", error: null, created_at: at(0, "16:02") },
    ])
    .addRows("bulk_whatsapp_templates", [
      { id: "t1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, name: "New arrivals", message: "Hi {name}, new arrivals are here. Visit us today.", media_url: null, media_type: null, media_name: null, video_quality: null, created_at: at(-5, "10:00") },
    ])
    .addRows("bulk_whatsapp_contact_lists", [])
    .addRows("bulk_whatsapp_optouts", []);
}

test("bulk: pick customers not sent yet, write the message, send, and the report opens with one Back to Bulk", async ({ page, backend }) => {
  bulkShop(backend);
  const server = await whatsAppServer(page, backend);
  await open(page);
  await expect(page.getByTestId("wa-running-bulk").first()).toContainText("77 of 180", { timeout: 60_000 });
  await expect(page.getByTestId("wa-running-bulk").first()).toContainText("Sending now, one by one");
  await expect(page.getByTestId("wa-running-bulk").nth(1)).toContainText("Daily limit reached; continues tomorrow");
  await expect(page.getByTestId("wa-replies-note")).toContainText("1 customer wrote to you");
  await shot(page, "12_home_bulk");
  await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: /Bulk/ }).last().click();
  await expect(page.getByTestId("wa-campaign")).toHaveCount(5);
  await expect(page.getByTestId("wa-campaign").filter({ hasText: "Trial offer" })).toContainText(/Waiting.*1 number.*Daily limit reached/);
  await shot(page, "13_bulk");

  await page.getByRole("button", { name: "New bulk message" }).click();
  await shot(page, "14_new_who");
  await page.getByTestId("wa-pick-customers").click();
  const customers = page.getByTestId("wa-customers");
  // Aarti got the Diwali offer.
  await expect(customers).toContainText("Bharat Shah");
  await expect(customers).not.toContainText("Aarti Desai");
  await customers.getByRole("button", { name: /Tick all 5/ }).click();
  await shot(page, "15_customers");
  await customers.getByRole("button", { name: /Add 5/ }).click();
  await expect(page.getByTestId("wa-chosen-card")).toContainText("5 numbers chosen");
  await expect(page.getByTestId("wa-chosen-card")).toContainText("All of them are on WhatsApp");

  // A typed number without WhatsApp is left out.
  await page.getByTestId("wa-pick-type").click();
  await page.getByLabel("Numbers", { exact: true }).fill("9812390000 Wrong Number\n98123 00199 Leena");
  await page.getByRole("button", { name: "Add 2 numbers" }).click();
  await expect(page.getByTestId("wa-left-out")).toContainText("Wrong Number");
  await expect(page.getByTestId("wa-chosen-card")).toContainText("6 numbers chosen");
  await shot(page, "16_new_who_chosen");

  await page.getByRole("button", { name: /Next, for 6 numbers/ }).click();
  await page.getByRole("textbox", { name: "Message" }).fill("Hi {name}, new festive stock has come.\nShow this message for *10% off*.");
  await expect(page.getByTestId("wa-preview")).toContainText("Hi Bharat Shah, new festive stock has come.");
  await shot(page, "17_new_message");
  await page.getByRole("button", { name: /Next, when to send/ }).click();
  await expect(page.getByTestId("wa-summary")).toContainText("6 numbers");
  await page.getByLabel("Name for your report").fill("Festive stock");
  await page.getByRole("radio", { name: /Send now/ }).scrollIntoViewIfNeeded();
  await shot(page, "18_new_when");
  await page.getByTestId("wa-send-bulk").click();
  await shot(page, "19_confirm");
  await page.getByRole("button", { name: "Send", exact: true }).click();

  await expect(page.getByTestId("wa-campaign-view")).toContainText("of 6 sent");
  await expect(page).toHaveURL(/bulk\/c-new$/);
  expect(server.of("bulk-whatsapp", "create")).toHaveLength(1);
  expect(server.create).toMatchObject({ name: "Festive stock", startAt: null, slow: null });
  expect((server.create!.recipients as Row[]).map((r) => r.name)).toEqual(["Bharat Shah", "Chetna Rao", "Deepak Jain", "Esha Nair", "Farhan Ali", "Leena"]);
  expect(String(server.create!.message)).toContain("STOP");
  // One Back leaves the report, not into the three steps again.
  await page.goBack();
  await expect(page.getByTestId("wa-bulk")).toBeVisible();
});

test("bulk: a running send can be paused and stopped, an old one shows who did not get it, replies can be answered", async ({ page, backend }) => {
  bulkShop(backend);
  inboxShop(backend);
  const server = await whatsAppServer(page, backend);
  await open(page, "/bulk/c-run");
  const view = page.getByTestId("wa-campaign-view");
  await expect(view).toContainText("of 180 sent", { timeout: 60_000 });
  await view.getByRole("button", { name: "Pause" }).click();
  await expect(view.getByRole("button", { name: "Go on" })).toBeVisible();
  await view.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Stop sending?" })).toBeVisible();
  await page.getByRole("button", { name: "Stop", exact: true }).last().click();
  await expect(view.getByRole("button", { name: "Go on" })).toHaveCount(0);
  // The question has taken its Back step off the address.
  await expect.poll(() => page.evaluate(() => (window.history.state as { ezzyOverlay?: string } | null)?.ezzyOverlay ?? "")).toBe("");
  expect(server.of("bulk-whatsapp").map((b) => b.action).filter((a) => a === "pause" || a === "stop")).toEqual(["pause", "stop"]);

  await open(page, "/bulk/c-old");
  await expect(view).toContainText("Isha Menon", { timeout: 60_000 });
  await shot(page, "20_campaign");
  await view.getByRole("button", { name: /Use this message again/ }).click();
  await expect(page.getByTestId("wa-new-bulk")).toContainText("Your message is ready");

  // Both numbers in one Inbox; the round button asks which message to write.
  await open(page, "/inbox");
  await expect(page.getByTestId("wa-chat")).toHaveCount(4, { timeout: 60_000 });
  await expect(page.getByTestId("wa-chat").nth(1)).toContainText("Gauri Kulkarni");
  await shot(page, "36_inbox_both");
  await page.getByRole("button", { name: "Shop number" }).click();
  await expect(page.getByTestId("wa-chat")).toHaveCount(3);
  await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Home" }).click();
  await page.getByRole("button", { name: "New message" }).click();
  await shot(page, "37_new_what");
  await page.getByTestId("wa-new-what").getByRole("button", { name: /To one customer/ }).click();
  await expect(page.getByTestId("wa-new-chat")).toBeVisible();

  // The old address of the replies opens the Inbox on the bulk number's chats.
  await open(page, "/bulk/replies");
  await expect(page).toHaveURL(/inbox\?show=bulk$/);
  await page.getByRole("button", { name: /Gauri Kulkarni/ }).click();
  await expect(page.getByTestId("wa-chat-view")).toContainText("Is this available in size M?");
  await page.getByLabel("Your answer").fill("Yes, in red and blue");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByLabel("Your answer")).toHaveValue("");
  expect(server.of("bulk-whatsapp", "inbox-send")).toMatchObject([{ chatId: "ch1", text: "Yes, in red and blue" }]);
  await shot(page, "21_chat");

  await open(page, "/analysis?of=bulk");
  await expect(page.getByTestId("wa-bulk-read")).toContainText("75%", { timeout: 60_000 });
  await shot(page, "22_analysis_bulk");
});

test("inbox: a customer's reply is read and answered, a failed answer goes again, and a new customer gets a first message", async ({ page, backend }) => {
  shop(backend);
  inboxShop(backend);
  const server = await whatsAppServer(page, backend);
  await open(page);
  await expect(page.getByTestId("wa-replies-note")).toContainText("1 customer wrote to you", { timeout: 60_000 });
  await shot(page, "30_home_inbox");
  await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: /Inbox/ }).click();
  const chats = page.getByTestId("wa-chat");
  // The latest first, under the shop's own names; a customer who only got a bill is not here.
  await expect(chats).toHaveCount(3);
  await expect(chats.nth(0)).toContainText("Meena Patil");
  await expect(chats.nth(0)).toContainText("Can I change it for a smaller size tomorrow?");
  await expect(chats.nth(0).locator(".wa-count")).toHaveText("2");
  await expect(chats.nth(1)).toContainText("Yes, the parcel goes out today.");
  await expect(chats.nth(2)).toContainText("Farida Textiles");
  await expect(chats.nth(2)).toContainText("Photo");
  await shot(page, "31_inbox");

  await chats.nth(0).click();
  const chat = page.getByTestId("wa-shop-chat");
  await expect(chat.getByTestId("wa-out")).toContainText("Thank you for shopping at Demo Fashion");
  await expect(chat.getByTestId("wa-in")).toHaveCount(2);
  // Read here is read in the computer's Inbox too.
  await expect.poll(() => backend.tables.whatsapp_messages.filter((m) => m.conversation_id === "v1" && m.direction === "inbound" && !m.read_at).length).toBe(0);

  await page.getByLabel("Your message").fill("Yes, come any time after 11.\nWe will change it.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByLabel("Your message")).toHaveValue("");
  await expect(chat.getByTestId("wa-out")).toHaveCount(2);
  await expect(chat.getByTestId("wa-out").last()).toContainText("Yes, come any time after 11.");
  // The words show at once, before the server has answered.
  await expect.poll(() => server.of("send-whatsapp")).toEqual([
    { organizationId: E2E_ORG_ID, phone: "+919812300001", message: "Yes, come any time after 11.\nWe will change it.", messageType: "text", inboxReply: true, saleData: { customer_name: "Meena Patil" } },
  ]);
  // The server saves the message; the app adds no second one.
  expect(backend.calls.filter((c) => c.kind === "insert" && c.name === "whatsapp_messages")).toEqual([]);
  await shot(page, "32_chat");

  server.refuse = "Your WhatsApp message balance is over. Recharge to send.";
  await page.getByLabel("Your message").fill("Bring the bill also");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(chat.getByRole("alert")).toContainText("message balance is over");
  await shot(page, "33_chat_failed");
  await chat.getByRole("button", { name: "Send again" }).click();
  await expect(chat.getByRole("alert")).toHaveCount(0);
  await expect(chat.getByTestId("wa-out")).toHaveCount(3);
  await expect(chat.getByTestId("wa-out").last()).toContainText("Bring the bill also");

  await page.goBack();
  await expect(chats.nth(0)).toContainText("Bring the bill also");
  await expect(page.getByTestId("wa-inbox").locator(".wa-count")).toHaveCount(0);

  // A number that never got a message.
  await page.getByRole("button", { name: "New message" }).click();
  await expect(page.getByTestId("wa-new-chat")).toContainText("Rohit Mehta");
  await shot(page, "34_new_chat");
  await page.getByLabel("Customer or mobile number").fill("98123 55555");
  await page.getByTestId("wa-typed-number").click();
  await expect(chat).toContainText("No messages with this number yet");
  await page.getByLabel("Your message").fill("Hello, your order is ready.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(chat.getByTestId("wa-out")).toHaveCount(1);
  await expect.poll(() => server.of("send-whatsapp").at(-1)).toMatchObject({ phone: "+919812355555", message: "Hello, your order is ready." });
  // One Back is the Inbox again, not the list of customers.
  await page.goBack();
  await expect(page.getByTestId("wa-inbox")).toBeVisible();
});

test("inbox: logged out, nothing can be written until the number is linked; staff with the Inbox alone get only that", async ({ page, backend }) => {
  shop(backend);
  inboxShop(backend);
  const server = await whatsAppServer(page, backend, { shop: { status: "logged_out", connectedNumber: null } });
  await open(page, "/inbox/919812300001");
  await expect(page.getByTestId("wa-chat-unlinked")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByLabel("Your message")).toHaveCount(0);
  await shot(page, "35_chat_unlinked");
  await page.getByTestId("wa-chat-unlinked").getByRole("button", { name: "Link" }).click();
  await expect(page.getByLabel("WhatsApp number")).toBeVisible();

  Object.assign(backend.tables.organization_members[0], { role: "user" });
  Object.assign(backend.tables.user_roles[0], { role: "user" });
  backend.addRows("user_permissions", [{ id: "up", user_id: E2E_USER_ID, organization_id: E2E_ORG_ID, permissions: { menu: { whatsapp_inbox: true } } }]);
  server.shop = { status: "connected", connectedNumber: "919876500011" };
  await open(page);
  await expect(page.getByTestId("wa-inbox")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
  await page.getByRole("button", { name: /Rohit Mehta/ }).click();
  await page.getByLabel("Your message").fill("It has reached Surat");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByTestId("wa-out")).toHaveCount(2);
  await page.goto(`${HOME}/messages`);
  await expect(page).toHaveURL(new RegExp(`${HOME}$`));
  // Settings (log out) are reached from the Inbox.
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByTestId("wa-settings")).toBeVisible();
});

test("staff: only what User Rights give; a login with nothing is told to ask the owner", async ({ page, backend }) => {
  shop(backend, { role: "user" });
  await whatsAppServer(page, backend);
  backend.addRows("user_permissions", [{ id: "up", user_id: E2E_USER_ID, organization_id: E2E_ORG_ID, permissions: { menu: { sales_dashboard: true } } }]);
  await open(page);
  await expect(page.getByText("Not turned on for you")).toBeVisible({ timeout: 60_000 });
  await shot(page, "23_no_access");

  backend.tables.user_permissions[0].permissions = { menu: { whatsapp_logs: true } };
  await page.reload();
  await expect(page.getByTestId("wa-home")).toBeVisible({ timeout: 60_000 });
  // Seeing messages only: no linking, no waiting bills.
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("button")).toHaveText(["Home", "Messages", "Analysis"]);
  await expect(page.getByTestId("wa-link-card")).toHaveCount(0);
  await page.goto(`${HOME}/link`);
  await expect(page).toHaveURL(new RegExp(`${HOME}$`));
});

test("login: asks for the shop's login in the app's own look, and goes back into the app", async ({ page, backend }) => {
  shop(backend);
  await whatsAppServer(page, backend);
  await page.addInitScript(() => {
    if (sessionStorage.getItem("e2e-out")) return;
    sessionStorage.setItem("e2e-out", "1");
    Object.keys(localStorage).filter((k) => k.endsWith("-auth-token")).forEach((k) => localStorage.removeItem(k));
  });
  await page.goto(`${HOME}?app=whatsapp`);
  await expect(page.getByTestId("wa-app-login")).toBeVisible({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/demo\/whatsapp-app-login/);
  await shot(page, "24_login");
  await page.getByLabel("Email or mobile number").fill("owner@example.com");
  await page.getByLabel("Password", { exact: true }).fill("secret123");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByTestId("wa-home")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByTestId("wa-settings")).toContainText("+91 98765 00011");
  // Inside the installed app there is no way into the office software.
  await expect(page.getByRole("button", { name: /Open Ezzy ERP/ })).toHaveCount(0);
  await shot(page, "25_settings");
});

/** A second shop of the same login, with its own messages and chats. */
function secondShop(backend: MockBackend, opts: { role?: string; linked?: boolean } = {}) {
  const second: Row = { ...backend.tables.organizations[0], id: OTHER_SHOP, name: "Demo Kids Wear", slug: "demo-kids", organization_number: 2 };
  const of = { organization_id: OTHER_SHOP };
  backend.tables.organizations.push(second);
  backend.tables.organization_members.push({ id: "m2", organization_id: OTHER_SHOP, user_id: E2E_USER_ID, role: opts.role ?? "admin", organizations: second });
  const publicInfo = backend.rpcHandlers.get_org_public_info;
  backend.onRpc("get_org_public_info", (args) => (args.p_slug === "demo-kids" ? { id: OTHER_SHOP, name: second.name, slug: second.slug, settings: {}, business_name: second.name, bill_barcode_settings: {} } : publicInfo(args)));
  const why = "This number is not on WhatsApp";
  backend.tables.whatsapp_logs.unshift(
    { ...log("k1", "919812300001", "read", at(0, "16:20")), ...of },
    { ...log("k2", "919845000077", "failed", at(0, "15:58"), { error_message: why }), ...of },
  );
  return backend
    .honourInFilters("whatsapp_api_settings", "settings", "customers", "whatsapp_conversations", "whatsapp_messages", "user_permissions")
    .addRows("settings", [{ ...backend.tables.settings[0], ...of, business_name: "Demo Kids Wear", sale_settings: {} }])
    .addRows("whatsapp_message_stats", [-2, -1, 0].map((d) => stat(OTHER_SHOP, d, 2, 6, 10, d === 0 ? 1 : 0)))
    .addRows("whatsapp_api_settings", [
      { id: "was2", ...of, is_active: true, send_provider: "builtin", builtin_status: opts.linked === false ? "logged_out" : "connected", builtin_connected_number: "919876500033" },
    ])
    // The same customer buys in both shops: two chats, each under that shop's own name.
    .addRows("customers", [{ id: "km1", ...of, customer_name: "Meena (Kids)", phone: "9812300001", deleted_at: null, created_at: "2026-12-02T00:00:00Z" }])
    .addRows("whatsapp_conversations", [{ ...conversation("k-v1", "919812300001", "Meena (Kids)", at(0, "16:22")), ...of }])
    .addRows("whatsapp_messages", [
      { ...chatMessage("k-g1", "k-v1", "inbound", at(0, "16:22"), "Do you have the frock in size 6?"), ...of },
      { ...chatMessage("k-g2", "k-v1", "outbound", at(0, "16:20"), "Dear *Meena*, your bill is ready."), ...of },
    ]);
}
const tab = (page: Page, name: RegExp | string) => page.getByRole("navigation", { name: "Main" }).getByRole("button", { name });

test("second shop: change from any screen, and all shops together with the shop on every line", async ({ page, backend }) => {
  bulkShop(backend);
  inboxShop(backend);
  secondShop(backend);
  const server = await whatsAppServer(page, backend);
  await open(page, "/inbox");
  const chats = page.getByTestId("wa-chat");
  await expect(chats).toHaveCount(4, { timeout: 60_000 });
  await expect(page.getByTestId("wa-scope")).toHaveText("Demo Fashion");

  // The Inbox of the other shop, not its Home.
  await page.getByTestId("wa-scope").click();
  const sheet = page.getByTestId("wa-shops");
  await expect(sheet.getByRole("button", { name: /Demo Kids Wear/ })).toContainText("1 customer wrote");
  await shot(page, "40_choose_shop");
  await sheet.getByRole("button", { name: /Demo Kids Wear/ }).click();
  await expect(page).toHaveURL(/\/demo-kids\/whatsapp-app\/inbox$/);
  await expect(chats).toHaveCount(1, { timeout: 60_000 });
  await expect(chats.first()).toContainText("Do you have the frock in size 6?");
  await expect(chats.first().locator(".wa-shop-line")).toHaveCount(0);
  await expect(sheet).toHaveCount(0);

  // Both together, newest first; the same customer of two shops stays two chats.
  await page.getByTestId("wa-scope").click();
  await page.getByTestId("wa-all-shops").click();
  await expect(chats).toHaveCount(5, { timeout: 60_000 });
  await expect(page.getByTestId("wa-scope")).toHaveText("All shops");
  await expect(chats.nth(0)).toContainText("Meena (Kids)");
  await expect(chats.nth(0).locator(".wa-shop-line")).toHaveText("Demo Kids Wear");
  await expect(chats.nth(1)).toContainText("Meena Patil");
  await expect(chats.nth(1).locator(".wa-shop-line")).toHaveText("Demo Fashion");
  // The bulk number of the shop that has one, while the other shop is open.
  await expect(chats.nth(2)).toContainText("Gauri Kulkarni");
  await expect(chats.nth(2).locator(".wa-shop-line")).toHaveText("Demo Fashion");
  await shot(page, "41_inbox_all");
  // What belongs to one shop is done in that shop.
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("button")).toHaveCount(4);
  await expect(tab(page, /Link|Bulk/)).toHaveCount(0);

  // An answer goes from the shop the customer wrote to, not from the shop opened last.
  await chats.nth(1).click();
  await expect(page).toHaveURL(/inbox\/919812300001\?shop=demo$/);
  const chat = page.getByTestId("wa-shop-chat");
  await expect(chat).toContainText("Can I change it for a smaller size tomorrow?");
  await expect(chat).toContainText("Demo Fashion");
  await expect(chat).not.toContainText("frock");
  await page.getByLabel("Your message").fill("Yes, bring it tomorrow");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(chat.getByTestId("wa-out").last()).toContainText("Yes, bring it tomorrow");
  await expect.poll(() => server.of("send-whatsapp")).toMatchObject([{ organizationId: E2E_ORG_ID, phone: "+919812300001", message: "Yes, bring it tomorrow" }]);
  await shot(page, "42_chat_all");
  await page.goBack();
  await expect(chats.nth(0)).toContainText("Meena Patil");

  // A new message asks which shop writes.
  await page.getByRole("button", { name: "New message" }).click();
  await page.getByLabel("Write from").selectOption({ label: "Demo Kids Wear" });
  await expect(page.getByTestId("wa-person")).toHaveCount(1);
  await shot(page, "43_new_from");
  await page.getByTestId("wa-person").click();
  await expect(page).toHaveURL(/inbox\/919812300001\?shop=demo-kids$/);
  await expect(chat).toContainText("Do you have the frock in size 6?");

  // Messages of both; a failed one is put right in its own shop.
  await page.goto("/demo-kids/whatsapp-app/messages");
  const lines = page.getByTestId("wa-messages");
  await expect(lines.getByText("Demo Kids Wear").first()).toBeVisible({ timeout: 60_000 });
  await expect(lines.getByText("Demo Fashion").first()).toBeVisible();
  await shot(page, "44_messages_all");
  await lines.getByRole("button", { name: /98450 00077/ }).click();
  await expect(page.getByTestId("wa-message-sheet")).toContainText("Demo Kids Wear");
  await shot(page, "45_failed_all");
  await page.getByTestId("wa-message-sheet").getByRole("button", { name: "Open Demo Kids Wear" }).click();
  await expect(page).toHaveURL(/\/demo-kids\/whatsapp-app\/messages\?show=failed$/);
  await expect(page.getByTestId("wa-scope")).toHaveText("Demo Kids Wear");
});

test("group owner: each shop's messages today, all shops added up, and a shop that is logged out", async ({ page, backend }) => {
  shop(backend);
  inboxShop(backend);
  secondShop(backend, { linked: false });
  await whatsAppServer(page, backend);
  await open(page);
  const shops = page.getByTestId("wa-my-shops");
  await expect(shops.getByRole("button", { name: /Demo Kids Wear/ })).toContainText("Logged out", { timeout: 60_000 });
  await expect(shops.getByRole("button", { name: /Demo Kids Wear/ })).toContainText("18");
  await shops.scrollIntoViewIfNeeded();
  await shot(page, "26_my_shops");

  await page.getByRole("button", { name: "Demo Fashion, change shop" }).click();
  await expect(page.getByTestId("wa-shops").getByRole("button", { name: /Demo Kids Wear/ })).toContainText("WhatsApp is logged out");
  await page.getByTestId("wa-all-shops").click();
  const home = page.getByTestId("wa-home");
  await expect(home.getByRole("heading", { level: 1 })).toHaveText(/60\s*messages sent today/);
  await expect(home).toContainText("2 shops");
  await expect(page.getByTestId("wa-link-card")).toHaveCount(0);
  await shot(page, "27_home_all");
  // The app opens again with all shops.
  await page.reload();
  await expect(home.getByRole("heading", { level: 1 })).toHaveText(/60\s*messages sent today/, { timeout: 60_000 });
  await tab(page, "Analysis").click();
  await expect(page.getByTestId("wa-scope")).toHaveText("All shops");
  await shot(page, "46_analysis_all");

  // A chat of the shop that is logged out: nothing can be sent, and linking opens that shop.
  await open(page, "/inbox/919812300001?shop=demo-kids");
  await expect(page.getByTestId("wa-chat-unlinked")).toContainText("Demo Kids Wear", { timeout: 60_000 });
  await open(page, "", "16:30", "/demo/whatsapp-app");
  await shops.getByRole("button", { name: /Demo Kids Wear/ }).click();
  await expect(page).toHaveURL(/\/demo-kids\/whatsapp-app$/);
  await expect(home.getByRole("heading", { level: 1 })).toHaveText(/18\s*messages sent today/, { timeout: 60_000 });
});

test("staff in two shops: a shop where User Rights give nothing stays out of all shops", async ({ page, backend }) => {
  shop(backend, { role: "user" });
  inboxShop(backend);
  secondShop(backend, { role: "user" });
  await whatsAppServer(page, backend);
  const rights = (org: string, menu: Row): Row => ({ id: `up-${org.slice(0, 2)}`, user_id: E2E_USER_ID, organization_id: org, permissions: { menu } });
  backend.addRows("user_permissions", [rights(E2E_ORG_ID, { whatsapp_logs: true, whatsapp_inbox: true }), rights(OTHER_SHOP, { sales_dashboard: true })]);
  await page.addInitScript((id) => localStorage.setItem("ezzy:whatsapp-app-all-shops", id), E2E_USER_ID);
  await open(page, "/inbox");
  await expect(page.getByTestId("wa-chat")).toHaveCount(3, { timeout: 60_000 });
  await expect(page.getByText("frock")).toHaveCount(0);
  await page.getByTestId("wa-scope").click();
  await expect(page.getByTestId("wa-shops").getByRole("button", { name: /Demo Kids Wear/ })).toHaveText("DKDemo Kids Wear");
  await expect(page.getByTestId("wa-all-shops")).toHaveCount(0);
  await expect(page.getByTestId("wa-every-shop")).toHaveCount(0);
  // Nothing of the other shop was asked for, and the software owner's view is closed.
  expect(backend.reads.filter((r) => /^whatsapp_(logs|messages|message_stats|conversations)$/.test(r.table) && r.query.includes(OTHER_SHOP))).toEqual([]);
  await page.goto("/platform-admin/whatsapp-app/inbox");
  await expect(page).not.toHaveURL(/platform-admin/, { timeout: 60_000 });
  expect(backend.rpcCalls("platform_whatsapp_inbox")).toEqual([]);
});

test("software owner: messages and replies of every shop in one place, to read only", async ({ page, backend }) => {
  shop(backend);
  inboxShop(backend);
  secondShop(backend);
  await whatsAppServer(page, backend);
  // Tausif's own login: platform admin, member of no shop.
  backend.tables.organization_members.length = 0;
  backend.tables.user_roles.length = 0;
  backend.addRows("user_roles", [{ user_id: E2E_USER_ID, role: "platform_admin", organization_id: null }]);
  backend.honourInFilters("user_roles");
  const reply = (org: string, id: string, phone: string, name: string | null, when: string, text: string, unread: number, answer?: string): Row => ({
    organization_id: org, conversation_id: id, customer_phone: phone, customer_name: name, reply_at: when, reply_type: "text", reply_text: text,
    answer_at: answer ? when : null, answer_type: answer ? "text" : null, answer_text: answer ?? null, answer_status: answer ? "read" : null, unread_count: unread, more: false,
  });
  const replies = [
    reply(OTHER_SHOP, "k-v1", "919812300001", "Meena (Kids)", at(0, "16:22"), "Do you have the frock in size 6?", 1),
    reply(E2E_ORG_ID, "v1", "919812300001", "Meena Patil", at(0, "16:12"), "Can I change it for a smaller size tomorrow?", 2),
    reply(E2E_ORG_ID, "v2", "919812300002", "Rohit Mehta", at(0, "13:02"), "When will my parcel come?", 0, "Yes, the parcel goes out today."),
  ];
  await open(page, "", "16:30", "/platform-admin/whatsapp-app");
  const home = page.getByTestId("wa-home");
  await expect(home.getByRole("heading", { level: 1 })).toHaveText(/60\s*messages sent today/, { timeout: 60_000 });
  await expect(home).toContainText("Every shop");
  await shot(page, "50_owner_home");
  await tab(page, "Messages").click();
  await expect(page.getByTestId("wa-messages").getByText("Demo Kids Wear").first()).toBeVisible();
  await shot(page, "51_owner_messages");

  // Before SQL 240 the Inbox says what is missing.
  const noSql = "**/rest/v1/rpc/platform_whatsapp_inbox";
  await page.route(noSql, (route) => route.fulfill({ status: 404, json: { code: "PGRST202", message: "Could not find the function in the schema cache" } }));
  await tab(page, /Inbox/).click();
  await expect(page.getByTestId("wa-inbox")).toContainText("Run SQL 240", { timeout: 20_000 });
  await page.unroute(noSql);
  backend.onRpc("platform_whatsapp_inbox", ({ p_organization_id: org }) => replies.filter((r) => !org || r.organization_id === org));
  backend.onRpc("platform_whatsapp_chat", ({ p_organization_id: org, p_phone: phone }) =>
    backend.tables.whatsapp_messages
      .filter((m) => m.organization_id === org && backend.tables.whatsapp_conversations.some((c) => c.id === m.conversation_id && c.customer_phone === phone))
      .map((m) => ({ ...m, customer_name: "Meena Patil" })),
  );
  await page.getByText("Could not load all replies").click();
  const chats = page.getByTestId("wa-chat");
  await expect(chats).toHaveCount(3);
  await expect(chats.nth(0).locator(".wa-shop-line")).toHaveText("Demo Kids Wear");
  await shot(page, "52_owner_inbox");
  await expect(page.getByRole("button", { name: "New message" })).toHaveCount(0);
  await chats.nth(1).click();
  await expect(page.getByTestId("wa-in")).toHaveCount(2);
  await expect(page.getByTestId("wa-chat-read-only")).toContainText("Demo Fashion answers it");
  await expect(page.getByLabel("Your message")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Open in WhatsApp" })).toHaveCount(0);
  await shot(page, "53_owner_chat");
  await page.goBack();
  await tab(page, "Analysis").click();
  await expect(page.getByRole("group", { name: "Days" }).getByRole("button")).toHaveText(["7 days", "30 days"]);
  await shot(page, "55_owner_analysis");
  await tab(page, /Inbox/).click();
  await expect(chats).toHaveCount(3);

  // One shop picked from the list; its replies stay not read for the shop.
  await page.getByTestId("wa-scope").click();
  await expect(page.getByTestId("wa-shops").getByRole("button", { name: /Demo Kids Wear/ })).toContainText("WhatsApp is logged out");
  await shot(page, "54_owner_shops");
  await page.getByTestId("wa-shops").getByRole("button", { name: /Demo Fashion/ }).click();
  await expect(page.getByTestId("wa-scope")).toHaveText("Demo Fashion");
  await expect(chats).toHaveCount(2);
  await tab(page, "Analysis").click();
  await expect(page.getByTestId("wa-scope")).toHaveText("Demo Fashion");
  await tab(page, "Home").click();
  await expect(home.getByRole("heading", { level: 1 })).toHaveText(/42\s*messages sent today/);
  expect(backend.calls.filter((c) => c.kind !== "rpc" && c.kind !== "function")).toEqual([]);
});

test("the way in: a QR code on the computer, and the owner app's Menu, with Back to the Menu", async ({ page, backend }) => {
  shop(backend, { bulk: true });
  await whatsAppServer(page, backend);
  await page.setViewportSize({ width: 1440, height: 900 });
  const slug = `/${E2E_ORG_SLUG}`;
  const dialog = page.getByTestId("wa-phone-app-dialog");
  for (const [name, path] of [["28_logs_qr", "/whatsapp-logs"], ["29_bulk_qr", "/bulk-whatsapp"]] as const) {
    await page.goto(slug + path);
    await page.getByRole("button", { name: "Phone app" }).filter({ visible: true }).first().click({ timeout: 60_000 });
    await expect(dialog).toContainText(`${slug}/whatsapp-app`);
    await expect(dialog.getByRole("img", { name: "QR code of the phone app link" })).toBeVisible();
    await shot(page, name);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${slug}/mobile-more`);
  await page.getByRole("button", { name: "WhatsApp", exact: true }).click({ timeout: 60_000 });
  await expect(page.getByTestId("wa-home")).toBeVisible({ timeout: 60_000 });
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${slug}/mobile-more$`));
  await shot(page, "30_owner_menu");
});
