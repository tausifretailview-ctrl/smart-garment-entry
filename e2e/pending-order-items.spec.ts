import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Sales → Pending Order Items (Dec 2026): Sale Order items not billed yet, order wise, customer
 * wise and product wise; ticked items become Purchase Orders, one per supplier, opened in
 * Purchase Order Entry already filled.
 */
type Row = Record<string, unknown>;
let n = 0;
const row = (p: Row): Row => ({
  line_id: `l${++n}`,
  order_id: "o1",
  order_number: "SO/26-27/17",
  order_date: "2026-12-19T10:00:00+05:30",
  expected_delivery_date: null,
  customer_id: "c-raj",
  customer_name: "RAJ TRADERS",
  customer_phone: "9700012345",
  salesman: "AMIT",
  created_by: null,
  order_status: "pending",
  acceptance_status: "accepted",
  product_id: "p-campus",
  variant_id: "v-campus-8",
  product_name: "CAMPUS NORTH",
  brand: "CAMPUS",
  category: "SPORTS",
  size: "8",
  color: "BLACK",
  order_qty: 24,
  fulfilled_qty: 0,
  pending_qty: 24,
  unit_price: 899,
  stock_qty: 6,
  on_po_qty: 12,
  supplier_id: "s-shree",
  supplier_name: "SHREE FOOTWEAR AGENCY",
  last_pur_price: 560,
  gst_percent: 5,
  hsn_code: "6402",
  ...p,
  barcode: String(p.barcode ?? `B${String(p.variant_id ?? "v-campus-8").replace(/\D/g, "") || "8"}${n}`),
});

const nike = { supplier_id: "s-nike", supplier_name: "NIKE DISTRIBUTOR – PUNE", brand: "NIKE" };
const rows: Row[] = [
  row({ order_id: "o9", order_number: "SO/26-27/21", order_date: "2026-12-24T11:00:00+05:30", customer_id: "c-yd", customer_name: "YD SALES ENTERPRISES", salesman: "RAHUL", order_status: "partial", product_id: "p-court", variant_id: "v-court-10", product_name: "COURT LEGACY CNVS", color: "WHITE", size: "10", order_qty: 6, fulfilled_qty: 4, pending_qty: 2, unit_price: 1850, stock_qty: 0, on_po_qty: 0, last_pur_price: 1290, ...nike }),
  row({ order_id: "o9", order_number: "SO/26-27/21", order_date: "2026-12-24T11:00:00+05:30", customer_id: "c-yd", customer_name: "YD SALES ENTERPRISES", salesman: "RAHUL", order_status: "partial", product_id: "p-dunk", variant_id: "v-dunk-10", product_name: "DUNK LOW RETRO", size: "10", order_qty: 3, fulfilled_qty: 2, pending_qty: 1, unit_price: 2450, stock_qty: 0, on_po_qty: 1, last_pur_price: 1750, ...nike }),
  row({ order_id: "o9", order_number: "SO/26-27/21", order_date: "2026-12-24T11:00:00+05:30", customer_id: "c-yd", customer_name: "YD SALES ENTERPRISES", salesman: "RAHUL", order_status: "partial", variant_id: "v-campus-9", size: "9", order_qty: 6, pending_qty: 6, stock_qty: 0, on_po_qty: 12 }),
  row({ order_id: "o8", order_number: "SO/26-27/20", order_date: "2026-12-23T11:00:00+05:30", customer_id: "c-milan", customer_name: "MILAN SHOES & GARMENTS", salesman: "SURESH", product_id: "p-air", variant_id: "v-air-8", product_name: "AIR MAX SC", color: "GREY", size: "8", order_qty: 12, pending_qty: 12, unit_price: 2100, stock_qty: 5, on_po_qty: 6, last_pur_price: 1480, ...nike }),
  row({ order_id: "o8", order_number: "SO/26-27/20", order_date: "2026-12-23T11:00:00+05:30", customer_id: "c-milan", customer_name: "MILAN SHOES & GARMENTS", salesman: "SURESH", product_id: "p-air", variant_id: "v-air-9", product_name: "AIR MAX SC", color: "GREY", size: "9", order_qty: 12, pending_qty: 12, unit_price: 2100, stock_qty: 3, on_po_qty: 6, last_pur_price: 1480, ...nike }),
  row({ order_id: "o7", order_number: "SO/26-27/19", order_date: "2026-12-22T11:00:00+05:30", customer_id: "c-step", customer_name: "STEP IN FASHION", salesman: "RAHUL", product_id: "p-rev", variant_id: "v-rev-7", product_name: "REVOLUTION 6", color: "NAVY", size: "7", order_qty: 8, pending_qty: 8, unit_price: 1650, stock_qty: 10, on_po_qty: 0, last_pur_price: 1160, ...nike }),
  row({ order_id: "o6", order_number: "SO/26-27/18", order_date: "2026-12-20T11:00:00+05:30", customer_id: "c-foot", customer_name: "FOOT HUB", salesman: "SURESH", order_status: "partial", product_id: "p-cv", variant_id: "v-cv-9", product_name: "COURT VISION LO", color: "WHITE", size: "9", order_qty: 10, fulfilled_qty: 4, pending_qty: 6, unit_price: 1980, stock_qty: 2, on_po_qty: 0, last_pur_price: 1390, ...nike }),
  row({}),
  row({ variant_id: "v-campus-9", size: "9", stock_qty: 0 }),
  row({ order_id: "o5", order_number: "SO/26-27/15", order_date: "2026-12-17T11:00:00+05:30", customer_id: "c-plaza", customer_name: "SHOE PLAZA", order_status: "partial", product_id: "p-bingo", variant_id: "v-bingo-11", product_name: "BINGO VELCRO", brand: "BINGO", color: "BLUE", size: "11", order_qty: 36, fulfilled_qty: 12, pending_qty: 24, unit_price: 349, stock_qty: 30, on_po_qty: 0, supplier_id: "s-bingo", supplier_name: "BINGO KIDS WEAR", last_pur_price: 210 }),
  row({ order_id: "o4", order_number: "SO/26-27/14", order_date: "2026-12-16T11:00:00+05:30", customer_id: "c-city", customer_name: "CITY STYLE", salesman: "RAHUL", product_id: "p-jindal", variant_id: "v-jindal-8", product_name: "JINDAL 1990 RED CHIEF", brand: "RED CHIEF", color: "TAN", size: "8", order_qty: 6, pending_qty: 6, unit_price: 2290, stock_qty: 1, on_po_qty: 0, supplier_id: "s-jindal", supplier_name: "JINDAL ENTERPRISES", last_pur_price: 1620 }),
  row({ order_id: "o3", order_number: "SO/26-27/12", order_date: "2026-12-12T11:00:00+05:30", customer_id: "c-new", customer_name: "NEW LOOK COLLECTION", salesman: "SURESH", product_id: "p-ortho", variant_id: "v-ortho-7", product_name: "ORTHO COMFORT L", brand: "ORTHO", color: "BROWN", size: "7", order_qty: 10, pending_qty: 10, unit_price: 1290, stock_qty: 4, on_po_qty: 0, supplier_id: null, supplier_name: "", last_pur_price: 0 }),
  row({ order_id: "o2", order_number: "SO/26-27/9", order_date: "2026-12-08T11:00:00+05:30", customer_id: "c-kids", customer_name: "KIDS CORNER", order_status: "partial", product_id: "p-sparx", variant_id: "v-sparx-4", product_name: "SPARX SX0421", brand: "SPARX", color: "RED", size: "4", order_qty: 18, fulfilled_qty: 6, pending_qty: 12, unit_price: 749, stock_qty: 12, on_po_qty: 0, supplier_id: "s-sparx", supplier_name: "RELAXO SPARX DEPOT", last_pur_price: 480 }),
  row({ order_id: "o10", order_number: "SO/26-27/7", order_date: "2026-12-05T11:00:00+05:30", customer_id: "c-tausif", customer_name: "TAUSIF PATEL", salesman: "RAHUL", variant_id: "v-campus-10", color: "WHITE", size: "10", order_qty: 12, pending_qty: 12, stock_qty: 0, on_po_qty: 0 }),
];

const suppliers = [
  { id: "s-shree", organization_id: E2E_ORG_ID, supplier_name: "SHREE FOOTWEAR AGENCY", phone: "9890045678", email: null, address: "Pune", gst_number: "27ABCDE1234F1Z5", deleted_at: null },
  { id: "s-nike", organization_id: E2E_ORG_ID, supplier_name: "NIKE DISTRIBUTOR – PUNE", phone: "9822012345", email: null, address: null, gst_number: null, deleted_at: null },
  { id: "s-jindal", organization_id: E2E_ORG_ID, supplier_name: "JINDAL ENTERPRISES", phone: "9823456789", email: null, address: null, gst_number: null, deleted_at: null },
];

test("pending items by order, customer and product; tick items and open a Purchase Order per supplier", async ({ page, backend }) => {
  backend.onRpc("get_pending_sale_order_items", () => rows);
  backend.addRows("suppliers", suppliers);
  const shots = process.env.PENDING_ITEMS_SHOTS;
  await page.setViewportSize({ width: 1600, height: 1045 });
  await page.addInitScript(() => localStorage.setItem("sidebar_locked", "false"));

  await page.goto(`/${E2E_ORG_SLUG}/pending-order-items`);
  // Order wise opens bill wise: each Sale Order once, its pending items under it, total at the foot.
  const bills = page.getByTestId("pending-order-bills");
  await expect(bills).toBeVisible({ timeout: 60_000 });
  const bill = bills.getByTestId("pending-order-bill");
  await expect(bill).toHaveCount(new Set(rows.map((r) => r.order_id)).size);
  await expect(bill.first()).toContainText("SO/26-27/21");
  const so17 = bill.filter({ hasText: "SO/26-27/17" });
  await expect(so17.locator("tbody tr")).toHaveCount(2);
  await expect(so17.locator("tfoot")).toContainText("Total pending");
  await expect(so17.locator("tfoot")).toContainText("48");
  if (shots) await page.screenshot({ path: `${shots}/1_order_wise.png` });

  // Item rows: the old one-row-per-item list.
  await page.getByTestId("pending-order-layout-lines").click();
  const table = page.getByTestId("pending-order-table");
  await expect(table.locator("tbody tr")).toHaveCount(rows.length);
  if (shots) await page.screenshot({ path: `${shots}/1b_item_rows.png` });
  await page.getByTestId("pending-order-layout-bill").click();
  await expect(bills).toBeVisible();

  // Customer wise: one row per customer, the row opens its items.
  await page.getByTestId("pending-view-customer").click();
  const ct = page.getByTestId("pending-customer-table");
  await expect(ct.getByText("MILAN SHOES & GARMENTS")).toBeVisible();
  await ct.getByText("MILAN SHOES & GARMENTS").click();
  await expect(ct.getByText("AIR MAX SC").first()).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/2_customer_wise.png` });

  // Product wise: CAMPUS NORTH BLACK 8 wanted by two orders: 24 + ... pending 24, stock 6, on PO 12 → need 6.
  await page.getByTestId("pending-view-product").click();
  const pt = page.getByTestId("pending-product-table");
  await expect(pt).toBeVisible();
  await page.getByRole("checkbox", { name: "Select all short items" }).click();
  await expect(page.getByTestId("pending-picked-bar")).toContainText("items ticked");
  await pt.getByRole("button", { name: "2" }).first().click();
  await expect(pt.getByText("Wanted by:")).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/3_product_wise.png` });

  await page.getByTestId("pending-make-po").click();
  const dialog = page.getByTestId("make-po-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId("make-po-card")).toHaveCount(4); // JINDAL, NIKE, SHREE, No supplier yet
  await expect(dialog.getByText("No supplier yet")).toBeVisible();
  if (shots) {
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${shots}/4_make_purchase_order.png` });
  }

  // Open the SHREE card's Purchase Order: Purchase Order Entry opens filled.
  const shree = dialog.getByTestId("make-po-card").filter({ hasText: "SHREE FOOTWEAR AGENCY" });
  await shree.getByTestId("make-po-open").click();
  await expect(page).toHaveURL(/purchase-order-entry/, { timeout: 30_000 });
  await expect(page.getByRole("row", { name: /CAMPUS NORTH/ }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("combobox").filter({ hasText: "SHREE FOOTWEAR AGENCY" }).filter({ visible: true })).toBeVisible();
  if (shots) {
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${shots}/5_purchase_order_filled.png` });
  }
});
