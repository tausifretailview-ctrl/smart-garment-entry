import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Purchase Order entry (Dec 2026 redesign): Purchase Bill layout in teal, scan adds a line and
 * the same barcode again adds qty, Disc % / bill discount / round off, Save & Print opens the
 * supplier print (line wise / size wise).
 */
const shirt = { id: "p-shirt", product_name: "COTTON SHIRT", brand: "PEPE", style: "SLIM", color: "BLUE", hsn_code: "6205", gst_per: 5, default_pur_price: 255 };
const jeans = { id: "p-jeans", product_name: "DENIM JEANS", brand: "LEVIS", style: "511", color: "INDIGO", hsn_code: "6203", gst_per: 12, default_pur_price: 690 };
const variant = (id: string, p: typeof shirt, size: string, barcode: string, pur: number) => ({
  id, organization_id: E2E_ORG_ID, product_id: p.id, size, barcode, pur_price: pur, sale_price: pur * 2, mrp: pur * 2.4,
  color: p.color, active: true, deleted_at: null, stock_qty: 4, products: p,
});

test("Purchase Order: scan twice adds qty, discount and round off, Save & Print → supplier print", async ({ page, backend }) => {
  const shots = process.env.PO_SHOTS;
  backend.addRows("suppliers", [
    { id: "sup-shree", organization_id: E2E_ORG_ID, supplier_name: "SHREE GARMENTS", phone: "9876543210", gst_number: "27ABCDE1234F1Z5", address: "Gandhi Nagar, Delhi", deleted_at: null },
  ]);
  backend.addRows("products", [shirt, jeans]);
  backend.addRows("product_variants", [
    variant("v-s-m", shirt, "M", "100001", 255),
    variant("v-s-l", shirt, "L", "100002", 255),
    variant("v-s-xl", shirt, "XL", "100003", 265),
    variant("v-j-30", jeans, "30", "200030", 690),
    variant("v-j-32", jeans, "32", "200032", 690),
  ]);
  backend.onRpc("generate_purchase_order_number", () => "PO/26-27/7");

  await page.goto(`/${E2E_ORG_SLUG}/purchase-order-entry`);
  await expect(page.getByTestId("po-number-badge").filter({ visible: true })).toHaveText("PO/26-27/7", { timeout: 60_000 });

  await page.getByRole("combobox").filter({ hasText: "Select supplier" }).filter({ visible: true }).click();
  await page.getByRole("option", { name: "SHREE GARMENTS" }).click();

  const search = page.getByTestId("po-search").filter({ visible: true });
  for (const code of ["100001", "100001", "100002", "100003"]) {
    await search.fill(code);
    await search.press("Enter");
    await expect(search).toHaveValue("");
  }
  await expect(page.getByLabel("Qty COTTON SHIRT - PEPE - SLIM M")).toHaveValue("2");

  // Search works like the Purchase Bill: one row per article (2 sizes), picking opens the size window.
  await search.fill("denim");
  const results = page.getByTestId("po-search-results");
  await expect(results).toContainText("DENIM JEANS");
  await expect(results).toContainText("2 sizes");
  await expect(results.getByRole("button", { name: /DENIM JEANS/ })).toHaveCount(1);
  if (shots) await page.screenshot({ path: `${shots}/search.png` });
  await results.getByRole("button", { name: /DENIM JEANS/ }).click();
  await expect(page.getByRole("dialog")).toContainText("Order Size-wise Qty");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await search.fill("200030");
  await search.press("Enter");
  await expect(search).toHaveValue("");
  await page.getByLabel("Qty DENIM JEANS - LEVIS - 511 30").fill("6");
  await page.getByLabel("Disc % DENIM JEANS - LEVIS - 511 30").fill("10");
  await page.getByLabel("Bill discount").fill("100");

  // 2×255 + 255 + 265 = 1030 @5% ; 6×690 −10% = 3726 @12% ; bill disc 100 spread before GST.
  const sub = 1030 + 3726;
  const gst = ((1030 * 0.05 + 3726 * 0.12) * (sub - 100)) / sub;
  const net = Math.round(sub - 100 + gst);
  await expect(page.getByTestId("po-net-amount")).toHaveText(`₹${net.toLocaleString("en-IN")}`);
  await expect(page.getByTestId("po-total-qty")).toContainText("10");
  if (shots) {
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${shots}/entry.png` });
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${shots}/entry_1366.png` });
  }

  await page.getByRole("button", { name: "Save & Print" }).click();
  const dialog = page.getByTestId("po-print-dialog");
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  const header = backend.calls.find((c) => c.kind === "insert" && c.name === "purchase_orders")?.body as Record<string, unknown>[] | Record<string, unknown>;
  const h = Array.isArray(header) ? header[0] : header;
  expect(h.net_amount).toBe(net);
  expect(h.discount_amount).toBe(514); // line 10% of 4140 + bill 100
  const items = backend.calls.find((c) => c.kind === "insert" && c.name === "purchase_order_items")?.body as Record<string, unknown>[];
  expect(items).toHaveLength(4);
  expect(items.find((i) => i.barcode === "200030")?.discount_percent).toBe(10);

  const print = dialog.getByTestId("purchase-order-print");
  await expect(print).toContainText("PURCHASE ORDER");
  await expect(print).toContainText("SHREE GARMENTS");
  await expect(print).toContainText("27ABCDE1234F1Z5");
  await expect(print).toContainText(`₹${net.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`);
  if (shots) {
    await page.setViewportSize({ width: 1400, height: 1500 });
    await page.waitForTimeout(400);
    await print.screenshot({ path: `${shots}/print_line_wise.png` });
  }
  await dialog.getByTestId("po-print-size-wise").click();
  await expect(print).toContainText("M: 2");
  await expect(print).toContainText("XL: 1");
  if (shots) await print.screenshot({ path: `${shots}/print_size_wise.png` });
  await dialog.getByLabel("Show rates & amounts").click();
  await expect(print).not.toContainText("Net Amount");
  if (shots) await print.screenshot({ path: `${shots}/print_qty_only.png` });
});
