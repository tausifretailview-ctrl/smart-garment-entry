import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Patel R Choice review (Nov 2026): the Cash Tally pop-up knew only ₹2000–₹50 notes. Opening a day
 * closed in Account Tally with ₹20 / ₹10 notes recounted it without them, and Save lowered the
 * cash and removed the "closed" mark. The pop-up now counts every note and does not save over a
 * day closed in Account Tally.
 */
const today = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
})();

test("the Cash Tally pop-up shows a day closed in Account Tally in full and does not save over it", async ({ page, backend }) => {
  backend.addRows("daily_tally_snapshot", [
    {
      id: "snap-1", organization_id: E2E_ORG_ID, tally_date: today, opening_cash: 0, expected_cash: 1060, physical_cash: 1060,
      difference_amount: 0, leave_in_drawer: 60, deposit_to_bank: 0, handover_to_owner: 1000, notes: null,
      // 2 × ₹500 + 2 × ₹20 + 2 × ₹10 = ₹1,060
      denomination_data: {
        counts: { 500: 2, 20: 2, 10: 2 }, denomCounts: { 500: 2, 20: 2, 10: 2 }, coins: 0, coinsBulk: 0, total: 1060,
        accountTally: { version: 1, closedAt: new Date().toISOString(), closedBy: "manager@e2e.test", handoverTo: "Owner" },
      },
    },
  ]);
  await page.goto(`/${E2E_ORG_SLUG}/daily-cashier-report`);
  await page.getByRole("button", { name: /Enter physical count/ }).filter({ visible: true }).first().click({ timeout: 60_000 });
  const dialog = page.getByRole("dialog").filter({ visible: true });
  await expect(dialog.getByTestId("cash-tally-popup-closed")).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByTestId("cash-tally-popup-save")).toBeDisabled();
  await page.screenshot({ path: test.info().outputPath("cash-tally-popup-closed-day.png") });
  // Nothing was written to the day close.
  expect(backend.calls.filter((c) => c.name === "daily_tally_snapshot" && c.kind !== "rpc")).toHaveLength(0);
});
