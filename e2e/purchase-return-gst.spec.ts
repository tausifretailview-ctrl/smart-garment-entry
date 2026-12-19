import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Purchase Return (Dec 2026): Disc% / Disc ₹ / GST% boxes too narrow to read, and the GST
 * Exclusive figures did not match the purchase bill's.
 */
const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "SPYKAR SHIRT", brand: "SPYKAR", category: "SHIRTS", style: "CASUAL",
  hsn_code: "6205", gst_per: 5, purchase_gst_percent: 5, uom: "NOS", status: "active", deleted_at: null,
};
const variant = {
  id: "v1", product_id: "p1", organization_id: E2E_ORG_ID, size: "M", color: "BLUE", barcode: "15672",
  sale_price: 2499, mrp: 2499, pur_price: 1033.33, stock_qty: 10, active: true, deleted_at: null, products: product,
};

test("1366px screen: every column fits, boxes show their whole value, net to the paisa", async ({ page, backend }) => {
  backend.addRows("products", [product]).addRows("product_variants", [variant]).addRows("suppliers", []).addRows("purchase_items", []);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(`/${E2E_ORG_SLUG}/purchase-return-entry`);
  const scan = page.getByPlaceholder(/SCAN BARCODE OR SEARCH/).filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  await scan.fill("15672");
  await scan.press("Enter");
  await expect(page.getByText("SPYKAR SHIRT").filter({ visible: true }).first()).toBeVisible();

  // ₹1,033.33 at 5%: GST ₹51.67, net ₹1,085.00 (it showed ₹1,084.997).
  const footer = page.getByTestId("return-net-line").filter({ visible: true });
  await expect(footer).toHaveText("Net ₹1,085.00");
  await expect(page.getByText("GST ₹51.67").filter({ visible: true }).first()).toBeVisible();

  // GST% and Total are on screen without scrolling sideways.
  const scroller = page.locator(".purchase-bill-lines-scroll").filter({ visible: true });
  const overflow = await scroller.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(4); // a border at most
  const right = (await scroller.boundingBox())!;
  for (const label of ["GST%", "Total"]) {
    const box = (await page.getByRole("columnheader", { name: label, exact: true }).filter({ visible: true }).boundingBox())!;
    expect(box.x + box.width, label).toBeLessThanOrEqual(right.x + right.width + 1);
  }

  // Boxes wide enough for their values: the rate shows 1033.33 in full, discount boxes take 3 digits.
  const rate = page.getByTestId("return-line-rate").filter({ visible: true });
  expect(await rate.evaluate((el: HTMLInputElement) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  const discPct = page.getByLabel("Line discount %").filter({ visible: true });
  await discPct.fill("12.5");
  expect(await discPct.evaluate((el: HTMLInputElement) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await expect(page.getByLabel("Line discount ₹").filter({ visible: true })).toHaveValue("129.17");
  // 1033.33 − 129.17 = 904.16; GST 5% = 45.21; net 949.37, rounded off to ₹949 (R/O −0.37).
  await expect(footer).toHaveText("Net ₹949.00");
  await expect(page.getByText("R/O ₹0.37").filter({ visible: true }).first()).toBeVisible();
  // A round off typed by hand is kept: 0 gives the net to the paisa again.
  const roundOff = page.getByTestId("return-round-off").filter({ visible: true });
  await expect(roundOff).toHaveValue("-0.37");
  await roundOff.fill("0");
  await expect(footer).toHaveText("Net ₹949.37");
  await page.screenshot({ path: test.info().outputPath("purchase-return-1366.png") });
});
