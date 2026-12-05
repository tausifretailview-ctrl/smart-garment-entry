import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * Field Sales (Dec 2026):
 *  - "Send outstanding on WhatsApp" did nothing for a customer without a mobile number;
 *  - the customer's ledger as a PDF, to download or send on WhatsApp;
 *  - a time on "Add reminder", and the reminder rings at that time;
 *  - Back from a bottom-bar tab returns to Field Sales Home, like the owner app.
 */
test.use({ viewport: { width: 360, height: 760 } });

const NOW = new Date("2026-12-05T12:00:00");
const TODAY = "2026-12-05";

const employee = {
  id: "e1",
  organization_id: E2E_ORG_ID,
  user_id: E2E_USER_ID,
  employee_name: "JAVED BHAI",
  field_sales_access: true,
  status: "active",
  deleted_at: null,
};
const customer = {
  id: "c1",
  organization_id: E2E_ORG_ID,
  customer_name: "SHOE WORLD LAXMI ROAD",
  phone: null,
  address: "Laxmi Road",
  email: null,
  opening_balance: 2000,
  deleted_at: null,
  status: "active",
};
const sale = {
  id: "s1",
  organization_id: E2E_ORG_ID,
  customer_id: "c1",
  sale_number: "INV/26-27/1",
  sale_date: "2026-12-01",
  created_at: "2026-12-01T09:52:00Z",
  net_amount: 45499,
  gross_amount: 45499,
  paid_amount: 5000,
  payment_status: "partial",
  discount_amount: 0,
  flat_discount_amount: 0,
  sale_return_adjust: 0,
  cash_amount: 5000,
  card_amount: 0,
  upi_amount: 0,
  deleted_at: null,
};

const plannerRow = (over: Record<string, unknown>) => ({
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
  assigned_employee_ids: ["e1"],
  done_at: null,
  deleted_at: null,
  created_at: "2026-12-01T10:00:00Z",
  ...over,
});

test("a customer without a mobile number: outstanding opens WhatsApp to pick the chat; ledger PDF downloads", async ({
  page,
  backend,
}) => {
  backend
    .addRows("employees", [employee])
    .addRows("customers", [customer])
    .addRows("sales", [sale])
    .addRows("sale_orders", [])
    .addRows("voucher_entries", [])
    .addRows("sale_returns", []);
  await page
    .context()
    .route("https://wa.me/**", (route) =>
      route.fulfill({
        body: "<html>WhatsApp</html>",
        contentType: "text/html",
      }),
    );

  await page.goto(`/${E2E_ORG_SLUG}/salesman/customer/c1`);
  const account = page.getByTestId("fs-customer-account");
  await expect(account.getByText("SHOE WORLD LAXMI ROAD").first()).toBeVisible({
    timeout: 60_000,
  });

  const send = account.getByTestId("fs-send-outstanding");
  await expect(send).toBeEnabled();
  const [wa] = await Promise.all([
    page.context().waitForEvent("page"),
    send.click(),
  ]);
  const url = new URL(wa.url());
  expect(url.hostname).toBe("wa.me");
  expect(url.pathname).toBe("/"); // no number: WhatsApp asks which chat
  expect(url.searchParams.get("text")).toContain("INV/26-27/1");
  await wa.close();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    account.getByTestId("fs-ledger-pdf").click(),
  ]);
  expect(download.suggestedFilename()).toMatch(
    /^Ledger-SHOE_WORLD_LAXMI_ROAD-\d{2}[A-Za-z]{3}\d{4}\.pdf$/,
  );
  const path = await download.path();
  const { readFileSync } = await import("node:fs");
  expect(readFileSync(path!).subarray(0, 5).toString()).toBe("%PDF-");
  await page.screenshot({
    path: test.info().outputPath("field-sales-account-pdf.png"),
  });
});

test("Add reminder with a time saves the time; a reminder that is due rings in the app", async ({
  page,
  backend,
}) => {
  await page.clock.setFixedTime(NOW);
  await page.addInitScript(
    ([k, d]) =>
      localStorage.setItem(k, JSON.stringify({ off: false, lastDay: d })),
    [`ezzy-planner-morning:${E2E_ORG_ID}:${E2E_USER_ID}`, TODAY] as const,
  );
  backend
    .addRows("employees", [employee])
    .addRows("customers", [])
    .addRows("sale_orders", [])
    .addRows("planner_entries", [
      plannerRow({
        id: "r1",
        entry_date: TODAY,
        entry_time: "11:58:00",
        entry_type: "task",
        title: "Visit Mehta Shoes",
        party_name: "MEHTA SHOES",
      }),
      plannerRow({
        id: "r2",
        entry_date: TODAY,
        entry_time: "18:00:00",
        entry_type: "task",
        title: "Evening call",
      }),
    ])
    .keepInserts("planner_entries");

  await page.goto(`/${E2E_ORG_SLUG}/salesman/tasks`);
  await expect(page.getByTestId("fs-tasks")).toBeVisible({ timeout: 60_000 });
  // 11:58 has come: the alarm card shows; 6 PM has not.
  const ring = page
    .locator("[data-sonner-toast]")
    .filter({ hasText: "⏰ Visit Mehta Shoes" });
  await expect(ring).toBeVisible({ timeout: 20_000 });
  await expect(ring).toContainText("MEHTA SHOES · 11:58 AM");
  await expect(
    page.locator("[data-sonner-toast]").filter({ hasText: "Evening call" }),
  ).toHaveCount(0);
  await page.screenshot({
    path: test.info().outputPath("field-sales-reminder-ring.png"),
  });

  await page.getByTestId("fs-task-add").click();
  const sheet = page.getByTestId("fs-task-sheet");
  await sheet.getByLabel("What is to be done").fill("Collect cheque from Shah");
  await sheet.getByTestId("fs-task-time").fill("10:00");
  await expect(sheet.getByTestId("fs-task-time-hint")).toHaveText(
    "This time has already passed today",
  );
  await sheet.getByTestId("fs-task-time").fill("16:30");
  await expect(sheet.getByTestId("fs-task-time-hint")).toHaveText(
    "You will get a notification Today 4:30 PM",
  );
  await page.screenshot({
    path: test.info().outputPath("field-sales-reminder-time.png"),
  });
  await sheet.getByTestId("fs-task-save").click();

  await expect
    .poll(
      () =>
        backend.calls.filter(
          (c) => c.kind === "insert" && c.name === "planner_entries",
        ).length,
    )
    .toBe(1);
  const insert = backend.calls.find(
    (c) => c.kind === "insert" && c.name === "planner_entries",
  )!;
  const row = (
    Array.isArray(insert.body) ? insert.body[0] : insert.body
  ) as Record<string, unknown>;
  expect(row).toMatchObject({
    title: "Collect cheque from Shah",
    entry_date: TODAY,
    entry_time: "16:30",
    assigned_employee_ids: ["e1"],
  });
  await expect(page.getByText(/Reminder set for Today 4:30 PM/)).toBeVisible();
});

test.describe("phone Back", () => {
  // A phone (touch screen): pop-ups take a Back step only there.
  test.use({ hasTouch: true, isMobile: true });

  test("phone Back closes the reminder sheet, and from any bottom-bar tab returns to Field Sales Home", async ({
    page,
    backend,
  }) => {
    backend
      .addRows("employees", [employee])
      .addRows("customers", [])
      .addRows("sale_orders", [])
      .addRows("planner_entries", []);
    await page.goto(`/${E2E_ORG_SLUG}/salesman`);
    await expect(page.getByTestId("fs-home")).toBeVisible({ timeout: 60_000 });

    await page.getByTestId("fs-tab-customers").click();
    await expect(page).toHaveURL(
      new RegExp(`/${E2E_ORG_SLUG}/salesman/customers$`),
    );
    await page.getByTestId("fs-tab-orders").click();
    await expect(page).toHaveURL(
      new RegExp(`/${E2E_ORG_SLUG}/salesman/orders$`),
    );
    await page.getByTestId("fs-tab-outstanding").click();
    await expect(page).toHaveURL(
      new RegExp(`/${E2E_ORG_SLUG}/salesman/outstanding$`),
    );
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/${E2E_ORG_SLUG}/salesman$`));
    await expect(page.getByTestId("fs-home")).toBeVisible();

    await page.goto(`/${E2E_ORG_SLUG}/salesman/tasks`);
    await page.getByTestId("fs-task-add").click();
    await expect(page.getByTestId("fs-task-sheet")).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId("fs-task-sheet")).toHaveCount(0);
    await expect(page).toHaveURL(
      new RegExp(`/${E2E_ORG_SLUG}/salesman/tasks$`),
    );
  });
});
