import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Patel R Choice (Dec 2026): a POS bill with only a mobile number typed (no customer picked) was
 * saved as a walk-in bill, so it earned no points and the WhatsApp bill showed none. With customer
 * points on, the bill now goes on that mobile's customer (made if new) and earns its points.
 */
const scheme = { enable_points_system: true, points_ratio_amount: 100, points_per_ratio: 1, points_rounding: "floor" };
const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "COTTON SHIRT", brand: "ACME", category: "SHIRTS", style: null,
  color: "BLUE", hsn_code: "6205", gst_per: 5, uom: "NOS", product_type: "goods", status: "active", deleted_at: null,
};
const variant = {
  id: "v1", product_id: "p1", organization_id: E2E_ORG_ID, size: "M", color: "BLUE", barcode: "100001",
  sale_price: 1000, mrp: 1000, pur_price: 500, stock_qty: 10, active: true, deleted_at: null, products: product,
};

function setUp(backend: import("./support/mockBackend").MockBackend, saleSettings: Record<string, unknown>) {
  backend.tables.settings[0].sale_settings = saleSettings;
  backend.addRows("products", [product]).addRows("product_variants", [variant]);
  backend.onRpc("save_sale_with_items_numbered", (args) => ({
    sale: { ...(args.p_sale as Record<string, unknown>), id: "sale-1", sale_number: "POS/26-27/1" },
    items_inserted: 1,
    settled: true,
  }));
  backend.onRpc("apply_customer_points", (args) => ({ applied: args.p_points, duplicate: false }));
}

async function walkInBillWithMobile(page: import("@playwright/test").Page, mobile: string) {
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  const phone = page.getByPlaceholder("WhatsApp no.").filter({ visible: true });
  await phone.fill(mobile, { timeout: 60_000 });
  const scan = page.getByPlaceholder(/^Scan barcode or search/).filter({ visible: true });
  await scan.fill("100001");
  await scan.press("Enter");
  await expect(page.locator("[data-pos-cart-row]", { hasText: "100001" }).filter({ visible: true })).toHaveCount(1);
  await page.keyboard.press("F1");
  await expect(page.getByRole("alertdialog", { name: "Invoice Saved!" })).toBeVisible({ timeout: 30_000 });
}

const savedSale = (backend: import("./support/mockBackend").MockBackend) =>
  backend.rpcCalls("save_sale_with_items_numbered")[0].p_sale as Record<string, unknown>;

async function expectNewCustomerEarnsPoints(backend: import("./support/mockBackend").MockBackend) {
  const created = backend.calls.filter((c) => c.kind === "insert" && c.name === "customers");
  expect(created).toHaveLength(1);
  expect(created[0].body).toMatchObject({ customer_name: "9969585800", phone: "9969585800", organization_id: E2E_ORG_ID });
  const sale = savedSale(backend);
  expect(sale.customer_id).toBeTruthy();
  expect(sale.customer_phone).toBe("9969585800");
  // ₹1,000 at ₹100 = 10 points, on the new customer.
  await expect.poll(() => backend.rpcCalls("apply_customer_points").length).toBe(1);
  expect(backend.rpcCalls("apply_customer_points")[0]).toMatchObject({
    p_customer_id: sale.customer_id,
    p_kind: "earned",
    p_points: 10,
    p_sale_id: "sale-1",
  });
}

test("points on: a new mobile becomes a customer, the bill goes on it and earns points", async ({ page, backend }) => {
  setUp(backend, scheme);
  await walkInBillWithMobile(page, "9969585800");
  await expectNewCustomerEarnsPoints(backend);
});

test("points on, settings still loading when the bill is saved: the save waits for them and the bill earns points", async ({ page, backend }) => {
  // A slow line: POS opened and the bill rung before the shop's settings arrived. The save used
  // to go ahead as if points were off (walk-in, nothing earned); it failed this way on CI.
  setUp(backend, scheme);
  backend.delayReads("settings", 4000);
  await walkInBillWithMobile(page, "9969585800");
  await expectNewCustomerEarnsPoints(backend);
});

test("points on: a mobile that a customer already has goes on that customer, with their name", async ({ page, backend }) => {
  setUp(backend, scheme);
  backend.addRows("customers", [
    { id: "cust-rahul", organization_id: E2E_ORG_ID, customer_name: "RAHUL", phone: "+91 99695 85800", points_balance: 40, deleted_at: null },
  ]);
  await walkInBillWithMobile(page, "9969585800");

  expect(backend.calls.filter((c) => c.kind === "insert" && c.name === "customers")).toHaveLength(0);
  const sale = savedSale(backend);
  expect(sale.customer_id).toBe("cust-rahul");
  expect(sale.customer_name).toBe("RAHUL");
  await expect.poll(() => backend.rpcCalls("apply_customer_points").length).toBe(1);
  expect(backend.rpcCalls("apply_customer_points")[0]).toMatchObject({ p_customer_id: "cust-rahul", p_points: 10 });
});

test("points off: a walk-in bill with a mobile stays walk-in", async ({ page, backend }) => {
  setUp(backend, { enable_points_system: false });
  await walkInBillWithMobile(page, "9969585800");

  expect(backend.calls.filter((c) => c.kind === "insert" && c.name === "customers")).toHaveLength(0);
  expect(savedSale(backend).customer_id ?? null).toBeNull();
  await page.waitForTimeout(1000);
  expect(backend.rpcCalls("apply_customer_points")).toEqual([]);
});
