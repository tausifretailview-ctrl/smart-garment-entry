import { test, expect } from "./support/test";
import type { Page } from "@playwright/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Payments → Customer / Supplier Payment with nine pending bills: bills grid on the left,
 * voucher card on the right. Auto-fill ticks oldest first and part pays the last bill, the
 * Save button stays on screen, and the vouchers written match what the grid showed.
 */
const BILLS: Array<[no: string, date: string, net: number, paid: number]> = [
  ["41", "2026-10-18", 18450, 10000],
  ["48", "2026-11-02", 12300, 0],
  ["52", "2026-11-09", 6780, 2000],
  ["57", "2026-11-21", 9940, 0],
  ["61", "2026-11-27", 15200, 0],
  ["65", "2026-12-02", 644, 0],
  ["72", "2026-12-10", 122515, 5000],
  ["79", "2026-12-17", 8060, 0],
  ["84", "2026-12-22", 3390, 0],
];
const PENDING = 180279;
const base = { organization_id: E2E_ORG_ID, is_cancelled: false, deleted_at: null };

if (process.env.SHOT_DIR) test.use({ deviceScaleFactor: 2 });
async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
}
async function expectSaveOnScreen(page: Page) {
  for (const size of [{ width: 1090, height: 740 }, { width: 1366, height: 768 }, { width: 1680, height: 900 }, { width: 1920, height: 940 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(size);
    // Bill text stays easy to read (Tausif, 26 Dec 2026: was too small).
    const fontPx = await page.locator("table.pay-grid tbody td").nth(3).evaluate((td) => parseFloat(getComputedStyle(td).fontSize));
    expect(fontPx).toBeGreaterThanOrEqual(size.width >= 1920 ? 17 : 14);
    // Every column fits with room to spare (fonts are a little wider on some computers).
    await expect
      .poll(() =>
        page.locator("table.pay-grid").evaluate((el) => {
          const t = el as HTMLElement;
          const room = (t.closest(".rounded-xl") as HTMLElement).clientWidth;
          t.style.width = "1px"; // shrinks to the least width its columns need
          const needs = t.getBoundingClientRect().width;
          t.style.width = "";
          return room - needs;
        }),
      )
      .toBeGreaterThanOrEqual(15);
    await expect(page.getByRole("button", { name: "Record Payment" })).toBeInViewport({ ratio: 1 });
  }
}

for (const [where, path] of [["Payments", "accounts-payments"], ["Accounts Management", "accounts"]] as const) {
  test(`${where}: Customer Payment, nine pending invoices, auto-fill, part payment, Ctrl+S`, async ({ page, backend }) => {
    backend
      .addRows("customers", [{ ...base, id: "cust-1", customer_name: "AAMAN TRADERS", phone: "9876543210", opening_balance: 0 }])
      .addRows(
        "sales",
        BILLS.map(([no, date, net, paid]) => ({
          ...base, id: `sale-${no}`, sale_number: `INV/26-27/${no}`, sale_date: date, sale_type: "invoice",
          net_amount: net, paid_amount: paid, sale_return_adjust: 0, payment_status: paid ? "partial" : "pending",
          payment_method: "pay_later", cash_amount: 0, card_amount: 0, upi_amount: 0,
          customer_id: "cust-1", customer_name: "AAMAN TRADERS", customer_phone: "9876543210", customer_address: null,
        })),
      );
    backend.addRows(
      "voucher_entries",
      BILLS.filter((b) => b[3] > 0).map(([no, date, , paid], i) => ({
        ...base, id: `old-${no}`, voucher_number: `RCP/26-27/${i + 1}`, voucher_type: "receipt", voucher_date: date,
        reference_type: "sale", reference_id: `sale-${no}`, total_amount: paid, discount_amount: 0, payment_method: "cash",
        description: `Payment for: INV/26-27/${no}`, created_at: `${date}T10:00:00+05:30`,
      })),
    );
    backend.onRpc("get_customer_party_balances_all", () => [
      { customer_id: "cust-1", customer_name: "AAMAN TRADERS", signed_balance: PENDING, advance_available: 0, direction: "Dr", net_position: PENDING, total_dr: PENDING, total_cr: 0, net_receivable: PENDING },
    ]);
    backend.onRpc("get_customer_financial_snapshot_batch", () => [
      { customer_id: "cust-1", outstanding_dr: PENDING, advance_available: 0, cn_available_total: 0, cn_pending_count: 0, gross_outstanding_dr: PENDING, net_position: PENDING },
    ]);
    backend.onRpc("generate_voucher_number", () => "RCP/26-27/10915");

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/${E2E_ORG_SLUG}/${path}?tab=customer-payment`);
    await page.getByRole("combobox").filter({ hasText: /customer/i }).first().click({ timeout: 60_000 });
    await page.getByRole("option", { name: /AAMAN/ }).click();

    const rows = page.getByTestId("cp-invoice-row");
    await expect(rows).toHaveCount(9);
    await expect(rows.first()).toContainText("INV/26-27/41"); // oldest first

    // Enter in the search box must not save a payment.
    await rows.first().click();
    await page.getByPlaceholder("Search bill no / amount").fill("INV/26-27/7");
    await page.keyboard.press("Enter");
    await expect(rows).toHaveCount(2);
    await page.getByPlaceholder("Search bill no / amount").fill("");

    await page.getByLabel("Amount to spread over bills").fill("30000");
    await page.getByRole("button", { name: "Auto-fill oldest first" }).click();
    await expect(page.getByPlaceholder("Enter amount")).toHaveValue("30000.00");
    await expect(page.getByTestId("cp-grid-pay-total")).toHaveText("₹30,000");
    await expect(rows.nth(3)).toContainText("part · ₹5,470 left");
    await expect(rows.nth(4).getByRole("checkbox")).not.toBeChecked();
    await expect(page.getByTestId("pay-summary")).toContainText("Collect now₹30,000");
    expect(backend.calls.filter((c) => c.kind === "insert" && c.name === "voucher_entries")).toEqual([]);

    // The tick box itself toggles once, by mouse and by keyboard.
    await rows.nth(4).getByRole("checkbox").click();
    await expect(rows.nth(4).getByRole("checkbox")).toBeChecked();
    await page.keyboard.press("Space");
    await expect(rows.nth(4).getByRole("checkbox")).not.toBeChecked();

    await expectSaveOnScreen(page);
    // Discount opens inside the card and comes off the cash to collect.
    await page.getByRole("button", { name: /Discount \(optional\)/ }).click();
    await page.getByPlaceholder("Auto from %").fill("1000");
    await expect(page.getByTestId("pay-summary")).toContainText("Collect now₹29,000");
    await page.getByPlaceholder("Auto from %").fill("");
    await page.getByRole("button", { name: /Discount \(optional\)/ }).click();
    await page.locator(".pay-card-body").evaluate((el) => el.scrollTo(0, 0));
    await shot(page, `${path}_customer_1440`);
    await page.setViewportSize({ width: 1090, height: 740 });
    await shot(page, `${path}_customer_1090`);
    await page.setViewportSize({ width: 1366, height: 768 });
    await shot(page, `${path}_customer_1366`);
    await page.setViewportSize({ width: 1920, height: 940 });
    await shot(page, `${path}_customer_1920`);
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.keyboard.press("Control+s");
    await expect
      .poll(() =>
        backend.calls
          .filter((c) => c.kind === "insert" && c.name === "voucher_entries")
          .flatMap((c) => (Array.isArray(c.body) ? c.body : [c.body]) as Array<Record<string, unknown>>)
          .map((v) => [v.reference_id, v.total_amount]),
      )
      .toEqual([["sale-41", 8450], ["sale-48", 12300], ["sale-52", 4780], ["sale-57", 4470]]);
  });

  test(`${where}: Supplier Payment, nine pending bills, auto-fill, part payment`, async ({ page, backend }) => {
    backend.onRpc("generate_voucher_number", () => "PAY/26-27/412");
    backend
      .addRows("suppliers", [{ ...base, id: "sup-1", supplier_name: "GOLDEN THREADS", phone: "9876543210", email: null, opening_balance: 0 }])
      .addRows(
        "purchase_bills",
        BILLS.map(([no, date, net, paid]) => ({
          ...base, id: `bill-${no}`, supplier_id: "sup-1", supplier_name: "GOLDEN THREADS", supplier_invoice_no: `GT/${no}`,
          software_bill_no: `PUR/26-27/${no}`, bill_date: date, net_amount: net, paid_amount: paid,
          payment_status: paid ? "partial" : "unpaid",
        })),
      )
      .addRows("voucher_entries", [{
        ...base, id: "adv-1", voucher_number: "PAY/26-27/88", voucher_type: "payment", voucher_date: "2026-12-01",
        reference_type: "supplier", reference_id: "sup-1", total_amount: 5000, discount_amount: 0, payment_method: "cash",
        description: "Advance Payment to GOLDEN THREADS", created_at: "2026-12-01T10:00:00+05:30",
      }]);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/${E2E_ORG_SLUG}/${path}?tab=supplier-payment`);
    await page.getByRole("combobox").filter({ hasText: /Select supplier/ }).click({ timeout: 60_000 });
    await page.getByRole("option", { name: /GOLDEN THREADS/ }).first().click();

    const rows = page.getByTestId("sp-bill-row");
    await expect(rows).toHaveCount(9);
    // An advance ticked against a bill lowers what is paid now, on the bill and in the total.
    await rows.nth(0).click();
    await page.getByTestId("sp-advance-row").click();
    await expect(page.getByPlaceholder("Enter amount")).toHaveValue("3450.00");
    await expect(page.getByTestId("pay-summary")).toContainText("Advance adjusted− ₹5,000Pay now₹3,450");
    await expect(rows.nth(0)).toContainText("+ adv ₹5,000");
    await shot(page, `${path}_supplier_advance`);
    await page.getByLabel("Amount to spread over bills").fill("30000");
    await page.getByRole("button", { name: "Auto-fill oldest first" }).click();
    await expect(page.getByPlaceholder("Enter amount")).toHaveValue("30000.00");
    await expect(rows.nth(3)).toContainText("part · ₹5,470 left");
    await expectSaveOnScreen(page);
    await shot(page, `${path}_supplier_1440`);
    await page.setViewportSize({ width: 1920, height: 940 });
    await shot(page, `${path}_supplier_1920`);
    await page.setViewportSize({ width: 1090, height: 740 });
    await shot(page, `${path}_supplier_1090`);

    await page.getByRole("button", { name: "Record Payment" }).click();
    await expect
      .poll(() =>
        backend.calls
          .filter((c) => c.kind === "insert" && c.name === "voucher_entries")
          .flatMap((c) => (Array.isArray(c.body) ? c.body : [c.body]) as Array<Record<string, unknown>>)
          .map((v) => [v.reference_id, v.total_amount]),
      )
      .toEqual([["bill-41", 8450], ["bill-48", 12300], ["bill-52", 4780], ["bill-57", 4470]]);
  });
}

test("Supplier Payment with a return to adjust: the extra CN offset column fits too", async ({ page, backend }) => {
  backend.onRpc("generate_voucher_number", () => "PAY/26-27/412");
  backend
    .addRows("suppliers", [{ ...base, id: "sup-1", supplier_name: "GOLDEN THREADS", phone: "9876543210", email: null, opening_balance: 0 }])
    .addRows(
      "purchase_bills",
      BILLS.map(([no, date, net, paid]) => ({
        ...base, id: `bill-${no}`, supplier_id: "sup-1", supplier_name: "GOLDEN THREADS", supplier_invoice_no: `GT/${no}`,
        software_bill_no: `PUR/26-27/${no}`, bill_date: date, net_amount: net, paid_amount: paid,
        payment_status: paid ? "partial" : "unpaid",
      })),
    )
    .addRows("voucher_entries", [
      { ...base, id: "cn-1", voucher_number: "CN/26-27/14", voucher_type: "credit_note", voucher_date: "2026-11-02",
        reference_type: "supplier", reference_id: "sup-1", total_amount: 5000, discount_amount: 0, description: "Purchase return" },
    ])
    .addRows("purchase_returns", [
      { ...base, id: "pr-0", supplier_id: "sup-1", supplier_name: "GOLDEN THREADS", return_number: "PR/26-27/4",
        return_date: "2026-11-02", net_amount: 5000, credit_status: "pending", credit_note_id: "cn-1", original_bill_number: "GT/41" },
      { ...base, id: "pr-1", supplier_id: "sup-1", supplier_name: "GOLDEN THREADS", return_number: "PR/26-27/9",
        return_date: "2026-12-05", net_amount: 12500, credit_status: "adjusted_outstanding" },
    ]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/accounts?tab=supplier-payment`);
  await page.getByRole("combobox").filter({ hasText: /Select supplier/ }).click({ timeout: 60_000 });
  await page.getByRole("option", { name: /GOLDEN THREADS/ }).first().click();
  await expect(page.getByTestId("sp-bill-row").first()).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "CN offset" })).toBeVisible();
  await page.getByTestId("sp-bill-row").last().click();
  await expectSaveOnScreen(page);
  await shot(page, "accounts_supplier_cn_1440");

  // "2 CN · details" on the oldest bill: which returns are behind its offset (8,450 = 5,000 + 3,450).
  const ticked = await page.getByTestId("sp-bill-row").getByRole("checkbox", { checked: true }).count();
  await page.getByRole("button", { name: "CN offset details of GT/41" }).click();
  const dialog = page.getByTestId("cn-offset-dialog");
  await expect(dialog.getByTestId("cn-offset-sum")).toContainText("Bill pending8,450.00Less CN offset−8,450.00Left after CN0.00");
  await expect(dialog.getByTestId("cn-offset-note")).toHaveText([
    /PR\/26-27\/4.*CN\/26-27\/14.*returned from bill GT\/41.*Not adjusted yet.*02\/11\/26.*5,000\.00.*−5,000\.00/,
    /PR\/26-27\/9.*Adjusted in outstanding.*05\/12\/26.*12,500\.00.*−3,450\.00/,
  ]);
  await shot(page, "accounts_supplier_cn_bill");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(await page.getByTestId("sp-bill-row").getByRole("checkbox", { checked: true }).count()).toBe(ticked); // the row was not ticked

  await page.getByRole("button", { name: /CN \/ returns/ }).click();
  await expect(dialog.getByTestId("cn-offset-total")).toHaveText("17,500.00");
  await expect(dialog.getByTestId("cn-offset-note").nth(1)).toContainText("GT/41−3,450.00GT/48−9,050.00");
  await shot(page, "accounts_supplier_cn_all");
  await page.keyboard.press("Escape");

  // Phone (its own layout, so the supplier is picked again): the window fits the screen.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/${E2E_ORG_SLUG}/accounts-payments?tab=supplier-payment`);
  await page.getByRole("combobox").filter({ hasText: /Select supplier/ }).click({ timeout: 20_000 });
  await page.getByText("GOLDEN THREADS").last().click();
  await expect(page.getByRole("button", { name: "CN offset details of GT/41" })).toBeVisible();
  const cut = await page.locator("table.pay-grid").evaluate((t) => t.scrollWidth - (t.closest(".rounded-xl") as HTMLElement).clientWidth);
  expect(cut).toBeLessThanOrEqual(1); // Pay now is not cut
  await page.getByRole("button", { name: "CN offset details of GT/41" }).click({ timeout: 10_000 });
  await expect(dialog.getByTestId("cn-offset-note")).toHaveCount(2);
  const box = await dialog.boundingBox({ timeout: 5_000 });
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  await expect(dialog.getByTestId("cn-offset-total")).toBeInViewport({ ratio: 1 }); // last column not cut
  await shot(page, "accounts_supplier_cn_phone");
  await page.keyboard.press("Escape");
  await page.getByTestId("sp-cn-row").last().scrollIntoViewIfNeeded();
  await shot(page, "accounts_supplier_cn_phone_grid");
});

test("Supplier Payment: tick a credit note, it comes off Pay now and saving puts it on the bill", async ({ page, backend }) => {
  backend.onRpc("generate_voucher_number", () => "PAY/26-27/412");
  backend.keepInserts("voucher_entries", "purchase_returns", "purchase_bills").honourInFilters("purchase_returns");
  const inv = (no: string, date: string, net: number) => ({
    ...base, id: `bill-${no}`, supplier_id: "sup-1", supplier_name: "GOLDEN THREADS", supplier_invoice_no: `GT/${no}`,
    software_bill_no: `PUR/26-27/${no}`, bill_date: date, net_amount: net, paid_amount: 0, payment_status: "unpaid",
  });
  const cn = (id: string, amount: number) => ({
    ...base, id, voucher_number: `CN/26-27/${id}`, voucher_type: "credit_note", voucher_date: "2026-11-02",
    reference_type: "supplier", reference_id: "sup-1", total_amount: amount, discount_amount: 0, description: "Purchase return",
  });
  const pr = (id: string, amount: number, over: object) => ({
    ...base, id: `pr-${id}`, supplier_id: "sup-1", supplier_name: "GOLDEN THREADS", return_number: `PR/26-27/${id}`,
    return_date: "2026-11-02", net_amount: amount, credit_status: "pending", credit_note_id: null, linked_bill_id: null,
    credit_available_balance: null, original_bill_number: null, ...over,
  });
  backend
    .addRows("suppliers", [{ ...base, id: "sup-1", supplier_name: "GOLDEN THREADS", phone: "9876543210", email: null, opening_balance: 0 }])
    .addRows("purchase_bills", [inv("41", "2026-10-18", 3000), inv("48", "2026-11-02", 12300)])
    .addRows("voucher_entries", [cn("14", 5000)])
    .addRows("purchase_returns", [
      pr("4", 5000, { credit_note_id: "14", original_bill_number: "GT/41" }),
      pr("9", 1200, { credit_status: "adjusted_outstanding", return_date: "2026-12-05" }), // no CN voucher: cannot be ticked
    ]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/accounts?tab=supplier-payment`);
  await page.getByRole("combobox").filter({ hasText: /Select supplier/ }).click({ timeout: 60_000 });
  await page.getByRole("option", { name: /GOLDEN THREADS/ }).first().click();

  const bills = page.getByTestId("sp-bill-row");
  const notes = page.getByTestId("sp-cn-row");
  const summary = page.getByTestId("pay-summary");
  await expect(notes).toHaveCount(2);
  await expect(notes.nth(1)).toContainText("Already in balance");
  await expect(notes.nth(1).getByRole("checkbox")).toHaveCount(0);

  // Too small a bill: the screen says how much stays, then a bigger bill takes the whole CN.
  await bills.nth(0).click();
  await notes.nth(0).click();
  await expect(notes.nth(0).getByRole("checkbox")).toBeChecked();
  await expect(page.getByTestId("sp-cn-leftover")).toContainText("only ₹3000.00 fits on bill GT/41. The other ₹2000.00 stays");
  await bills.nth(1).click();
  await expect(page.getByTestId("sp-cn-leftover")).toHaveCount(0);
  await bills.nth(0).click();
  await expect(page.getByPlaceholder("Enter amount")).toHaveValue("7300.00");
  await expect(summary).toContainText("Bills ticked (1)₹12,300CN adjusted− ₹5,000Pay now₹7,300");
  await expect(bills.nth(1)).toContainText("+ CN ₹5,000");
  await expect(notes.nth(0)).toContainText("−5,000on GT/48");
  await expect(bills.nth(1)).not.toContainText("left"); // cash + CN pay the whole bill
  await expect(notes.nth(0).getByRole("checkbox")).toBeInViewport({ ratio: 1 });
  await notes.nth(1).scrollIntoViewIfNeeded();
  await shot(page, "accounts_supplier_cn_ticked");
  await page.setViewportSize({ width: 1920, height: 940 });
  await shot(page, "accounts_supplier_cn_ticked_1920");

  // Cash and CN together: one payment voucher for the cash, and the CN on the same bill.
  await page.getByRole("button", { name: "Adjust CN + Pay" }).click();
  await expect(page.getByText("CN ₹5000.00 adjusted and payment recorded")).toBeVisible();
  const last = (name: string) => backend.calls.filter((c) => c.kind === "update" && c.name === name).at(-1)?.body;
  expect(last("purchase_returns")).toEqual({ credit_status: "adjusted", linked_bill_id: "bill-48", credit_available_balance: 0 });
  expect(last("purchase_bills")).toEqual({ paid_amount: 12300, payment_status: "paid" });
  const paid = backend.calls.filter((c) => c.kind === "insert" && c.name === "voucher_entries").map((c) => c.body as Record<string, unknown>);
  expect(paid.map((v) => [v.reference_id, v.voucher_type, v.total_amount])).toEqual([["bill-48", "payment", 7300]]);

  // The adjusted CN and the paid bill are gone from the page.
  await page.getByRole("combobox").filter({ hasText: /Select supplier/ }).click();
  await page.getByRole("option", { name: /GOLDEN THREADS/ }).first().click();
  await expect(bills).toHaveCount(1);
  await expect(notes).toHaveCount(1);
  await expect(page.getByPlaceholder("Enter amount")).toHaveValue("");
});

test("Customer Payment on a phone: Pending, Receive now and Save are on screen", async ({ page, backend }) => {
  backend
    .addRows("customers", [{ ...base, id: "cust-1", customer_name: "AAMAN TRADERS", phone: "9876543210", opening_balance: 2000 }])
    .addRows("sales", [{
      ...base, id: "sale-1", sale_number: "INV/26-27/1234", sale_date: "2026-12-02", sale_type: "invoice", net_amount: 9940,
      paid_amount: 0, sale_return_adjust: 0, payment_status: "pending", payment_method: "pay_later", cash_amount: 0,
      card_amount: 0, upi_amount: 0, customer_id: "cust-1", customer_name: "AAMAN TRADERS", customer_phone: "9876543210",
    }]);
  backend.onRpc("get_customer_party_balances_all", () => [
    { customer_id: "cust-1", customer_name: "AAMAN TRADERS", signed_balance: 11940, advance_available: 0, direction: "Dr", net_position: 11940, total_dr: 11940, total_cr: 0, net_receivable: 11940 },
  ]);
  backend.onRpc("generate_voucher_number", () => "RCP/26-27/1");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/${E2E_ORG_SLUG}/accounts-payments?tab=customer-payment`);
  await page.getByRole("combobox").filter({ hasText: /customer/i }).first().click({ timeout: 30_000 });
  await page.getByRole("button", { name: /AAMAN TRADERS/ }).click();
  const row = page.getByTestId("cp-invoice-row");
  await expect(row).toBeVisible();

  // Opening Balance first, and it can be part paid: only the typed amount is collected.
  await page.getByLabel("Amount to spread over bills").fill("500");
  await page.getByRole("button", { name: "Auto-fill oldest first" }).click();
  await expect(page.getByPlaceholder("Enter amount")).toHaveValue("500.00");
  await row.click();
  await row.scrollIntoViewIfNeeded();
  await shot(page, "customer_phone");
  await expect(row.getByRole("spinbutton")).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Record Payment" }).click({ trial: true }); // not behind the bottom menu
  await expect(page.getByRole("button", { name: "Record Payment" })).toBeInViewport({ ratio: 1 });
});
