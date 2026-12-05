import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * Field Sales (Dec 2026 video): a customer's "View Invoice" opened the bill's web link in a new
 * window; on the phone the installed owner app caught it, so the bill opened in the owner app
 * and Back went to the owner's Home. The bill now opens inside Field Sales and Back returns to
 * the customer's account.
 */
test.use({ viewport: { width: 360, height: 760 } });

test("View Invoice opens the bill inside Field Sales; Back returns to the customer", async ({ page, backend }) => {
  const customer = { id: "c1", organization_id: E2E_ORG_ID, customer_name: "SHOE WORLD LAXMI ROAD", phone: "9822012345", address: "Laxmi Road", email: null, opening_balance: 0, deleted_at: null, status: "active" };
  const sale = {
    id: "s1", organization_id: E2E_ORG_ID, customer_id: "c1", sale_number: "INV/26-27/1", sale_date: "2026-12-05", created_at: "2026-12-05T09:52:00Z",
    net_amount: 45499, gross_amount: 45499, paid_amount: 0, payment_status: "pending", discount_amount: 0, flat_discount_amount: 0, sale_return_adjust: 0, round_off: 0, payment_method: "pay_later",
    cash_amount: 0, card_amount: 0, upi_amount: 0, deleted_at: null, sale_type: "invoice",
  };
  backend
    .addRows("employees", [{ id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "MADAM", field_sales_access: true, status: "active", deleted_at: null }])
    .addRows("customers", [customer]).addRows("sales", [sale]).addRows("sale_orders", []).addRows("voucher_entries", []).addRows("sale_returns", []);
  const opened: string[] = [];
  page.context().on("page", (p) => opened.push(p.url()));
  await page.route("**/functions/v1/get-public-invoice*", (route) =>
    route.fulfill({
      json: {
        sale: { ...sale, customer_name: customer.customer_name, customer_phone: customer.phone, sale_items: [
          { id: "i1", product_name: "PUL206", size: "7", color: "BK", quantity: 1, unit_price: 45499, mrp: 45499, line_total: 45499, gst_percent: 0, barcode: "1001" },
        ] },
        settings: { business_name: "E2E Demo Shop", invoice_template: "professional" },
      },
    }),
  );

  await page.goto(`/${E2E_ORG_SLUG}/salesman/customer/c1`);
  await expect(page.getByText("SHOE WORLD LAXMI ROAD").first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole("tab", { name: /Outstanding/ }).click();
  await page.getByTestId("fs-view-invoice").first().click();

  await expect(page).toHaveURL(new RegExp(`/${E2E_ORG_SLUG}/salesman/invoice/s1$`));
  const view = page.getByTestId("fs-invoice-view");
  await expect(view).toBeVisible();
  await expect(view.getByRole("button", { name: "Print Invoice" })).toBeVisible({ timeout: 30_000 });
  await expect(view.getByText("INV/26-27/1").first()).toBeVisible();
  // Inside the app: no new window, and no owner-app bottom bar behind the bill.
  expect(opened).toEqual([]);
  await expect(page.getByRole("navigation", { name: "Field Sales" })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("field-sales-invoice-view.png") });

  await view.getByRole("button", { name: "Back" }).click();
  await expect(page).toHaveURL(new RegExp(`/${E2E_ORG_SLUG}/salesman/customer/c1$`));
  await expect(page.getByText("SHOE WORLD LAXMI ROAD").first()).toBeVisible();
});
