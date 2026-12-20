import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Patel R Choice (Nov 2026): the day's cash handed over is printed on the thermal printer like a
 * bank acknowledgement receipt. Dec 2026: as a calculation, Sale − Discount − Points − S/R adjust
 * (− S/R refund) = Net sale, then Cash / Card / UPI adding up to it, then the cash count.
 */
const today = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
})();
const sale = (id: string, over: Record<string, unknown>) => ({
  id, organization_id: E2E_ORG_ID, sale_number: `POS/26-27/${id}`, sale_type: "pos", sale_date: new Date().toISOString(),
  customer_id: null, payment_status: "completed", is_cancelled: false, deleted_at: null, sale_return_adjust: 0, refund_amount: 0,
  cash_amount: 0, card_amount: 0, upi_amount: 0, discount_amount: 0, flat_discount_amount: 0, points_redeemed_amount: 0,
  gross_amount: 0, round_off: 0, ...over,
});

test("Account Tally prints the thermal acknowledgement slip", async ({ page, backend }) => {
  await page.addInitScript(() => {
    window.print = () => {
      const slip = document.querySelector(".cash-tally-slip");
      (window.top as unknown as { __printed?: unknown[] }).__printed ??= [];
      (window.top as unknown as { __printed: unknown[] }).__printed.push(slip?.textContent ?? null);
    };
  });
  Object.assign(backend.tables.settings[0], { business_name: "Patel R Choice", sale_settings: { branch_code: "PRCL" } });
  backend.addRows("sales", [
    sale("1", { payment_method: "cash", net_amount: 4148, paid_amount: 4148, cash_amount: 4148, discount_amount: 50, flat_discount_amount: 20, points_redeemed_amount: 30 }),
    sale("2", { payment_method: "card", net_amount: 6840, paid_amount: 6840, card_amount: 6840 }),
    sale("3", { payment_method: "upi", net_amount: 11630, paid_amount: 11630, upi_amount: 11630, discount_amount: 100 }),
  ]);
  backend.addRows("sale_returns", [
    { id: "r1", organization_id: E2E_ORG_ID, net_amount: 299, return_date: today, refund_type: "cash_refund", payment_method: "cash", deleted_at: null },
  ]);
  // 243 days closed before: this one is No. 244.
  await page.route(/\/rest\/v1\/daily_tally_snapshot\?.*tally_date=lte\./, (route) => {
    if (route.request().method() !== "HEAD") return route.fallback();
    return route.fulfill({
      status: 200,
      body: "",
      headers: { "content-range": "*/243", "access-control-allow-origin": "*", "access-control-expose-headers": "content-range" },
    });
  });

  await page.goto(`/${E2E_ORG_SLUG}/account-tally`);
  const hundreds = page.getByLabel("Number of ₹100 notes").filter({ visible: true });
  await expect(hundreds).toBeVisible({ timeout: 60_000 });
  // The day's figures load first (expected cash 4148 − 299 refund); the count is typed after.
  await expect(page.getByText("should be ₹3,849.00").filter({ visible: true })).toBeVisible({ timeout: 30_000 });
  await hundreds.fill("38");
  // ₹2,000 notes are no longer counted; coins are counted as ₹1 coins.
  await expect(page.getByLabel("Number of ₹2000 notes").filter({ visible: true })).toHaveCount(0);
  await page.getByLabel("Number of ₹1 coins").filter({ visible: true }).fill("49");
  await page.screenshot({ path: test.info().outputPath("account-tally-count.png") });

  // A kept-open window tab can hold a second (hidden) copy of the page: the one with these notes.
  const slip = page.getByTestId("cash-tally-slip").filter({ hasText: "100 x383800.00" });
  await expect(slip).toHaveCount(1);
  await expect(slip).toContainText("1 x4949.00");
  await expect(slip).not.toContainText("2000 x");
  await expect(slip).toContainText("Patel R Choice");
  await expect(slip).toContainText("No. 244");
  await expect(slip).toContainText("Branch : PRCL");
  // Sale − Discount − Points − Return = Net sale, then the net sale by mode (adds up to it).
  await expect(slip.locator('[data-slip-line="sale"]')).toHaveText("Sale (3 bills)22818.00");
  await expect(slip.locator('[data-slip-line="discount"]')).toHaveText("Less: Discount-170.00");
  await expect(slip.locator('[data-slip-line="points"]')).toHaveText("Less: Points (1 bill)-30.00");
  // Dec 2026: S/R adjust on bills (none here), not returns issued; the cash refund is its own line.
  await expect(slip.locator('[data-slip-line="sale-return"]')).toHaveText("Less: S/R adjust0.00");
  await expect(slip.locator('[data-slip-line="sr-refund"]')).toHaveText("Less: S/R refund-299.00");
  await expect(slip).not.toContainText("Sale return");
  await expect(slip.locator('[data-slip-line="net-sale"]')).toHaveText("NET SALE22319.00");
  await expect(slip.locator('[data-slip-line="cash"]')).toHaveText("Cash3849.00");
  await expect(slip.locator('[data-slip-line="card"]')).toHaveText("Card6840.00");
  await expect(slip.locator('[data-slip-line="upi"]')).toHaveText("UPI11630.00");
  await expect(slip.locator('[data-slip-line="total"]')).toHaveText("TOTAL :22319.00");
  await expect(slip).toContainText("Rupees Twenty Two Thousand Three Hundred Nineteen Only");
  // Cash count: opening + cash received = expected; counted; no short / excess.
  await expect(slip.locator('[data-slip-line="opening"]')).toHaveText("Opening cash0.00");
  await expect(slip.locator('[data-slip-line="cash-received"]')).toHaveText("+ Cash received3849.00");
  await expect(slip.locator('[data-slip-line="expected"]')).toHaveText("Cash expected3849.00");
  await expect(slip.locator('[data-slip-line="counted"]')).toHaveText("CASH COUNTED3849.00");
  await expect(slip.locator('[data-slip-line="difference"]')).toHaveCount(0);

  await page.getByTestId("cash-tally-slip-print").filter({ visible: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __printed?: unknown[] }).__printed?.length ?? 0), { timeout: 20_000 }).toBe(1);
  const [printed] = (await page.evaluate(() => (window as unknown as { __printed: string[] }).__printed));
  expect(printed).toContain("Acknowledgement Receipt");
  expect(printed).toContain("NET SALE22319.00");

  // Screenshot of the slip itself, as the printer gets it.
  const html = await slip.evaluate((el) => el.outerHTML);
  const shot = await page.context().newPage();
  await shot.setContent(`<body style="margin:0;background:#fff">${html}</body>`);
  await shot.setViewportSize({ width: 320, height: 900 });
  await shot.screenshot({ path: test.info().outputPath("cash-tally-slip.png"), fullPage: true });
  await shot.close();
});

test("Branch code is set in Settings → Company", async ({ page, backend }) => {
  void backend;
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  const input = page.locator("#branch_code").filter({ visible: true });
  await expect(input).toBeVisible({ timeout: 60_000 });
  await input.fill("prcl 1");
  await expect(input).toHaveValue("PRCL1");
});
