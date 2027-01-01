import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Customer Master (Jan 2027): Customer Name first and wide, separate State / Pin Code / Country,
 * and a Customer Group (like Tally groups). Customer Balances filters by group and the cards
 * show that group's outstanding.
 */

// Pictures for the project files: SHOT_DIR=/some/dir npx playwright test <this file>
const SHOT_DIR = process.env.SHOT_DIR;
if (SHOT_DIR) test.use({ deviceScaleFactor: 2 });
const shot = async (page: import("@playwright/test").Page, name: string) => {
  if (SHOT_DIR) await page.screenshot({ path: `${SHOT_DIR}/${name}.png` });
};

const customer = (n: number, name: string, extra: Record<string, unknown> = {}) => ({
  id: `c-${n}`, organization_id: E2E_ORG_ID, customer_name: name, phone: `98200${String(10000 + n)}`,
  email: null, address: null, gst_number: null, opening_balance: 0, discount_percent: 0, points_balance: 0,
  customer_group: null, deleted_at: null, created_at: `2026-11-${String(10 + n).padStart(2, "0")}T00:00:00Z`, ...extra,
});

const party = (n: number, name: string, balance: number) => ({
  customer_id: `c-${n}`, customer_name: name, signed_balance: balance, advance_available: 0,
  direction: balance > 0 ? "Dr" : balance < 0 ? "Cr" : "Settled", net_position: balance,
  total_dr: Math.max(balance, 0), total_cr: 0, net_receivable: 0,
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("sidebar_locked", "false"));
});

test("Add New Customer: name first and wide, state from GST, group saved", async ({ page, backend }) => {
  backend.addRows("customers", [customer(1, "AMIT TRADERS", { customer_group: "ANDHERI" })]);
  await page.goto(`/${E2E_ORG_SLUG}/customers`);
  await expect(page.getByRole("cell", { name: "AMIT TRADERS", exact: true })).toBeVisible({ timeout: 60_000 });

  await page.getByRole("button", { name: "Add Customer" }).click();
  const dialog = page.getByRole("dialog");
  const name = dialog.locator("#customer_name");
  const phone = dialog.locator("#phone");
  await expect(name).toBeFocused();
  const nameBox = (await name.boundingBox())!;
  const phoneBox = (await phone.boundingBox())!;
  expect(nameBox.x).toBeLessThan(phoneBox.x);
  expect(nameBox.width).toBeGreaterThan(phoneBox.width * 1.6);

  await name.fill("NEW FASHION");
  await dialog.locator("#gst_number").fill("27AAAPL1234C1ZV");
  await expect(dialog.locator("#cag-state")).toHaveValue("Maharashtra");
  await dialog.locator("#address").fill("Shop 4, Station Road, Andheri West");
  await dialog.locator("#cag-pincode").fill("400058");
  await dialog.locator("#cag-group").fill("andheri");
  await expect(dialog.locator("#cag-group")).toHaveValue("ANDHERI");
  await shot(page, "1_add_customer");

  await dialog.getByRole("button", { name: "Create Customer" }).click();
  await expect.poll(() => backend.calls.filter((c) => c.kind === "insert" && c.name === "customers").length).toBe(1);
  const insert = backend.calls.find((c) => c.kind === "insert" && c.name === "customers")!.body as Record<string, unknown>[];
  expect(insert[0]).toMatchObject({ customer_name: "NEW FASHION", state: "Maharashtra", pincode: "400058", customer_group: "ANDHERI" });
  expect(insert[0]).not.toHaveProperty("country");
});

test("Customer Balances: group filter shows that group's outstanding", async ({ page, backend }) => {
  backend.addRows("customers", [
    // No bills in the mock: the page's own check of each balance then equals the opening balance.
    customer(1, "AMIT TRADERS", { customer_group: "ANDHERI", opening_balance: 1000 }),
    customer(2, "BABA GARMENTS", { customer_group: "ANDHERI", opening_balance: 2500 }),
    customer(3, "CITY STORE", { customer_group: "VAPI", opening_balance: 700 }),
    customer(4, "DAILY NEEDS", { opening_balance: 300 }),
  ]);
  backend.onRpc("get_customer_party_balances_all", () => [
    party(1, "AMIT TRADERS", 1000),
    party(2, "BABA GARMENTS", 2500),
    party(3, "CITY STORE", 700),
    party(4, "DAILY NEEDS", 300),
  ]);
  await page.goto(`/${E2E_ORG_SLUG}/customer-party-balances`);
  await expect(page.getByRole("cell", { name: /CITY STORE/ })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("₹4,500.00").first()).toBeVisible();

  await page.getByTestId("party-balance-group-filter").click();
  await page.getByRole("option", { name: "ANDHERI (2)" }).click();
  await expect(page.getByRole("cell", { name: /CITY STORE/ })).toHaveCount(0);
  await expect(page.getByRole("cell", { name: /BABA GARMENTS/ })).toBeVisible();
  await expect(page.getByText("₹3,500.00").first()).toBeVisible();
  await expect(page.getByText("All parties in ANDHERI, including settled")).toBeVisible();
  await shot(page, "2_balances_group");

  await page.getByTestId("party-balance-group-filter").click();
  await page.getByRole("option", { name: "No group" }).click();
  await expect(page.getByRole("cell", { name: /DAILY NEEDS/ })).toBeVisible();
  await expect(page.getByRole("cell", { name: /AMIT TRADERS/ })).toHaveCount(0);
});
