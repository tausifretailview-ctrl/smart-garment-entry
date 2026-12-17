import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Sale Order Dashboard (Dec 2026): a Salesman column names who took each order (field app login
 * or the salesman picked on the desktop), and a Salesman filter shows one salesman's orders.
 */
const base = {
  organization_id: E2E_ORG_ID, order_date: "2026-12-17", customer_id: null, gross_amount: 0, gst_amount: 0,
  status: "pending", deleted_at: null, customer_accepted: false, acceptance_status: null, dispatch_status: null,
  sale_order_items: [{ order_qty: 5, fulfilled_qty: 0, pending_qty: 5 }],
};

test("Salesman column names who took the order; Salesman filter asks for that salesman", async ({ page, backend }) => {
  backend.addRows("employees", [
    { id: "e1", organization_id: E2E_ORG_ID, employee_name: "RAVI", user_id: "u-ravi", email: "ravi@shop.in", status: "active", deleted_at: null },
    { id: "e2", organization_id: E2E_ORG_ID, employee_name: "SAMEER", user_id: null, email: null, status: "active", deleted_at: null },
  ]);
  backend.addRows("sale_orders", [
    { ...base, id: "so1", order_number: "SO/26-27/20", customer_name: "AAMANA", customer_phone: "9527465086", net_amount: 3990, created_by: "u-ravi", salesman: "ravi@shop.in", created_at: "2026-12-17T13:49:00Z" },
    { ...base, id: "so2", order_number: "SO/26-27/19", customer_name: "TAUSIF PATEL", customer_phone: "9673648444", net_amount: 2394, created_by: "u-owner", salesman: "SAMEER", created_at: "2026-12-09T13:37:00Z" },
    { ...base, id: "so3", order_number: "SO/26-27/18", customer_name: "AAMAN", customer_phone: "9852631478", net_amount: 2394, created_by: "u-new", salesman: "imran@shop.in", created_at: "2026-12-08T18:54:00Z" },
  ]);

  await page.goto(`/${E2E_ORG_SLUG}/sale-order-dashboard`);
  const cells = page.getByTestId("sale-order-salesman").filter({ visible: true });
  await expect(cells.first()).toHaveText("RAVI", { timeout: 60_000 });
  await expect(cells).toHaveText(["RAVI", "SAMEER", "imran"]);

  const asked = page.waitForRequest((r) => r.url().includes("/sale_orders?") && decodeURIComponent(r.url()).includes("created_by.eq.u-ravi"));
  if (process.env.SO_SALESMAN_SHOTS) {
    await page.screenshot({ path: process.env.SO_SALESMAN_SHOTS + "/list.png", clip: { x: 342, y: 180, width: 1258, height: 390 } });
  }
  await page.getByTestId("sale-order-salesman-filter").filter({ visible: true }).click();
  await page.getByRole("option", { name: "RAVI" }).click();
  const url = decodeURIComponent((await asked).url());
  expect(url).toContain('salesman.eq."RAVI"');
  expect(url).toContain('salesman.eq."ravi@shop.in"');
});
