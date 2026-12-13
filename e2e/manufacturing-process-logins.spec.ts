import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID, type MockBackend } from "./support/mockBackend";

/**
 * Manufacturing process logins (Dec 2026): the owner sees every lot against every process on
 * one tab; a staff login made in Employee Master opens only the Production app, sees only the
 * processes ticked for it, and gets the lot screen without rates, cost or owner actions.
 */

const CUT = "s-cut";
const ST = "s-stitch";
const EM = "s-emb";
const IR = "s-iron";

const stage = (id: string, name: string, sequence: number, extra: Record<string, unknown> = {}) => ({
  id, organization_id: E2E_ORG_ID, name, sequence, work_type: "both", default_rate: 12, allowed_days: 5,
  allowed_wastage_percent: null, notes: null, active: true, is_cutting: false, created_at: "2026-12-01T00:00:00Z", ...extra,
});

const size = (id: string, planned: number, cut: number, finished: number) => ({
  id, variant_id: `v-${id}`, planned_qty: planned, cut_qty: cut, finished_qty: finished, sort_order: 0,
  variant: { size: "M", color: "Navy", barcode: `900${id}` },
});

const lot = (id: string, lotNo: string, status: string, stageIds: string[], sizes: unknown[], createdAt: string) => ({
  id, organization_id: E2E_ORG_ID, lot_no: lotNo, lot_date: "2026-12-10", design_id: null, finished_product_id: "p-kurti",
  stage_ids: stageIds, status, end_bits_action: "wastage", cutting_worker_type: null, cutting_employee_id: null,
  cutting_supplier_id: null, cutting_worker_name: null, cutting_rate: 8, cut_at: status === "open" ? null : "2026-12-11T05:00:00Z",
  finished_at: null, notes: null, created_at: createdAt,
  product: { product_name: `Kurti ${lotNo}`, image_url: null }, design: null, sizes,
});

const card = (id: string, lotId: string, stageId: string, sent: number, good: number, status: "open" | "closed") => ({
  id, organization_id: E2E_ORG_ID, lot_id: lotId, stage_id: stageId, worker_type: "employee", employee_id: "e-own",
  supplier_id: null, worker_name: "SUNITA", sent_qty: sent, rate: 12, sent_date: "2026-12-11", due_date: "2099-01-01",
  status, closed_short_qty: 0, notes: null, created_at: "2026-12-11T06:00:00Z",
  receipts: good ? [{ id: `r-${id}`, good_qty: good, rejected_qty: 0, wasted_qty: 0, reason: null, received_date: "2026-12-12" }] : [],
  lot: { lot_no: "LOT-0002", status: "cut", product: { product_name: "Kurti LOT-0002" } },
});

/** A shop with Manufacturer ERP on: one new lot, one lot in work, one finished and part packed. */
function factory(backend: MockBackend) {
  backend.tables.organizations[0].enabled_features = ["manufacturer_erp"];
  backend.tables.settings[0].product_settings = { manufacturer_erp: { enabled: true } };
  backend
    .addRows("mfg_stages", [
      stage(CUT, "Cutting", 1, { is_cutting: true }),
      stage(ST, "Stitching", 2),
      stage(EM, "Embroidery", 3),
      stage(IR, "Ironing", 4),
    ])
    .addRows("mfg_lots", [
      lot("l-3", "LOT-0003", "open", [ST, IR], [size("31", 36, 0, 0)], "2026-12-12T00:00:00Z"),
      lot("l-2", "LOT-0002", "cut", [ST, EM, IR], [size("21", 30, 30, 0)], "2026-12-11T00:00:00Z"),
      lot("l-1", "LOT-0001", "finished", [ST, IR], [size("11", 40, 40, 40)], "2026-12-10T00:00:00Z"),
    ])
    .addRows("mfg_job_cards", [
      card("c-st", "l-2", ST, 30, 30, "closed"),
      card("c-em", "l-2", EM, 30, 18, "open"),
    ])
    .addRows("mfg_packings", [
      {
        id: "pk-1", organization_id: E2E_ORG_ID, lot_id: "l-1", packing_no: "PCK-0001", packed_date: "2026-12-12",
        warehouse_location: "Rack A", cartons: 2, packed_by: "IMRAN", status: "packed", dispatched_at: null, dispatch_note: null,
        notes: null, created_at: "2026-12-12T00:00:00Z", items: [{ id: "pi-1", variant_id: "v-11", qty: 25, variant: { size: "M", color: "Navy", barcode: "90011" } }],
        lot: { lot_no: "LOT-0001", product: { product_name: "Kurti LOT-0001", image_url: null } },
      },
    ])
    .addRows("employees", [
      {
        id: "e-own", organization_id: E2E_ORG_ID, employee_name: "SUNITA", phone: "9876500001", status: "active", deleted_at: null,
        user_id: E2E_USER_ID, field_sales_access: false, mfg_app_access: true, mfg_processes: { stages: [EM, IR] }, created_at: "2026-12-01T00:00:00Z",
      },
    ]);
}

/** The signed-in login becomes an ordinary staff login (not owner / manager). */
function asStaff(backend: MockBackend) {
  backend.tables.organization_members[0].role = "user";
  backend.tables.user_roles[0].role = "user";
}

test("owner: one tab shows every lot at every process, and a click opens the lot", async ({ page, backend }) => {
  factory(backend);
  await page.goto(`/${E2E_ORG_SLUG}/manufacturing`);
  await page.getByRole("tab", { name: "All lots process" }).click({ timeout: 60_000 });
  const board = page.getByTestId("mfg-process-board");
  await expect(board.getByTestId("mfg-board-row")).toHaveCount(3); // the finished lot still has pieces to pack

  const row = (lotNo: string) => board.getByTestId("mfg-board-row").filter({ hasText: lotNo });
  await expect(row("LOT-0003")).toContainText("Waiting 36"); // cutting not done
  await expect(row("LOT-0002")).toContainText("In work 12"); // embroidery: 12 with the worker
  await expect(row("LOT-0002")).toContainText("Waiting 18"); // ironing: 18 came from embroidery
  await expect(row("LOT-0001")).toContainText("Waiting 15"); // packing: 40 ready, 25 packed
  for (const head of ["Cutting", "Stitching", "Embroidery", "Ironing", "Product ready", "Packing", "Dispatch"]) {
    await expect(board.getByRole("columnheader", { name: head, exact: true })).toBeVisible();
  }

  await row("LOT-0002").click();
  await expect(page.getByRole("heading", { name: "LOT-0002" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Rate" }).first()).toBeVisible(); // the owner keeps rates
});

test("staff login: lands on the Production app, sees only its processes, no rates or owner actions", async ({ page, backend }) => {
  factory(backend);
  asStaff(backend);
  backend.keepInserts("mfg_job_cards");

  // The rest of the software sends a Production-only login to its own page.
  await page.goto(`/${E2E_ORG_SLUG}`);
  await expect(page).toHaveURL(new RegExp(`/${E2E_ORG_SLUG}/production$`), { timeout: 60_000 });
  const app = page.getByTestId("production-app");
  await expect(app).toContainText("SUNITA");
  await expect(app.getByTestId("production-process")).toHaveText([/Embroidery/, /Ironing/]);
  await expect(page.getByRole("link", { name: /POS|Dashboard/ })).toHaveCount(0); // no shop menus

  // Embroidery: nothing waiting, 12 pieces with the worker.
  await expect(app.getByText("No lot is waiting for Embroidery.")).toBeVisible();
  await app.getByRole("button", { name: /In work/ }).click();
  await expect(app.getByTestId("production-lot")).toContainText("LOT-0002");
  await expect(app.getByTestId("production-lot")).toContainText("12 pcs with workers");

  // Ironing: 18 pieces are waiting.
  await app.getByTestId("production-process").filter({ hasText: "Ironing" }).click();
  await expect(app.getByTestId("production-lot")).toContainText("18 pcs waiting");
  await app.getByTestId("production-lot").click();

  await expect(page.getByRole("heading", { name: "LOT-0002" })).toBeVisible();
  await expect(app.getByText("2. Embroidery")).toBeVisible();
  await expect(app.getByText("3. Ironing")).toBeVisible();
  await expect(app.getByText("1. Stitching")).toHaveCount(0); // not this login's process
  await expect(app.getByRole("columnheader", { name: "Rate" })).toHaveCount(0);
  await expect(app.getByRole("button", { name: "Close short" })).toHaveCount(0);
  await expect(app.getByRole("button", { name: "Cancel lot" })).toHaveCount(0);
  await expect(app.getByText("Save cutting")).toHaveCount(0);
  await expect(app.getByText("Cost per piece")).toHaveCount(0);

  // Send the waiting pieces to ironing: no rate box, the stage rate is saved by itself.
  await app.getByRole("button", { name: "Send", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Send to Ironing");
  await expect(dialog.getByLabel(/Rate per piece/)).toHaveCount(0);
  await dialog.getByRole("button", { name: "Send pieces" }).click();
  await expect.poll(() => backend.calls.find((c) => c.kind === "insert" && c.name === "mfg_job_cards")?.body).toMatchObject({
    stage_id: IR, lot_id: "l-2", sent_qty: 18, rate: 12, employee_id: "e-own", worker_name: "SUNITA",
  });
});

test("a staff login without the Production app keeps the shop's own screens", async ({ page, backend }) => {
  factory(backend);
  asStaff(backend);
  backend.tables.employees[0].mfg_app_access = false;
  await page.goto(`/${E2E_ORG_SLUG}`);
  await page.waitForTimeout(3000);
  await expect(page).not.toHaveURL(/\/production/);
  await page.goto(`/${E2E_ORG_SLUG}/production`);
  await expect(page.getByText("No process is given to this login")).toBeVisible({ timeout: 60_000 });
});

test("Production app login page signs in with the mobile number", async ({ page, backend }) => {
  factory(backend);
  asStaff(backend);
  await page.addInitScript(() => {
    if (sessionStorage.getItem("e2e-signed-out")) return;
    sessionStorage.setItem("e2e-signed-out", "1");
    localStorage.removeItem("sb-e2e-mock-auth-token");
  });
  const signIns: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/auth/v1/token") && req.method() === "POST") signIns.push(req.postData() || "");
  });
  // Signed out on the app's address: its own login page, not the shop login.
  await page.goto(`/${E2E_ORG_SLUG}/production`);
  await expect(page).toHaveURL(new RegExp(`/${E2E_ORG_SLUG}/production-login$`), { timeout: 60_000 });
  await expect(page.getByTestId("production-login")).toContainText("E2E Demo Shop");
  await page.getByPlaceholder("Mobile number or email").fill("98765 00001");
  await page.locator("#production_password").fill("sunita1");
  await page.locator("form button[type=submit]").click();
  await expect.poll(() => signIns.find((b) => b.includes("fieldsales.ezzy.shop")) ?? "").toContain(
    `"email":"9876500001.${E2E_ORG_SLUG}@fieldsales.ezzy.shop"`,
  );
  await expect(page).toHaveURL(new RegExp(`/${E2E_ORG_SLUG}/production$`), { timeout: 30_000 });
  await expect(page.getByTestId("production-app")).toContainText("SUNITA");
});

test("Employee Master: Production App Access saves the ticked processes", async ({ page, backend }) => {
  factory(backend);
  backend.tables.employees.length = 0;
  await page.route("**/functions/v1/get-users", (route) =>
    route.fulfill({ json: { users: [{ id: "u-imran", email: `9876500002.${E2E_ORG_SLUG}@fieldsales.ezzy.shop`, role: "user" }] } }),
  );
  // The mobile-number login made earlier for this employee is a member of the shop.
  backend.addRows("organization_members", [{ id: "m-imran", organization_id: E2E_ORG_ID, user_id: "u-imran", role: "user" }]);
  backend.keepInserts("employees");

  await page.goto(`/${E2E_ORG_SLUG}/employees`);
  await page.getByRole("button", { name: "Add Employee" }).click({ timeout: 60_000 });
  const dialog = page.getByRole("dialog");
  await dialog.locator("#employee_name").fill("IMRAN");
  await dialog.locator("#phone").fill("9876500002");
  await dialog.locator("#mfg_app_access").click();

  const box = dialog.getByTestId("employee-production-processes");
  await expect(box.locator("label")).toContainText(["Cutting", "Stitching", "Embroidery", "Ironing", "Product ready", "Packing & dispatch"]);
  // No process ticked and no login yet: both are asked for.
  await dialog.getByRole("button", { name: "Create Employee" }).click();
  // An error is shown as a pop-up that has to be closed.
  const alert = page.getByRole("alertdialog");
  await expect(alert).toContainText("Tick at least one process");
  await alert.getByRole("button").first().click();
  await expect(alert).toBeHidden();
  await box.getByText("Ironing", { exact: true }).click();
  await box.getByText("Packing & dispatch", { exact: true }).click();
  await dialog.getByTestId("employee-link-mobile-login").click(); // the mobile number already has a login

  await dialog.getByRole("button", { name: "Create Employee" }).click();
  await expect(page.getByText("Employee created successfully").first()).toBeVisible();
  const insert = backend.calls.find((c) => c.kind === "insert" && c.name === "employees");
  const row = (Array.isArray(insert?.body) ? insert?.body[0] : insert?.body) as Record<string, unknown>;
  expect(row).toMatchObject({
    employee_name: "IMRAN",
    user_id: "u-imran",
    field_sales_access: false,
    mfg_app_access: true,
    mfg_processes: { cutting: false, stages: [IR], finish: false, packing: true, only: true },
  });
});

test("Employee Master: an employee without the Production app saves without the new columns", async ({ page, backend }) => {
  factory(backend);
  backend.tables.employees.length = 0;
  await page.route("**/functions/v1/get-users", (route) => route.fulfill({ json: { users: [] } }));
  await page.goto(`/${E2E_ORG_SLUG}/employees`);
  await page.getByRole("button", { name: "Add Employee" }).click({ timeout: 60_000 });
  const dialog = page.getByRole("dialog");
  await dialog.locator("#employee_name").fill("OFFICE BOY");
  await dialog.getByRole("button", { name: "Create Employee" }).click();
  await expect(page.getByText("Employee created successfully").first()).toBeVisible();
  const insert = backend.calls.find((c) => c.kind === "insert" && c.name === "employees");
  const row = (Array.isArray(insert?.body) ? insert?.body[0] : insert?.body) as Record<string, unknown>;
  expect(row).not.toHaveProperty("mfg_app_access"); // a shop that has not run SQL 179 can still save
  expect(row).not.toHaveProperty("mfg_processes");
});
