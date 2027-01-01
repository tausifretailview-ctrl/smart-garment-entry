import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Exclusive GST Sale Bill footer (Tausif, 1 Jan 2027): Subtotal and GST next to Net Payable, footer still fits.
 * Tax Type, Salesman, Sale Order No.) the same height on one line, and the footer fits the
 * screen when editing a bill (NET PAYABLE clear of Cancel, Print and Save both inside).
 */
const customer = { id: "cust-1", organization_id: E2E_ORG_ID, customer_name: "AAMAN", phone: "9852631478", opening_balance: 0, deleted_at: null };
const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "SHIRT-TEST-2-TRENZO", brand: "TRENZO", category: "SHIRT", style: null, color: null,
  hsn_code: null, gst_per: 18, uom: "NOS", product_type: "goods", status: "active", deleted_at: null,
};
const variant = {
  id: "v1", product_id: "p1", organization_id: E2E_ORG_ID, size: "XXL", color: null, barcode: "100003634",
  sale_price: 2650, mrp: 2650, pur_price: 100, stock_qty: 5, active: true, deleted_at: null, products: product,
};
const sale = {
  id: "sale-67", organization_id: E2E_ORG_ID, sale_number: "INV/26-27/67", sale_type: "invoice", sale_date: new Date().toISOString(),
  customer_id: "cust-1", customer_name: "AAMAN", customer_phone: "9852631478", gross_amount: 125300, discount_amount: 0,
  flat_discount_amount: 0, flat_discount_percent: 0, other_charges: 0, round_off: 0, net_amount: 125300, paid_amount: 0,
  payment_status: "pending", payment_method: "pay_later", tax_type: "exclusive", deleted_at: null, is_cancelled: false,
  sale_items: [
    {
      id: "si-1", sale_id: "sale-67", product_id: "p1", variant_id: "v1", product_name: "SHIRT-TEST-2-TRENZO", size: "XXL",
      barcode: "100003634", color: null, quantity: 47, unit_price: 2650, mrp: 2650, discount_percent: 0,
      gst_percent: 18, line_total: 124550, hsn_code: null, discount_share: 0, deleted_at: null,
    },
  ],
};

for (const width of [1366, 1600, 1820, 1920, 2100, 2320]) {
  test(`exclusive GST footer subtotal + GST at ${width}px`, async ({ page, backend }) => {
    backend.addRows("customers", [customer]).addRows("products", [product]).addRows("product_variants", [variant]).addRows("sales", [sale]);
    await page.setViewportSize({ width, height: 860 });
    await page.goto(`/${E2E_ORG_SLUG}/sales-invoice-dashboard`);
    await page.waitForLoadState("networkidle");
    await page.evaluate((url) => {
      window.history.pushState({ usr: { editInvoiceId: "sale-67" }, key: "e2e", idx: 1 }, "", url);
      window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
    }, `/${E2E_ORG_SLUG}/sales-invoice`);
    await expect(page.locator("tr", { hasText: "100003634" })).toHaveCount(1, { timeout: 60_000 });
    const footer = page.getByTestId("sale-bill-footer");
    await expect(footer.getByRole("button", { name: /Print/ })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath(`sale-bill-${width}.png`) });
    const gst = footer.getByTestId(width >= 1800 ? "sale-footer-gst-panel" : "sale-footer-gst-line");
    await expect(gst).toBeVisible();
    await expect(gst).toContainText("GST");
    await expect(gst).toContainText("22,419");
    await footer.screenshot({ path: `/tmp/footer-${width}.png` });

    // Header: every box the same top and height.
    const boxes = await page.locator(".entry-vasy-key-fields").evaluate((grid) =>
      Array.from(grid.children).map((field) => {
        const box = field.querySelector("button[role='combobox'], input, .entry-key-field--date button, button") as HTMLElement | null;
        const label = field.querySelector("label") as HTMLElement | null;
        const b = box?.getBoundingClientRect();
        const l = label?.getBoundingClientRect();
        return { name: label?.textContent?.trim(), boxTop: Math.round(b?.top ?? -1), boxH: Math.round(b?.height ?? -1), labelTop: Math.round(l?.top ?? -1) };
      }),
    );
    console.log(width, JSON.stringify(boxes));
    for (const b of boxes) {
      expect.soft(b.boxTop, `${b.name} box top`).toBe(boxes[0].boxTop);
      expect.soft(b.boxH, `${b.name} box height`).toBe(boxes[0].boxH);
      expect.soft(b.labelTop, `${b.name} label top`).toBe(boxes[0].labelTop);
    }

    // Footer: Save inside the screen, NET PAYABLE clear of Cancel.
    const save = await footer.getByRole("button", { name: /Save/ }).boundingBox();
    expect.soft(save!.x + save!.width).toBeLessThanOrEqual(width);
    const net = await footer.locator(".sale-footer-net").boundingBox();
    const cancel = await footer.getByRole("button", { name: "Cancel" }).boundingBox();
    expect.soft(net!.x + net!.width).toBeLessThan(cancel!.x);

    // Top dark row: nothing scrolls sideways.
    const overflow = await page.evaluate(() =>
      Array.from(document.querySelectorAll("header *, .entry-page-header *")).filter((el) => {
        const s = getComputedStyle(el);
        return (s.overflowX === "auto" || s.overflowX === "scroll") && el.scrollWidth > el.clientWidth + 1;
      }).map((el) => (el as HTMLElement).className.slice(0, 80)),
    );
    expect.soft(overflow).toEqual([]);
  });
}
