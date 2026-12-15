import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, type MockBackend } from "./support/mockBackend";

/**
 * Manufacturing workshops (Dec 2026, SQL 184 / 185): outside units take fabric and give
 * ready-made pieces. Workshop Master sits in the Master menu; Inventory → Fabric to Workshop
 * records fabric issued, ready stock received, fabric returned or wasted, and shows the fabric
 * still lying with every workshop.
 */

const workshop = (id: string, name: string, active = true) => ({
  id, organization_id: E2E_ORG_ID, name, contact_person: "RAMESH", phone: "9800000001", address: "GANDHI NAGAR", gstin: null,
  notes: null, active, created_at: "2026-12-01T00:00:00Z",
});

const stockRow = (over: Record<string, unknown>) => ({
  workshop_id: "w-1", variant_id: null, product_id: null, product_name: null, color: null, size: null, barcode: null,
  issued: 0, used: 0, returned: 0, wasted: 0, balance: 0, balance_value: 0, ready: 0, ready_value: 0, job_amount: 0, last_date: null,
  ...over,
});

const entry = (id: string, type: string, qty: number, rate: number, variant: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
  id, organization_id: E2E_ORG_ID, workshop_id: "w-1", entry_type: type, entry_date: "2026-12-15", group_id: `g-${id}`,
  variant_id: `v-${id}`, qty, rate, job_rate: 0, challan_no: null, notes: null, cancelled_at: null, created_at: `2026-12-15T0${id.slice(-1)}:00:00Z`,
  variant, ...over,
});

const NAVY = { size: "MTR", color: "Navy", barcode: "F100", product: { product_name: "Rayon", uom: "MTR" } };
const ROLL = { size: "40", color: "Teal", barcode: "R40", product: { product_name: "Rayon", uom: "MTR" } };
const KURTI_M = { size: "M", color: "Navy", barcode: "K-M", product: { product_name: "Kurti", uom: "PCS" } };

/** Shree holds 3 m navy + 25 m of a roll after one receipt; Royal Stitch has nothing yet. */
function factory(backend: MockBackend) {
  backend.tables.organizations[0].enabled_features = ["manufacturer_erp"];
  backend.tables.settings[0].product_settings = { manufacturer_erp: { enabled: true } };
  backend
    .addRows("products", [
      { id: "p-fab", organization_id: E2E_ORG_ID, product_name: "Rayon", uom: "MTR", default_pur_price: 120, image_url: null, deleted_at: null },
      { id: "p-kurti", organization_id: E2E_ORG_ID, product_name: "Kurti", uom: "PCS", default_pur_price: 0, image_url: null, deleted_at: null },
    ])
    .addRows("product_variants", [
      { id: "v-ks", organization_id: E2E_ORG_ID, product_id: "p-kurti", size: "S", color: "Navy", barcode: "K-S", deleted_at: null, created_at: "2026-12-01T00:00:00Z" },
      { id: "v-km", organization_id: E2E_ORG_ID, product_id: "p-kurti", size: "M", color: "Navy", barcode: "K-M", deleted_at: null, created_at: "2026-12-01T00:00:01Z" },
    ])
    .addRows("mfg_designs", [
      {
        id: "d-1", organization_id: E2E_ORG_ID, design_no: "D-101", design_name: "Kurti", finished_product_id: "p-kurti",
        overhead_per_piece: 0, notes: null, active: true, stage_rates: [],
        materials: [{ material_product_id: "p-fab", material_type: "fabric", qty_per_piece: 1.25, wastage_percent: 0, sort_order: 0 }],
      },
    ])
    .addRows("mfg_workshops", [workshop("w-1", "SHREE FASHION WORKS"), workshop("w-2", "ROYAL STITCH"), workshop("w-3", "OLD UNIT", false)])
    .addRows("mfg_workshop_entries", [
      entry("e-4", "wastage", 2, 120, NAVY, { notes: "DAMAGED" }),
      entry("e-3", "ready", 20, 250, KURTI_M, { job_rate: 50, challan_no: "RC-1", group_id: "g-rc" }),
      entry("e-2", "used", 25, 120, NAVY, { challan_no: "RC-1", group_id: "g-rc" }),
      entry("e-1", "issue", 30, 120, NAVY, { challan_no: "CH-1" }),
    ])
    .onRpc("get_mfg_workshop_stock", () => [
      stockRow({ issued: 70, used: 35, returned: 5, wasted: 2, balance: 28, balance_value: 2860, ready: 20, ready_value: 5000, job_amount: 1000, last_date: "2026-12-16" }),
      stockRow({ variant_id: "v-navy", product_id: "p-fab", product_name: "Rayon", color: "Navy", size: "MTR", barcode: "F100", issued: 30, used: 25, wasted: 2, balance: 3, balance_value: 360 }),
      stockRow({ variant_id: "v-roll", product_id: "p-fab", product_name: "Rayon", color: "Teal", size: "40", barcode: "R40", issued: 40, used: 10, returned: 5, balance: 25, balance_value: 2500 }),
    ])
    .onRpc("get_mfg_fabric_stock", () => [
      {
        variant_id: "v-navy", product_id: "p-fab", product_name: "Rayon", color: "Navy", barcode: "F100", is_roll: false, roll_meters: null,
        rolls_in_stock: null, meters_purchased_in_stock: 200, meters_used: 72.5, meters_left: 127.5, pur_price: 120, stock_value: 15300,
      },
      {
        variant_id: "v-roll2", product_id: "p-fab", product_name: "Rayon", color: "Pink", barcode: "R25", is_roll: true, roll_meters: 25,
        rolls_in_stock: 1, meters_purchased_in_stock: 25, meters_used: 0, meters_left: 25, pur_price: 80, stock_value: 2000,
      },
    ]);
}

async function openPage(page: import("@playwright/test").Page) {
  await page.goto(`/${E2E_ORG_SLUG}/fabric-to-workshop`);
  await expect(page.getByRole("heading", { name: "Fabric to Workshop" })).toBeVisible({ timeout: 60_000 });
}

/** Opens a searchable list by its button text and picks an option. */
async function pick(scope: import("@playwright/test").Locator, page: import("@playwright/test").Page, trigger: string, option: string | RegExp) {
  await scope.getByRole("combobox").filter({ hasText: trigger }).click();
  await page.getByRole("button", { name: option, exact: true }).click();
}

test("Workshop Master: list with fabric lying with each workshop, add and edit", async ({ page, backend }) => {
  factory(backend);
  await page.goto(`/${E2E_ORG_SLUG}/workshops`);
  await expect(page.getByRole("heading", { name: "Workshop Master" })).toBeVisible({ timeout: 60_000 });

  const shree = page.getByRole("row").filter({ hasText: "SHREE FASHION WORKS" });
  await expect(shree).toContainText("28 m");
  await expect(shree).toContainText("20");
  await expect(page.getByRole("row").filter({ hasText: "OLD UNIT" })).toContainText("Not active");
  await expect(page.getByText("3 workshops")).toBeVisible();

  await page.getByRole("button", { name: "Add workshop" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Add workshop" }).click();
  await expect(dialog).toContainText("Enter the workshop name");
  await dialog.getByLabel("Workshop name *").fill("new star garments");
  await dialog.getByLabel("GSTIN").fill("27abc");
  await dialog.getByRole("button", { name: "Add workshop" }).click();
  await expect(dialog).toContainText("GSTIN must be 15 letters and numbers");
  await dialog.getByLabel("GSTIN").fill("");
  await dialog.getByLabel("Phone").fill("9811122233");
  await dialog.getByRole("button", { name: "Add workshop" }).click();
  await expect(dialog).toBeHidden();

  const added = backend.calls.filter((c) => c.kind === "insert" && c.name === "mfg_workshops").map((c) => c.body);
  expect(added).toEqual([
    { organization_id: E2E_ORG_ID, name: "NEW STAR GARMENTS", contact_person: null, phone: "9811122233", address: null, gstin: null, notes: null, active: true },
  ]);

  await page.getByRole("button", { name: "Edit ROYAL STITCH" }).click();
  await dialog.getByRole("switch").click();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  const changed = backend.calls.filter((c) => c.kind === "update" && c.name === "mfg_workshops").map((c) => c.body);
  expect(changed).toEqual([expect.objectContaining({ name: "ROYAL STITCH", active: false })]);
});

test("Fabric to Workshop: remaining fabric with every workshop and the totals", async ({ page, backend }) => {
  factory(backend);
  await openPage(page);

  await expect(page.getByTestId("ws-kpi-balance")).toHaveText("28 m");
  await expect(page.getByTestId("ws-kpi-ready")).toHaveText("20 pcs");

  const shree = page.getByTestId("ws-row-w-1");
  await expect(shree).toContainText("SHREE FASHION WORKS");
  // issued 70, used 35, returned 5, wasted 2 → 28 m still with the workshop
  for (const text of ["70 m", "35 m", "5 m", "2 m", "28 m", "₹2,860.00", "last entry 16/12/2026"]) await expect(shree).toContainText(text);
  await expect(page.getByRole("row").filter({ hasText: "Rayon · Navy" })).toContainText("3 m");
  await expect(page.getByRole("row").filter({ hasText: "Rayon · Teal · 40 m roll" })).toContainText("25 m");
  // A workshop with no entries is listed with nothing remaining; a not active one with no entries is not.
  await expect(page.getByTestId("ws-row-w-2")).toContainText("0 m");
  await expect(page.getByTestId("ws-row-w-3")).toHaveCount(0);
  // The workshop holding the most fabric comes first.
  await expect(page.locator("[data-testid^=ws-row-]").first()).toContainText("SHREE FASHION WORKS");
});

test("issue fabric: cannot issue more than is in stock; the metres go to the workshop", async ({ page, backend }) => {
  factory(backend);
  backend.onRpc("mfg_workshop_issue", () => "g-new");
  await openPage(page);

  await page.getByRole("button", { name: "Issue fabric to ROYAL STITCH" }).click();
  const dialog = page.getByRole("dialog", { name: "Issue fabric to workshop" });
  await expect(dialog.getByRole("combobox").filter({ hasText: "ROYAL STITCH" })).toBeVisible();
  const save = dialog.getByRole("button", { name: "Issue fabric" });
  await expect(save).toBeDisabled();

  await pick(dialog, page, "Pick fabric", /Rayon · Navy · F100 \(127\.5 m left\)/);
  await dialog.getByLabel("Metres to issue 1").fill("200");
  await expect(dialog).toContainText("Only 127.5 m left on this fabric.");
  await expect(save).toBeDisabled();
  await dialog.getByLabel("Metres to issue 1").fill("30");

  await dialog.getByRole("button", { name: "Add another fabric" }).click();
  await pick(dialog, page, "Pick fabric", /Rayon · Pink · 25 m roll · R25/);
  await dialog.getByRole("button", { name: "All", exact: true }).nth(1).click(); // the whole roll
  await expect(dialog.getByLabel("Metres to issue 2")).toHaveValue("25");
  await expect(dialog).toContainText("Total 55 m");
  await dialog.getByLabel("Challan no.").fill("ch-7");
  await save.click();

  await expect.poll(() => backend.rpcCalls("mfg_workshop_issue").length).toBe(1);
  expect(backend.rpcCalls("mfg_workshop_issue")[0]).toMatchObject({
    p_workshop_id: "w-2",
    p_challan: "CH-7",
    p_items: [{ variant_id: "v-navy", meters: 30 }, { variant_id: "v-roll2", meters: 25 }],
  });
  await expect(dialog).toBeHidden();
});

test("receive ready stock: pieces by size, fabric used from the design card, cost per piece", async ({ page, backend }) => {
  factory(backend);
  backend.onRpc("mfg_workshop_receive", () => "g-rc2");
  await openPage(page);

  await page.getByRole("button", { name: "Receive ready stock from SHREE FASHION WORKS" }).click();
  const dialog = page.getByRole("dialog", { name: "Receive ready stock from workshop" });
  const save = dialog.getByRole("button", { name: "Add to stock" });
  await expect(save).toBeDisabled();
  await pick(dialog, page, "Pick product", "Kurti");
  await dialog.getByLabel("Pieces received Navy / S").fill("8");
  await dialog.getByLabel("Pieces received Navy / M").fill("12");

  // Design card: 1.25 m a piece × 20 = 25 m, but only 3 m of navy is with the workshop.
  const navy = dialog.getByLabel("Metres used Rayon · Navy");
  await dialog.getByRole("button", { name: "Design card says 3 m" }).click();
  await expect(navy).toHaveValue("3");
  await navy.fill("9");
  await expect(dialog).toContainText("Only 3 m is with the workshop.");
  await expect(save).toBeDisabled();
  await navy.fill("3");
  await dialog.getByLabel("Metres used Rayon · Teal · 40 m roll").fill("22");
  await dialog.getByLabel("Job rate per piece (₹)").fill("50");
  // 3 m × ₹120 + 22 m × ₹100 = ₹2,560 over 20 pieces = ₹128, + ₹50 job
  await expect(dialog.getByTestId("ws-receive-summary")).toHaveText("20 pieces · 25 m fabric used · cost ₹178.00 a piece");
  await save.click();

  await expect.poll(() => backend.rpcCalls("mfg_workshop_receive").length).toBe(1);
  expect(backend.rpcCalls("mfg_workshop_receive")[0]).toMatchObject({
    p_workshop_id: "w-1",
    p_items: [{ variant_id: "v-ks", qty: 8 }, { variant_id: "v-km", qty: 12 }],
    p_fabric: [{ variant_id: "v-navy", meters: 3 }, { variant_id: "v-roll", meters: 22 }],
    p_job_rate: 50,
  });
});

test("fabric back: returned to stock or wasted, never more than the workshop holds", async ({ page, backend }) => {
  factory(backend);
  backend.onRpc("mfg_workshop_fabric_back", () => "e-new");
  await openPage(page);

  await page.getByRole("button", { name: "Fabric back Rayon · Teal · 40 m roll from SHREE FASHION WORKS" }).click();
  const dialog = page.getByRole("dialog", { name: "Fabric back from workshop" });
  const save = dialog.getByRole("button", { name: "Save" });
  await dialog.getByLabel("Metres").fill("30");
  await expect(dialog).toContainText("Only 25 m of this fabric is with the workshop.");
  await expect(save).toBeDisabled();
  await dialog.getByRole("button", { name: "All", exact: true }).click();
  await expect(dialog.getByLabel("Metres")).toHaveValue("25");
  await dialog.getByRole("radio", { name: "Wasted at workshop" }).click();
  await save.click();

  await expect.poll(() => backend.rpcCalls("mfg_workshop_fabric_back").length).toBe(1);
  expect(backend.rpcCalls("mfg_workshop_fabric_back")[0]).toMatchObject({
    p_workshop_id: "w-1", p_variant_id: "v-roll", p_meters: 25, p_kind: "wastage",
  });
});

test("issue and receive details: every entry, filters, and cancelling a wrong one", async ({ page, backend }) => {
  factory(backend);
  backend.onRpc("mfg_workshop_cancel", () => null);
  await openPage(page);
  await page.getByRole("tab", { name: "Issue & receive details" }).click();

  const rows = page.getByRole("row");
  const issue = rows.filter({ hasText: "Fabric issued" });
  await expect(issue).toContainText("15/12/2026");
  await expect(issue).toContainText("SHREE FASHION WORKS");
  await expect(issue).toContainText("30 m");
  await expect(issue).toContainText("₹3,600.00");
  await expect(issue).toContainText("CH-1");
  const ready = rows.filter({ hasText: "Ready pieces received" });
  await expect(ready).toContainText("Kurti · Navy · M");
  await expect(ready).toContainText("20 pcs");
  await expect(ready).toContainText("job ₹50.00");
  // The fabric used by a receipt is cancelled with the receipt, not on its own.
  await expect(rows.filter({ hasText: "Fabric used in ready pieces" }).getByRole("button", { name: /Cancel/ })).toHaveCount(0);

  await pick(page.locator("body"), page, "All entries", "Fabric wasted at workshop");
  await expect(page.getByRole("row").filter({ hasText: "15/12/2026" })).toHaveCount(1);
  await pick(page.locator("body"), page, "Fabric wasted at workshop", "All entries");

  await issue.getByRole("button", { name: /Cancel Fabric issued/ }).click();
  const dialog = page.getByRole("dialog", { name: "Cancel this entry?" });
  await expect(dialog).toContainText("30 m goes back into your fabric stock and comes off SHREE FASHION WORKS's account.");
  await dialog.getByRole("button", { name: "Cancel entry" }).click();
  await expect.poll(() => backend.rpcCalls("mfg_workshop_cancel")).toEqual([{ p_entry_id: "e-1" }]);
});

test("a ready stock receipt prints its barcodes, and the receive form can add a new product", async ({ page, backend }) => {
  factory(backend);
  // The receipt's pieces as Product Master has them: 20 pcs of Kurti Navy M.
  backend.honourInFilters("product_variants");
  Object.assign(backend.tables.mfg_workshop_entries.find((e) => e.id === "e-3")!, { variant_id: "v-km" });
  Object.assign(backend.tables.product_variants.find((v) => v.id === "v-km")!, {
    mrp: 999, sale_price: 799, pur_price: 250, stock_qty: 20,
    products: { product_name: "Kurti", brand: "EZZY", category: "Ladies", style: "K-101", color: null, hsn_code: "6204", gst_per: 5 },
  });
  await openPage(page);

  // New product sits beside the ready product picker: the product form, without a purchase bill.
  await page.getByRole("button", { name: "Receive ready stock" }).first().click();
  const receive = page.getByRole("dialog", { name: "Receive ready stock from workshop" });
  await receive.getByRole("button", { name: "New product" }).click();
  await expect(page.getByText("Manufacturing — Add New Product")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Cancel" }).last().click();
  await expect(page.getByText("Manufacturing — Add New Product")).toHaveCount(0);
  await receive.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("tab", { name: "Issue & receive details" }).click();
  const ready = page.getByRole("row").filter({ hasText: "Ready pieces received" });
  await ready.getByRole("button", { name: /Print barcodes/ }).click();
  await expect(page).toHaveURL(/\/barcode-printing/, { timeout: 60_000 });
  await expect(page.getByText("1 products · 20 labels")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("K-M", { exact: true })).toBeVisible();
});

test("before the database update is run the pages say which SQL to run", async ({ page, backend }) => {
  factory(backend);
  await page.route("**/rest/v1/mfg_workshops*", (route) =>
    route.fulfill({ status: 404, json: { code: "PGRST205", message: "Could not find the table 'public.mfg_workshops' in the schema cache" } }),
  );
  await openPage(page);
  await expect(page.getByText("Run SQL 184 and then SQL 185 once")).toBeVisible();
  await expect(page.getByRole("button", { name: "Issue fabric" })).toHaveCount(0);
  await page.goto(`/${E2E_ORG_SLUG}/workshops`);
  await expect(page.getByText("Run SQL 184 and then SQL 185 once")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Add workshop" })).toBeDisabled();
});

test("menus: Workshop Master under Master and Fabric to Workshop under Inventory, only with Manufacturer ERP on", async ({ page, backend }) => {
  factory(backend);
  await page.goto(`/${E2E_ORG_SLUG}/workshops`);
  await expect(page.getByRole("heading", { name: "Workshop Master" })).toBeVisible({ timeout: 60_000 });
  const master = page.getByRole("link", { name: "Workshop Master" });
  await expect(master).toBeVisible(); // the Master group opens for its own page
  await expect(master).toHaveAttribute("href", `/${E2E_ORG_SLUG}/workshops`);
  await page.getByRole("button", { name: "Fabric to Workshop" }).click();
  await expect(page.getByRole("heading", { name: "Fabric to Workshop" })).toBeVisible();
  await openPage(page); // opened from the address bar, the Inventory group is open for its page
  await expect(page.getByRole("link", { name: "Fabric to Workshop" })).toHaveAttribute("href", `/${E2E_ORG_SLUG}/fabric-to-workshop`);
});

test("with Manufacturer ERP off the pages say so and the menus are hidden", async ({ page, backend }) => {
  backend.addRows("mfg_workshops", [workshop("w-1", "SHREE FASHION WORKS")]);
  await page.goto(`/${E2E_ORG_SLUG}/fabric-to-workshop`);
  await expect(page.getByText("Manufacturer ERP is off for this shop")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("link", { name: "Fabric to Workshop" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Workshop Master" })).toHaveCount(0);
  await expect(page.getByText("SHREE FASHION WORKS")).toHaveCount(0);
});
