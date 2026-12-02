import { devices } from "@playwright/test";
import { test, expect } from "./support/test";
import { CUSTOMER_APP_URL, loggedInCustomer, mockCustomerApp } from "./support/customerApp";

/**
 * The customers' Bills & Offers app (Dec 2026 review): Home shows the customer's own figures
 * and newest bills first, Points has its own tab, and the points page explains common points
 * of a shop group, a shop that gives no points and "no points on a discounted bill".
 */
test.use({ ...devices["Pixel 7"], baseURL: CUSTOMER_APP_URL });

const shop = { name: "Adtech Agency", address: "Room No.101, Plot No.163", phone: "9876500000", whatsapp: "919876500000", logo_url: null, store_url: "https://app.inventoryshop.in/adtech/store" };
const summary = {
  shop: "Adtech Agency",
  customer: { name: "tausif khan", phone: "******4844", points: 120 },
  rewards: { enabled: true, pointValue: 1, earnPerAmount: 100, earnPoints: 1, shopGivesNoPoints: false },
  totals: { bills: 52, shopping: 157230, items: 84, returns: 4, returnAmount: 1369 },
  balance: { outstanding: 0, advance: 0, creditNotes: 0 },
};
const bill = (n: number, amount: number, paid: number) => ({
  id: `sale-${n}`, sale_number: `POS/26-27/${n}`, sale_date: `2026-11-${String(10 + n).padStart(2, "0")}T10:00:00Z`,
  net_amount: amount, paid_amount: paid, payment_status: paid >= amount ? "completed" : "pending", total_qty: 2,
});
const bills = { bills: [bill(9, 2499, 2499), bill(8, 1800, 1000), bill(7, 950, 950), bill(6, 400, 400)], hasMore: false };
const rules = {
  enabled: true, earnPerAmount: 100, earnPoints: 1, minPurchaseForPoints: 0, redemptionEnabled: true, pointValue: 1,
  minPointsToRedeem: 1, maxRedeemPercent: 50, expiryDays: 0, shopGivesNoPoints: false, noPointsOnDiscount: true,
};
const points = {
  balance: 120, earned: 150, redeemed: 30, rules, gifts: [], sharedWith: ["PRCL", "PRCM"],
  history: [
    { id: "h2", transaction_type: "earned", points: 25, invoice_amount: 2500, description: "POS/26-27/41", created_at: "2026-11-20T10:00:00Z", shop: "PRCL" },
    { id: "h1", transaction_type: "earned", points: 10, invoice_amount: 1000, description: "POS/26-27/7", created_at: "2026-11-01T10:00:00Z" },
  ],
};
const answers = { shop: { shop }, summary, bills, points, offers: { offers: [] }, transactions: { transactions: [] }, returns: { returns: [] } };

test("Home: points, the newest bills and the earning rule come before the shop's cards", async ({ page }) => {
  await loggedInCustomer(page);
  const calls = await mockCustomerApp(page, answers);
  await page.goto("/account");
  await expect(page.getByText("Hello, tausif")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("120 reward points")).toBeVisible();

  const recent = page.getByTestId("recent-bills");
  await expect(recent.getByRole("link", { name: /POS\/26-27\// })).toHaveCount(3);
  await expect(recent).toContainText("₹800 due");
  await expect(page.getByTestId("home-points-rule")).toContainText("Every ₹100 you spend earns 1 point");

  // The customer's own bills sit above "Shop online".
  const billsY = (await recent.boundingBox())!.y;
  const shopY = (await page.getByText("Shop online").first().boundingBox())!.y;
  expect(billsY).toBeLessThan(shopY);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath("customer-home.png"), fullPage: true });

  // Bills are read for Home only, not again by the background warm-up (the dev build runs
  // each first read twice, so compare with the summary's count).
  await page.waitForTimeout(1000);
  const count = (action: string) => calls.filter((c) => c.action === action).length;
  expect(count("bills")).toBe(count("summary"));

  // A recent bill opens with one tap.
  await recent.getByRole("link", { name: /POS\/26-27\/9/ }).click();
  await expect(page).toHaveURL(/\/bills\/sale-9$/);
});

test("Points tab: common points of the shop group, the discount rule and the other shop's entry", async ({ page }) => {
  await loggedInCustomer(page);
  await mockCustomerApp(page, answers);
  await page.goto("/account");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Points" }).click({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/rewards$/);
  await expect(page.getByText("Worth ₹120 on your next bill")).toBeVisible();
  await expect(page.getByTestId("points-shared")).toContainText("PRCL, PRCM");
  await expect(page.getByTestId("points-rule-earn")).toContainText("Bills with a discount earn no points.");
  await expect(page.getByText("· at PRCL ·")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("customer-points.png"), fullPage: true });
});

test("a shop that gives no points says so; an older server answer still shows the page", async ({ page }) => {
  await loggedInCustomer(page);
  // No sharedWith, no new rule fields, no rewards details: what the function sends before its update.
  const { shopGivesNoPoints: _a, noPointsOnDiscount: _b, ...oldRules } = rules;
  await mockCustomerApp(page, {
    ...answers,
    summary: { ...summary, rewards: { enabled: true, pointValue: 1 } },
    points: { balance: 120, earned: 150, redeemed: 30, rules: oldRules, gifts: [], history: points.history.map(({ shop: _s, ...h }) => h) },
  });
  await page.goto("/rewards");
  await expect(page.getByTestId("points-rule-earn")).toContainText("Every ₹100 you spend earns 1 point", { timeout: 60_000 });
  await expect(page.getByTestId("points-shared")).toHaveCount(0);

  await page.unrouteAll();
  await mockCustomerApp(page, { ...answers, points: { ...points, sharedWith: [], rules: { ...rules, shopGivesNoPoints: true } } });
  await page.reload();
  await expect(page.getByTestId("points-rule-earn")).toContainText("Bills at this shop do not earn points. You can use your points here.");
});

test("login: the mobile number given at billing opens the account", async ({ page }) => {
  const calls = await mockCustomerApp(page, { ...answers, login: { token: "e2e-session-token-0123456789abcdef" } });
  await page.goto("/");
  await page.getByPlaceholder("10-digit mobile number").fill("98765 44844", { timeout: 60_000 });
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Hello, tausif")).toBeVisible();
  expect(calls.find((c) => c.action === "login")?.body.mobile).toBe("98765 44844");
});
