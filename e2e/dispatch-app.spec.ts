import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID, type MockBackend } from "./support/mockBackend";

/**
 * Dispatch app (Dec 2026, SQL 201): the phone app of the staff who pack and dispatch.
 * A login with "Dispatch App Access" in Employee Master lands on /{shop}/dispatch-app, sees the
 * billed orders waiting, packs, starts dispatch in its own name and marks delivered; every save
 * goes through dispatch_app_save. A new order waiting rings and is marked NEW.
 */
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });

const SHOTS = process.env.DISPATCH_APP_SHOTS;
const shot = async (page: import("@playwright/test").Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

const base = {
  organization_id: E2E_ORG_ID, customer_id: null, deleted_at: null, customer_accepted: true, acceptance_status: "accepted",
  salesman: "RAJU", status: "invoiced", dispatch_staff: null, dispatch_started_at: null, delivered_at: null, dispatch_details: null,
  net_amount: 18450, invoiced_sale_id: null,
};
const order = (id: string, no: string, date: string, customer: string, qty: number[], extra: Record<string, unknown> = {}) => ({
  ...base, id, order_number: no, order_date: date, customer_name: customer, customer_phone: "9820567827",
  dispatch_status: "pending", created_at: `${date}T09:00:00Z`, sale_order_items: qty.map((order_qty) => ({ order_qty })), ...extra,
});
const lines = [
  { id: "l1", order_id: "so-1", product_name: "MR50 SPORTS SHOE", color: "BLACK", size: "8", barcode: "200001", order_qty: 12, created_at: "2026-12-18T09:00:00Z" },
  { id: "l2", order_id: "so-1", product_name: "MR50 SPORTS SHOE", color: "BLACK", size: "9", barcode: "200002", order_qty: 6, created_at: "2026-12-18T09:00:01Z" },
  { id: "l3", order_id: "so-1", product_name: "CAMPUS RUNNER", color: "NAVY", size: "7", barcode: "200010", order_qty: 6, created_at: "2026-12-18T09:00:02Z" },
];

function shop(backend: MockBackend) {
  backend.honourInFilters("sale_orders");
  backend
    .addRows("sale_orders", [
      order("so-1", "SO/26-27/31", "2026-12-18", "MILAN SHOES", [12, 6, 6], { invoiced_sale_number: "INV/26-27/88" }),
      order("so-4", "SO/26-27/34", "2026-12-19", "KS FOOTWEAR", [30]),
      order("so-3", "SO/26-27/32", "2026-12-19", "NOT BILLED", [1], { status: "pending" }),
      order("so-2", "SO/26-27/30", "2026-12-17", "STEP IN", [10], {
        dispatch_status: "in_process", dispatch_staff: "SURESH", dispatch_started_at: "2026-12-18T10:00:00Z",
      }),
    ])
    .addRows("sale_order_items", lines)
    .addRows("employees", [
      {
        id: "e-imran", organization_id: E2E_ORG_ID, employee_name: "IMRAN", phone: "9876500002", status: "active", deleted_at: null,
        user_id: E2E_USER_ID, field_sales_access: false, dispatch_app_access: true, dispatch_app_only: true, created_at: "2026-12-01T00:00:00Z",
      },
    ]);
  // What the database function does to the row.
  backend.onRpc("dispatch_app_save", (args) => {
    const row = backend.tables.sale_orders.find((r) => r.id === args.p_id);
    if (!row) return { ok: false };
    const data = (args.p_data ?? {}) as Record<string, unknown>;
    if (args.p_action === "pack") row.dispatch_details = { ...data, packed_at: "2026-12-20T05:00:00.000Z", packed_by: "IMRAN" };
    if (args.p_action === "start") Object.assign(row, { dispatch_status: "in_process", dispatch_staff: data.staff, dispatch_started_at: "2026-12-20T05:10:00Z" });
    if (args.p_action === "delivered") Object.assign(row, { dispatch_status: "delivered", delivered_at: "2026-12-20T07:00:00Z" });
    return { ok: true };
  });
}

function asStaff(backend: MockBackend) {
  backend.tables.organization_members[0].role = "user";
  backend.tables.user_roles[0].role = "user";
}

test("staff login: lands on the Dispatch app, packs, starts dispatch, delivers; a new order rings", async ({ page, backend }) => {
  shop(backend);
  asStaff(backend);

  // The rest of the software sends a Dispatch-only login to its own app.
  await page.goto(`/${E2E_ORG_SLUG}`);
  await expect(page).toHaveURL(new RegExp(`/${E2E_ORG_SLUG}/dispatch-app$`), { timeout: 60_000 });
  const app = page.getByTestId("dispatch-app");
  // Header: the shop (tap to change shop), then the staff's name (Dec 28).
  await expect(app.getByTestId("dispatch-app-name")).toHaveText("E2E Demo Shop");
  await expect(app).toContainText("Dispatch · IMRAN");
  await expect(page.getByRole("link", { name: /POS|Dashboard/ })).toHaveCount(0); // no shop menus

  // Pending: the two billed orders and the order accepted but not billed yet (Dec 22), pieces
  // and bill number, no amounts.
  const cards = app.getByTestId("dispatch-app-card");
  await expect(cards).toHaveCount(3);
  const milan = cards.filter({ hasText: "MILAN SHOES" });
  await expect(milan).toContainText("24 pcs");
  await expect(milan).toContainText("Bill INV/26-27/88");
  await expect(cards.filter({ hasText: "NOT BILLED" }).getByTestId("dispatch-app-unbilled")).toHaveText("Bill not made");
  await expect(milan.getByTestId("dispatch-app-unbilled")).toHaveCount(0);
  await expect(app).not.toContainText("₹");
  await expect(app.getByTestId("dispatch-app-tab-pending")).toContainText("3");
  await expect(app.getByTestId("dispatch-app-tab-in_process")).toContainText("1");
  await expect(app.getByTestId("dispatch-app-new")).toHaveCount(0); // the first look never rings
  await shot(page, "1_pending");

  // Open the order: items to tick off.
  await milan.getByRole("button", { name: "Open SO/26-27/31" }).click();
  const sheet = page.getByTestId("dispatch-app-order");
  await expect(sheet.getByTestId("dispatch-app-items").getByRole("checkbox")).toHaveCount(3);
  await sheet.getByRole("checkbox").first().click();
  await expect(sheet.getByTestId("dispatch-app-checked")).toHaveText("1 of 3 checked · 24 pcs");
  await shot(page, "2_order_items");

  // Pack: cartons with the + button, bundles typed.
  await sheet.getByTestId("dispatch-app-order-primary").click();
  const pack = page.getByTestId("dispatch-app-pack");
  await pack.getByTestId("dispatch-app-pack-save").click();
  await expect(pack.getByRole("alert")).toHaveText("Enter the number of cartons or bundles");
  await pack.getByRole("button", { name: "More Cartons" }).click();
  await pack.getByRole("button", { name: "More Cartons" }).click();
  await pack.getByRole("textbox", { name: "Bundles" }).fill("1");
  await pack.getByLabel("Note").fill("1 loose bundle");
  await shot(page, "3_pack");
  await pack.getByTestId("dispatch-app-pack-save").click();
  await expect.poll(() => backend.rpcCalls("dispatch_app_save").at(-1)).toMatchObject({
    p_org: E2E_ORG_ID, p_kind: "order", p_id: "so-1", p_action: "pack",
    p_data: { cartons: 2, rolls: 1, packing_note: "1 loose bundle" },
  });

  // It moved to Packed; Start dispatch saves in the staff's own name, with no question.
  await expect(app.getByTestId("dispatch-app-tab-packing")).toHaveAttribute("aria-selected", "true");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("MILAN SHOES");
  await cards.getByTestId("dispatch-app-primary").click();
  await expect.poll(() => backend.rpcCalls("dispatch_app_save").at(-1)).toMatchObject({ p_id: "so-1", p_action: "start", p_data: { staff: "IMRAN" } });

  // On the way: both parcels; the packing shows on the order; then Delivered.
  await expect(app.getByTestId("dispatch-app-tab-in_process")).toHaveAttribute("aria-selected", "true");
  await expect(cards).toHaveCount(2);
  await expect(cards.filter({ hasText: "MILAN SHOES" })).toContainText("With IMRAN");
  await shot(page, "4_on_the_way");
  await cards.filter({ hasText: "MILAN SHOES" }).getByTestId("dispatch-app-primary").click();
  await expect.poll(() => backend.rpcCalls("dispatch_app_save").at(-1)).toMatchObject({ p_id: "so-1", p_action: "delivered" });
  await expect(cards).toHaveCount(1);
  await app.getByTestId("dispatch-app-tab-delivered").click();
  await expect(cards).toContainText("MILAN SHOES");
  await expect(cards).toContainText("Delivered");

  // A new billed order arrives: the phone says so and marks it NEW until it is opened.
  backend.addRows("sale_orders", [order("so-9", "SO/26-27/40", "2026-12-20", "ELLA NOOR", [15])]);
  await app.getByRole("button", { name: "Refresh" }).click();
  const alert = app.getByTestId("dispatch-app-alert");
  await expect(alert).toContainText("New order to dispatch");
  await expect(alert).toContainText("SO/26-27/40 · ELLA NOOR · 15 pcs");
  await expect(app.getByTestId("dispatch-app-bell")).toContainText("1");
  await shot(page, "5_new_order_alert");
  await alert.getByRole("button", { name: "View" }).click();
  await expect(app.getByTestId("dispatch-app-tab-pending")).toHaveAttribute("aria-selected", "true");
  await expect(app.getByTestId("dispatch-app-new")).toHaveCount(1);
  await cards.filter({ hasText: "ELLA NOOR" }).getByRole("button", { name: "Open SO/26-27/40" }).click();
  await page.keyboard.press("Escape");
  await expect(app.getByTestId("dispatch-app-new")).toHaveCount(0);
});

test("a staff login without Dispatch App Access keeps the shop's screens and cannot open the app", async ({ page, backend }) => {
  shop(backend);
  asStaff(backend);
  backend.tables.employees[0].dispatch_app_access = false;
  await page.goto(`/${E2E_ORG_SLUG}/dispatch-app`);
  await expect(page.getByText("Dispatch app is not turned on for this login")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("dispatch-app")).toHaveCount(0);
});

test("owner: opens the app as owner view and is asked who takes the parcel", async ({ page, backend }) => {
  shop(backend);
  backend.tables.sale_orders[1].dispatch_details = { cartons: 3, packed_at: "2026-12-19T12:00:00.000Z" };
  await page.goto(`/${E2E_ORG_SLUG}/dispatch-app`);
  const app = page.getByTestId("dispatch-app");
  await expect(app).toContainText("Owner view", { timeout: 60_000 });
  await app.getByTestId("dispatch-app-tab-packing").click();
  await app.getByTestId("dispatch-app-primary").click();
  await page.getByLabel("Dispatch staff").fill("SURESH");
  await page.getByRole("button", { name: "Start dispatch" }).last().click();
  await expect.poll(() => backend.rpcCalls("dispatch_app_save").at(-1)).toMatchObject({ p_id: "so-4", p_action: "start", p_data: { staff: "SURESH" } });
});

test("Employee Master: Dispatch App Access is saved with the login", async ({ page, backend }) => {
  await page.route("**/functions/v1/get-users", (route) => route.fulfill({ json: { users: [] } }));
  await page.route("**/functions/v1/create-org-user", (route) =>
    route.fulfill({ json: { success: true, user: { id: "u-imran", email: "x", role: "user" } } }),
  );
  backend.keepInserts("employees");
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/employees`);
  await page.getByRole("button", { name: "Add Employee" }).click({ timeout: 60_000 });
  const dialog = page.getByRole("dialog");
  await dialog.locator("#employee_name").fill("IMRAN");
  await dialog.locator("#phone").fill("9876500002");
  await dialog.locator("#dispatch_app_access").click();
  await expect(dialog.getByTestId("employee-dispatch-options")).toContainText("This login opens only the Dispatch app");
  await dialog.locator("#field_sales_password").fill("imran123");
  await dialog.getByTestId("employee-create-mobile-login").click();
  await expect(dialog.getByTestId("employee-dispatch-options")).toContainText(`/${E2E_ORG_SLUG}/dispatch-app`);
  await shot(page, "6_employee_master");
  await dialog.getByRole("button", { name: /Create Employee/ }).click();
  await expect.poll(() => backend.calls.find((c) => c.kind === "insert" && c.name === "employees")?.body).toMatchObject([
    { employee_name: "IMRAN", user_id: "u-imran", dispatch_app_access: true, dispatch_app_only: true },
  ]);
});

test("login page: green Dispatch login with the mobile number, for this shop", async ({ page, backend }) => {
  shop(backend);
  asStaff(backend);
  backend.tables.employees[0].dispatch_app_access = false; // signed in, but not a Dispatch login: the page stays
  await page.goto(`/${E2E_ORG_SLUG}/dispatch-app-login`);
  const login = page.getByTestId("dispatch-app-login");
  await expect(login.getByRole("heading", { name: "Dispatch" })).toBeVisible({ timeout: 60_000 });
  await expect(login.getByLabel("Mobile number or email")).toBeVisible();
  await expect(login.getByRole("button", { name: /Sign In/ })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => fetch(document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!.href).then((r) => r.json()).then((m) => m.short_name)))
    .toBe("Dispatch");
  await shot(page, "0_login");
});

test("Dispatch Android app start link (?app=dispatch): the shop's address opens the Dispatch app, also for the owner", async ({ page, backend }) => {
  shop(backend);
  await page.goto(`/${E2E_ORG_SLUG}?app=dispatch`);
  await expect(page).toHaveURL(new RegExp(`/${E2E_ORG_SLUG}/dispatch-app$`), { timeout: 60_000 });
  await expect(page.getByTestId("dispatch-app")).toContainText("Owner view");
  // The office Dispatch screen is still reachable from the menu.
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "Office Dispatch screen" }).click();
  await expect(page).toHaveURL(new RegExp(`/${E2E_ORG_SLUG}/dispatch$`));
});
