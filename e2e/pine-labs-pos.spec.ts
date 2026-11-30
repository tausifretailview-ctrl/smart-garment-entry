import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";
import type { MockBackend } from "./support/mockBackend";
import type { Page } from "@playwright/test";

/**
 * Pine Labs card machine (Patel R Choice, Nov 2026): with the machine switched on, POS Card / UPI
 * send the amount to the machine and the bill saves only when the machine approves. The Pine Labs
 * service is played by the test (the pine-labs-terminal edge function is answered here).
 */
const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "COTTON SHIRT", brand: "ACME", category: "SHIRTS", style: null,
  color: "BLUE", hsn_code: "6205", gst_per: 5, uom: "NOS", product_type: "goods", status: "active", deleted_at: null,
};
const variant = {
  id: "v1", product_id: "p1", organization_id: E2E_ORG_ID, size: "M", color: "BLUE", barcode: "100001", sale_price: 999,
  mrp: 999, pur_price: 500, stock_qty: 10, active: true, deleted_at: null, products: product,
};

type Machine = { calls: Array<Record<string, unknown>>; statuses: Array<Record<string, unknown>>; upload?: Record<string, unknown>; uploadStatus?: number; cancel?: Record<string, unknown> };

async function withMachine(page: Page, backend: MockBackend, machine: Machine, on = true) {
  backend.tables.settings[0].sale_settings = on ? { pine_labs_enabled: true, branch_code: "PRCM" } : {};
  backend.addRows("products", [product]).addRows("product_variants", [variant]);
  if (on) {
    backend.addRows("pine_labs_settings", [
      { organization_id: E2E_ORG_ID, enabled: true, environment: "uat", merchant_id: "665500", store_id: "1064120", client_id: "2166993", terminals: [], auto_cancel_minutes: 5 },
    ]);
  }
  backend.onRpc("save_sale_with_items_numbered", (args) => {
    const s = args.p_sale as Record<string, unknown>;
    return { sale: { ...s, id: "sale-1", sale_number: "POS/26-27/1" }, items_inserted: 1, settled: true };
  });
  backend.onRpc("link_pine_labs_payment", () => true);
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
  await page.route(/\/functions\/v1\/pine-labs-terminal/, async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const body = JSON.parse(route.request().postData() || "{}") as Record<string, unknown>;
    machine.calls.push(body);
    if (body.action === "upload") {
      return route.fulfill({ status: machine.uploadStatus ?? 200, headers: cors, json: machine.upload ?? { transactionId: "txn-1", ptrn: 501, transactionNumber: "PRCM26113019180042", status: "pending" } });
    }
    if (body.action === "cancel") return route.fulfill({ headers: cors, json: machine.cancel ?? { status: "cancelled", message: "Cancelled", ptrn: 501, payment: null } });
    const next = machine.statuses.length > 1 ? machine.statuses.shift()! : machine.statuses[0] ?? { status: "pending", message: "", ptrn: 501, payment: null };
    return route.fulfill({ headers: cors, json: next });
  });
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  const scan = page.getByPlaceholder(/^Scan barcode or search/).filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  await scan.fill("100001");
  await scan.press("Enter");
  await expect(page.locator("[data-pos-cart-row]", { hasText: "100001" }).filter({ visible: true })).toHaveCount(1);
}

const pending = { status: "pending", message: "", ptrn: 501, payment: null };
const saves = (backend: MockBackend) => backend.rpcCalls("save_sale_with_items_numbered") as Array<{ p_sale: Record<string, unknown> }>;

test("UPI: amount goes to the machine, POS waits, and the bill saves as UPI when the machine approves", async ({ page, backend }) => {
  const machine: Machine = {
    calls: [],
    statuses: [pending, { status: "approved", message: "TXN APPROVED", ptrn: 501, payment: { paymentMode: "UPISALE", rrn: "409426188065", approvalCode: "000095", cardNumber: null, cardType: null, tid: "17001137" } }],
  };
  await withMachine(page, backend, machine);
  await page.keyboard.press("F2");

  const dialog = page.getByTestId("pine-labs-collect");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId("pine-labs-amount")).toHaveText("₹999.00");
  await expect(dialog.getByTestId("pine-labs-ptrn")).toHaveText("501");
  await expect(dialog.getByTestId("pine-labs-status")).toContainText("Waiting for payment on the machine");
  // Nothing is saved while the machine is waiting; Esc does not drop the payment.
  expect(saves(backend)).toHaveLength(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("pine-labs-waiting.png") });

  await expect(page.getByRole("alertdialog", { name: "Invoice Saved!" })).toBeVisible({ timeout: 20_000 });
  await expect(dialog).toHaveCount(0);
  expect(machine.calls[0]).toMatchObject({ action: "upload", organizationId: E2E_ORG_ID, amount: 999, mode: "upi", clientId: "2166993", referencePrefix: "PRCM" });
  expect(saves(backend)).toHaveLength(1);
  expect(saves(backend)[0].p_sale).toMatchObject({ payment_method: "upi", net_amount: 999, upi_amount: 999 });
  await expect.poll(() => backend.rpcCalls("link_pine_labs_payment").length).toBe(1);
  expect(backend.rpcCalls("link_pine_labs_payment")[0]).toEqual({
    p_organization_id: E2E_ORG_ID, p_transaction_id: "txn-1", p_sale_id: "sale-1", p_sale_number: "POS/26-27/1",
  });
});

test("Card pressed but the customer paid by UPI on the machine: the bill is saved as UPI", async ({ page, backend }) => {
  const machine: Machine = { calls: [], statuses: [{ status: "approved", message: "TXN APPROVED", ptrn: 501, payment: { paymentMode: "UPISALE", rrn: "1" } }] };
  await withMachine(page, backend, machine);
  await page.keyboard.press("F3");
  await expect(page.getByRole("alertdialog", { name: "Invoice Saved!" })).toBeVisible({ timeout: 20_000 });
  expect(machine.calls[0]).toMatchObject({ action: "upload", mode: "card" });
  expect(saves(backend)[0].p_sale).toMatchObject({ payment_method: "upi" });
});

test("Cancel payment: the request is withdrawn and no bill is saved", async ({ page, backend }) => {
  const machine: Machine = { calls: [], statuses: [pending] };
  await withMachine(page, backend, machine);
  await page.keyboard.press("F3");
  const dialog = page.getByTestId("pine-labs-collect");
  await expect(dialog.getByTestId("pine-labs-status")).toContainText("Waiting for payment", { timeout: 15_000 });
  await dialog.getByTestId("pine-labs-cancel").click();
  await expect(dialog).toHaveCount(0);
  expect(machine.calls.some((c) => c.action === "cancel" && c.transactionId === "txn-1")).toBe(true);
  expect(saves(backend)).toHaveLength(0);
  await expect(page.locator("[data-pos-cart-row]").filter({ visible: true })).toHaveCount(1);
});

test("the machine refuses the bill: the reason is shown, Try again sends it again, Other payment mode saves nothing", async ({ page, backend }) => {
  const machine: Machine = { calls: [], statuses: [pending], upload: { error: "INVALID SOURCE IMEI/DEVICE" }, uploadStatus: 400 };
  await withMachine(page, backend, machine);
  await page.keyboard.press("F3");
  const dialog = page.getByTestId("pine-labs-collect");
  await expect(dialog.getByTestId("pine-labs-status")).toContainText("INVALID SOURCE IMEI/DEVICE", { timeout: 15_000 });
  await dialog.getByTestId("pine-labs-retry").click();
  await expect.poll(() => machine.calls.filter((c) => c.action === "upload").length).toBe(2);
  await expect(dialog.getByTestId("pine-labs-status")).toContainText("INVALID SOURCE IMEI/DEVICE");
  await dialog.getByTestId("pine-labs-cancel").click();
  await expect(dialog).toHaveCount(0);
  expect(saves(backend)).toHaveLength(0);
});

test("Paid on machine, save bill: after the cashier confirms, the bill saves without a machine link", async ({ page, backend }) => {
  const machine: Machine = { calls: [], statuses: [pending] };
  await withMachine(page, backend, machine);
  page.on("dialog", (d) => void d.accept());
  await page.keyboard.press("F3");
  const dialog = page.getByTestId("pine-labs-collect");
  await expect(dialog.getByTestId("pine-labs-status")).toContainText("Waiting for payment", { timeout: 15_000 });
  await dialog.getByTestId("pine-labs-manual").click();
  await expect(page.getByRole("alertdialog", { name: "Invoice Saved!" })).toBeVisible({ timeout: 20_000 });
  expect(saves(backend)[0].p_sale).toMatchObject({ payment_method: "card" });
  // The open request was withdrawn so the customer cannot be charged later.
  expect(machine.calls.some((c) => c.action === "cancel")).toBe(true);
  expect(backend.rpcCalls("link_pine_labs_payment")).toHaveLength(0);
});

test("a shop without the machine: Card saves at once and nothing is sent anywhere", async ({ page, backend }) => {
  const machine: Machine = { calls: [], statuses: [pending] };
  await withMachine(page, backend, machine, false);
  await page.keyboard.press("F3");
  await expect(page.getByRole("alertdialog", { name: "Invoice Saved!" })).toBeVisible({ timeout: 20_000 });
  expect(machine.calls).toHaveLength(0);
  expect(backend.readsOf("pine_labs_settings")).toHaveLength(0);
  await expect(page.getByTestId("pine-labs-collect")).toHaveCount(0);
});
