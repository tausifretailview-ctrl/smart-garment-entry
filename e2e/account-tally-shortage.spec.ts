import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Account Tally (Dec 2026): a day with the cash short could not be closed without writing a
 * reason ("Write a reason for the cash shortage"), so yesterday's close was stuck. It now saves;
 * the Day register shows the shortage with the reason, or "No reason", and who closed it.
 */
const sale = (id: string, over: Record<string, unknown>) => ({
  id, organization_id: E2E_ORG_ID, sale_number: `POS/26-27/${id}`, sale_type: "pos", sale_date: new Date().toISOString(),
  customer_id: null, payment_status: "completed", is_cancelled: false, deleted_at: null, sale_return_adjust: 0, refund_amount: 0,
  cash_amount: 0, card_amount: 0, upi_amount: 0, discount_amount: 0, flat_discount_amount: 0, points_redeemed_amount: 0,
  gross_amount: 0, round_off: 0, ...over,
});

test("a short day closes without a reason; the Day register shows it for the owner", async ({ page, backend }) => {
  backend.keepInserts("daily_tally_snapshot");
  backend.addRows("daily_tally_snapshot", []);
  backend.addRows("sales", [sale("1", { payment_method: "cash", net_amount: 4148, paid_amount: 4148, cash_amount: 4148 })]);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/account-tally`);
  const hundreds = page.getByLabel("Number of ₹100 notes").filter({ visible: true });
  await expect(hundreds).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("should be ₹4,148.00").filter({ visible: true })).toBeVisible({ timeout: 30_000 });
  await hundreds.fill("38"); // ₹3,800 counted: ₹348 short
  await expect(page.getByText("Cash short").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText(/Reason for shortage \(optional/).filter({ visible: true }).first()).toBeVisible();

  await page.getByRole("button", { name: "Close the day" }).filter({ visible: true }).first().click();
  await expect(page.getByText("Write a reason for the cash shortage.")).toHaveCount(0);
  await expect.poll(() => backend.calls.filter((c) => c.kind === "upsert" && c.name === "daily_tally_snapshot").length).toBe(1);
  const saved = backend.calls.find((c) => c.kind === "upsert" && c.name === "daily_tally_snapshot")!.body as Record<string, unknown>;
  expect(saved.difference_amount).toBe(-348);
  expect(saved.physical_cash).toBe(3800);

  const reason = page.getByTestId("tally-register-reason").filter({ visible: true }).first();
  await expect(reason).toContainText("No reason", { timeout: 30_000 });
  await page.screenshot({ path: test.info().outputPath("account-tally-short-no-reason.png") });
});
