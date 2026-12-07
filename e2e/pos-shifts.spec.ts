import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";
import type { MockBackend } from "./support/mockBackend";

/**
 * Counter shifts (supermarket phase 2, step 4): a cashier opens a shift on this computer's
 * counter with the cash in the drawer, bills on it (each bill carries the shift), and closes it
 * with a note count that shows short / excess. Owners see every shift on the Shift Report.
 */
const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "PARLE-G 250G", brand: "PARLE", category: "BISCUITS", style: null, color: null,
  hsn_code: "1905", gst_per: 5, uom: "NOS", product_type: "goods", status: "active", deleted_at: null,
};
const variant = {
  id: "v1", product_id: "p1", organization_id: E2E_ORG_ID, size: "None", color: null, barcode: "8901719110016",
  sale_price: 100, mrp: 100, pur_price: 80, stock_qty: 50, active: true, deleted_at: null, products: product,
};
// Opened two hours ago, but never before today's midnight: the Shift Report lists today's shifts,
// so a run just after midnight would find none.
const startOfToday = new Date();
startOfToday.setHours(0, 0, 0, 0);
const sinceMidnight = Date.now() - startOfToday.getTime();
const openedAt = new Date(Math.max(Date.now() - 2 * 3600_000, startOfToday.getTime() + Math.min(60_000, sinceMidnight / 2))).toISOString();
const openShift = {
  id: "shift-1", organization_id: E2E_ORG_ID, counter_name: "Counter 2", user_id: E2E_USER_ID, cashier_name: "RAJU",
  status: "open", opened_at: openedAt, opening_cash: 1000, closed_at: null, closing_cash: null, expected_cash: null,
  difference: null, totals: null, denominations: null, notes: null,
};
const shiftSale = (id: string, over: Record<string, unknown>) => ({
  id, organization_id: E2E_ORG_ID, sale_number: `POS/26-27/${id}`, sale_type: "pos", customer_id: null, payment_status: "completed",
  sale_return_adjust: 0, cash_amount: 0, card_amount: 0, upi_amount: 0, refund_amount: 0, is_cancelled: false, deleted_at: null,
  pos_shift_id: "shift-1", ...over,
});

/** F1 once no list or dialog is open: POS ignores F-keys while one is (e.g. the scan suggestions). */
async function pressCash(page: import("@playwright/test").Page) {
  await expect(page.locator('[data-radix-popper-content-wrapper], [role="dialog"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"])')).toHaveCount(0);
  await page.keyboard.press("F1");
}

function shopWithShifts(backend: MockBackend) {
  backend.tables.settings[0].sale_settings = { pos_shifts: { enabled: true, counters: ["Counter 1", "Counter 2"], require_shift: true } };
  backend.addRows("products", [product]).addRows("product_variants", [variant]);
  backend.onRpc("save_sale_with_items_numbered", (args) => {
    const sale = args.p_sale as Record<string, unknown>;
    return { sale: { ...sale, id: "sale-9", sale_number: "POS/26-27/9" }, items_inserted: (args.p_items as unknown[]).length, settled: true };
  });
}

test("no shift open: billing waits for Open shift, which saves the counter and the opening cash", async ({ page, backend }) => {
  shopWithShifts(backend);
  backend.addRows("pos_shifts", []);
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);

  // Asked when the POS opens; "Later" lets the cashier look around.
  const dialog = page.getByTestId("open-shift-dialog");
  await expect(dialog).toBeVisible({ timeout: 60_000 });
  await dialog.getByRole("button", { name: "Later" }).click();
  await expect(page.getByTestId("pos-shift-open").filter({ visible: true })).toBeVisible();

  // Saving a bill without a shift is refused and the window comes back.
  const scan = page.getByPlaceholder(/^Scan barcode or search/).filter({ visible: true });
  await scan.fill("8901719110016");
  await scan.press("Enter");
  await expect(page.locator("[data-pos-cart-row]").filter({ visible: true })).toHaveCount(1);
  await pressCash(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Bills are made on an open shift.");
  expect(backend.rpcCalls("save_sale_with_items_numbered")).toHaveLength(0);

  await dialog.getByRole("radio", { name: "Counter 2" }).click();
  await dialog.getByLabel("Opening cash in drawer (₹)").fill("2000");
  await page.screenshot({ path: test.info().outputPath("pos-open-shift.png") });
  await dialog.getByTestId("open-shift-save").click();
  await expect.poll(() => backend.calls.filter((c) => c.kind === "insert" && c.name === "pos_shifts").length).toBe(1);
  expect(backend.calls.find((c) => c.kind === "insert" && c.name === "pos_shifts")!.body).toMatchObject({
    organization_id: E2E_ORG_ID,
    counter_name: "Counter 2",
    opening_cash: 2000,
  });
  // This computer remembers its counter.
  // Saved once the shift is open (after the reply).
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), `ezzy-pos-counter:${E2E_ORG_ID}`)).toBe("Counter 2");
});

test("open shift: the bill carries the shift; closing counts the cash and shows short", async ({ page, backend }) => {
  shopWithShifts(backend);
  backend.addRows("pos_shifts", [openShift]).addRows("sales", [
    shiftSale("1", { payment_method: "cash", net_amount: 500, paid_amount: 500, cash_amount: 500 }),
    shiftSale("2", { payment_method: "upi", net_amount: 300, paid_amount: 300, upi_amount: 300 }),
  ]);
  // A common counter PC screen: the shift is in the bottom bar, fully on screen.
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  const chip = page.getByTestId("pos-shift-chip").filter({ visible: true });
  await expect(chip).toContainText("Counter 2 · since", { timeout: 60_000 });
  const box = (await chip.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(1366);
  expect(box.y + box.height).toBeLessThanOrEqual(768);
  await expect(page.getByTestId("open-shift-dialog")).toHaveCount(0);

  const scan = page.getByPlaceholder(/^Scan barcode or search/).filter({ visible: true });
  await scan.fill("8901719110016");
  await scan.press("Enter");
  await expect(page.locator("[data-pos-cart-row]").filter({ visible: true })).toHaveCount(1);
  await pressCash(page);
  const saved = page.getByRole("alertdialog", { name: "Invoice Saved!" });
  await expect(saved).toBeVisible();
  const [save] = backend.rpcCalls("save_sale_with_items_numbered") as Array<{ p_sale: Record<string, unknown> }>;
  expect(save.p_sale).toMatchObject({ pos_shift_id: "shift-1", net_amount: 100, cash_amount: 100 });
  // Done, like the other POS tests; Esc can land before the dialog has focus on a slow machine.
  await saved.getByRole("button", { name: "Done" }).click();
  await expect(saved).toHaveCount(0);

  // Close: opening ₹1,000 + cash ₹500 = ₹1,500 expected; ₹1,480 counted = short ₹20.
  await chip.getByTestId("pos-shift-close").click();
  const close = page.getByTestId("close-shift-dialog");
  const summary = close.getByTestId("close-shift-summary");
  await expect(summary).toContainText("Bills2");
  await expect(summary).toContainText("Cash₹500.00");
  await expect(summary).toContainText("UPI₹300.00");
  await expect(summary).toContainText("Expected in drawer₹1,500.00");
  await close.getByLabel("₹500 notes").fill("2");
  await close.getByLabel("₹200 notes").fill("2");
  await close.getByLabel("₹50 notes").fill("1");
  await close.getByLabel("Coins").fill("30");
  await expect(close.getByTestId("close-shift-difference")).toHaveText("Short₹20.00");
  // The thermal acknowledgement slip (Print slip) carries the counter, cashier and the count.
  const slip = close.getByTestId("cash-tally-slip");
  await expect(slip).toContainText("Machine : Counter 2");
  await expect(slip).toContainText("Cashier: RAJU");
  await expect(slip.locator('[data-slip-line="counted"]')).toHaveText("CASH COUNTED1480.00");
  await expect(slip.locator('[data-slip-line="upi"]')).toHaveText("UPI300.00");
  await expect(slip.locator('[data-slip-line="opening"]')).toHaveText("Opening cash1000.00");
  await expect(slip.locator('[data-slip-line="expected"]')).toHaveText("Cash expected1500.00");
  await expect(slip.locator('[data-slip-line="difference"]')).toHaveText("Cash short20.00");
  await expect(close.getByTestId("cash-tally-slip-print")).toBeEnabled();
  await page.screenshot({ path: test.info().outputPath("pos-close-shift.png") });
  await close.getByTestId("close-shift-save").click();
  await expect.poll(() => backend.calls.filter((c) => c.kind === "update" && c.name === "pos_shifts").length).toBe(1);
  expect(backend.calls.find((c) => c.kind === "update" && c.name === "pos_shifts")!.body).toMatchObject({
    status: "closed",
    closing_cash: 1480,
    expected_cash: 1500,
    totals: { bills: 2, sales: 800, cash: 500, upi: 300, card: 0, credit: 0, cashIn: 500 },
    denominations: { 500: 2, 200: 2, 50: 1, coins: 30 },
  });
});

test("Shift Report: each shift with short / excess, totals per cashier, and closing a shift left open", async ({ page, backend }) => {
  backend.addRows("pos_shifts", [
    { ...openShift, id: "shift-1", status: "closed", closed_at: new Date().toISOString(), closing_cash: 1480, expected_cash: 1500, difference: -20 },
    { ...openShift, id: "shift-2", counter_name: "Counter 1", cashier_name: "AMIT", user_id: "someone-else", opening_cash: 500 },
  ]).addRows("sales", [
    shiftSale("1", { payment_method: "cash", net_amount: 500, paid_amount: 500, cash_amount: 500 }),
    shiftSale("2", { payment_method: "upi", net_amount: 300, paid_amount: 300, upi_amount: 300 }),
    shiftSale("3", { pos_shift_id: "shift-2", payment_method: "cash", net_amount: 250, paid_amount: 250, cash_amount: 250 }),
  ]);
  await page.goto(`/${E2E_ORG_SLUG}/pos-shift-report`);
  const report = page.getByTestId("shift-report").filter({ visible: true });
  const rows = report.getByTestId("shift-row");
  await expect(rows).toHaveCount(2, { timeout: 60_000 });
  const raju = rows.filter({ hasText: "RAJU" });
  await expect(raju).toContainText("Counter 2");
  await expect(raju.getByTestId("shift-difference")).toHaveText("Short ₹20.00");
  await expect(rows.filter({ hasText: "AMIT" })).toContainText("₹750.00"); // expected: 500 + 250
  await expect(report.getByTestId("shift-by-cashier")).toContainText("RAJU");
  await expect(report.getByTestId("shift-by-counter")).toContainText("Counter 1");
  await page.screenshot({ path: test.info().outputPath("shift-report.png") });

  await report.getByRole("button", { name: "Close shift Counter 1" }).click();
  await expect(page.getByTestId("close-shift-dialog")).toContainText("Expected in drawer₹750.00");
});

test("a cashier with a 5% discount limit cannot save a bill with 10% off; 5% saves", async ({ page, backend }) => {
  backend.addRows("products", [product]).addRows("product_variants", [variant]);
  backend.onRpc("save_sale_with_items_numbered", (args) => {
    const sale = args.p_sale as Record<string, unknown>;
    return { sale: { ...sale, id: "sale-9", sale_number: "POS/26-27/9" }, items_inserted: (args.p_items as unknown[]).length, settled: true };
  });
  // A cashier (not the owner) whose User Rights give POS and a 5% limit.
  backend.tables.organization_members[0].role = "user";
  backend.tables.user_roles[0].role = "user";
  backend.addRows("user_permissions", [
    {
      organization_id: E2E_ORG_ID,
      user_id: E2E_USER_ID,
      permissions: { menu: { pos_sales: true }, mainMenu: { sales: true }, special: {}, limits: { pos_discount_percent: 5 } },
    },
  ]);
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  const scan = page.getByPlaceholder(/^Scan barcode or search/).filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  await scan.fill("8901719110016");
  await scan.press("Enter");
  await expect(page.locator("[data-pos-cart-row]").filter({ visible: true })).toHaveCount(1);

  const flat = page.locator(".pos-sales-footer").filter({ visible: true }).getByText("Flat Disc").locator("..").locator("input");
  const footer = page.locator(".pos-sales-footer").filter({ visible: true });
  await flat.fill("10");
  await flat.blur();
  // The bill shows the new discount before the cashier presses F1.
  await expect(footer).toContainText("−₹10.00");
  await scan.focus();
  await pressCash(page);
  await expect(page.getByText("Discount on this bill is 10% (your limit is 5%). Ask a manager to bill it.").first()).toBeVisible();
  expect(backend.rpcCalls("save_sale_with_items_numbered")).toHaveLength(0);
  await page.screenshot({ path: test.info().outputPath("pos-discount-limit.png") });
  // Esc closes the message only; the cart is not cleared (Esc is also POS "Clear").
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-pos-cart-row]").filter({ visible: true })).toHaveCount(1);

  await flat.fill("5");
  await flat.blur();
  await expect(footer).toContainText("−₹5.00");
  // Back in the scan box, like the cashier.
  await scan.focus();
  await pressCash(page);
  await expect(page.getByRole("alertdialog", { name: "Invoice Saved!" })).toBeVisible();
  expect(backend.rpcCalls("save_sale_with_items_numbered")).toHaveLength(1);
});
