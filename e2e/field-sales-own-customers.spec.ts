import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * Field Sales (Dec 2026, SQL 168): with Settings → Sale → "Salesmen see only their own customers"
 * on, a salesman sees the balance and ledger of his own customers only (assigned to him, or he
 * booked an order for them). Another salesman's customer can still be picked for a new order.
 */
test.use({ viewport: { width: 360, height: 760 } });

const employee = {
  id: "e1",
  organization_id: E2E_ORG_ID,
  user_id: E2E_USER_ID,
  employee_name: "JAVED BHAI",
  field_sales_access: true,
  status: "active",
  deleted_at: null,
};
const customer = (id: string, name: string, opening: number) => ({
  id,
  organization_id: E2E_ORG_ID,
  customer_name: name,
  phone: "9800000000",
  address: "Pune",
  email: null,
  opening_balance: opening,
  deleted_at: null,
  status: "active",
});

test("only his customers in Customers; another's ledger is closed", async ({ page, backend }) => {
  backend
    .addRows("employees", [employee])
    .addRows("customers", [customer("c1", "MY SHOP KOTHRUD", 1500), customer("c2", "OTHER SHOP HADAPSAR", 9000)])
    .addRows("sales", [])
    .addRows("sale_orders", [])
    .addRows("voucher_entries", [])
    .addRows("sale_returns", [])
    .onRpc("get_field_sales_customer_scope", () => ({ restricted: true, customer_ids: ["c1"] }));

  await page.goto(`/${E2E_ORG_SLUG}/salesman/customers`);
  const list = page.getByTestId("fs-customers");
  await expect(list.getByText("MY SHOP KOTHRUD")).toBeVisible({ timeout: 60_000 });
  await expect(list.getByText("OTHER SHOP HADAPSAR")).toHaveCount(0);
  await expect(list.getByText("1 customer", { exact: true })).toBeVisible();

  await page.goto(`/${E2E_ORG_SLUG}/salesman/customer/c2`);
  const closed = page.getByTestId("fs-customer-not-yours");
  await expect(closed).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("OTHER SHOP HADAPSAR")).toHaveCount(0);
  await expect(page.getByTestId("fs-customer-account")).toHaveCount(0);

  await page.goto(`/${E2E_ORG_SLUG}/salesman/customer/c1`);
  await expect(page.getByTestId("fs-customer-account").getByText("MY SHOP KOTHRUD").first()).toBeVisible({ timeout: 60_000 });
});

test("not restricted (setting off, or SQL 168 not run): every customer as before", async ({ page, backend }) => {
  backend
    .addRows("employees", [employee])
    .addRows("customers", [customer("c1", "MY SHOP KOTHRUD", 1500), customer("c2", "OTHER SHOP HADAPSAR", 9000)])
    .addRows("sales", [])
    .addRows("sale_orders", [])
    .addRows("voucher_entries", [])
    .addRows("sale_returns", []);

  await page.goto(`/${E2E_ORG_SLUG}/salesman/customers`);
  const list = page.getByTestId("fs-customers");
  await expect(list.getByText("MY SHOP KOTHRUD")).toBeVisible({ timeout: 60_000 });
  await expect(list.getByText("OTHER SHOP HADAPSAR")).toBeVisible();
});
