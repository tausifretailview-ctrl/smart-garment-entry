import type { Page } from "@playwright/test";
import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID, type MockBackend } from "./support/mockBackend";

/**
 * Leads app (Dec 2026, SQL 233): the phone app for Sales → Leads. Staff with "Leads App Access" in
 * Employee Master see whom to call today, write the follow-up, add leads, send WhatsApp and
 * quotations; the owner sees all staff. The office Leads page shows the same leads.
 */
const HOME = `/${E2E_ORG_SLUG}/leads-app`;
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: "Asia/Kolkata", locale: "en-IN" });

const SHOTS = process.env.LEADS_APP_SHOTS;
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(450); // sheets slide in
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

const DAY = 86_400_000;
/** Today at 10:30 in India: "Late", "Today" and "Tomorrow" do not depend on when the test runs. */
const istToday = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const day = (offset: number) => new Date(Date.parse(`${istToday()}T00:00:00Z`) + offset * DAY).toISOString().slice(0, 10);
const clock = (page: Page, time: string) => page.clock.setFixedTime(new Date(`${istToday()}T${time}:00+05:30`));

const lead = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, organization_id: E2E_ORG_ID, lead_date: day(-3), name, mobile: null, email: null, address: null, city: null, source: "whatsapp",
  requirement: null, expected_value: null, status: "open", status_reason: null, follow_up_date: null, follow_up_time: null,
  assigned_employee_id: "e-aisha", customer_id: null, closed_at: null, created_at: `${day(-3)}T06:00:00Z`, created_by: "owner-user",
  temperature: "warm", stage: "new", deleted_at: null, ...extra,
});
const product = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, organization_id: E2E_ORG_ID, product_name: name, brand: "", category: "", style: "", color: "", hsn_code: "6109", gst_per: 5,
  status: "active", deleted_at: null, default_sale_price: 1000, uom: "PCS", size_group_id: null, ...extra,
});
const variant = (id: string, p: Record<string, unknown>, size: string, stock: number, price: number) => ({
  id, organization_id: E2E_ORG_ID, product_id: p.id, size, color: "MAROON", barcode: `90${id.length}${size}`, stock_qty: stock, sale_price: price,
  mrp: price + 200, pur_price: 1, active: true, deleted_at: null, products: p,
});

function shop(backend: MockBackend) {
  backend.keepInserts("leads", "lead_followups", "lead_app_settings");
  const kurta = product("p-kurta", "COTTON KURTA SET");
  backend
    .addRows("leads", [
      lead("l-meena", "Meena Patil", { mobile: "9000000101", requirement: "Kids frocks, 40 pcs for school function", expected_value: 96000, follow_up_date: day(-2), follow_up_time: "11:00", temperature: "hot", stage: "talking" }),
      lead("l-rohit", "Rohit Mehta", { mobile: "9000000102", requirement: "Sherwani and 4 kurta sets", expected_value: 71000, follow_up_date: day(0), follow_up_time: "16:30", temperature: "hot", stage: "quotation", city: "Pune" }),
      lead("l-anil", "Anil Traders", { mobile: "9000000103", requirement: "Denim, wholesale rate", expected_value: 45000, follow_up_date: day(0), follow_up_time: "12:00" }),
      lead("l-sana", "Sana Shaikh", { mobile: "9000000104", requirement: "Party gowns, 3 pcs", follow_up_date: day(3), follow_up_time: "13:00", temperature: "cold", source: "social" }),
      lead("l-other", "Other Staff Lead", { mobile: "9000000105", assigned_employee_id: "e-imran", follow_up_date: day(0), follow_up_time: "11:00" }),
      lead("l-won", "Kavya Store", { mobile: "9000000106", status: "confirmed", stage: "quotation", expected_value: 123000, closed_at: `${day(0)}T03:00:00Z`, temperature: "hot" }),
      lead("l-lost", "Nisha", { status: "cancelled", status_reason: "Price too high", closed_at: `${day(0)}T03:30:00Z` }),
    ])
    .addRows("lead_followups", [
      { id: "f1", organization_id: E2E_ORG_ID, lead_id: "l-rohit", note: "Interested: asked for 5% off", kind: "call", outcome: "interested", status: "open", next_follow_up_date: day(0), quotation_id: null, created_by: E2E_USER_ID, created_by_name: "Aisha", created_at: `${day(-1)}T08:00:00Z` },
    ])
    .addRows("lead_app_settings", [])
    .addRows("quotations", [])
    .addRows("quotation_items", [])
    .addRows("products", [kurta])
    .addRows("product_variants", [variant("v-m", kurta, "M", 12, 1000), variant("v-l", kurta, "L", 1, 1000), variant("v-xl", kurta, "XL", 0, 1000)])
    .addRows("employees", [
      {
        id: "e-aisha", organization_id: E2E_ORG_ID, employee_name: "Aisha", phone: "9000000001", status: "active", deleted_at: null, user_id: E2E_USER_ID,
        field_sales_access: false, dispatch_app_access: false, leads_app_access: true, leads_app_only: true, leads_app_see_all: false, leads_app_max_discount: 10,
        created_at: "2026-12-01T00:00:00Z",
      },
      { id: "e-imran", organization_id: E2E_ORG_ID, employee_name: "Imran", phone: "9000000002", status: "active", deleted_at: null, user_id: "u-imran", leads_app_access: true, created_at: "2026-12-01T00:00:00Z" },
    ]);
  // What the database functions do.
  backend.onRpc("leads_app_save_quotation", (args) => {
    const h = args.p_header as Record<string, unknown>;
    const id = (args.p_quotation as string) || `q-${backend.tables.quotations.length + 1}`;
    const old = backend.tables.quotations.find((q) => q.id === id);
    const row = {
      ...h, id, organization_id: E2E_ORG_ID, lead_id: args.p_lead, quotation_number: "QT/26-27/42", quotation_date: `${day(0)}T05:00:00Z`, status: "draft",
      customer_name: "Rohit Mehta", customer_phone: "9000000102", flat_discount_amount: 0, deleted_at: null, created_at: `${day(0)}T05:00:00Z`, updated_at: `${Math.random()}`,
      quotation_items: (args.p_items as Record<string, unknown>[]).map((i, n) => ({ id: `qi${n}`, ...i, size: "M", color: "MAROON", barcode: "", hsn_code: "6109", line_total: Number(i.quantity) * Number(i.unit_price), created_at: `2026-01-01T00:00:0${n}Z`, deleted_at: null })),
    };
    if (old) Object.assign(old, row);
    else backend.tables.quotations.push(row);
    backend.tables.quotation_items = row.quotation_items.map((i) => ({ ...i, quotation_id: id }));
    return { id, quotation_number: row.quotation_number, net_amount: h.net_amount };
  });
  backend.onRpc("leads_app_quotation_sent", (args) => {
    const q = backend.tables.quotations.find((r) => r.id === args.p_quotation);
    if (q) q.status = "sent";
    return null;
  });
  backend.onRpc("leads_app_make_order", () => ({ id: "so-1", order_number: "SO/26-27/77", existed: false }));
}

/** The row rules of the database: this staff login gets only its own leads. */
function asStaff(backend: MockBackend) {
  backend.tables.organization_members[0].role = "user";
  backend.tables.user_roles[0].role = "user";
  backend.tables.leads = backend.tables.leads.filter((l) => l.assigned_employee_id === "e-aisha");
}
const sent = (backend: MockBackend, kind: string, name: string) => backend.calls.filter((c) => c.kind === kind && c.name === name).at(-1)?.body;

/** WhatsApp chats the app opened (window.open is recorded, nothing leaves the page). */
async function watchWhatsApp(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { opened: string[] }).opened = [];
    window.open = ((url: string) => {
      (window as unknown as { opened: string[] }).opened.push(String(url));
      return {} as Window;
    }) as typeof window.open;
  });
  return () => page.evaluate(() => (window as unknown as { opened: string[] }).opened.map((u) => decodeURIComponent(u)));
}

test("staff: lands on Today, calls through the list, saves the follow-up and goes to the next lead", async ({ page, backend }) => {
  shop(backend);
  asStaff(backend);
  await clock(page, "10:30");
  // The rest of the software sends a Leads-only login to its own app.
  await page.goto(`/${E2E_ORG_SLUG}`);
  await expect(page).toHaveURL(new RegExp(`${HOME}$`), { timeout: 60_000 });
  const today = page.getByTestId("leads-today");
  await expect(today.getByRole("heading", { level: 1 })).toHaveText(/3\s*follow-ups left/);
  await expect(today).toContainText("1 late, 2 for today");
  await expect(today).not.toContainText("Other Staff Lead");
  const cards = page.getByTestId("leads-due-card");
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0)).toContainText("Late by 2 days");
  await expect(cards.nth(1)).toContainText("Today, 12 PM");
  await shot(page, "01_today");

  // Start calling opens the late lead; the follow-up needs a result.
  await page.getByRole("button", { name: "Start calling" }).click();
  await expect(page.getByTestId("lead-screen")).toContainText("Meena Patil");
  await shot(page, "02_lead");
  await page.getByRole("button", { name: "Add follow-up" }).click();
  const sheet = page.getByTestId("lead-follow-up");
  await sheet.getByRole("button", { name: "Save, next lead" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Tap what happened first" })).toBeVisible();
  await sheet.getByRole("button", { name: "Interested", exact: true }).click();
  await sheet.getByLabel("Note").fill("Wants 2 more colours");
  await sheet.getByRole("button", { name: "3 days" }).click();
  await sheet.getByRole("button", { name: "4 PM" }).click();
  await shot(page, "03_follow_up");
  await sheet.getByRole("button", { name: "Save, next lead" }).click();
  await expect(page.getByTestId("lead-screen")).toContainText("Anil Traders");
  expect(sent(backend, "insert", "lead_followups")).toMatchObject({ lead_id: "l-meena", note: "Interested: Wants 2 more colours", kind: "call", outcome: "interested" });
  expect(backend.tables.leads.find((l) => l.id === "l-meena")).toMatchObject({ follow_up_date: day(3), follow_up_time: "16:00", stage: "talking", status: "open" });

  // Phone Back goes to Today, where one is done.
  await page.goBack();
  await expect(today.getByRole("heading", { level: 1 })).toHaveText(/2\s*follow-ups left/);
  await expect(today).toContainText("1/3");
});

test("add a lead: an old number opens the old lead, a new one is saved with its follow-up", async ({ page, backend }) => {
  shop(backend);
  asStaff(backend);
  await clock(page, "10:30");
  await page.goto(HOME);
  await page.getByRole("button", { name: "Add lead" }).click({ timeout: 60_000 });
  const form = page.getByTestId("lead-form");
  await form.getByLabel("Mobile").fill("90000 00102");
  await expect(form).toContainText("Already a lead: Rohit Mehta");
  backend.onRpc("leads_app_mobile_taken", (a) => (a.p_mobile === "9000000105" ? { staff: "Imran", status: "open" } : null));
  await form.getByLabel("Mobile").fill("9000000105");
  await expect(form).toContainText("Imran already has this customer as a lead");
  await form.getByLabel("Mobile").fill("9000000199");
  await expect(form).toContainText("New number, not saved before");
  await form.getByLabel("Name").fill("Nadia Boutique");
  await form.getByLabel("What do they want?").fill("Kurtis, 60 pcs");
  await form.getByRole("button", { name: "Hot" }).click();
  await form.getByRole("button", { name: "Instagram" }).click();
  await shot(page, "04_new_lead");
  await form.getByRole("button", { name: "Save lead" }).click();
  await expect(page.getByTestId("lead-screen")).toContainText("Nadia Boutique");
  await expect(page).toHaveURL(/\/leads-app\/lead\//);
  expect(sent(backend, "insert", "leads")).toMatchObject({
    name: "Nadia Boutique", mobile: "9000000199", source: "social", temperature: "hot", stage: "new", assigned_employee_id: "e-aisha", follow_up_date: day(1), follow_up_time: "11:00",
  });
  // Back from the new lead is Today, not the form.
  await page.goBack();
  await expect(page.getByTestId("leads-today")).toBeVisible();
  await expect(page.getByTestId("lead-form")).toHaveCount(0);
});

test("WhatsApp message in Hindi, then a quotation from stock with its PDF, then the deal and its Sale Order", async ({ page, backend }) => {
  shop(backend);
  asStaff(backend);
  await clock(page, "10:30");
  const opened = await watchWhatsApp(page);
  await page.goto(`${HOME}/lead/l-rohit`);
  await page.getByTestId("lead-screen").getByRole("button", { name: "WhatsApp" }).click({ timeout: 60_000 });
  const wa = page.getByTestId("lead-whatsapp");
  await expect(wa.getByLabel("Message text")).toHaveValue(/^Hello Rohit Mehta, this is Aisha from E2E Demo Shop/);
  await wa.getByRole("button", { name: "हिंदी" }).click();
  await expect(wa.getByLabel("Message text")).toHaveValue(/^नमस्ते Rohit Mehta, E2E Demo Shop से Aisha/);
  await shot(page, "05_whatsapp");
  await wa.getByRole("button", { name: "Open WhatsApp" }).click();
  await expect.poll(opened).toEqual([expect.stringContaining("wa.me/919000000102?text=नमस्ते Rohit Mehta")]);
  await expect.poll(() => sent(backend, "insert", "lead_followups")).toMatchObject({ lead_id: "l-rohit", kind: "whatsapp", note: "Follow-up message" });

  // Quotation: search, tap sizes, discount only up to this staff's limit (10%).
  await page.getByTestId("lead-screen").getByRole("button", { name: "Quotation", exact: true }).first().click();
  const quote = page.getByTestId("lead-quotation");
  await quote.getByLabel("Add item").fill("kurta");
  await quote.getByRole("button", { name: "Add COTTON KURTA SET M" }).click();
  await quote.getByRole("button", { name: "Add COTTON KURTA SET M" }).click();
  await quote.getByRole("button", { name: "Add COTTON KURTA SET L" }).click();
  await shot(page, "06_quotation_search");
  await quote.getByRole("button", { name: "Clear" }).click();
  await expect(quote.getByRole("button", { name: "15%" })).toHaveCount(0);
  await quote.getByRole("button", { name: "10%" }).click();
  await expect(page.locator(".la-foot")).toContainText("₹2,700");
  await shot(page, "07_quotation");
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByTestId("lead-quotation-preview")).toContainText("QT/26-27/42");
  await expect(page.getByTestId("lead-quotation-preview")).toContainText("COTTON KURTA SET");
  expect(backend.rpcCalls("leads_app_save_quotation").at(-1)).toMatchObject({
    p_org: E2E_ORG_ID, p_lead: "l-rohit", p_quotation: null,
    p_header: { net_amount: 2700, discount_amount: 300, tax_type: "inclusive", valid_until: day(7) },
    p_items: [{ variant_id: "v-m", quantity: 2, unit_price: 1000, discount_percent: 10 }, { variant_id: "v-l", quantity: 1 }],
  });
  await page.waitForTimeout(800);
  await shot(page, "08_quotation_pdf");
  await page.getByRole("button", { name: "Send on WhatsApp" }).click();
  await expect(wa.getByLabel("Message text")).toHaveValue(/QT\/26-27\/42/);
  await expect(wa).toContainText("Quotation_QT-26-27-42.pdf");
  await shot(page, "09_quotation_whatsapp");
  const download = page.waitForEvent("download");
  await wa.getByRole("button", { name: "Send PDF" }).click({ timeout: 30_000 });
  expect((await download).suggestedFilename()).toBe("Quotation_QT-26-27-42.pdf");
  await expect.poll(() => backend.rpcCalls("leads_app_quotation_sent").at(-1)).toMatchObject({ p_quotation: "q-1", p_note: "₹2,700 on WhatsApp" });

  // Confirmed: the customer is checked and saved, the Sale Order comes from the quotation.
  await page.goto(`${HOME}/lead/l-rohit`);
  await page.getByRole("button", { name: "Close lead" }).click();
  const close = page.getByTestId("lead-close");
  await expect(close).toContainText("From quotation QT/42, ₹2,700");
  await shot(page, "10_close_lead");
  await close.getByRole("button", { name: "Save" }).click();
  const customer = page.getByTestId("lead-customer");
  await expect(customer.getByLabel("Name")).toHaveValue("Rohit Mehta");
  await shot(page, "11_customer");
  await customer.getByRole("button", { name: "Save customer" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Sale Order SO/26-27/77 made" })).toBeVisible();
  expect(backend.rpcCalls("leads_app_make_order").at(-1)).toMatchObject({ p_quotation: "q-1", p_customer: expect.any(String) });
  expect(backend.tables.leads.find((l) => l.id === "l-rohit")).toMatchObject({ status: "confirmed", expected_value: 2700 });
});

test("cancel needs a reason; list, board, calendar, reports, settings; the phone rings at the time", async ({ page, backend }) => {
  shop(backend);
  asStaff(backend);
  await clock(page, "10:30");
  await page.goto(`${HOME}/leads`);
  const list = page.getByTestId("leads-list");
  await expect(list.getByTestId("leads-row")).toHaveCount(6, { timeout: 60_000 });
  await shot(page, "12_leads");
  await list.getByLabel("Search leads").fill("pune");
  await expect(list.getByTestId("leads-row")).toHaveCount(1);
  await list.getByLabel("Search leads").fill("");
  await list.getByRole("button", { name: "Board" }).click();
  await expect(list).toContainText("Quotation sent");
  await shot(page, "13_board");

  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("button", { name: "Calendar" }).click();
  await expect(page.getByTestId("leads-calendar")).toContainText("2 follow-ups");
  await shot(page, "14_calendar");
  await nav.getByRole("button", { name: "Reports" }).click();
  await expect(page.getByTestId("leads-reports")).toContainText("₹1,23,000");
  await expect(page.getByTestId("leads-reports")).toContainText("Price too high");
  await expect(page.getByTestId("leads-reports").getByRole("table")).toHaveCount(0); // staff table: owner only
  await shot(page, "15_reports");
  await nav.getByRole("button", { name: "Today" }).click();
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByTestId("leads-settings")).toContainText("Ring at follow-up time");
  await shot(page, "16_settings");
  await page.getByRole("button", { name: "Ready WhatsApp messages" }).click();
  await expect(page.getByText("The owner can change these")).toBeVisible();
  await shot(page, "17_messages");

  // Not interested: closing asks why.
  await page.goto(`${HOME}/lead/l-anil`);
  await page.getByRole("button", { name: "Add follow-up" }).click();
  await page.getByTestId("lead-follow-up").getByRole("button", { name: "Not interested" }).click();
  const close = page.getByTestId("lead-close");
  await close.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Tap why it is cancelled" })).toBeVisible();
  await close.getByRole("button", { name: "Bought elsewhere" }).click();
  await close.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("lead-screen")).toContainText("Cancelled");
  expect(backend.tables.leads.find((l) => l.id === "l-anil")).toMatchObject({ status: "cancelled", status_reason: "Bought elsewhere", follow_up_date: null });

  // 4:31 PM: Rohit's follow-up time came.
  await clock(page, "16:31");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const ring = page.getByTestId("lead-ring");
  await expect(ring).toContainText("Follow up: Rohit Mehta");
  await shot(page, "18_ring");
  await ring.getByRole("button", { name: "After 1 hour" }).click();
  await expect.poll(() => backend.tables.leads.find((l) => l.id === "l-rohit")?.follow_up_time).toBe("17:35");
  await expect(ring).toHaveCount(0);
});

test("a lead given to me rings and shows on the bell until it is opened", async ({ page, backend }) => {
  shop(backend);
  asStaff(backend);
  await clock(page, "10:30");
  await page.goto(HOME);
  await expect(page.getByTestId("leads-due-card")).toHaveCount(3, { timeout: 60_000 });
  await expect(page.getByTestId("lead-ring")).toHaveCount(0); // the first look never rings
  backend.addRows("leads", [lead("l-new", "Farah Textiles", { requirement: "Dress material", follow_up_date: day(1) })]);
  await page.reload();
  const ring = page.getByTestId("lead-ring");
  await expect(ring).toContainText("New lead given to you", { timeout: 60_000 });
  await expect(ring).toContainText("Farah Textiles, Dress material");
  await expect(page.getByRole("button", { name: "Alerts, 1 new" })).toBeVisible();
  await shot(page, "19_given");
  await ring.getByRole("button", { name: /New lead given to you/ }).click();
  await expect(page.getByTestId("lead-screen")).toContainText("Farah Textiles");
  await page.goBack();
  await expect(page.getByRole("button", { name: "Alerts", exact: true })).toBeVisible();
});

test("owner: sees every staff member's leads, picks one person, and gives a lead", async ({ page, backend }) => {
  shop(backend);
  backend.tables.employees[0].user_id = "u-aisha";
  await clock(page, "10:30");
  await page.goto(HOME);
  await expect(page.getByTestId("leads-due-card")).toHaveCount(4, { timeout: 60_000 });
  await page.getByLabel("Whose leads").selectOption({ label: "Imran" });
  await expect(page.getByTestId("leads-due-card")).toHaveCount(1);
  await expect(page.getByTestId("leads-due-card")).toContainText("Other Staff Lead");
  await page.getByRole("button", { name: "Add lead" }).click();
  const form = page.getByTestId("lead-form");
  await form.getByLabel("Mobile").fill("9000000188");
  await form.getByLabel("Name").fill("Given Lead");
  await form.getByLabel("Give to").selectOption({ label: "Imran" });
  await form.getByRole("button", { name: "Save lead" }).click();
  await expect.poll(() => sent(backend, "insert", "leads")).toMatchObject({ name: "Given Lead", assigned_employee_id: "e-imran" });
  // Reports follow the person picked; everyone again shows the staff beside each other.
  await page.goto(HOME);
  await page.getByLabel("Whose leads").selectOption({ label: "Everyone" }, { timeout: 60_000 });
  await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Reports" }).click();
  await expect(page.getByTestId("leads-reports").getByRole("table")).toContainText("Aisha");
  await shot(page, "20_owner_reports");
});

test("no access, and SQL 233 not run yet, are said plainly", async ({ page, backend }) => {
  shop(backend);
  asStaff(backend);
  backend.tables.employees[0].leads_app_access = false;
  await page.goto(HOME);
  await expect(page.getByText("Leads app is not turned on")).toBeVisible({ timeout: 60_000 });
  await shot(page, "21_no_access");
  backend.tables.employees[0].leads_app_access = true;
  await page.route(/\/rest\/v1\/leads\?.*temperature/, (route) =>
    route.fulfill({ status: 400, json: { code: "42703", message: "column leads.temperature does not exist" } }),
  );
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(page.getByText("Run SQL 233 (Leads app) in the database to use this.")).toBeVisible({ timeout: 30_000 });
});

test("login page: violet Leads login with the mobile number", async ({ page, backend }) => {
  void backend;
  await page.addInitScript(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith("sb-")) localStorage.removeItem(k);
  });
  await page.goto(`/${E2E_ORG_SLUG}/leads-app-login`);
  await expect(page.getByRole("button", { name: /log in/i })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("E2E Demo Shop").first()).toBeVisible();
  await shot(page, "22_login");
});

test("Employee Master: Leads App Access is saved with the login, own leads and the discount limit", async ({ page, backend }) => {
  await page.route("**/functions/v1/get-users", (route) => route.fulfill({ json: { users: [] } }));
  await page.route("**/functions/v1/create-org-user", (route) => route.fulfill({ json: { success: true, user: { id: "u-aisha", email: "x", role: "user" } } }));
  backend.keepInserts("employees");
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/employees`);
  await page.getByRole("button", { name: "Add Employee" }).click({ timeout: 60_000 });
  const dialog = page.getByRole("dialog");
  await dialog.locator("#employee_name").fill("AISHA");
  await dialog.locator("#phone").fill("9000000001");
  await dialog.locator("#leads_app_access").click();
  const options = dialog.getByTestId("employee-leads-options");
  await expect(options).toContainText("This login opens only the Leads app");
  await options.locator("#leads_app_max_discount").fill("10");
  await dialog.locator("#field_sales_password").fill("aisha123");
  await dialog.getByTestId("employee-create-mobile-login").click();
  await expect(options).toContainText(HOME);
  await shot(page, "23_employee_master");
  await dialog.getByRole("button", { name: /Create Employee/ }).click();
  await expect.poll(() => sent(backend, "insert", "employees")).toMatchObject([
    { employee_name: "AISHA", user_id: "u-aisha", leads_app_access: true, leads_app_only: true, leads_app_see_all: false, leads_app_max_discount: 10 },
  ]);
});

test("Leads Android app start link (?app=leads): the shop's address opens the Leads app, also for the owner", async ({ page, backend }) => {
  shop(backend);
  await page.goto(`/${E2E_ORG_SLUG}?app=leads`);
  await expect(page).toHaveURL(new RegExp(`${HOME}$`), { timeout: 60_000 });
  await expect(page.getByTestId("leads-today")).toBeVisible();
});
