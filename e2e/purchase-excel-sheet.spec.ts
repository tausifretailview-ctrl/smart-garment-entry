import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Settings → Purchase → Excel-style purchase entry (Dec 2026, wholesale distributors): a new
 * bill typed like a spreadsheet. Two new items typed freely and one existing item picked from
 * the suggestions; Brand turned on from Columns. Save makes the two items in Product Master
 * (stock 0, the purchase adds it) and the bill saves with all three lines.
 */
const supplier = { id: "sup-1", organization_id: E2E_ORG_ID, supplier_name: "ACME TEXTILES", deleted_at: null };
const denim = {
  id: "p-denim", organization_id: E2E_ORG_ID, product_name: "DENIM JEANS", brand: "LEE", category: "JEANS", style: null, color: null,
  hsn_code: "6203", gst_per: 5, purchase_gst_percent: 5, sale_gst_percent: 5, uom: "PCS", status: "active", product_type: "goods", deleted_at: null,
};
const denim32 = {
  id: "v-denim-32", organization_id: E2E_ORG_ID, product_id: "p-denim", size: "32", color: null, barcode: "100001", barcode_source: "generated",
  pur_price: 400, sale_price: 699, mrp: 999, stock_qty: 3, active: true, deleted_at: null, products: denim,
};

test("Excel-style purchase: type new items, pick an existing one, save makes the items and the bill", async ({ page, backend }) => {
  backend.tables.settings[0].purchase_settings = { excel_style_entry: true, default_tax_rate: 5 };
  backend.addRows("suppliers", [supplier]).addRows("products", [denim]).addRows("product_variants", [denim32]);
  backend.keepInserts("products", "product_variants");
  let nextBarcode = 90001001;
  backend.onRpc("generate_next_barcode", () => String(nextBarcode++));
  backend.onRpc("save_purchase_bill_with_items_atomic", (args) => ({
    ...(args.p_bill as Record<string, unknown>),
    id: "bill-1",
    software_bill_no: "PUR/26-27/1",
    organization_id: E2E_ORG_ID,
  }));

  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  const sheet = page.getByTestId("purchase-excel-sheet");
  await expect(sheet).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("purchase-sheet-switch")).toBeVisible();
  // The sheet's title and Columns button sit in the toolbar row with Sheet / Normal and Total Qty,
  // not in a bar of their own above the sheet.
  await expect(page.getByTestId("purchase-sheet-toolbar-slot").getByTestId("purchase-sheet-columns")).toBeVisible();
  await expect(sheet.getByTestId("purchase-sheet-bar")).toHaveCount(0);
  // The normal screen's search box is not shown in the sheet.
  await expect(page.getByPlaceholder("SEARCH BY NAME, BRAND, CATEGORY OR STYLE...")).toHaveCount(0);

  const names = sheet.getByTestId("purchase-sheet-name");
  // Row 1: a new item, Enter / Tab across the row.
  await names.last().fill("Cotton Shirt Plain");
  await names.first().press("Tab");
  const row1 = sheet.getByTestId("purchase-sheet-row").nth(0);
  await expect(row1.getByTestId("purchase-sheet-qty")).toBeFocused();
  await page.keyboard.type("20");
  await page.keyboard.press("Enter");
  await expect(row1.getByTestId("purchase-sheet-pur_price")).toBeFocused();
  await page.keyboard.type("450");
  await page.keyboard.press("Enter");
  // Past MRP and Sale Disc % (when the shop uses MRP) to Sale rate.
  const mrpShown = (await row1.getByTestId("purchase-sheet-mrp").count()) > 0;
  if (mrpShown) {
    await expect(row1.getByTestId("purchase-sheet-mrp")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(row1.getByTestId("purchase-sheet-sale_disc_per")).toBeFocused();
    await page.keyboard.press("Enter");
  }
  await expect(row1.getByTestId("purchase-sheet-sale_price")).toBeFocused();
  await page.keyboard.type("799");
  await expect(row1.getByTestId("purchase-sheet-amount")).toHaveText("9,000.00");
  await expect(row1).toContainText("NEW");
  // HSN shows by default, beside GST % after the prices; on through GST %, Disc % to the new row.
  await page.keyboard.press("Enter");
  await expect(row1.getByTestId("purchase-sheet-hsn_code")).toBeFocused();
  await page.keyboard.type("6205");
  await page.keyboard.press("Enter");
  await expect(row1.getByTestId("purchase-sheet-gst_per")).toBeFocused();
  await expect(row1.getByTestId("purchase-sheet-gst_per")).toHaveValue("5");
  for (let i = 0; i < 2; i += 1) await page.keyboard.press("Enter");
  await expect(names.last()).toBeFocused();

  // Row 2: an existing item from the suggestions.
  await page.keyboard.type("denim");
  const suggestions = page.getByTestId("purchase-sheet-suggestions");
  await expect(suggestions).toContainText("DENIM JEANS");
  await suggestions.getByRole("option").first().click();
  const row2 = sheet.getByTestId("purchase-sheet-row").nth(1);
  await expect(row2.getByTestId("purchase-sheet-qty")).toBeFocused();
  await page.keyboard.type("5");
  await expect(row2.getByTestId("purchase-sheet-pur_price")).toHaveValue("400");
  await expect(row2).not.toContainText("NEW");

  // Row 3: another new item; its Brand from the Columns button.
  await names.last().fill("Polo Tee");
  const row3 = sheet.getByTestId("purchase-sheet-row").nth(2);
  await row3.getByTestId("purchase-sheet-qty").fill("10");
  await row3.getByTestId("purchase-sheet-pur_price").fill("200");
  await row3.getByTestId("purchase-sheet-sale_price").fill("399");
  // A new item needs its HSN (and Qty, Pur rate) before Save.
  await row3.getByTestId("purchase-sheet-hsn_code").fill("6109");
  await page.getByTestId("purchase-sheet-columns").click();
  await page.getByRole("checkbox", { name: "Brand" }).click();
  await page.keyboard.press("Escape");
  await row3.getByTestId("purchase-sheet-brand").fill("ACME");
  // An existing item's details come from Product Master.
  await expect(row2.getByTestId("purchase-sheet-brand")).toBeDisabled();
  await expect(row2.getByTestId("purchase-sheet-brand")).toHaveValue("LEE");
  await expect(page.getByTestId("purchase-sheet-summary")).toContainText("3 items");
  await expect(page.getByTestId("purchase-sheet-summary")).toContainText("2 new");
  await expect(page.getByTestId("purchase-sheet-summary")).toContainText("Qty 35");

  // Normal screen is refused while new items wait in the sheet.
  await page.getByTestId("purchase-sheet-switch").getByRole("radio", { name: "Normal" }).click();
  await expect(page.getByText("New items are in the sheet").first()).toBeVisible();
  await expect(sheet).toBeVisible();

  await page.locator("#supplier_name").click();
  await page.getByRole("option", { name: "ACME TEXTILES" }).click();
  await page.locator("#supplier_invoice_no").fill("INV-88");
  await page.locator("footer.entry-page-footer").getByRole("button", { name: /Save Bill/ }).click();
  await expect(page.getByRole("dialog", { name: /Bill Saved Successfully/ })).toBeVisible({ timeout: 20_000 });

  // The two typed items were made, with 0 stock (the purchase adds it).
  const madeProducts = backend.tables.products.filter((p) => p.id !== "p-denim");
  expect(madeProducts.map((p) => [p.product_name, p.brand ?? null])).toEqual([
    ["Cotton Shirt Plain", null],
    ["Polo Tee", "ACME"],
  ]);
  const madeSizes = backend.tables.product_variants.filter((v) => v.id !== "v-denim-32");
  expect(madeSizes).toHaveLength(2);
  for (const v of madeSizes) expect(v).toMatchObject({ stock_qty: 0, size: "None" });

  const { p_items } = backend.rpcCalls("save_purchase_bill_with_items_atomic")[0] as { p_items: Record<string, unknown>[] };
  expect(p_items).toHaveLength(3);
  const shirt = madeSizes.find((v) => v.product_id === madeProducts[0].id)!;
  const polo = madeSizes.find((v) => v.product_id === madeProducts[1].id)!;
  expect(p_items[0]).toMatchObject({ sku_id: shirt.id, qty: 20, pur_price: 450, sale_price: 799, line_total: 9000, hsn_code: "6205" });
  // The HSN typed for a new item goes on the item in Product Master too; the existing one keeps its own.
  expect(madeProducts[0].hsn_code).toBe("6205");
  expect(p_items[1]).toMatchObject({ hsn_code: "6203" });
  expect(p_items[1]).toMatchObject({ sku_id: "v-denim-32", product_id: "p-denim", qty: 5, pur_price: 400 });
  expect(p_items[2]).toMatchObject({ sku_id: polo.id, qty: 10, pur_price: 200, line_total: 2000 });
});

test("Excel-style purchase: a row without qty is not saved and nothing is made", async ({ page, backend }) => {
  backend.tables.settings[0].purchase_settings = { excel_style_entry: true };
  backend.addRows("suppliers", [supplier]);
  backend.keepInserts("products", "product_variants");
  backend.onRpc("save_purchase_bill_with_items_atomic", () => ({ id: "x" }));

  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  const sheet = page.getByTestId("purchase-excel-sheet");
  await expect(sheet).toBeVisible({ timeout: 60_000 });
  await sheet.getByTestId("purchase-sheet-name").last().fill("Plain Tee");
  await page.locator("#supplier_name").click();
  await page.getByRole("option", { name: "ACME TEXTILES" }).click();
  await page.locator("#supplier_invoice_no").fill("INV-89");
  await page.locator("footer.entry-page-footer").getByRole("button", { name: /Save Bill/ }).click();
  await expect(page.getByText("Row 1: qty is missing, pur rate is missing, HSN is missing").first()).toBeVisible();
  // The cells that stop Save go red until they are filled.
  const row1 = sheet.getByTestId("purchase-sheet-row").nth(0);
  await expect(row1.getByTestId("purchase-sheet-pur_price")).toHaveAttribute("title", "pur rate is missing");
  await expect(row1.getByTestId("purchase-sheet-hsn_code")).toHaveAttribute("title", "HSN is missing");
  // "Fill the sheet first" is a modal: close it before typing in the sheet (typing behind it
  // was lost now and then, so the HSN stayed red).
  await page.getByRole("alertdialog").getByRole("button", { name: "OK" }).click();
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await row1.getByTestId("purchase-sheet-hsn_code").fill("6109");
  await expect(row1.getByTestId("purchase-sheet-hsn_code")).not.toHaveAttribute("title", /./);
  expect(backend.tables.products ?? []).toHaveLength(0);
  expect(backend.rpcCalls("save_purchase_bill_with_items_atomic")).toHaveLength(0);
});

test("Excel-style purchase: MRP may be 0, but a typed MRP below Pur rate stops Save", async ({ page, backend }) => {
  backend.tables.settings[0].purchase_settings = { excel_style_entry: true };
  backend.addRows("suppliers", [supplier]);
  backend.keepInserts("products", "product_variants");
  backend.onRpc("save_purchase_bill_with_items_atomic", () => ({ id: "x" }));

  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  const sheet = page.getByTestId("purchase-excel-sheet");
  await expect(sheet).toBeVisible({ timeout: 60_000 });
  if ((await sheet.locator("thead th", { hasText: /^MRP$/i }).count()) === 0) {
    await page.getByTestId("purchase-sheet-columns").click();
    await page.getByRole("checkbox", { name: "MRP" }).click();
    await page.keyboard.press("Escape");
  }
  await sheet.getByTestId("purchase-sheet-name").last().fill("Plain Tee");
  const row1 = sheet.getByTestId("purchase-sheet-row").nth(0);
  await row1.getByTestId("purchase-sheet-qty").fill("4");
  await row1.getByTestId("purchase-sheet-pur_price").fill("300");
  await row1.getByTestId("purchase-sheet-hsn_code").fill("6109");
  await row1.getByTestId("purchase-sheet-mrp").fill("250");
  // Red at once, before Save.
  await expect(row1.getByTestId("purchase-sheet-mrp")).toHaveAttribute("title", "MRP 250 is less than pur rate 300");
  await page.locator("#supplier_name").click();
  await page.getByRole("option", { name: "ACME TEXTILES" }).click();
  await page.locator("#supplier_invoice_no").fill("INV-90");
  await page.locator("footer.entry-page-footer").getByRole("button", { name: /Save Bill/ }).click();
  await expect(page.getByText("Row 1: MRP 250 is less than pur rate 300").first()).toBeVisible();
  expect(backend.rpcCalls("save_purchase_bill_with_items_atomic")).toHaveLength(0);
  // MRP back to 0 (empty) is fine.
  await row1.getByTestId("purchase-sheet-mrp").fill("");
  await expect(row1.getByTestId("purchase-sheet-mrp")).not.toHaveAttribute("title", /./);
});

test("Setting off: the normal purchase screen, no sheet", async ({ page, backend }) => {
  backend.addRows("suppliers", [supplier]);
  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  await expect(page.getByPlaceholder("SEARCH BY NAME, BRAND, CATEGORY OR STYLE...")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("purchase-excel-sheet")).toHaveCount(0);
  await expect(page.getByTestId("purchase-sheet-switch")).toHaveCount(0);
});

test("Excel-style purchase: each cell's box fills its column under the heading; typed text 15px", async ({ page, backend }) => {
  backend.tables.settings[0].purchase_settings = { excel_style_entry: true, default_tax_rate: 5 };
  backend.addRows("suppliers", [supplier]);
  // The shop's screen in the report: a wide window, few columns, so the columns stretch.
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  const sheet = page.getByTestId("purchase-excel-sheet");
  await expect(sheet).toBeVisible({ timeout: 60_000 });
  await sheet.getByTestId("purchase-sheet-name").last().fill("KIDZ TEE");
  await sheet.getByTestId("purchase-sheet-name").first().press("Tab");
  const row1 = sheet.getByTestId("purchase-sheet-row").nth(0);
  const qty = row1.getByTestId("purchase-sheet-qty");
  await expect(qty).toBeFocused();
  await page.keyboard.type("20");
  await page.keyboard.press("Enter");
  await expect(row1.getByTestId("purchase-sheet-pur_price")).toBeFocused();

  const heads = await sheet.locator("thead th").evaluateAll((ths) =>
    ths.map((th) => ({ text: (th.textContent || "").trim().replace(/\s*\*$/, "").toUpperCase(), ...(({ left, right }) => ({ left, right }))(th.getBoundingClientRect()) })),
  );
  for (const [key, label] of [["qty", "QTY"], ["pur_price", "PUR RATE"], ["sale_price", "SALE RATE"]] as const) {
    const box = await row1.getByTestId(`purchase-sheet-${key}`).evaluate((el) => {
      const r = el.getBoundingClientRect();
      const cell = (el.closest("td") as HTMLElement).getBoundingClientRect();
      return { left: r.left, right: r.right, cellLeft: cell.left, cellRight: cell.right, font: parseFloat(getComputedStyle(el).fontSize) };
    });
    const head = heads.find((h) => h.text === label)!;
    expect(head, label).toBeTruthy();
    // The box is the whole cell (within the 1px grid line), and the cell is under its heading.
    expect(box.cellRight - box.right).toBeLessThanOrEqual(2);
    expect(box.left - box.cellLeft).toBeLessThanOrEqual(2);
    expect(Math.abs(box.cellLeft - head.left)).toBeLessThanOrEqual(2);
    expect(Math.abs(box.cellRight - head.right)).toBeLessThanOrEqual(2);
    expect(box.font).toBeGreaterThanOrEqual(15);
  }
  const nameFont = await sheet.getByTestId("purchase-sheet-name").first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(nameFont).toBeGreaterThanOrEqual(15);
  await page.screenshot({ path: test.info().outputPath("purchase-sheet-cells.png") });
});

test("Excel-style purchase: MRP → Sale Disc % → Sale rate, as on Add Product", async ({ page, backend }) => {
  backend.tables.settings[0].purchase_settings = { excel_style_entry: true, default_tax_rate: 5 };
  backend.addRows("suppliers", [supplier]).addRows("products", [denim]).addRows("product_variants", [denim32]);
  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  const sheet = page.getByTestId("purchase-excel-sheet");
  await expect(sheet).toBeVisible({ timeout: 60_000 });
  if ((await sheet.locator("thead th", { hasText: /^MRP$/i }).count()) === 0) {
    await page.getByTestId("purchase-sheet-columns").click();
    await page.getByRole("checkbox", { name: "MRP" }).click();
    await page.keyboard.press("Escape");
  }
  const heads = (await sheet.locator("thead th").allTextContents()).map((t) => t.trim().replace(/\s*\*$/, "").toUpperCase());
  const at = (label: string) => heads.indexOf(label);
  expect(at("QTY")).toBeLessThan(at("PUR RATE"));
  expect(at("PUR RATE")).toBeLessThan(at("MRP"));
  expect(at("MRP") + 1).toBe(at("SALE DISC %"));
  expect(at("SALE DISC %") + 1).toBe(at("SALE RATE"));
  expect(at("SALE RATE")).toBeLessThan(at("GST %"));

  const names = sheet.getByTestId("purchase-sheet-name");
  await names.last().fill("KURTA SILK");
  await names.first().press("Tab");
  const row1 = sheet.getByTestId("purchase-sheet-row").nth(0);
  await page.keyboard.type("4");
  await page.keyboard.press("Enter");
  await page.keyboard.type("600");
  await page.keyboard.press("Enter");
  // MRP 1000, Sale Disc 10 % → Sale rate 900; Enter goes MRP → Sale Disc % → Sale rate.
  await expect(row1.getByTestId("purchase-sheet-mrp")).toBeFocused();
  await page.keyboard.type("1000");
  await page.keyboard.press("Enter");
  await expect(row1.getByTestId("purchase-sheet-sale_disc_per")).toBeFocused();
  await page.keyboard.type("10");
  await expect(row1.getByTestId("purchase-sheet-sale_price")).toHaveValue("900");
  await page.keyboard.press("Enter");
  await expect(row1.getByTestId("purchase-sheet-sale_price")).toBeFocused();
  // A new MRP keeps the Sale Disc %: 1200 less 10 % = 1080.
  await row1.getByTestId("purchase-sheet-mrp").fill("1200");
  await expect(row1.getByTestId("purchase-sheet-sale_price")).toHaveValue("1080");
  await expect(row1.getByTestId("purchase-sheet-sale_disc_per")).toHaveValue("10");
  // A Sale rate typed shows the % it gives off MRP: 1200 → 1140 = 5 %.
  await row1.getByTestId("purchase-sheet-sale_price").fill("1140");
  await expect(row1.getByTestId("purchase-sheet-sale_disc_per")).toHaveValue("5");
  // The amount is on the purchase rate, not the sale rate.
  await expect(row1.getByTestId("purchase-sheet-amount")).toHaveText("2,400.00");

  // A picked item shows the % its own MRP and Sale rate give (999 → 699 = 30.03 %).
  await names.last().fill("denim");
  const suggestions = page.getByTestId("purchase-sheet-suggestions");
  await expect(suggestions).toContainText("DENIM JEANS");
  await suggestions.getByRole("option").first().click();
  const row2 = sheet.getByTestId("purchase-sheet-row").nth(1);
  await expect(row2.getByTestId("purchase-sheet-mrp")).toHaveValue("999");
  await expect(row2.getByTestId("purchase-sheet-sale_disc_per")).toHaveValue("30.03");
  await expect(row2.getByTestId("purchase-sheet-sale_price")).toHaveValue("699");
});

test("Excel-style purchase: Margin ₹ / % after Amount when margin columns are on; a red X removes a row", async ({ page, backend }) => {
  backend.tables.settings[0].purchase_settings = { excel_style_entry: true, show_margin_columns: true };
  backend.addRows("suppliers", [supplier]);
  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  const sheet = page.getByTestId("purchase-excel-sheet");
  await expect(sheet).toBeVisible({ timeout: 60_000 });
  const heads = (await sheet.locator("thead th").allTextContents()).map((t) => t.trim().replace(/\s*\*$/, "").toUpperCase());
  expect(heads.indexOf("MARGIN ₹")).toBe(heads.indexOf("AMOUNT") + 1);
  expect(heads.indexOf("MARGIN %")).toBe(heads.indexOf("AMOUNT") + 2);

  await sheet.getByTestId("purchase-sheet-name").last().fill("Kids Tee");
  const row1 = sheet.getByTestId("purchase-sheet-row").nth(0);
  await row1.getByTestId("purchase-sheet-qty").fill("10");
  await row1.getByTestId("purchase-sheet-pur_price").fill("150");
  await row1.getByTestId("purchase-sheet-sale_price").fill("200");
  await expect(row1.getByTestId("purchase-sheet-margin_amt")).toHaveText("50.00");
  await expect(row1.getByTestId("purchase-sheet-margin_pct")).toHaveText("25.00%");
  await page.screenshot({ path: test.info().outputPath("purchase-sheet-margin.png") });

  // The X at the row's end is always shown (not only on mouse-over) and removes the row.
  const remove = row1.getByTestId("purchase-sheet-remove");
  await page.mouse.move(0, 0);
  await expect(remove).toBeVisible();
  expect(await remove.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  await remove.click();
  await expect(sheet.getByTestId("purchase-sheet-row")).toHaveCount(0);
});

test("Excel-style purchase: no margin columns when the setting is off", async ({ page, backend }) => {
  backend.tables.settings[0].purchase_settings = { excel_style_entry: true };
  backend.addRows("suppliers", [supplier]);
  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  const sheet = page.getByTestId("purchase-excel-sheet");
  await expect(sheet).toBeVisible({ timeout: 60_000 });
  await expect(sheet.locator("thead th", { hasText: /margin/i })).toHaveCount(0);
});
