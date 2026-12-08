import { addDays, format } from "date-fns";
import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * Calendar - Planner (Nov 2026): tasks, payment collections and cheque deposits on dates, with
 * staff tagged. Pending work is red on its day and after until it is marked done.
 */
const iso = (d: Date) => format(d, "yyyy-MM-dd");
const today = iso(new Date());
const yesterday = iso(addDays(new Date(), -1));

const row = (over: Record<string, unknown>) => ({
  organization_id: E2E_ORG_ID,
  entry_time: null,
  notes: null,
  customer_id: null,
  supplier_id: null,
  party_name: null,
  amount: null,
  cheque_number: null,
  bank_name: null,
  cheque_status: null,
  priority: "normal",
  status: "pending",
  assigned_employee_ids: [],
  done_at: null,
  deleted_at: null,
  created_at: "2026-11-01T10:00:00Z",
  ...over,
});

test("Planner: overdue work is red until done; a cheque deposit is added with staff tagged", async ({ page, backend }) => {
  backend
    .addRows("employees", [
      { id: "e1", organization_id: E2E_ORG_ID, employee_name: "JAVED BHAI", designation: "Salesman", status: "active", user_id: null, deleted_at: null },
      { id: "e2", organization_id: E2E_ORG_ID, employee_name: "RAJU", designation: "Accounts", status: "active", user_id: null, deleted_at: null },
    ])
    .addRows("customers", [])
    .addRows("planner_entries", [
      row({ id: "p1", entry_date: yesterday, entry_type: "collection", title: "Collect payment – Gupta Footwear", party_name: "Gupta Footwear", amount: 18500, assigned_employee_ids: ["e1"] }),
      row({ id: "p2", entry_date: today, entry_type: "task", title: "Send samples to Mehta", status: "done" }),
    ])
    .keepInserts("planner_entries");

  await page.goto(`/${E2E_ORG_SLUG}/planner`);
  const planner = page.getByTestId("planner-page").filter({ visible: true });
  await expect(planner.getByTestId("planner-month")).toHaveText(format(new Date(), "MMMM yyyy"), { timeout: 60_000 });
  await expect(planner.getByTestId("planner-overdue")).toContainText("1");
  await expect(planner.getByTestId("planner-collections")).toContainText("₹18,500");

  // Yesterday's collection: red on the calendar and in the day list, with the staff name.
  await planner.getByTestId(`planner-day-${yesterday}`).click();
  const card = planner.getByTestId("planner-entry").filter({ hasText: "Gupta Footwear" });
  await expect(card.getByTestId("planner-entry-state")).toHaveText("Overdue");
  await expect(card).toHaveClass(/border-red-300/);
  await expect(card).toContainText("JAVED BHAI");

  await card.getByRole("button", { name: "Mark done Collect payment – Gupta Footwear" }).click();
  await expect
    .poll(() => backend.calls.filter((c) => c.kind === "update" && c.name.startsWith("planner_entries")).length)
    .toBe(1);
  expect(backend.calls.find((c) => c.kind === "update" && c.name.startsWith("planner_entries"))!.body).toEqual({ status: "done" });

  // Add a cheque deposit for today, tagged to RAJU.
  await planner.getByTestId(`planner-day-${today}`).click();
  await planner.getByTestId("planner-add").click();
  const dialog = page.getByRole("dialog", { name: "Add to planner" });
  await dialog.getByRole("radio", { name: "Cheque" }).click();
  await dialog.getByLabel("Customer").fill("Ramesh Traders");
  // Shops type in capitals: the title follows the party as typed.
  await expect(dialog.getByLabel("What is to be done")).toHaveValue(/^Deposit cheque – Ramesh Traders$/i);
  await dialog.getByLabel("Amount (₹)").fill("25000");
  await dialog.getByLabel("Cheque no.").fill("004512");
  await dialog.getByLabel("Bank").fill("HDFC");
  await dialog.getByRole("button", { name: "RAJU" }).click();
  await dialog.getByTestId("planner-save").click();

  await expect
    .poll(() => backend.calls.filter((c) => c.kind === "insert" && c.name.startsWith("planner_entries")).length)
    .toBe(1);
  expect(backend.calls.find((c) => c.kind === "insert" && c.name.startsWith("planner_entries"))!.body).toMatchObject({
    organization_id: E2E_ORG_ID,
    entry_date: today,
    entry_type: "cheque",
    title: expect.stringMatching(/^Deposit cheque – Ramesh Traders$/i),
    party_name: expect.stringMatching(/^Ramesh Traders$/i),
    amount: 25000,
    cheque_number: "004512",
    bank_name: "HDFC",
    cheque_status: "received",
    status: "pending",
    assigned_employee_ids: ["e2"],
  });
  await expect(dialog).toHaveCount(0);
  // Due today and not deposited yet: red in today's list, with the cheque buttons.
  const cheque = planner.getByTestId("planner-entry").filter({ hasText: "Ramesh Traders" });
  await expect(cheque.getByTestId("planner-entry-state")).toHaveText("Due today");
  await expect(cheque).toContainText("Cheque 004512 · HDFC");
  await expect(cheque.getByRole("button", { name: /^Deposited Deposit cheque – Ramesh Traders$/i })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("planner-desktop.png") });
});

test("Planner is in the menu for every shop", async ({ page, backend }) => {
  backend.addRows("planner_entries", []).addRows("employees", []);
  await page.goto(`/${E2E_ORG_SLUG}/planner`);
  await expect(page.getByTestId("planner-page").filter({ visible: true })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("link", { name: /Calendar - Planner/ }).filter({ visible: true }).first()).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the month fits the screen with dots for each day's work, and the day list below", async ({ page, backend }) => {
    backend
      .addRows("employees", [])
      .addRows("planner_entries", [
        row({ id: "p1", entry_date: yesterday, entry_type: "collection", title: "Collect payment – Gupta Footwear", amount: 18500 }),
        row({ id: "p2", entry_date: today, entry_type: "task", title: "Send samples to Mehta" }),
      ]);
    await page.goto(`/${E2E_ORG_SLUG}/planner`);
    const planner = page.getByTestId("planner-page").filter({ visible: true });
    await expect(planner.getByTestId("planner-grid")).toBeVisible({ timeout: 60_000 });
    await expect(planner.getByTestId("planner-entry")).toHaveCount(1);
    await expect(planner.getByTestId("planner-entry")).toContainText("Send samples to Mehta");
    const box = await planner.getByTestId("planner-grid").boundingBox();
    expect(box!.width).toBeLessThanOrEqual(390);
    await page.waitForTimeout(800);
    await page.screenshot({ path: test.info().outputPath("planner-phone.png"), fullPage: true });
  });
});

test.describe("Phase 2", () => {
  const customer = { id: "cust-1", organization_id: E2E_ORG_ID, customer_name: "RAVI KUMAR", phone: "9876543210", opening_balance: 0, deleted_at: null };
  const invoice = {
    id: "sale-1", organization_id: E2E_ORG_ID, sale_number: "INV/26-27/1", sale_date: "2026-11-10", sale_type: "invoice",
    net_amount: 999, paid_amount: 0, sale_return_adjust: 0, payment_status: "pending", payment_method: "pay_later",
    cash_amount: 0, card_amount: 0, upi_amount: 0, customer_id: "cust-1", customer_name: "RAVI KUMAR",
    customer_phone: "9876543210", customer_address: null, is_cancelled: false, deleted_at: null, due_date: today,
  };

  test("a bill due today is red; Receive payment on a collection opens the receipt filled in and marks it done", async ({ page, backend }) => {
    backend
      .addRows("employees", [])
      .addRows("customers", [customer])
      .addRows("sales", [invoice])
      .addRows("planner_entries", [
        row({ id: "c1", entry_date: today, entry_type: "collection", title: "Collect payment – RAVI KUMAR", customer_id: "cust-1", party_name: "RAVI KUMAR", amount: 999 }),
      ]);
    backend.onRpc("get_customer_party_balances_all", () => [
      { customer_id: "cust-1", customer_name: "RAVI KUMAR", signed_balance: 999, advance_available: 0, direction: "Dr", net_position: 999, total_dr: 999, total_cr: 0, net_receivable: 999 },
    ]);
    backend.onRpc("get_customer_financial_snapshot_batch", () => [
      { customer_id: "cust-1", outstanding_dr: 999, advance_available: 0, cn_available_total: 0, cn_pending_count: 0, gross_outstanding_dr: 999, net_position: 999 },
    ]);
    backend.onRpc("generate_voucher_number", () => "RCP/26-27/1");

    await page.goto(`/${E2E_ORG_SLUG}/planner`);
    const planner = page.getByTestId("planner-page").filter({ visible: true });
    await expect(planner.getByTestId("planner-day")).toContainText(/entr/, { timeout: 60_000 });

    // The unpaid bill sits on its due date, red, from the sale bill (not a planner entry).
    const bill = planner.getByTestId("planner-auto");
    await expect(bill).toContainText("Bill INV/26-27/1 · RAVI KUMAR");
    await expect(bill.getByTestId("planner-auto-state")).toHaveText("Due today");
    await expect(bill).toContainText("₹999");
    await page.screenshot({ path: test.info().outputPath("planner-bill-due.png") });

    // Receive payment on the planned collection: Customer Receipt opens with RAVI KUMAR and ₹999.
    await planner.getByRole("button", { name: "Receive payment Collect payment – RAVI KUMAR" }).click();
    const payments = page.getByRole("dialog").filter({ hasText: "Quick Payments" });
    await expect(payments).toBeVisible();
    await expect(payments).toContainText("RAVI KUMAR");
    await expect(payments.getByPlaceholder("₹ Amount").first()).toHaveValue("999");
    await payments.getByText("INV/26-27/1").click();
    await payments.getByRole("button", { name: /Record Payment/ }).first().click();

    await expect(page.getByRole("dialog", { name: "Payment Receipt" })).toBeVisible();
    expect(backend.calls.filter((c) => c.kind === "insert" && c.name === "voucher_entries")[0].body).toMatchObject({
      reference_id: "sale-1",
      total_amount: 999,
      payment_method: "cash",
    });
    // Paid: the collection is marked done.
    await expect
      .poll(() => backend.calls.filter((c) => c.kind === "update" && c.name.startsWith("planner_entries")).map((c) => c.body))
      .toContainEqual({ status: "done" });
  });

  test("Cheque register: to deposit (red when due), totals, and Deposited moves it on", async ({ page, backend }) => {
    const nextWeek = iso(addDays(new Date(), 7));
    backend.addRows("employees", [{ id: "e2", organization_id: E2E_ORG_ID, employee_name: "RAJU", designation: null, status: "active", user_id: null, deleted_at: null }]);
    backend.addRows("planner_entries", [
      row({ id: "q1", entry_date: yesterday, entry_type: "cheque", title: "Deposit cheque – Gupta", party_name: "Gupta Footwear", amount: 18500, cheque_number: "004512", bank_name: "HDFC", cheque_status: "received", assigned_employee_ids: ["e2"] }),
      row({ id: "q2", entry_date: nextWeek, entry_type: "cheque", title: "Deposit cheque – Mehta", party_name: "Mehta Shoes", amount: 6500, cheque_number: "778899", bank_name: "SBI", cheque_status: "received" }),
      row({ id: "q3", entry_date: yesterday, entry_type: "cheque", title: "Deposit cheque – Shah", party_name: "Shah Traders", amount: 4000, cheque_number: "112233", bank_name: "ICICI", cheque_status: "bounced" }),
    ]);

    await page.goto(`/${E2E_ORG_SLUG}/planner`);
    const planner = page.getByTestId("planner-page").filter({ visible: true });
    await planner.getByRole("tab", { name: "Cheque register" }).click({ timeout: 60_000 });
    const register = planner.getByTestId("cheque-register");
    await expect(register.getByTestId("cheque-view-to_deposit")).toContainText("2 · ₹25,000");
    await expect(register.getByTestId("cheque-view-bounced")).toContainText("1 · ₹4,000");

    const rows = register.getByTestId("cheque-row");
    await expect(rows).toHaveCount(2);
    // Oldest first; yesterday's cheque not yet deposited is red.
    await expect(rows.nth(0)).toContainText("Gupta Footwear");
    await expect(rows.nth(0)).toContainText("RAJU");
    await expect(rows.nth(0)).toHaveClass(/bg-red-50/);
    await expect(rows.nth(1)).not.toHaveClass(/bg-red-50/);
    await expect(register.getByTestId("cheque-total")).toHaveText("₹25,000");
    await page.screenshot({ path: test.info().outputPath("planner-cheque-register.png") });

    await register.getByRole("button", { name: "Deposited cheque 004512" }).click();
    await expect
      .poll(() => backend.calls.filter((c) => c.kind === "update" && c.name.startsWith("planner_entries")).length)
      .toBe(1);
    expect(backend.calls.find((c) => c.kind === "update" && c.name.startsWith("planner_entries"))!.body).toEqual({
      cheque_status: "deposited",
      status: "pending",
    });
  });
});

test.describe("Phase 3", () => {
  const tomorrow = iso(addDays(new Date(), 1));
  /** Capture what would open in WhatsApp instead of opening a tab. */
  const stubWindowOpen = (page: import("@playwright/test").Page) =>
    page.addInitScript(() => {
      (window as unknown as { __opened: string[] }).__opened = [];
      window.open = ((url?: string | URL) => {
        (window as unknown as { __opened: string[] }).__opened.push(String(url));
        return null;
      }) as typeof window.open;
    });
  const opened = (page: import("@playwright/test").Page) =>
    page.evaluate(() => (window as unknown as { __opened: string[] }).__opened.map((u) => decodeURIComponent(u)));

  test("a repeating entry shows its later dates faded, Skip moves it on, and a new one is saved repeating", async ({ page, backend }) => {
    backend.addRows("employees", []).addRows("planner_entries", [
      row({ id: "h1", entry_date: today, entry_type: "task", title: "Open shutter and count cash", repeat_unit: "day", repeat_every: 1, repeat_until: null, repeat_anchor: today, series_id: "h1" }),
    ]);
    await page.goto(`/${E2E_ORG_SLUG}/planner`);
    const planner = page.getByTestId("planner-page").filter({ visible: true });
    const card = planner.getByTestId("planner-entry").filter({ hasText: "Open shutter" });
    await expect(card.getByTestId("planner-entry-repeat")).toHaveText("Every day", { timeout: 60_000 });

    // Tomorrow: the same work, faded (it becomes an entry once today's is done).
    if ((await planner.getByTestId(`planner-day-${tomorrow}`).count()) === 0) await planner.getByRole("button", { name: "Next month" }).click();
    await planner.getByTestId(`planner-day-${tomorrow}`).click();
    const faded = planner.getByTestId("planner-entry-projected");
    await expect(faded).toContainText("Open shutter and count cash");
    await expect(faded).toContainText("Every day");
    await expect(planner.getByTestId(`planner-day-${tomorrow}`).locator("[data-projected=true]")).toHaveCount(1);
    await page.screenshot({ path: test.info().outputPath("planner-repeat.png") });

    // Skip today's: cancelled (the database adds tomorrow's).
    await planner.getByRole("button", { name: "Today" }).click();
    await card.getByRole("button", { name: "Skip Open shutter and count cash" }).click();
    await expect
      .poll(() => backend.calls.filter((c) => c.kind === "update" && c.name === "planner_entries").map((c) => c.body))
      .toContainEqual({ status: "cancelled" });

    // A new monthly entry is saved with its repeat.
    await planner.getByTestId("planner-add").click();
    const dialog = page.getByRole("dialog", { name: "Add to planner" });
    await dialog.getByRole("radio", { name: "Supplier pay" }).click();
    await dialog.getByLabel("What is to be done").fill("Shop rent");
    await dialog.getByLabel("Amount (₹)").fill("30000");
    await dialog.getByRole("combobox", { name: "Repeat", exact: true }).click();
    await page.getByRole("option", { name: "Every month" }).click();
    await expect(dialog).toContainText("A missed payment still comes date by date.");
    await dialog.getByTestId("planner-save").click();
    await expect
      .poll(() => backend.calls.filter((c) => c.kind === "insert" && c.name === "planner_entries").length)
      .toBe(1);
    expect(backend.calls.find((c) => c.kind === "insert" && c.name === "planner_entries")!.body).toMatchObject({
      entry_type: "supplier_payment",
      // Shops type in capitals.
      title: expect.stringMatching(/^shop rent$/i),
      amount: 30000,
      repeat_unit: "month",
      repeat_every: 1,
      repeat_until: null,
    });
  });

  test("WhatsApp: a reminder to the customer, and each staff member's list", async ({ page, backend }) => {
    await stubWindowOpen(page);
    backend
      .addRows("employees", [
        { id: "e1", organization_id: E2E_ORG_ID, employee_name: "JAVED BHAI", designation: "Salesman", phone: "98220 12345", status: "active", user_id: null, deleted_at: null },
        { id: "e2", organization_id: E2E_ORG_ID, employee_name: "RAJU", designation: null, phone: null, status: "active", user_id: null, deleted_at: null },
      ])
      .addRows("customers", [{ id: "cust-1", organization_id: E2E_ORG_ID, customer_name: "RAVI KUMAR", phone: "9876543210", deleted_at: null }])
      .addRows("planner_entries", [
        row({ id: "c1", entry_date: yesterday, entry_type: "collection", title: "Collect payment – RAVI KUMAR", customer_id: "cust-1", party_name: "RAVI KUMAR", amount: 999, assigned_employee_ids: ["e1"] }),
        row({ id: "t1", entry_date: today, entry_type: "task", title: "Visit Mehta Shoes", assigned_employee_ids: ["e1", "e2"] }),
      ]);
    await page.goto(`/${E2E_ORG_SLUG}/planner`);
    const planner = page.getByTestId("planner-page").filter({ visible: true });
    await planner.getByTestId(`planner-day-${yesterday}`).click({ timeout: 60_000 });
    await planner.getByRole("button", { name: "WhatsApp reminder Collect payment – RAVI KUMAR" }).click();
    await expect.poll(() => opened(page)).toHaveLength(1);
    const [toCustomer] = await opened(page);
    expect(toCustomer).toContain("https://wa.me/919876543210?text=Hello RAVI KUMAR,");
    expect(toCustomer).toMatch(/a payment of ₹999 is due since \d+ \w{3} \d{4}\./);

    // The list is for the day picked on the calendar: today's work and anything overdue.
    await planner.getByTestId(`planner-day-${today}`).click();
    await planner.getByTestId("planner-staff-whatsapp").click();
    const dialog = page.getByTestId("planner-staff-dialog");
    const rows = dialog.getByTestId("planner-staff-row");
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: "JAVED BHAI" })).toContainText("2 to do · 1 overdue");
    await expect(rows.filter({ hasText: "RAJU" })).toContainText("no mobile in Employee Master");
    await expect(dialog.getByRole("button", { name: "WhatsApp RAJU" })).toBeDisabled();
    await page.screenshot({ path: test.info().outputPath("planner-staff-whatsapp.png") });
    await dialog.getByRole("button", { name: "WhatsApp JAVED BHAI" }).click();
    await expect.poll(() => opened(page)).toHaveLength(2);
    const toStaff = (await opened(page))[1];
    expect(toStaff).toContain("https://wa.me/919822012345?text=Hello JAVED BHAI,");
    expect(toStaff).toContain("Your work for today");
    expect(toStaff).toMatch(/1\. Collect payment – RAVI KUMAR · ₹999 · overdue since/);
    expect(toStaff).toContain("2. Visit Mehta Shoes");
    await expect(dialog.getByRole("button", { name: "WhatsApp JAVED BHAI" })).toHaveText("Sent");
  });

  test("morning alert: today's and overdue work once a day, away from the planner", async ({ page, backend }) => {
    backend.addRows("employees", []).addRows("planner_entries", [
      row({ id: "m1", entry_date: yesterday, entry_type: "collection", title: "Collect payment – Gupta Footwear", amount: 18500 }),
      row({ id: "m2", entry_date: today, entry_type: "task", title: "Send samples to Mehta", priority: "high" }),
      row({ id: "m3", entry_date: tomorrow, entry_type: "task", title: "Not yet" }),
    ]);
    // The card is shown from 5 am only. On the real clock this test failed whenever it ran between
    // midnight and 5 am (CI at 03:53 UTC, 1 Dec 2026): hold the browser's clock at 10 am today.
    // Timers keep running, so the check 12 seconds after the app opens still fires.
    const tenAm = new Date();
    tenAm.setHours(10, 0, 0, 0);
    await page.clock.setFixedTime(tenAm);
    // Off by default (Dec 2026): this user turned it on in the planner.
    await page.addInitScript((k) => {
      if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify({ on: true, lastDay: null }));
    }, `ezzy-planner-morning:${E2E_ORG_ID}:${E2E_USER_ID}`);
    await page.goto(`/${E2E_ORG_SLUG}/settings`);
    const alert = page.getByTestId("planner-morning-alert");
    await expect(alert).toBeVisible({ timeout: 60_000 });
    await expect(alert.getByTestId("planner-morning-stats")).toContainText("Overdue 1");
    await expect(alert.getByTestId("planner-morning-stats")).toContainText("Today 1");
    await expect(alert.getByTestId("planner-morning-stats")).toContainText("To collect ₹18,500");
    const rows = alert.getByTestId("planner-morning-row");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText("Collect payment – Gupta Footwear");
    await expect(rows.nth(1)).toContainText("Send samples to Mehta");
    await page.screenshot({ path: test.info().outputPath("planner-morning-alert.png") });

    await alert.getByRole("button", { name: "Open planner" }).click();
    await expect(page).toHaveURL(new RegExp(`/${E2E_ORG_SLUG}/planner`));
    await expect(alert).toHaveCount(0);
    // Seen for today on this device.
    const stored = await page.evaluate((k) => localStorage.getItem(k), `ezzy-planner-morning:${E2E_ORG_ID}:${E2E_USER_ID}`);
    expect(JSON.parse(stored!)).toEqual({ on: true, lastDay: today });
  });

  test("morning alert is off until the user turns it on", async ({ page, backend }) => {
    backend.addRows("employees", []).addRows("planner_entries", [
      row({ id: "o1", entry_date: today, entry_type: "task", title: "Send samples to Mehta" }),
    ]);
    const tenAm = new Date();
    tenAm.setHours(10, 0, 0, 0);
    await page.clock.setFixedTime(tenAm);
    // A device that saw the card before this change still holds the old "off: false".
    await page.addInitScript((k) => localStorage.setItem(k, JSON.stringify({ off: false, lastDay: "2026-01-01" })), `ezzy-planner-morning:${E2E_ORG_ID}:${E2E_USER_ID}`);
    await page.goto(`/${E2E_ORG_SLUG}/settings`);
    await page.waitForTimeout(14_000);
    await expect(page.getByTestId("planner-morning-alert")).toHaveCount(0);
    await page.goto(`/${E2E_ORG_SLUG}/planner`);
    // On a cold load the page is drawn in the route outlet while its window-tab pane is made
    // ready in a hidden container (OrgLayout renderOwner outlet → tab-cache), so for a moment
    // there are two switches, one not shown. The one on screen is the user's.
    const toggle = page.getByTestId("planner-morning-switch").filter({ visible: true });
    await expect(toggle).toHaveText(/Morning alert off/);
    await toggle.click();
    await expect(toggle).toHaveText(/Morning alert on/);
  });

  test.describe("Field Sales", () => {
    test.use({ viewport: { width: 360, height: 760 } });

    test("My tasks: the salesman's work (overdue, today, coming up), Done, and a reminder of their own", async ({ page, backend }) => {
      // The morning card is covered above; keep it out of the way here.
      await page.addInitScript(([k, d]) => localStorage.setItem(k, JSON.stringify({ off: false, lastDay: d })), [
        `ezzy-planner-morning:${E2E_ORG_ID}:${E2E_USER_ID}`,
        today,
      ] as const);
      backend
        .addRows("employees", [{ id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "JAVED BHAI", field_sales_access: true, status: "active", deleted_at: null }])
        .addRows("customers", [{ id: "cust-1", organization_id: E2E_ORG_ID, customer_name: "RAVI KUMAR", phone: "9876543210", deleted_at: null }])
        .addRows("sale_orders", [])
        .addRows("planner_entries", [
          row({ id: "f1", entry_date: yesterday, entry_type: "collection", title: "Collect payment – RAVI KUMAR", customer_id: "cust-1", party_name: "RAVI KUMAR", amount: 999, assigned_employee_ids: ["e1"] }),
          row({ id: "f2", entry_date: today, entry_type: "task", title: "Visit Mehta Shoes", assigned_employee_ids: ["e1"] }),
          row({ id: "f3", entry_date: tomorrow, entry_type: "task", title: "Show new samples to Shah", assigned_employee_ids: ["e1"] }),
          row({ id: "f4", entry_date: today, entry_type: "task", title: "Someone else's work", assigned_employee_ids: ["e9"] }),
        ]);

      await page.goto(`/${E2E_ORG_SLUG}/salesman`);
      const home = page.getByTestId("fs-home-tasks");
      await expect(home).toContainText("1 today", { timeout: 60_000 });
      await expect(home).toContainText("1 overdue");
      await expect(home).not.toContainText("Someone else's work");
      await home.click();

      const tasks = page.getByTestId("fs-tasks");
      await expect(tasks.getByTestId("fs-tasks-overdue").getByTestId("fs-task")).toHaveCount(1);
      await expect(tasks.getByTestId("fs-tasks-overdue")).toContainText("RAVI KUMAR · ₹999");
      await expect(tasks.getByTestId("fs-tasks-today").getByTestId("fs-task")).toHaveCount(1);
      await expect(tasks.getByTestId("fs-tasks-coming-up")).toContainText("Show new samples to Shah");
      await expect(tasks).not.toContainText("Someone else's work");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: test.info().outputPath("field-sales-my-tasks.png") });

      await tasks.getByRole("button", { name: "Done Visit Mehta Shoes" }).click();
      await expect
        .poll(() => backend.calls.filter((c) => c.kind === "update" && c.name === "planner_entries").map((c) => c.body))
        .toContainEqual({ status: "done" });

      await page.getByTestId("fs-task-add").click();
      const sheet = page.getByTestId("fs-task-sheet");
      await sheet.getByLabel("What is to be done").fill("Call Shah about the old bill");
      await sheet.getByTestId("fs-task-save").click();
      await expect
        .poll(() => backend.calls.filter((c) => c.kind === "insert" && c.name === "planner_entries").length)
        .toBe(1);
      expect(backend.calls.find((c) => c.kind === "insert" && c.name === "planner_entries")!.body).toMatchObject({
        organization_id: E2E_ORG_ID,
        entry_type: "task",
        title: "Call Shah about the old bill",
        entry_date: today,
        assigned_employee_ids: ["e1"],
        status: "pending",
      });
    });
  });
});
