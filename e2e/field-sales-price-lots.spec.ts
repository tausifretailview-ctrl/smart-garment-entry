import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * Footwear shop (Jindal, Dec 2026): article KD-7 is saved once per price lot: kids sizes 5–11 at
 * ₹123.50 and boys sizes 11, 12, 13, 1 at ₹143. The size sheet showed one box per size (1–13) with one
 * price, so size 11 booked at whichever lot had more stock. Each lot is now its own section,
 * named after its size group when it has one, and each box books at its own price.
 */
const customer = { id: "c1", organization_id: E2E_ORG_ID, customer_name: "RAJ FOOTWEAR", phone: "9822012345", address: "Main Road", opening_balance: 0, deleted_at: null, status: "active" };
const base = { organization_id: E2E_ORG_ID, product_name: "KD-7", brand: "DHL", category: "FOOTWEAR", style: null, color: null, gst_per: 5, image_url: null, product_type: "goods", status: "active", deleted_at: null };
const kids = { ...base, id: "p-kids", size_group_id: "g-kids", default_sale_price: 123.5 };
const boys = { ...base, id: "p-boys", size_group_id: null, default_sale_price: 143 };
const lot = (p: typeof kids | typeof boys, sizes: string[], rate: number, mrp: number) =>
  sizes.map((size) => ({
    id: `${p.id}-${size}`, product_id: p.id, organization_id: E2E_ORG_ID, size, color: "RED", barcode: `${p.id}${size}`,
    sale_price: rate, mrp, pur_price: 90, stock_qty: 10, active: true, deleted_at: null, products: p,
  }));
const variants = [...lot(kids, ["5", "6", "7", "8", "9", "10", "11"], 123.5, 190), ...lot(boys, ["11", "12", "13", "1"], 143, 220)];

test.use({ viewport: { width: 360, height: 760 } });

test("Field Sales size sheet: one section per price lot, each size at its own lot's price", async ({ page, backend }) => {
  backend
    .addRows("employees", [{ id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "JAVED BHAI", field_sales_access: true, status: "active", deleted_at: null }])
    .addRows("customers", [customer]).addRows("sale_orders", []).addRows("sale_order_items", [])
    .addRows("size_groups", [{ id: "g-kids", organization_id: E2E_ORG_ID, group_name: "KIDS", sizes: ["5", "6", "7", "8", "9", "10", "11"], created_at: "2026-01-01T00:00:00Z" }])
    .addRows("products", [kids, boys]).addRows("product_variants", variants);
  backend.onRpc("peek_sale_order_number", () => "SO/26-27/1");
  backend.onRpc("generate_sale_order_number", () => "SO/26-27/1");

  await page.goto(`/${E2E_ORG_SLUG}/salesman`);
  await expect(page.getByTestId("fs-home")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("fs-nav-new-order").click();
  await page.getByTestId("fs-customer-card").click();
  const customers = page.getByTestId("fs-customer-sheet");
  await customers.getByPlaceholder("Name or phone number").fill("RAJ");
  await customers.getByText("RAJ FOOTWEAR").click();

  await page.getByTestId("fs-product-search").fill("KD-7");
  await page.getByTestId("fs-product-results").getByText("KD-7").first().click();

  const sheet = page.getByTestId("size-qty-sheet");
  const sections = sheet.getByTestId("size-lot-section");
  await expect(sheet.getByTestId("size-box")).toHaveCount(11); // size 11 twice, once per lot
  await expect(sections).toHaveCount(2);
  await expect(sheet).toContainText("₹123.5 – ₹143 per piece");
  const kidsLot = sections.nth(0);
  const boysLot = sections.nth(1);
  await expect(kidsLot.getByTestId("size-lot-label")).toHaveText("KIDS");
  await expect(kidsLot.getByTestId("size-lot-price")).toHaveText("₹123.5 per piece · MRP ₹190");
  await expect(boysLot.getByTestId("size-lot-label")).toHaveText("Sizes 1–13");
  await expect(boysLot.getByTestId("size-lot-price")).toHaveText("₹143 per piece · MRP ₹220");
  // The kids sizes in the size group's order.
  await expect(kidsLot.getByTestId("size-box").first()).toContainText("5");
  await expect(kidsLot.getByTestId("size-box").last()).toContainText("11");

  // A set of the kids lot only, one more kids 11, and 3 boys 11.
  await kidsLot.getByRole("button", { name: "+1 each size" }).click();
  await kidsLot.getByRole("button", { name: "More RED size 11" }).click();
  await boysLot.getByLabel("Quantity RED size 11").fill("3");
  await expect(sheet.getByTestId("size-total-qty")).toHaveText("11 pcs");
  await expect(sheet).toContainText("₹1,417"); // 8 × 123.50 + 3 × 143
  await sheet.getByTestId("size-confirm").click();

  const group = page.getByTestId("fs-order-group");
  await expect(group).toContainText("11 pcs");
  await expect(group.getByTestId("order-line-price")).toHaveCount(8); // every kids size + boys 11
  await expect(page.getByTestId("fs-order-total")).toHaveText("₹1,417");

  // Edit sizes: each lot's size 11 comes back in its own box.
  await group.getByRole("button", { name: "Edit sizes" }).click();
  await expect(sections.nth(0).getByLabel("Quantity RED size 11")).toHaveValue("2");
  await expect(sections.nth(1).getByLabel("Quantity RED size 11")).toHaveValue("3");
  await expect(sheet.getByTestId("size-total-qty")).toHaveText("11 pcs");
  await sheet.getByTestId("size-confirm").click();

  await page.getByTestId("fs-order-footer").getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => backend.calls.filter((c) => c.kind === "insert" && c.name === "sale_order_items").length).toBe(1);
  const lines = backend.calls.find((c) => c.kind === "insert" && c.name === "sale_order_items")!.body as Array<Record<string, unknown>>;
  const size11 = lines.filter((l) => l.size === "11").map((l) => [l.variant_id, l.order_qty, l.unit_price]);
  expect(size11).toEqual(expect.arrayContaining([["p-kids-11", 2, 123.5], ["p-boys-11", 3, 143]]));
  expect(lines).toHaveLength(8);
});
