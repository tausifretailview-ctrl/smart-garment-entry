import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, type MockBackend } from "./support/mockBackend";

/**
 * Manufacturing, ready-made product (Dec 2026): the finished product with its sizes and barcodes
 * is added inside Manufacturing (no purchase bill, so the fabric purchase is not counted twice),
 * the last step of a lot shows the product ready details, and the barcodes of the ready pieces
 * print from there.
 */

const variant = (id: string, size: string, stock: number, over: Record<string, unknown> = {}) => ({
  id, organization_id: E2E_ORG_ID, product_id: "p-kurti", size, color: "Navy", barcode: `900${id}`, mrp: 999, sale_price: 799,
  pur_price: 250, stock_qty: stock, deleted_at: null, created_at: `2026-12-01T00:00:0${id.slice(-1)}Z`,
  products: { product_name: "Kurti", brand: "EZZY", category: "Ladies", style: "K-101", color: null, hsn_code: "6204", gst_per: 5 },
  ...over,
});

const lotSize = (id: string, variantId: string, size: string, planned: number, cut: number, ready: number, order: number) => ({
  id, variant_id: variantId, planned_qty: planned, cut_qty: cut, finished_qty: ready, sort_order: order,
  variant: { size, color: "Navy", barcode: `900${variantId}` },
});

const lot = (id: string, lotNo: string, status: string, sizes: unknown[]) => ({
  id, organization_id: E2E_ORG_ID, lot_no: lotNo, lot_date: "2026-12-10", design_id: "d-1", finished_product_id: "p-kurti",
  stage_ids: [], status, end_bits_action: "wastage", cutting_worker_type: "employee", cutting_employee_id: null,
  cutting_supplier_id: null, cutting_worker_name: "SALIM", cutting_rate: 8, cut_at: "2026-12-11T05:00:00Z",
  finished_at: status === "finished" ? "2026-12-13T05:00:00Z" : null, notes: null, created_at: `2026-12-0${id.slice(-1)}T00:00:00Z`,
  product: { product_name: "Kurti", image_url: null }, design: { design_no: "D-101", design_name: "Kurti" }, sizes,
});

const packing = (id: string, lotId: string, no: string, status: string, items: { variant_id: string; qty: number }[]) => ({
  id, organization_id: E2E_ORG_ID, lot_id: lotId, packing_no: no, packed_date: "2026-12-14", warehouse_location: "RACK A", cartons: 1,
  packed_by: "RAVI", status, dispatched_at: status === "dispatched" ? "2026-12-15T05:00:00Z" : null,
  dispatch_note: status === "dispatched" ? "INV-12" : null, notes: null, created_at: `2026-12-14T0${id.slice(-1)}:00:00Z`,
  items: items.map((i, k) => ({ id: `${id}-${k}`, ...i, variant: { size: "M", color: "Navy", barcode: `900${i.variant_id}` } })),
  lot: { lot_no: lotId === "l-2" ? "LOT-0002" : "LOT-0001", product: { product_name: "Kurti", image_url: null } },
});

/** LOT-0002 is finished: 8 S + 12 M ready, 5 S + 6 M dispatched, 4 M packed. LOT-0001 is all packed. */
function factory(backend: MockBackend) {
  backend.tables.organizations[0].enabled_features = ["manufacturer_erp"];
  backend.tables.settings[0].product_settings = { manufacturer_erp: { enabled: true }, default_size_group: "g1" };
  backend
    .honourInFilters("product_variants", "mfg_packings")
    .addRows("size_groups", [{ id: "g1", organization_id: E2E_ORG_ID, group_name: "S-L", sizes: ["S", "M", "L"], deleted_at: null }])
    .addRows("products", [
      { id: "p-fab", organization_id: E2E_ORG_ID, product_name: "Rayon", uom: "MTR", default_pur_price: 120, image_url: null, deleted_at: null },
      { id: "p-kurti", organization_id: E2E_ORG_ID, product_name: "Kurti", uom: "PCS", default_pur_price: 0, image_url: null, deleted_at: null },
    ])
    .addRows("product_variants", [variant("v1", "S", 3), variant("v2", "M", 10), variant("v3", "L", 0)])
    .addRows("mfg_stages", [
      {
        id: "s-cut", organization_id: E2E_ORG_ID, name: "Cutting", sequence: 1, work_type: "both", default_rate: 8, allowed_days: 5,
        allowed_wastage_percent: null, notes: null, active: true, is_cutting: true, created_at: "2026-12-01T00:00:00Z",
      },
    ])
    .addRows("mfg_designs", [
      {
        id: "d-1", organization_id: E2E_ORG_ID, design_no: "D-101", design_name: "Kurti", finished_product_id: "p-kurti",
        overhead_per_piece: 0, notes: null, active: true, stage_rates: [], materials: [],
      },
    ])
    .addRows("mfg_lots", [
      lot("l-2", "LOT-0002", "finished", [lotSize("s1", "v1", "S", 10, 10, 8, 0), lotSize("s2", "v2", "M", 12, 12, 12, 1), lotSize("s3", "v3", "L", 5, 4, 0, 2)]),
      lot("l-1", "LOT-0001", "finished", [lotSize("s4", "v2", "M", 6, 6, 6, 0)]),
    ])
    .addRows("mfg_packings", [
      packing("k-1", "l-2", "PCK-0001", "dispatched", [{ variant_id: "v1", qty: 5 }, { variant_id: "v2", qty: 6 }]),
      packing("k-2", "l-2", "PCK-0002", "packed", [{ variant_id: "v2", qty: 4 }]),
      packing("k-3", "l-1", "PCK-0003", "packed", [{ variant_id: "v2", qty: 6 }]),
    ]);
}

async function openManufacturing(page: import("@playwright/test").Page, tab: string) {
  await page.goto(`/${E2E_ORG_SLUG}/manufacturing`);
  await page.getByRole("tab", { name: tab, exact: true }).click({ timeout: 60_000 });
}

/** The Lots tab starts on running lots; LOT-0002 is finished. */
async function openFinishedLot(page: import("@playwright/test").Page) {
  await openManufacturing(page, "Lots");
  await page.getByRole("combobox").filter({ hasText: "Running lots" }).click();
  await page.getByRole("option", { name: "Finished" }).click();
  await page.getByRole("cell", { name: "LOT-0002" }).click();
  await expect(page.getByRole("heading", { name: "LOT-0002" })).toBeVisible();
}

test("lot last step: product ready details by size with barcode, packed, dispatched, to pack, stock and prices", async ({ page, backend }) => {
  factory(backend);
  await openFinishedLot(page);

  const card = page.getByTestId("mfg-ready-details");
  await expect(card.getByText("Product ready details")).toBeVisible();
  await expect(card.getByText("Kurti · Design D-101 · Brand EZZY · Ladies · HSN 6204 · GST 5%")).toBeVisible();

  const rows = card.getByTestId("mfg-ready-row");
  await expect(rows).toHaveCount(3);
  const cells = async (i: number) => (await rows.nth(i).getByRole("cell").allInnerTexts()).map((t) => t.trim());
  // Colour / Size, Barcode, Cut, Ready, Packed, Dispatched, To pack, Stock now, MRP, Sale rate, Cost
  expect(await cells(0)).toEqual(["Navy / S", "900v1", "10", "8", "5", "5", "3", "3", "₹999.00", "₹799.00", "₹250.00"]);
  expect(await cells(1)).toEqual(["Navy / M", "900v2", "12", "12", "10", "6", "2", "10", "₹999.00", "₹799.00", "₹250.00"]);
  expect(await cells(2)).toEqual(["Navy / L", "900v3", "4", "0", "0", "0", "0", "0", "₹999.00", "₹799.00", "₹250.00"]);
  const total = (await card.getByTestId("mfg-ready-total").getByRole("cell").allInnerTexts()).map((t) => t.trim());
  expect(total.slice(0, 6)).toEqual(["Total", "26", "20", "15", "11", "5"]);
  await expect(card.getByText("no purchase bill is made for them")).toBeVisible();
});

test("Print barcodes opens Barcode Printing with the ready pieces of every size", async ({ page, backend }) => {
  factory(backend);
  await openFinishedLot(page);
  await page.getByTestId("mfg-ready-details").getByRole("button", { name: "Print barcodes" }).click();
  await expect(page).toHaveURL(/\/barcode-printing/, { timeout: 60_000 });
  // 8 S + 12 M are ready; L has no ready piece, so it gets no label.
  await expect(page.getByText("2 products · 20 labels")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("900v1")).toBeVisible();
  await expect(page.getByText("900v2")).toBeVisible();
  await expect(page.getByText("900v3")).toHaveCount(0);
});

test("Packing tab lists the lots with ready pieces that are not packed yet", async ({ page, backend }) => {
  factory(backend);
  await openManufacturing(page, "Packing & warehouse");
  const card = page.getByTestId("mfg-ready-to-pack");
  await expect(card.getByText("Product ready, not packed yet")).toBeVisible();
  const rows = card.getByTestId("mfg-ready-to-pack-row");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("LOT-0002");
  await expect(rows.first()).toContainText("Navy / S × 3, Navy / M × 2");
  await rows.first().getByRole("button", { name: "Open lot" }).click();
  await expect(page.getByRole("heading", { name: "LOT-0002" })).toBeVisible();
});

test("New lot: New product adds the product with its sizes and barcodes, no purchase bill, and picks it", async ({ page, backend }) => {
  factory(backend);
  let next = 700001;
  backend
    .keepInserts("products", "product_variants")
    .onRpc("generate_next_barcodes", (args) => Array.from({ length: Number((args as { p_count?: number }).p_count) || 1 }, () => String(next++)))
    .onRpc("generate_next_barcode", () => String(next++));
  await openManufacturing(page, "Lots");
  await page.getByRole("button", { name: "New lot" }).click();
  const dialog = page.getByRole("dialog", { name: "New production lot" });
  await dialog.getByRole("button", { name: "New product" }).click();

  await expect(page.getByText("Manufacturing — Add New Product")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("No purchase bill is needed.")).toBeVisible();
  await page.locator("#product_name").fill("DEMO KURTA");
  // The name box opens its suggestion list a moment later; pick the typed name from it like a user does,
  // so a late-opening list does not pull the cursor back to the name box on a slow CI run.
  await page.getByRole("option", { name: 'Use "DEMO KURTA"' }).or(page.getByText('Use "DEMO KURTA"', { exact: true })).first().click();
  await expect(page.getByText('Use "DEMO KURTA"', { exact: true })).toHaveCount(0);
  await page.locator("#default_sale_price").fill("799");
  // The size group loads after the form opens; wait until its sizes are ticked so Save does not race it on a slow CI run.
  const productForm = page.getByRole("dialog").filter({ hasText: "Manufacturing — Add New Product" });
  for (const size of ["S", "M", "L"]) await expect(productForm.getByRole("button", { name: `✓ ${size}`, exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save product" }).click();

  // Product Master gets the product and one row per size of the size group: 0 stock, a barcode each.
  await expect(page.getByText("Product added", { exact: true })).toBeVisible({ timeout: 30_000 });
  const product = backend.tables.products.find((p) => p.product_name === "DEMO KURTA");
  expect(product).toBeTruthy();
  const made = backend.tables.product_variants.filter((v) => v.product_id === product!.id);
  expect(made.map((v) => [v.size, v.stock_qty, v.opening_qty, v.sale_price])).toEqual([["S", 0, 0, 799], ["M", 0, 0, 799], ["L", 0, 0, 799]]);
  expect(made.every((v) => /^7000\d\d$/.test(String(v.barcode)))).toBe(true);
  expect(backend.tables.purchase_bills ?? []).toHaveLength(0);

  // Back on the lot form the new product is picked and its sizes are ready for the pieces to make.
  await expect(dialog.getByText("DEMO KURTA")).toBeVisible();
  await expect(dialog.getByRole("columnheader", { name: "S", exact: true })).toBeVisible();
  await expect(dialog.getByRole("columnheader", { name: "L", exact: true })).toBeVisible();
});

test("Add New Product: a name typed while the shop's settings arrive keeps the default size group", async ({ page, backend }) => {
  factory(backend);
  // A slow computer: React's redraw (posted through a MessageChannel) comes 400 ms late once `slow` is set.
  await page.addInitScript(() => {
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (this: MessagePort, ...args: unknown[]) {
      const send = () => (post as (...a: unknown[]) => void).apply(this, args);
      if ((window as unknown as { slow?: boolean }).slow) setTimeout(send, 400);
      else send();
    } as typeof post;
  });
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/rest\/v1\/size_groups/, async (route) => { await held; await route.fallback(); });

  await openManufacturing(page, "Lots");
  await page.getByRole("button", { name: "New lot" }).click();
  await page.getByRole("dialog", { name: "New production lot" }).getByRole("button", { name: "New product" }).click();
  await expect(page.locator("#product_name")).toBeFocused({ timeout: 60_000 });

  await page.evaluate(() => { (window as unknown as { slow?: boolean }).slow = true; });
  const arrived = page.waitForResponse(/\/rest\/v1\/size_groups/);
  release();
  await arrived;
  for (const name of ["D", "DE", "DEM", "DEMO", "DEMO K", "DEMO KU", "DEMO KURTA"]) {
    await page.locator("#product_name").fill(name);
    await page.waitForTimeout(40);
  }
  await page.evaluate(() => { (window as unknown as { slow?: boolean }).slow = false; });

  const productForm = page.getByRole("dialog").filter({ hasText: "Manufacturing — Add New Product" });
  for (const size of ["S", "M", "L"]) await expect(productForm.getByRole("button", { name: `✓ ${size}`, exact: true })).toBeVisible();
  await expect(page.locator("#product_name")).toHaveValue("DEMO KURTA");
});
