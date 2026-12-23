import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * Dec 2026: the shop's Excel import added only the sizes in stock, so RED CHIEF 1154 BLACK has
 * size lines 6, 7, 8 only (two price lots) while BROWN has 6-10, and 1154 has no size group. The
 * Field Sales size sheet showed BLACK 6, 7, 8. It now also shows BLACK 9 and 10 as "No stock"
 * boxes, taken from BROWN; a missing size books like "Add another size" (no barcode) at BLACK's
 * main price lot, and "+1 each size" leaves the missing sizes out.
 */
const customer = { id: "c1", organization_id: E2E_ORG_ID, customer_name: "ABS SHOES", phone: "9822012345", address: "Wadi", opening_balance: 0, deleted_at: null, status: "active" };
const base = { organization_id: E2E_ORG_ID, product_name: "1154", brand: "RED CHIEF", category: "GENT'S SHOE LACE", style: null, gst_per: 5, image_url: null, product_type: "goods", status: "active", deleted_at: null, size_group_id: null };
const black3495 = { ...base, id: "p-b3495", color: "BLACK" };
const black3295 = { ...base, id: "p-b3295", color: "BLACK" };
const brown3695 = { ...base, id: "p-r3695", color: "BROWN" };
const v = (id: string, p: typeof base & { id: string; color: string }, size: string, rate: number, mrp: number, stock: number) => ({
  id, product_id: p.id, organization_id: E2E_ORG_ID, size, color: p.color, barcode: `b-${id}`,
  sale_price: rate, mrp, pur_price: 900, stock_qty: stock, active: true, deleted_at: null, products: p,
});
const variants = [
  v("b6", black3495, "6", 1800, 3495, 1), v("b8", black3495, "8", 1800, 3495, 2),
  v("b7", black3295, "7", 1700, 3295, 0),
  v("r6", brown3695, "6", 1900, 3695, 1), v("r7", brown3695, "7", 1900, 3695, 1), v("r8", brown3695, "8", 1900, 3695, 0),
  v("r9", brown3695, "9", 1900, 3695, 2), v("r10", brown3695, "10", 1900, 3695, 1),
];

test.use({ viewport: { width: 360, height: 760 } });

test("Field Sales size sheet shows sizes never imported as No stock and books them", async ({ page, backend }) => {
  backend
    .addRows("employees", [{ id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "JAVED BHAI", field_sales_access: true, status: "active", deleted_at: null }])
    .addRows("customers", [customer]).addRows("sale_orders", []).addRows("sale_order_items", [])
    .addRows("products", [black3495, black3295, brown3695]).addRows("product_variants", variants);
  backend.onRpc("peek_sale_order_number", () => "SO/26-27/71");
  backend.onRpc("generate_sale_order_number", () => "SO/26-27/71");

  await page.goto(`/${E2E_ORG_SLUG}/salesman`);
  await expect(page.getByTestId("fs-home")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("fs-nav-new-order").click();
  await page.getByTestId("fs-customer-card").click();
  const customers = page.getByTestId("fs-customer-sheet");
  await customers.getByPlaceholder("Name or phone number").fill("ABS");
  await customers.getByText("ABS SHOES").click();

  await page.getByTestId("fs-product-search").fill("1154");
  await page.getByTestId("fs-product-results").getByText("1154").first().click();

  const sheet = page.getByTestId("size-qty-sheet");
  const black = sheet.getByTestId("size-colour-card").filter({ hasText: "BLACK" });
  // 6, 7, 8 from its lines, and 9, 10 from BROWN.
  await expect(black.getByTestId("size-box")).toHaveCount(5);
  await expect(black.getByLabel("Quantity BLACK size 9")).toBeVisible();
  await expect(black.getByTestId("size-box").filter({ hasText: /^\s*10/ })).toContainText("No stock");

  // "+1 each size" leaves the missing sizes out; 9 is booked by hand.
  // BLACK's 3495 lot holds 6, 8 and the missing 9, 10 (the 3295 lot is size 7 alone).
  await black.getByRole("button", { name: "+1 each size" }).click();
  await expect(sheet.getByTestId("size-total-qty")).toHaveText("2 pcs");
  await black.getByLabel("Quantity BLACK size 9").fill("2");
  await expect(sheet.getByTestId("size-total-qty")).toHaveText("4 pcs");
  await sheet.getByTestId("size-confirm").click();

  await page.getByTestId("fs-order-footer").getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => backend.calls.filter((c) => c.kind === "insert" && c.name === "sale_order_items").length).toBe(1);
  const lines = backend.calls.find((c) => c.kind === "insert" && c.name === "sale_order_items")!.body as Array<Record<string, unknown>>;
  const nine = lines.find((l) => l.size === "9");
  // Saved like a typed size: no size line, no barcode, at BLACK's 3495 lot.
  expect(nine).toMatchObject({ variant_id: null, barcode: null, order_qty: 2, unit_price: 1800, color: "BLACK" });
  expect(lines.filter((l) => l.size === "10")).toHaveLength(0);
  expect(lines.map((l) => l.variant_id).filter(Boolean).sort()).toEqual(["b6", "b8"]);
});
