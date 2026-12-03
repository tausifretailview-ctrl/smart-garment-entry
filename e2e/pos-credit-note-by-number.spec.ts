import type { Page } from "@playwright/test";
import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, type MockBackend } from "./support/mockBackend";

/**
 * Patel R Choice PRCL (Dec 2026): sale return SR/26-27/1 was saved as a ₹415 credit note with no
 * customer ("Walk-in Customer"), and POS lists only the selected customer's credit notes, so it
 * could not be used. S/R Adj → "CN No." finds it by number; it moves to the bill's customer and
 * is used through the customer's credit (apply_pos_credit_fifo), so it cannot be spent twice.
 */
const customer = { id: "cust-1", organization_id: E2E_ORG_ID, customer_name: "RAVI KUMAR", phone: "9876543210", deleted_at: null };
const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "COTTON SHIRT", brand: "ACME", category: "SHIRTS", style: null,
  color: "BLUE", hsn_code: "6205", gst_per: 5, uom: "NOS", product_type: "goods", status: "active", deleted_at: null,
};
const variant = {
  id: "v1", product_id: "p1", organization_id: E2E_ORG_ID, size: "M", color: "BLUE", barcode: "100001",
  sale_price: 999, mrp: 999, pur_price: 500, stock_qty: 10, active: true, deleted_at: null, products: product,
};
const walkInReturn = {
  id: "sr-1", organization_id: E2E_ORG_ID, customer_id: null, customer_name: "Walk-in Customer",
  return_number: "SR/26-27/1", return_date: "2026-12-01", net_amount: 415, credit_available_balance: 415,
  credit_status: "pending", refund_type: "credit_note", linked_sale_id: null, credit_note_id: "cn-1", deleted_at: null,
};
const walkInCreditNote = {
  id: "cn-1", organization_id: E2E_ORG_ID, customer_id: null, customer_name: "Walk-in Customer",
  credit_note_number: "CN/26-27/1", credit_amount: 415, used_amount: 0, status: "active", deleted_at: null,
};

async function openBill(page: Page, backend: MockBackend) {
  backend
    .addRows("customers", [customer])
    .addRows("products", [product])
    .addRows("product_variants", [variant])
    .addRows("sale_returns", [{ ...walkInReturn }])
    .addRows("credit_notes", [{ ...walkInCreditNote }])
    .keepInserts("sale_returns", "credit_notes")
    .honourIlikeFilters("sale_returns", "credit_notes");
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  const scan = page.getByPlaceholder(/^Scan barcode or search/).filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  await scan.fill("100001");
  await scan.press("Enter");
  await expect(page.locator("[data-pos-cart-row]", { hasText: "100001" }).filter({ visible: true })).toHaveCount(1);
}

async function findNumber(page: Page, number: string) {
  await page.getByTestId("pos-cn-by-number").filter({ visible: true }).click();
  const input = page.getByTestId("pos-cn-number-input");
  await input.fill(number);
  await input.press("Enter");
}

test("a walk-in credit note moves to the bill's customer and is used on the bill", async ({ page, backend }) => {
  backend.onRpc("save_sale_with_items_numbered", (args) => {
    const sale = args.p_sale as Record<string, unknown>;
    return { sale: { ...sale, id: "sale-1", sale_number: "POS/26-27/1" }, items_inserted: 1, settled: true };
  });
  await openBill(page, backend);
  await page.getByPlaceholder("Enter customer name or phone").filter({ visible: true }).fill("RAVI");
  await page.getByRole("option", { name: /RAVI KUMAR/ }).click();
  const sr = page.getByTestId("pos-sr-adjust").filter({ visible: true });
  await expect(sr).toHaveValue("");

  // Typed in small letters with spaces, as a cashier would.
  await findNumber(page, " sr/26-27/1 ");
  const found = page.getByTestId("pos-cn-number-found");
  await expect(found).toContainText("SR/26-27/1 (Walk-in Customer, ₹415) has no customer.");
  await expect(found).toContainText("Move it to RAVI KUMAR and use it on this bill?");
  await page.screenshot({ path: test.info().outputPath("pos-cn-by-number.png") });
  await page.getByTestId("pos-cn-number-use").click();

  await expect(sr).toHaveValue("415");
  await expect(page.getByText("S/R Adj · CN ₹415").filter({ visible: true })).toBeVisible();
  // Only the walk-in rows were moved, guarded so two counters cannot both move it.
  const moves = backend.calls.filter((c) => c.kind === "update" && (c.name === "sale_returns" || c.name === "credit_notes"));
  expect(moves.map((c) => [c.name, c.body])).toEqual([
    ["sale_returns", { customer_id: "cust-1", customer_name: "RAVI KUMAR" }],
    ["credit_notes", { customer_id: "cust-1", customer_name: "RAVI KUMAR" }],
  ]);
  expect(backend.tables.sale_returns[0]).toMatchObject({ customer_id: "cust-1", credit_status: "pending" });

  // Found again: it now belongs to RAVI KUMAR and nothing is moved a second time.
  await findNumber(page, "CN/26-27/1");
  await expect(found).toContainText("SR/26-27/1 — ₹415 credit. Use it on this bill?");
  await page.keyboard.press("Escape");

  // Saved: the credit is used through the customer's credit (marked used there).
  await page.getByRole("button", { name: "F1 Cash" }).filter({ visible: true }).click();
  await expect.poll(() => backend.rpcCalls("save_sale_with_items_numbered").length, { timeout: 15_000 }).toBe(1);
  const { p_sale } = backend.rpcCalls("save_sale_with_items_numbered")[0] as { p_sale: Record<string, unknown> };
  expect(p_sale).toMatchObject({ customer_id: "cust-1", net_amount: 999 });
  await expect.poll(() => backend.rpcCalls("apply_pos_credit_fifo").length).toBe(1);
  expect(backend.rpcCalls("apply_pos_credit_fifo")[0]).toMatchObject({ p_sale_id: "sale-1", p_customer_id: "cust-1", p_amount: 415 });
});

test("a walk-in bill is asked for the customer first; unknown and other customers' numbers are refused", async ({ page, backend }) => {
  backend.addRows("sale_returns", [
    { ...walkInReturn, id: "sr-2", return_number: "SR/26-27/2", customer_id: "cust-9", customer_name: "AMAN", credit_note_id: null },
  ]);
  await openBill(page, backend);
  const message = page.getByTestId("pos-cn-number-message");

  await findNumber(page, "SR/26-27/1");
  await expect(message).toContainText("SR/26-27/1 (₹415) has no customer. Select or add the customer on this bill first");
  await expect(page.getByTestId("pos-cn-number-use")).toHaveCount(0);

  await page.getByTestId("pos-cn-number-input").fill("SR/26-27/2");
  await page.getByTestId("pos-cn-number-input").press("Enter");
  await expect(message).toContainText("SR/26-27/2 belongs to AMAN. Select that customer on the bill to use it.");

  await page.getByTestId("pos-cn-number-input").fill("%");
  await page.getByTestId("pos-cn-number-input").press("Enter");
  await expect(message).toContainText("No sale return or credit note % in this shop.");

  expect(backend.calls.filter((c) => c.kind === "update" && c.name === "sale_returns")).toEqual([]);
});
