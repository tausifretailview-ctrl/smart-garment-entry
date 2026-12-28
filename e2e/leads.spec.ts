import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Leads (Nov 2026, SQL 83): enquiries with follow-ups and status. Lead details are never added to
 * Customer Master; follow-up dates show on Calendar - Planner.
 */
test("add a lead, follow it up (Hold needs a reason), see it on the calendar and open it from there", async ({ page, backend }) => {
  backend.keepInserts("leads", "lead_followups");
  backend.addRows("leads", []).addRows("lead_followups", []);
  await page.goto(`/${E2E_ORG_SLUG}/leads`);
  // The page's own "today" (the browser's clock and time zone).
  const today = await page.evaluate(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
  // Date boxes are typed dd/mm/yyyy (DateInput).
  const todayTyped = today.split("-").reverse().join("/");
  await page.getByTestId("lead-add").filter({ visible: true }).click({ timeout: 60_000 });
  const dialog = page.getByTestId("lead-dialog");
  await dialog.getByLabel("Customer name *").fill("Ravi Kumar");
  await dialog.getByLabel("Mobile").fill("9876543210");
  await dialog.getByLabel("Email").fill("ravi@example.com");
  await dialog.getByLabel("Requirement").fill("Wedding sherwani");
  await dialog.getByLabel("Next follow-up").fill(todayTyped);
  await page.getByTestId("lead-save").click();

  const row = page.getByTestId("lead-row").filter({ visible: true }).filter({ hasText: "RAVI KUMAR" });
  await expect(row).toHaveCount(1);
  await expect(row.getByTestId("lead-status")).toHaveText("Open");
  await expect(row.getByTestId("lead-follow-up")).toContainText("Today");
  await expect(page.getByTestId("leads-due-today").filter({ visible: true })).toContainText("1");
  const saved = backend.tables.leads[0] as Record<string, unknown>;
  expect(saved).toMatchObject({ organization_id: E2E_ORG_ID, name: "RAVI KUMAR", mobile: "9876543210", email: "ravi@example.com", status: "open", follow_up_date: today });
  // Nothing is added to Customer Master.
  expect(backend.calls.filter((c) => c.name === "customers" && c.kind !== "rpc")).toEqual([]);

  // Follow-up: Hold without a reason is refused; with one it saves into the history.
  await row.getByRole("button", { name: "Follow-up RAVI KUMAR" }).click();
  const fu = page.getByTestId("lead-followup-dialog");
  await fu.getByLabel("What was discussed *").fill("Called, wants to see more colours next week");
  await fu.getByRole("radio", { name: "Hold" }).click();
  await page.getByTestId("lead-followup-save").click();
  await expect(page.getByText("Write why the lead is on hold")).toBeVisible();
  await page.getByRole("button", { name: "OK" }).click(); // errors show as a pop-up
  await fu.getByLabel("Why on hold? *").fill("Budget not fixed yet");
  await fu.getByLabel("Next follow-up").fill(todayTyped);
  await page.getByTestId("lead-followup-save").click();
  await expect(fu).toHaveCount(0);
  await page.getByTestId("leads-view-hold").filter({ visible: true }).click();
  await expect(row.getByTestId("lead-status")).toHaveText("Hold");
  expect(backend.tables.lead_followups[0]).toMatchObject({ note: "Called, wants to see more colours next week", status: "hold", next_follow_up_date: today });
  expect(backend.tables.leads[0]).toMatchObject({ status: "hold", status_reason: "BUDGET NOT FIXED YET" });
  await page.screenshot({ path: test.info().outputPath("leads.png") });

  // Calendar - Planner shows the follow-up; Open goes back to the lead's follow-ups.
  backend.addRows("planner_entries", []);
  await page.goto(`/${E2E_ORG_SLUG}/planner`);
  const card = page.getByTestId("planner-auto").filter({ hasText: "RAVI KUMAR" });
  await expect(card).toBeVisible({ timeout: 60_000 });
  await expect(card).toContainText("Lead");
  await expect(card.getByTestId("planner-auto-state")).toHaveText("Due today");
  await card.getByRole("button", { name: "Open" }).click();
  const reopened = page.getByTestId("lead-followup-dialog");
  await expect(reopened).toBeVisible({ timeout: 30_000 });
  await expect(reopened.getByTestId("lead-history")).toContainText("wants to see more colours");
});

test("before SQL 83: the page says to run it", async ({ page, backend }) => {
  void backend;
  await page.route(/\/rest\/v1\/leads\?/, (route) =>
    route.fulfill({ status: 404, json: { code: "PGRST205", message: "Could not find the table 'public.leads' in the schema cache" } }),
  );
  await page.goto(`/${E2E_ORG_SLUG}/leads`);
  await expect(page.getByTestId("leads-missing-sql")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("lead-add").filter({ visible: true })).toBeDisabled();
});

test("Hot / Warm / Cold and the stage of the Leads app (SQL 233) on the office page", async ({ page, backend }) => {
  backend.keepInserts("leads", "lead_followups");
  const base = { organization_id: E2E_ORG_ID, lead_date: "2026-12-20", email: null, address: null, city: null, source: "whatsapp", requirement: null, expected_value: null, status: "open", status_reason: null, follow_up_date: null, follow_up_time: null, assigned_employee_id: null, customer_id: null, closed_at: null, created_at: "2026-12-20T10:00:00Z", created_by: null, deleted_at: null };
  backend
    .addRows("leads", [
      { ...base, id: "l1", name: "HOT BUYER", mobile: "9000000001", temperature: "hot", stage: "quotation" },
      { ...base, id: "l2", name: "COLD BUYER", mobile: "9000000002", temperature: "cold", stage: "new" },
    ])
    .addRows("lead_followups", []);
  await page.goto(`/${E2E_ORG_SLUG}/leads`);
  const rows = page.getByTestId("lead-row").filter({ visible: true });
  await expect(rows).toHaveCount(2, { timeout: 60_000 });
  const hot = rows.filter({ hasText: "HOT BUYER" });
  await expect(hot).toContainText("Hot");
  await expect(hot).toContainText("Quotation sent");

  await page.getByTestId("leads-ready").filter({ visible: true }).click();
  await page.getByRole("option", { name: "Cold only" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("COLD BUYER");

  // The first follow-up moves a new lead to Talking, as in the app.
  await rows.getByRole("button", { name: "Follow-up COLD BUYER" }).click();
  await page.getByTestId("lead-followup-dialog").getByLabel("What was discussed *").fill("Called");
  await page.getByTestId("lead-followup-save").click();
  await expect.poll(() => backend.tables.leads.find((l) => l.id === "l2")?.stage).toBe("talking");

  await page.getByTestId("lead-add").filter({ visible: true }).click();
  const dialog = page.getByTestId("lead-dialog");
  await dialog.getByLabel("Customer name *").fill("New Buyer");
  await dialog.getByRole("radio", { name: "Hot" }).click();
  await page.getByTestId("lead-save").click();
  await expect.poll(() => backend.tables.leads.find((l) => l.name === "NEW BUYER")).toMatchObject({ temperature: "hot" });
});
