import { devices } from "@playwright/test";
import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Owner phone app → Sales (Play Store audit, Dec 2026): the list stopped at the latest 50 bills
 * with no way to see the rest, and a failed load showed an empty screen.
 */
test.use({ ...devices["Pixel 7"] });

// Newest first, all within a few seconds of now (so all of them are today's bills).
const at = (n: number) => new Date(Date.now() - n * 100).toISOString();
const bills = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
    organization_id: E2E_ORG_ID,
    sale_number: `POS/26-27/${i + 1}`,
    sale_type: "pos",
    sale_date: at(i),
    created_at: at(i),
    customer_name: `CUSTOMER ${i + 1}`,
    customer_id: null,
    net_amount: 100 + i,
    paid_amount: 100 + i,
    payment_status: "completed",
    payment_method: "cash",
    is_cancelled: false,
    deleted_at: null,
  }));

test("Sales on the phone: 50 bills at a time, Show more reaches every bill", async ({ page, backend }) => {
  backend.addRows("sales", bills(120));
  await page.goto(`/${E2E_ORG_SLUG}/mobile-sales`);
  const rows = page.getByTestId("mobile-sale-row").filter({ visible: true });
  await expect(rows).toHaveCount(50, { timeout: 60_000 });
  const more = page.getByTestId("mobile-sales-more").filter({ visible: true });
  await more.scrollIntoViewIfNeeded();
  await more.click();
  await expect(rows).toHaveCount(100);
  await more.scrollIntoViewIfNeeded();
  await more.click();
  await expect(rows).toHaveCount(120);
  await expect(more).toHaveCount(0);
  await expect(page.getByTestId("mobile-sales-all").filter({ visible: true })).toHaveText("All 120 bills shown");

  // Another period starts again at 50.
  await page.getByRole("button", { name: "This Week" }).filter({ visible: true }).first().click();
  await expect(rows).toHaveCount(50);
  await expect(more).toBeVisible();
});

test("Sales on the phone: 50 bills or fewer show no Show more", async ({ page, backend }) => {
  backend.addRows("sales", bills(50));
  await page.goto(`/${E2E_ORG_SLUG}/mobile-sales`);
  await expect(page.getByTestId("mobile-sale-row").filter({ visible: true })).toHaveCount(50, { timeout: 60_000 });
  await expect(page.getByTestId("mobile-sales-more")).toHaveCount(0);
  await expect(page.getByTestId("mobile-sales-all")).toHaveCount(0);
});

test("Sales on the phone: a failed load says so and Try again loads the bills", async ({ page, backend }) => {
  backend.addRows("sales", bills(3));
  let fail = true;
  await page.route(/\/rest\/v1\/sales\?.*customers/, (route) =>
    fail ? route.fulfill({ status: 500, json: { message: "boom" } }) : route.fallback(),
  );
  await page.goto(`/${E2E_ORG_SLUG}/mobile-sales`);
  const error = page.getByTestId("mobile-sales-error").filter({ visible: true });
  await expect(error).toContainText("Could not load the bills", { timeout: 60_000 });
  fail = false;
  await error.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("mobile-sale-row").filter({ visible: true })).toHaveCount(3);
});

test("Daily Sales report on the phone: the total counts every bill, not the first 500", async ({ page, backend }) => {
  // 1,250 bills of ₹100 today: past the 500 the report used to stop at, and past one server page (1,000).
  backend.addRows(
    "sales",
    bills(1250).map((b) => ({ ...b, net_amount: 100, paid_amount: 100 })),
  );
  await page.goto(`/${E2E_ORG_SLUG}/owner-reports?report=daily-sales`);
  await expect(page.getByText("1250", { exact: true }).filter({ visible: true })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("₹1,25,000").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByTestId("report-more-rows").filter({ visible: true })).toContainText("Showing the latest 500 of 1,250 bills");
});
