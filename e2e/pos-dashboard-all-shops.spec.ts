import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Patel R Choice main admin (Dec 2026): on the POS Dashboard the owner picks "All shops" and sees
 * every shop's POS bills, newest first, each marked with its shop. Another shop's bill is
 * view-only here ("Open in shop").
 */
const SHOP_B = "33333333-3333-4333-8333-333333333333";
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const sale = (id: string, org: string, at: string, net: number) => ({
  id, organization_id: org, sale_number: `POS/26-27/${id}`, sale_type: "pos", sale_date: at, created_at: at,
  customer_id: null, customer_name: "Walk-in Customer", payment_status: "completed", payment_method: "cash",
  is_cancelled: false, deleted_at: null, sale_return_adjust: 0, refund_amount: 0, cash_amount: net, card_amount: 0,
  upi_amount: 0, discount_amount: 0, flat_discount_amount: 0, points_redeemed_amount: 0, gross_amount: net, round_off: 0,
  total_qty: 1, net_amount: net, paid_amount: net,
});

test("POS Dashboard: All shops lists every shop's bills with the shop; other shops' bills are view-only", async ({ page, backend }) => {
  backend.onRpc("get_sibling_shops", () => [{ id: SHOP_B, name: "PATEL R CHOICE-PRCL", slug: "patel-r-choice-prcl" }]);
  backend.addRows("sales", [
    sale("A1", E2E_ORG_ID, minutesAgo(30), 1000),
    sale("B1", SHOP_B, minutesAgo(20), 5000),
    sale("A2", E2E_ORG_ID, minutesAgo(10), 2000),
  ]);

  await page.goto(`/${E2E_ORG_SLUG}/pos-dashboard`);
  const visible = (l: import("@playwright/test").Locator) => l.filter({ visible: true });
  const picker = visible(page.getByTestId("shop-scope-picker"));
  const row = (n: string) => visible(page.locator("tr", { hasText: `POS/26-27/${n}` })).first();
  await expect(row("A2")).toBeVisible({ timeout: 60_000 });
  await expect(row("A1")).toBeVisible();
  await expect(visible(page.locator("tr", { hasText: "POS/26-27/B1" }))).toHaveCount(0);

  await picker.click();
  await page.getByRole("option", { name: "All shops (2)" }).click();
  await expect(row("B1")).toBeVisible({ timeout: 30_000 });
  await expect(row("B1").getByTestId("pos-sale-shop")).toHaveText("PATEL R CHOICE-PRCL");
  await expect(row("B1").getByTestId("pos-sale-open-in-shop")).toBeVisible();
  await expect(row("B1").getByRole("checkbox")).toHaveCount(0);
  await expect(row("A2").getByTestId("pos-sale-open-in-shop")).toHaveCount(0);
  await expect(row("A2").getByRole("checkbox")).toHaveCount(1);
  // Newest first across shops.
  const order = await visible(page.locator("tr", { hasText: "POS/26-27/" })).allTextContents();
  const idx = (n: string) => order.findIndex((t) => t.includes(`POS/26-27/${n}`));
  expect(idx("A2")).toBeLessThan(idx("B1"));
  expect(idx("B1")).toBeLessThan(idx("A1"));

  await page.reload();
  await expect(visible(page.getByTestId("shop-scope-picker"))).toContainText("All shops", { timeout: 60_000 });
  await expect(row("B1")).toBeVisible({ timeout: 30_000 });
});
