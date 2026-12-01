import { test, expect } from "./support/test";
import { E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Patel R Choice (Dec 2026): the owner checks every shop's transactions in one list, on Windows
 * (All Shops → Transactions) and on the phone app (Home → All Shops), without switching shop.
 */
import { setupAllShopsTxns as setup } from "./support/allShopsTxnFixture";

test("Windows: All Shops → Transactions lists every shop's bills, purchases, payments and transfers", async ({ page, backend }) => {
  setup(backend);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/all-shops`);
  await expect(page.getByTestId("all-shops-row").filter({ visible: true })).toHaveCount(3, { timeout: 60_000 });
  await page.getByTestId("all-shops-view-transactions").filter({ visible: true }).click();

  const list = page.getByTestId("all-shops-transactions").filter({ visible: true });
  const rows = list.getByTestId("txn-row");
  await expect(rows).toHaveCount(5);
  // Newest first, each with its shop.
  await expect(rows.nth(0)).toContainText("PRCL");
  await expect(rows.nth(0)).toContainText("POS/26-27/41");
  await expect(rows.nth(0)).toContainText("SITA PATEL");
  await expect(rows.nth(0)).toContainText("UPI");
  await expect(rows.nth(1)).toContainText("PRCM");
  await expect(rows.nth(1)).toContainText("SPYKAR LIFESTYLE");
  await expect(rows.nth(1)).toContainText("₹45,000");
  await expect(rows.nth(2)).toContainText("POS/26-27/7");
  await expect(rows.nth(3)).toContainText("MEENA SHAH"); // receipt: the customer's name
  await expect(rows.nth(4)).toContainText("E2E Demo Shop → PRCM");
  await expect(list).not.toContainText("SOMEONE ELSE");
  await expect(list.getByTestId("txn-total-sale")).toContainText("₹7,991 · 2");
  await page.screenshot({ path: test.info().outputPath("all-shops-transactions.png") });

  // One shop, one type.
  await list.getByTestId("txn-shop-filter").getByRole("button", { name: "PRCL" }).click();
  await expect(rows).toHaveCount(2);
  await list.getByTestId("txn-type-filter").getByRole("button", { name: "Payments received" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("RCP/3");
  await list.getByTestId("txn-type-filter").getByRole("button", { name: "Payments received" }).click();
  await list.getByTestId("txn-shop-filter").getByRole("button", { name: "All shops" }).click();

  // Search by customer.
  await list.getByLabel("Search transactions").fill("sita");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("POS/26-27/41");

  // The bill opens here, read only, with its items; "Open in PRCL" switches to that shop.
  await rows.first().click();
  const detail = page.getByTestId("txn-detail");
  await expect(detail).toContainText("SPYKAR T SHIRT · BLACK");
  await expect(detail).toContainText("3 × ₹2,299");
  await expect(detail.getByTestId("txn-open-in-shop")).toHaveText(/Open in PRCL/);
  await detail.getByTestId("txn-open-in-shop").click();
  await expect(page).toHaveURL(/\/patel-r-choice-prcl\/pos-dashboard$/);
});

test("Windows: a shop's Sales figure on the summary opens that shop's bills", async ({ page, backend }) => {
  setup(backend);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/all-shops`);
  const rows = page.getByTestId("all-shops-row").filter({ visible: true });
  await expect(rows).toHaveCount(3, { timeout: 60_000 });
  await rows.nth(1).getByTestId("all-shops-sales").click();
  const list = page.getByTestId("all-shops-transactions").filter({ visible: true });
  await expect(list.getByTestId("txn-row")).toHaveCount(1);
  await expect(list.getByTestId("txn-row").first()).toContainText("POS/26-27/41");
});
