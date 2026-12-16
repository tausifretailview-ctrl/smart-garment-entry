import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Payments → Supplier Payment: the "Supplier Payments" button opens the floating history
 * window. Each payment shows its supplier and bill number (looked up from the bill it paid),
 * an advance shows "Advance", and the grand total adds every row. The bottom history bar is
 * not shown on this tab.
 */

const suppliers = [
  { id: "sup-1", organization_id: E2E_ORG_ID, supplier_name: "AM TRADERS", phone: "9876543210", email: null, opening_balance: 0, deleted_at: null },
  { id: "sup-2", organization_id: E2E_ORG_ID, supplier_name: "CHEDDA TEXTILES", phone: "9820012345", email: null, opening_balance: 0, deleted_at: null },
  { id: "sup-3", organization_id: E2E_ORG_ID, supplier_name: "SHREE GANESH FABRICS", phone: null, email: null, opening_balance: 0, deleted_at: null },
];
const bill = (id: string, supplier: (typeof suppliers)[number], invoiceNo: string, net: number) => ({
  id,
  organization_id: E2E_ORG_ID,
  supplier_id: supplier.id,
  supplier_name: supplier.supplier_name,
  supplier_invoice_no: invoiceNo,
  software_bill_no: `PUR/26-27/${id.replace("bill-", "")}`,
  bill_date: "2026-11-20",
  net_amount: net,
  paid_amount: net,
  payment_status: "paid",
  is_cancelled: false,
  deleted_at: null,
});
const bills = [
  bill("bill-1", suppliers[0], "AM/1182", 6300),
  bill("bill-2", suppliers[1], "CT-0457", 8400),
  bill("bill-3", suppliers[2], "SGF/2291", 12500),
];
const voucher = (n: number, date: string, refId: string, amount: number, method: string, description: string, discount = 0) => ({
  id: `v-${n}`,
  organization_id: E2E_ORG_ID,
  voucher_number: `PAY/26-27/${6800 + n}`,
  voucher_date: date,
  voucher_type: "payment",
  reference_type: "supplier",
  reference_id: refId,
  total_amount: amount,
  discount_amount: discount,
  discount_reason: discount ? "Early payment" : null,
  payment_method: method,
  description,
  created_at: `${date}T10:${String(10 + n).padStart(2, "0")}:00+05:30`,
  created_by: null,
  category: null,
  paid_by: null,
  receipt_number: null,
  deleted_at: null,
});
const vouchers = [
  voucher(23, "2026-12-02", "bill-1", 6300, "bank_transfer", "Payment for Bill: AM/1182 | Supplier: AM TRADERS | Transaction ID: UTR60212345"),
  voucher(21, "2026-11-28", "sup-2", 50000, "cash", "Advance Payment to CHEDDA TEXTILES"),
  voucher(19, "2026-11-25", "bill-2", 8400, "cheque", "Payment for Bill: CT-0457 | Supplier: CHEDDA TEXTILES | Cheque No: 004512, Date: 25/11/2026"),
  voucher(12, "2026-11-22", "bill-3", 12000, "upi", "Payment for Bill: SGF/2291 | Supplier: SHREE GANESH FABRICS | Discount: ₹500.00 (Early payment)", 500),
];

// Pictures for the project files: SHOT_DIR=/some/dir npx playwright test <this file>
if (process.env.SHOT_DIR) test.use({ deviceScaleFactor: 2 });

test("Supplier Payments button opens the payment history window", async ({ page, backend }) => {
  backend.addRows("suppliers", suppliers).addRows("purchase_bills", bills).addRows("voucher_entries", vouchers);

  await page.goto(`/${E2E_ORG_SLUG}/accounts-payments?tab=supplier-payment`);
  const openButton = page.getByRole("button", { name: "Supplier Payments" });
  await expect(openButton).toBeVisible({ timeout: 60_000 });
  // The old bottom bar ("Supplier payments … Click to view") is gone on this tab.
  await expect(page.getByText("Click to view")).toHaveCount(0);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/supplier_payments_button.png` });

  await openButton.click();
  const win = page.getByRole("dialog").filter({ hasText: "Payment History" });
  await expect(win).toBeVisible();
  await expect(win.getByText("4 payments", { exact: true })).toBeVisible();

  const billRow = win.getByRole("row").filter({ hasText: "PAY/26-27/6823" });
  await expect(billRow).toContainText("AM TRADERS");
  await expect(billRow).toContainText("AM/1182");
  await expect(billRow).toContainText("₹6,300.00");

  const advanceRow = win.getByRole("row").filter({ hasText: "PAY/26-27/6821" });
  await expect(advanceRow).toContainText("CHEDDA TEXTILES");
  await expect(advanceRow).toContainText("Advance");

  await expect(win.getByRole("row").filter({ hasText: "Grand total" })).toContainText("₹76,700.00");

  await win.getByPlaceholder(/Search by supplier name/).fill("ganesh");
  await expect(win.getByText("1 payment", { exact: true })).toBeVisible();
  await expect(win.getByRole("row").filter({ hasText: "PAY/26-27/6812" })).toContainText("SGF/2291");

  if (process.env.SHOT_DIR) {
    await win.getByPlaceholder(/Search by supplier name/).fill("");
    await expect(win.getByText("4 payments", { exact: true })).toBeVisible();
    await page.screenshot({ path: `${process.env.SHOT_DIR}/supplier_payment_history_window.png` });
  }
});
