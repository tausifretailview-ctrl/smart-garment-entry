import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Payments → Employee Salary: after a save the Employee box is empty again (it used to keep
 * showing the last name, and the next save said "Please select an employee"), so a second
 * month's salary can be entered straight away. The "Salary History" button opens the list in
 * a floating window; the bottom history bar is not shown on this tab.
 */

const employees = [
  { id: "emp-1", organization_id: E2E_ORG_ID, employee_name: "RAJU PATEL", phone: "9876500001", designation: "Salesman", status: "active", deleted_at: null },
  { id: "emp-2", organization_id: E2E_ORG_ID, employee_name: "SUNITA SHAH", phone: "9876500002", designation: "Cashier", status: "active", deleted_at: null },
];
const salary = (n: number, date: string, empId: string, amount: number, description: string) => ({
  id: `sal-${n}`,
  organization_id: E2E_ORG_ID,
  voucher_number: `PAY/26-27/${7000 + n}`,
  voucher_date: date,
  voucher_type: "payment",
  reference_type: "employee",
  reference_id: empId,
  total_amount: amount,
  payment_method: "cash",
  description,
  created_at: `${date}T11:00:00+05:30`,
  deleted_at: null,
});

if (process.env.SHOT_DIR) test.use({ deviceScaleFactor: 2 });

test("salary form resets after save and Salary History opens in a window", async ({ page, backend }) => {
  backend
    .addRows("employees", employees)
    .addRows("voucher_entries", [
      salary(1, "2026-11-30", "emp-1", 15000, "Salary Nov 2026"),
      salary(2, "2026-11-30", "emp-2", 12000, "Salary Nov 2026"),
    ])
    .keepInserts("voucher_entries");
  let voucherNo = 7002;
  backend.onRpc("generate_voucher_number", () => `PAY/26-27/${++voucherNo}`);

  await page.goto(`/${E2E_ORG_SLUG}/accounts-payments?tab=employee-salary`);
  const historyButton = page.getByRole("button", { name: "Salary History" });
  await expect(historyButton).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Click to view")).toHaveCount(0);

  const employeeBox = page.getByRole("combobox").filter({ hasText: /Select employee|RAJU PATEL|SUNITA SHAH/ });
  const amountBox = page.getByPlaceholder("Enter salary amount");
  const save = page.getByRole("button", { name: "Record Salary Payment" });

  // First entry: December for RAJU.
  await employeeBox.click();
  await page.getByRole("option", { name: "RAJU PATEL" }).click();
  await amountBox.fill("15000");
  await page.getByPlaceholder("Salary month/year").fill("Salary Dec 2026");
  await save.click();
  await expect(page.getByText("Salary payment recorded successfully")).toBeVisible();

  // The form is ready again: no name left in the Employee box, amount empty.
  await expect(employeeBox).toContainText("Select employee");
  await expect(amountBox).toHaveValue("");

  // Second entry straight away (next month, same employee) saves without any error.
  await employeeBox.click();
  await page.getByRole("option", { name: "RAJU PATEL" }).click();
  await amountBox.fill("15500");
  await save.click();
  await expect(page.getByText(/Failed to record salary/)).toHaveCount(0);

  const salaryInserts = () => backend.calls.filter((c) => c.kind === "insert" && c.name === "voucher_entries");
  await expect.poll(() => salaryInserts().length).toBe(2);
  const bodies = salaryInserts().map((c) => (Array.isArray(c.body) ? c.body[0] : c.body) as Record<string, unknown>);
  expect(bodies.map((b) => [b.reference_id, b.total_amount])).toEqual([
    ["emp-1", 15000],
    ["emp-1", 15500],
  ]);
  await expect(employeeBox).toContainText("Select employee");

  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/salary_form_after_save.png` });

  await historyButton.click();
  const win = page.getByRole("dialog").filter({ hasText: "Salary History" });
  await expect(win).toBeVisible();
  await expect(win.getByRole("row").filter({ hasText: "PAY/26-27/7002" })).toContainText("SUNITA SHAH");
  await win.getByPlaceholder(/Search employee/).fill("sunita");
  await expect(win.getByText("1 entry", { exact: true })).toBeVisible();
  await win.getByPlaceholder(/Search employee/).fill("");
  await expect(win.getByText("1 entry", { exact: true })).toHaveCount(0);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/salary_history_window.png` });
});
