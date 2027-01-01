import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Settings → POS → Close day (Patel R Choice, Nov 2026; off by default): after Account Tally
 * closes the day, new POS bills are dated the next day. Emergency: bill today anyway (today only).
 */
const istYmd = (offsetDays = 0) => {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
};
const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "COTTON SHIRT", brand: "ACME", category: "SHIRTS", style: null,
  color: "BLUE", hsn_code: "6205", gst_per: 5, uom: "NOS", product_type: "goods", status: "active", deleted_at: null,
};
const variant = {
  id: "v1", product_id: "p1", organization_id: E2E_ORG_ID, size: "M", color: "BLUE", barcode: "100001", sale_price: 999,
  mrp: 999, pur_price: 500, stock_qty: 10, active: true, deleted_at: null, products: product,
};
const closedToday = () => ({
  id: "snap-1", organization_id: E2E_ORG_ID, tally_date: istYmd(), opening_cash: 0, expected_cash: 500, physical_cash: 500,
  difference_amount: 0, leave_in_drawer: 500, deposit_to_bank: 0, handover_to_owner: 0, notes: null, created_at: new Date().toISOString(),
  denomination_data: { counts: { 500: 1 }, coins: 0, accountTally: { version: 1, closedBy: "OWNER", closedAt: new Date().toISOString() } },
});
const billDayLabel = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return `${String(d).padStart(2, "0")} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${y}`;
};

async function saveBill(page: import("@playwright/test").Page) {
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  const scan = page.getByPlaceholder(/^Scan barcode or search/).filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  await scan.fill("100001");
  await scan.press("Enter");
  await expect(page.locator("[data-pos-cart-row]", { hasText: "100001" }).filter({ visible: true })).toHaveCount(1);
}

function setup(backend: import("./support/mockBackend").MockBackend, sale: Record<string, unknown>) {
  backend.tables.settings[0].sale_settings = sale;
  backend.addRows("products", [product]).addRows("product_variants", [variant]).addRows("daily_tally_snapshot", [closedToday()]);
  backend.onRpc("save_sale_with_items_numbered", (args) => {
    const s = args.p_sale as Record<string, unknown>;
    return { sale: { ...s, id: "sale-1", sale_number: "POS/26-27/1" }, items_inserted: 1, settled: true };
  });
}

test("today closed in Account Tally: POS says so and the bill is dated tomorrow", async ({ page, backend }) => {
  setup(backend, { pos_close_day_enabled: true });
  await saveBill(page);
  const tomorrow = istYmd(1);
  await expect(page.getByTestId("pos-day-closed").filter({ visible: true })).toHaveText(`Day closed · bills dated ${billDayLabel(tomorrow)}`);
  await page.screenshot({ path: test.info().outputPath("pos-day-closed.png") });
  await page.keyboard.press("F1");
  await expect(page.getByRole("alertdialog", { name: "Invoice Saved!" })).toBeVisible();
  const [save] = backend.rpcCalls("save_sale_with_items_numbered") as Array<{ p_sale: Record<string, unknown> }>;
  expect(String(save.p_sale.sale_date).slice(0, 10)).toBe(tomorrow);
});

test("setting off (default): bills stay on today even when the day is closed", async ({ page, backend }) => {
  setup(backend, {});
  await saveBill(page);
  await expect(page.getByTestId("pos-day-closed")).toHaveCount(0);
  await page.keyboard.press("F1");
  await expect(page.getByRole("alertdialog", { name: "Invoice Saved!" })).toBeVisible();
  const [save] = backend.rpcCalls("save_sale_with_items_numbered") as Array<{ p_sale: Record<string, unknown> }>;
  const day = save.p_sale.sale_date ? String(save.p_sale.sale_date).slice(0, 10) : istYmd();
  expect(day).toBe(istYmd());
});

test("emergency 'bill today anyway' keeps today's date, for today only", async ({ page, backend }) => {
  setup(backend, { pos_close_day_enabled: true, pos_close_day_override_date: istYmd() });
  await saveBill(page);
  await expect(page.getByTestId("pos-day-closed")).toHaveCount(0);
});

test("Settings → POS: Close day switch, today's status and the emergency option", async ({ page, backend }) => {
  setup(backend, { pos_close_day_enabled: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/sale-settings`);
  await page.getByRole("tab", { name: /POS/ }).filter({ visible: true }).first().click({ timeout: 60_000 });
  const status = page.getByTestId("pos-close-day-status").filter({ visible: true });
  await status.scrollIntoViewIfNeeded();
  await expect(status).toContainText(`Today (${billDayLabel(istYmd())}) is closed. POS bills are dated ${billDayLabel(istYmd(1))}.`);
  await status.getByLabel("Emergency: bill today anyway").check();
  await expect(status).toContainText("Billing on today anyway (emergency).");
  await page.screenshot({ path: test.info().outputPath("settings-close-day.png") });
});
