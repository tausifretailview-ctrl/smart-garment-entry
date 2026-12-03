import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Patel R Choice points scheme (Nov 2026): ₹3,000–3,999 → 300, ₹4,000–4,999 → 400 … up to
 * ₹1,00,000 (10,000 points); points expire after 6 months; redeemable from the next purchase.
 */
const scheme = {
  enable_points_system: true,
  points_ratio_amount: 1000,
  points_per_ratio: 100,
  points_rounding: "slab",
  min_purchase_for_points: 3000,
  max_points_per_bill: 10000,
  points_expiry_months: 6,
  points_expiry_days: 180,
  enable_points_redemption: true,
};

test("Settings shows the slab scheme: maximum per bill, expiry months and worked examples", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = { ...scheme };
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  await page.getByRole("tab", { name: /^Sale$/ }).filter({ visible: true }).first().click({ timeout: 60_000 });
  const max = page.locator("#max_points_per_bill").filter({ visible: true });
  await max.scrollIntoViewIfNeeded();
  await expect(max).toHaveValue("10000");
  await expect(page.locator("#points_expiry_months").filter({ visible: true })).toHaveValue("6");
  await expect(page.getByTestId("points-examples").filter({ visible: true })).toHaveText(
    "₹2,500 → 0 pts · ₹3,500 → 300 pts · ₹3,999 → 300 pts · ₹4,999 → 400 pts · ₹25,000 → 2,500 pts · ₹1,50,000 → 10,000 pts",
  );
  await page.screenshot({ path: test.info().outputPath("points-settings.png") });

  // Prices ending in 999: ₹3,999 earns the ₹4,000 step, ₹3,500 stays on the ₹3,000 step.
  await page.locator("#points_rounding").filter({ visible: true }).click();
  await page.getByRole("option", { name: "Whole steps, ₹999 prices count (₹3,999 → 4 steps)" }).click();
  await expect(page.getByTestId("points-examples").filter({ visible: true })).toHaveText(
    "₹2,500 → 0 pts · ₹3,500 → 300 pts · ₹3,999 → 400 pts · ₹4,999 → 500 pts · ₹25,000 → 2,500 pts · ₹1,50,000 → 10,000 pts",
  );
  await page.screenshot({ path: test.info().outputPath("points-settings-999.png") });
});

test("Customer Points report: Expire old points now runs the expiry for the shop", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = { ...scheme };
  backend.onRpc("expire_customer_points", () => ({ customers: 3, points: 1200 }));
  await page.goto(`/${E2E_ORG_SLUG}/customer-points-report`);
  const button = page.getByTestId("points-expire-now").filter({ visible: true });
  await button.click({ timeout: 60_000 });
  await expect.poll(() => backend.rpcCalls("expire_customer_points").length).toBe(1);
  expect(backend.rpcCalls("expire_customer_points")[0]).toEqual({ p_organization_id: E2E_ORG_ID });
  await expect(page.getByText("1,200 points expired for 3 customers.")).toBeVisible();
});

test("POS: picking a customer expires their old points before the balance is shown", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = { ...scheme };
  backend.addRows("customers", [
    { id: "cust-1", organization_id: E2E_ORG_ID, customer_name: "RAVI KUMAR", phone: "9876543210", points_balance: 700, deleted_at: null },
  ]);
  backend.onRpc("expire_customer_points", (args) => {
    // The database step lowers the balance before POS reads it.
    if (args.p_customer_id === "cust-1") backend.tables.customers.find((c) => c.id === "cust-1")!.points_balance = 400;
    return { customers: 1, points: 300 };
  });
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  const customer = page.getByPlaceholder("Enter customer name or phone").filter({ visible: true });
  await customer.fill("RAVI", { timeout: 60_000 });
  await page.getByRole("option", { name: /RAVI KUMAR/ }).click();
  await expect.poll(() => backend.rpcCalls("expire_customer_points").length, { timeout: 15_000 }).toBeGreaterThan(0);
  expect(backend.rpcCalls("expire_customer_points")[0]).toEqual({ p_organization_id: E2E_ORG_ID, p_customer_id: "cust-1" });
  await expect(page.getByText(/400\s*(pts|points)/i).filter({ visible: true }).first()).toBeVisible();
});

test("Settings → Sale with points on says whether WhatsApp bills carry the Bills & Offers app link", async ({ page, backend }) => {
  backend.tables.settings[0].sale_settings = { ...scheme };
  backend.addRows("customer_page_settings", [{ organization_id: E2E_ORG_ID, enabled: false }]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  await page.getByRole("tab", { name: /^Sale$/ }).filter({ visible: true }).first().click({ timeout: 60_000 });
  const status = page.getByTestId("points-app-link-status").filter({ visible: true });
  await status.scrollIntoViewIfNeeded();
  // The test build has no customer page web address; a live shop with one sees "Customer page is off".
  await expect(status).toContainText("WhatsApp bill messages have no Bills & Offers app link yet.");
  await expect(status).toHaveAttribute("data-state", /^(no_domain|page_off)$/);
});
