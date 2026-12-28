import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Employee, Customer and Supplier masters (Dec 2026): full page like the Sale Order dashboard.
 * No blue menu bar / window tabs and no "Back to Dashboard" row; a column that is blank in every
 * row (e.g. Opening Bal. with no balances) is hidden, and comes back once a row has a value.
 */

// Pictures for the project files: SHOT_DIR=/some/dir npx playwright test <this file>
const SHOT_DIR = process.env.SHOT_DIR;
if (SHOT_DIR) test.use({ deviceScaleFactor: 2 });
const shot = async (page: import("@playwright/test").Page, name: string) => {
  if (SHOT_DIR) await page.screenshot({ path: `${SHOT_DIR}/${name}.png` });
};

const employee = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, organization_id: E2E_ORG_ID, employee_name: name, designation: null, phone: null, email: null,
  status: "active", deleted_at: null, user_id: null, field_sales_access: false, dispatch_app_access: false,
  mfg_app_access: false, commission_percent: 1, joining_date: null, created_at: `2026-12-0${id.length}T00:00:00Z`, ...extra,
});

const customer = (n: number, name: string, extra: Record<string, unknown> = {}) => ({
  id: `c-${n}`, organization_id: E2E_ORG_ID, customer_name: name, phone: `98200${String(10000 + n)}`,
  email: null, address: null, gst_number: null, opening_balance: 0, discount_percent: 0, points_balance: 0,
  deleted_at: null, created_at: `2026-11-${String(10 + n).padStart(2, "0")}T00:00:00Z`, ...extra,
});

const supplier = (n: number, name: string, extra: Record<string, unknown> = {}) => ({
  id: `s-${n}`, organization_id: E2E_ORG_ID, supplier_name: name, contact_person: null, phone: `98700${String(10000 + n)}`,
  email: null, gst_number: null, supplier_code: null, opening_balance: 0, deleted_at: null,
  created_at: `2026-11-${String(10 + n).padStart(2, "0")}T00:00:00Z`, ...extra,
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("sidebar_locked", "false"));
});

async function headers(page: import("@playwright/test").Page) {
  const texts = await page.locator(".erp-desktop-table thead th").allInnerTexts();
  return texts.map((t) => t.trim().toUpperCase());
}

test("Employee Master: full page, blank columns hidden", async ({ page, backend }) => {
  backend.addRows("employees", [
    employee("e1", "AAMAN", { phone: "9527465086", field_sales_access: true }),
    employee("e22", "RAHUL", { designation: "AGENT" }),
    employee("e333", "SUNITA", { designation: "FINISHING", phone: "9800000012" }),
  ]);
  await page.goto(`/${E2E_ORG_SLUG}/employees`);
  await expect(page.getByRole("heading", { name: "Employee Master" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("cell", { name: "SUNITA" })).toBeVisible();
  await expect(page.getByText("Back to Dashboard")).toHaveCount(0);

  const cols = await headers(page);
  expect(cols).toContain("FIELD SALES");
  expect(cols).toContain("DESIGNATION");
  // Nobody has the Dispatch app or an email: those columns are hidden.
  expect(cols).not.toContain("DISPATCH");
  expect(cols).not.toContain("EMAIL");
  await shot(page, "employee_master");
});

test("Customer Master: compact segment tiles, blank columns hidden", async ({ page, backend }) => {
  backend.addRows("customers", [
    customer(1, "SANDEEP", { address: "ANDHERI" }),
    customer(2, "MAHESH"),
    customer(3, "CHIRAG MENS WEAR", { address: "DADAR WEST" }),
  ]);
  await page.goto(`/${E2E_ORG_SLUG}/customers`);
  await expect(page.getByRole("heading", { name: "Customer Master" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("CHIRAG MENS WEAR")).toBeVisible();
  await expect(page.getByRole("button", { name: /VIP/ }).first()).toBeVisible();

  const cols = await headers(page);
  expect(cols).toContain("CUSTOMER NAME");
  expect(cols).not.toContain("OPENING BAL.");
  expect(cols).not.toContain("DISCOUNT %");
  await shot(page, "customer_master");
});

test("Supplier Master: full page, opening balance shown only when a supplier has one", async ({ page, backend }) => {
  backend.addRows("suppliers", [
    supplier(1, "DEMO SURAT TEXTILE MILLS", { contact_person: "Mahesh Patel" }),
    supplier(2, "FANTASY"),
    supplier(3, "NOOR EMBROIDERY WORKS", { contact_person: "Noor Ahmed", opening_balance: 12500 }),
  ]);
  await page.goto(`/${E2E_ORG_SLUG}/suppliers`);
  await expect(page.getByRole("heading", { name: "Supplier Master" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("NOOR EMBROIDERY WORKS")).toBeVisible();
  await expect(page.getByText("Back to Dashboard")).toHaveCount(0);

  const cols = await headers(page);
  expect(cols).toContain("CONTACT PERSON");
  expect(cols).toContain("OPENING BAL.");
  await shot(page, "supplier_master");
});
