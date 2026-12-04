import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Patel R Choice main admin (Dec 2026): the owner, admin in every shop, picks "All shops" on the
 * Dashboard and sees the shops' figures added up, like WhatsApp Logs' shop filter. Other logins
 * see no picker.
 */
const SHOP_B = "33333333-3333-4333-8333-333333333333";
const SHOP_C = "44444444-4444-4444-8444-444444444444";
const stats: Record<string, Record<string, number>> = {
  [E2E_ORG_ID]: { total_sales: 12000, invoice_count: 8, total_purchase: 5000, purchase_count: 1, total_receivables: 3000, total_stock_value: 90000, total_stock_qty: 400 },
  [SHOP_B]: { total_sales: 4500, invoice_count: 3, total_purchase: 0, purchase_count: 0, total_receivables: 0, total_stock_value: 30000, total_stock_qty: 150 },
  [SHOP_C]: { total_sales: 2500, invoice_count: 2, total_purchase: 1000, purchase_count: 1, total_receivables: 1500, total_stock_value: 20000, total_stock_qty: 90 },
};

type Page = import("@playwright/test").Page;
type Locator = import("@playwright/test").Locator;
// The router's copy and the tab copy of the Dashboard can both be mounted for a moment.
const visible = (l: Locator) => l.filter({ visible: true });
const picker = (page: Page) => visible(page.getByTestId("shop-scope-picker"));
const card = (page: Page, title: string) =>
  visible(page.locator(".dashboard-metric-card-inner", { has: page.getByText(title, { exact: true }) }));

test("Dashboard: This shop, All shops added up, then one other shop; the choice is kept", async ({ page, backend }) => {
  backend.onRpc("get_sibling_shops", () => [
    { id: SHOP_B, name: "PATEL R CHOICE-PRCL", slug: "patel-r-choice-prcl" },
    { id: SHOP_C, name: "P RCHOICE-PRCM", slug: "p-rchoice-prcm" },
  ]);
  // A trading shop (it has bills): opens on itself.
  backend.addRows("sales", [{ id: "e2e-bill-1", organization_id: E2E_ORG_ID }]);
  const asked: string[] = [];
  backend.onRpc("get_erp_dashboard_stats", (args) => {
    asked.push(String(args.p_org_id));
    return stats[String(args.p_org_id)] ?? {};
  });

  await page.goto(`/${E2E_ORG_SLUG}`);
  await expect(picker(page)).toBeVisible({ timeout: 60_000 });
  await expect(card(page, "Total Sales")).toContainText("12,000", { timeout: 30_000 });

  await picker(page).click();
  await page.getByRole("option", { name: "All shops (3)" }).click();
  await expect(card(page, "Total Sales")).toContainText("19,000", { timeout: 30_000 });
  await expect(card(page, "Invoices")).toContainText("13");
  await expect(card(page, "Total Purchase")).toContainText("6,000");
  await expect(card(page, "Stock Value")).toContainText("1,40,000");
  await expect(visible(page.getByTestId("dashboard-status"))).toContainText("3 shops added up");
  await expect(visible(page.getByTestId("dashboard-charts-this-shop"))).toBeVisible();
  expect(new Set(asked)).toEqual(new Set([E2E_ORG_ID, SHOP_B, SHOP_C]));

  await picker(page).click();
  await page.getByRole("option", { name: "PATEL R CHOICE-PRCL" }).click();
  await expect(card(page, "Total Sales")).toContainText("4,500", { timeout: 30_000 });
  await expect(visible(page.getByTestId("dashboard-status"))).toContainText("PATEL R CHOICE-PRCL");

  // Kept on this computer for this screen.
  await page.reload();
  await expect(picker(page)).toContainText("PATEL R CHOICE-PRCL", { timeout: 60_000 });
  await expect(card(page, "Total Sales")).toContainText("4,500", { timeout: 30_000 });

  await picker(page).click();
  await page.getByRole("option", { name: /^This shop/ }).click();
  await expect(card(page, "Total Sales")).toContainText("12,000", { timeout: 30_000 });
  await expect(visible(page.getByTestId("dashboard-charts-this-shop"))).toHaveCount(0);
});

test("Dashboard: the owner's head-office login (no bills of its own) opens on all shops", async ({ page, backend }) => {
  backend.onRpc("get_sibling_shops", () => [
    { id: SHOP_B, name: "PATEL R CHOICE-PRCL", slug: "patel-r-choice-prcl" },
    { id: SHOP_C, name: "P RCHOICE-PRCM", slug: "p-rchoice-prcm" },
  ]);
  const own = { ...stats[E2E_ORG_ID], total_sales: 0, invoice_count: 0, total_purchase: 0, purchase_count: 0, total_receivables: 0 };
  backend.onRpc("get_erp_dashboard_stats", (args) => (String(args.p_org_id) === E2E_ORG_ID ? own : stats[String(args.p_org_id)] ?? {}));

  await page.goto(`/${E2E_ORG_SLUG}`);
  await expect(picker(page)).toContainText("All shops (3)", { timeout: 60_000 });
  await expect(card(page, "Total Sales")).toContainText("7,000", { timeout: 30_000 });
  await expect(visible(page.getByTestId("dashboard-status"))).toContainText("3 shops added up");

  // "This shop" is kept too, though the default is all shops.
  await picker(page).click();
  await expect(page.getByRole("option", { name: /^This shop .*no bills/ })).toBeVisible();
  await page.getByRole("option", { name: /^This shop/ }).click();
  await expect(card(page, "Total Sales")).not.toContainText("7,000", { timeout: 30_000 });
  await page.reload();
  await expect(picker(page)).toContainText("This shop", { timeout: 60_000 });
});

test("Dashboard: a login with one shop sees no shop picker", async ({ page, backend }) => {
  backend.onRpc("get_sibling_shops", () => []);
  backend.onRpc("get_erp_dashboard_stats", () => stats[E2E_ORG_ID]);
  await page.goto(`/${E2E_ORG_SLUG}`);
  await expect(card(page, "Total Sales")).toContainText("12,000", { timeout: 60_000 });
  await expect(picker(page)).toHaveCount(0);
});
