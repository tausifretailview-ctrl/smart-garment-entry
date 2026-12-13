import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, type MockBackend } from "./support/mockBackend";

/**
 * Manufacturing fabric forecast (Dec 2026): the lot shows how many pieces its fabric should give
 * (30 m at 0.375 m a piece = 80), the cutter gives a reason when fewer are cut, the lot shows
 * where every metre went, and the owner's Fabric yield tab lists every lot with totals by cutter
 * and by reason.
 */

const size = (id: string, planned: number, cut: number) => ({
  id, variant_id: `v-${id}`, planned_qty: planned, cut_qty: cut, finished_qty: 0, sort_order: 0,
  variant: { size: "M", color: "Navy", barcode: `900${id}` },
});

const lot = (id: string, lotNo: string, status: string, sizes: unknown[], cutter: string | null, cutAt: string | null, designId: string | null = "d-1") => ({
  id, organization_id: E2E_ORG_ID, lot_no: lotNo, lot_date: "2026-12-10", design_id: designId, finished_product_id: "p-kurti",
  stage_ids: [], status, end_bits_action: "wastage", cutting_worker_type: cutter ? "employee" : null, cutting_employee_id: null,
  cutting_supplier_id: null, cutting_worker_name: cutter, cutting_rate: 8, cut_at: cutAt, finished_at: null, notes: null,
  created_at: `2026-12-0${id.slice(-1)}T00:00:00Z`,
  product: { product_name: `Kurti ${lotNo}`, image_url: null }, design: designId ? { design_no: "D-101", design_name: "Kurti" } : null, sizes,
});

const roll = (id: string, lotId: string, status: string, issued: number, leftover = 0, action: string | null = null) => ({
  id, organization_id: E2E_ORG_ID, lot_id: lotId, variant_id: "v-fab", issued_meters: issued, leftover_meters: leftover,
  leftover_action: action, pur_price: 120, cancelled_at: null, created_at: "2026-12-10T00:00:00Z",
  variant: { size: null, color: "Navy", barcode: "FAB1", product: { product_name: "Rayon", image_url: null } },
  lot: { status },
});

/** One lot waiting for cutting with 30 m issued, and three lots already cut. */
function factory(backend: MockBackend) {
  backend.tables.organizations[0].enabled_features = ["manufacturer_erp"];
  backend.tables.settings[0].product_settings = { manufacturer_erp: { enabled: true } };
  backend
    .addRows("products", [
      { id: "p-fab", organization_id: E2E_ORG_ID, product_name: "Rayon", uom: "MTR", default_pur_price: 120, image_url: null, deleted_at: null },
      { id: "p-kurti", organization_id: E2E_ORG_ID, product_name: "Kurti", uom: "PCS", default_pur_price: 0, image_url: null, deleted_at: null },
    ])
    .addRows("mfg_stages", [
      {
        id: "s-cut", organization_id: E2E_ORG_ID, name: "Cutting", sequence: 1, work_type: "both", default_rate: 8, allowed_days: 5,
        allowed_wastage_percent: null, notes: null, active: true, is_cutting: true, created_at: "2026-12-01T00:00:00Z",
      },
    ])
    .addRows("mfg_designs", [
      {
        id: "d-1", organization_id: E2E_ORG_ID, design_no: "D-101", design_name: "Kurti", finished_product_id: "p-kurti",
        overhead_per_piece: 0, notes: null, active: true, stage_rates: [],
        materials: [{ material_product_id: "p-fab", material_type: "fabric", qty_per_piece: 0.375, wastage_percent: 0, sort_order: 0 }],
      },
    ])
    .addRows("mfg_lots", [
      lot("l-4", "LOT-0004", "open", [size("41", 80, 0)], null, null),
      lot("l-3", "LOT-0003", "cut", [size("31", 80, 70)], "IMRAN", "2026-12-12T05:00:00Z"),
      lot("l-2", "LOT-0002", "cut", [size("21", 120, 118)], "SALIM", "2026-12-11T05:00:00Z"),
      lot("l-1", "LOT-0001", "finished", [size("11", 20, 20)], "SALIM", "2026-12-09T05:00:00Z", null),
    ])
    .addRows("mfg_lot_rolls", [
      roll("r-41", "l-4", "open", 20),
      roll("r-42", "l-4", "open", 10),
      roll("r-31", "l-3", "cut", 20),
      roll("r-32", "l-3", "cut", 10, 1.5, "wastage"),
      roll("r-21", "l-2", "cut", 45),
      roll("r-11", "l-1", "finished", 12),
    ])
    .addRows("mfg_lot_yields", [
      {
        lot_id: "l-3", organization_id: E2E_ORG_ID, std_per_piece: 0.375, short_reason: "fabric_defect",
        short_note: "Stain in 2 metres", reason_by_name: "IMRAN", reason_at: "2026-12-12T05:00:00Z",
      },
    ]);
}

async function openLot(page: import("@playwright/test").Page, lotNo: string) {
  await page.goto(`/${E2E_ORG_SLUG}/manufacturing`);
  await page.getByRole("tab", { name: "All lots process" }).click({ timeout: 60_000 });
  await page.getByTestId("mfg-board-row").filter({ hasText: lotNo }).click();
  await expect(page.getByRole("heading", { name: lotNo })).toBeVisible();
}

test("lot before cutting: forecast from the design card and from the last lots; a reason is asked when pieces are short", async ({ page, backend }) => {
  factory(backend);
  backend.onRpc("mfg_save_cutting", () => ({ ok: true }));
  await openLot(page, "LOT-0004");

  const forecast = page.getByTestId("mfg-forecast");
  await expect(forecast.getByTestId("mfg-forecast-expected")).toContainText("80 pcs"); // 30 m ÷ 0.375
  // The last two lots of this design took 75 m for 188 pieces = 0.399 m a piece → 75 pieces.
  await expect(forecast.getByTestId("mfg-forecast-likely")).toContainText("75 pcs");
  await expect(forecast.getByTestId("mfg-forecast-likely")).toContainText("last 2 lots");

  // Cut as planned: nothing to explain.
  await expect(page.getByTestId("mfg-cut-forecast-line")).toContainText("Cut matches the forecast");

  await page.getByLabel("Pieces cut Navy / M").fill("70");
  await expect(page.getByTestId("mfg-cut-forecast-line")).toContainText("10 short (12.5%)");
  await page.getByRole("button", { name: "Save cutting" }).click();

  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("10 pieces short. Why?");
  await expect(dialog).toContainText("This fabric should give 80 pieces");
  const save = dialog.getByRole("button", { name: "Save cutting" });
  await expect(save).toBeDisabled();
  await dialog.getByRole("radio", { name: "Other" }).click();
  await expect(save).toBeDisabled(); // "Other" needs the reason written
  await dialog.getByRole("radio", { name: "Fabric damage / defect" }).click();
  await dialog.getByLabel("Reason details").fill("stain in second roll");
  await save.click(); // the software's text boxes type in capitals

  await expect.poll(() => backend.rpcCalls("mfg_save_cutting").length).toBe(1);
  const saved = backend.calls.filter((c) => c.kind === "upsert" && c.name === "mfg_lot_yields").map((c) => c.body);
  expect(saved).toEqual([
    { lot_id: "l-4", organization_id: E2E_ORG_ID, std_per_piece: 0.375, short_reason: "fabric_defect", short_note: "STAIN IN SECOND ROLL", reason_by_name: null },
  ]);
  // The reason is saved before the cutting, so a saved cutting never lacks it.
  const order = backend.calls.filter((c) => c.name === "mfg_lot_yields" || c.name === "mfg_save_cutting").map((c) => c.name);
  expect(order).toEqual(["mfg_lot_yields", "mfg_save_cutting"]);
});

test("short within the allowed % saves without asking; the lot's standard is still saved", async ({ page, backend }) => {
  factory(backend);
  backend.onRpc("mfg_save_cutting", () => ({ ok: true }));
  await openLot(page, "LOT-0004");
  await page.getByLabel("Pieces cut Navy / M").fill("76"); // 5.0% short, the limit is 5%
  await expect(page.getByTestId("mfg-cut-forecast-line")).toContainText("4 short (5.0%), within the allowed 5%");
  await page.getByRole("button", { name: "Save cutting" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Save cutting for LOT-0004?");
  await expect(dialog.getByTestId("mfg-short-reason")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save cutting" }).click();
  await expect.poll(() => backend.rpcCalls("mfg_save_cutting").length).toBe(1);
  const saved = backend.calls.filter((c) => c.kind === "upsert" && c.name === "mfg_lot_yields").map((c) => c.body);
  expect(saved).toEqual([
    { lot_id: "l-4", organization_id: E2E_ORG_ID, std_per_piece: 0.375, short_reason: null, short_note: null, reason_by_name: null },
  ]);
});

test("lot after cutting: expected, cut, short, where the metres went, and the reason can be changed", async ({ page, backend }) => {
  factory(backend);
  backend.keepInserts("mfg_lot_yields");
  await openLot(page, "LOT-0003");

  const box = page.getByTestId("mfg-fabric-analysis");
  await expect(box.getByTestId("mfg-yield-expected")).toContainText("80 pcs");
  await expect(box.getByTestId("mfg-yield-short")).toContainText("10 pcs");
  await expect(box.getByTestId("mfg-yield-short")).toContainText("12.5%");
  await expect(box.getByTestId("mfg-yield-lost")).toContainText("3.75 m");
  await expect(box.getByTestId("mfg-yield-lost")).toContainText("₹450.00");
  await expect(box).toContainText("In pieces at design card rate 26.25 m");
  await expect(box).toContainText("End bits wasted 1.5 m");
  await expect(box).toContainText("Extra used in cutting 2.25 m");
  await expect(box.getByTestId("mfg-yield-reason")).toContainText("Reason: Fabric damage / defect.");
  await expect(box.getByTestId("mfg-yield-reason")).toContainText("Stain in 2 metres");
  await expect(box.getByTestId("mfg-yield-reason")).toContainText("IMRAN");

  await box.getByRole("button", { name: "Change" }).click();
  const dialog = page.getByRole("dialog", { name: /Why is LOT-0003 short by 10 pieces/ });
  await dialog.getByRole("radio", { name: "Roll shorter than bill" }).click();
  await dialog.getByLabel("Reason details").fill("roll was 28 m");
  await dialog.getByRole("button", { name: "Save reason" }).click();
  await expect(box.getByTestId("mfg-yield-reason")).toContainText("Reason: Roll shorter than bill.");
  const sent = backend.calls.filter((c) => c.kind === "upsert" && c.name === "mfg_lot_yields").at(-1)?.body;
  expect(sent).toMatchObject({ lot_id: "l-3", short_reason: "roll_short", short_note: "ROLL WAS 28 M" });
});

test("Fabric yield tab: every cut lot, totals, short pieces by cutter and by reason; a click opens the lot", async ({ page, backend }) => {
  factory(backend);
  await page.goto(`/${E2E_ORG_SLUG}/manufacturing`);
  await page.getByRole("tab", { name: "Fabric yield" }).click({ timeout: 60_000 });
  const report = page.getByTestId("mfg-fabric-yield");
  const row = (lotNo: string) => report.getByTestId("mfg-yield-row").filter({ hasText: lotNo });
  await expect(report.getByTestId("mfg-yield-row")).toHaveCount(3); // the lot waiting for cutting is not in it

  await expect(row("LOT-0003")).toContainText("IMRAN");
  await expect(row("LOT-0003")).toContainText("10 · 12.5%");
  await expect(row("LOT-0003")).toContainText("₹450.00");
  await expect(row("LOT-0003")).toContainText("Fabric damage / defect");
  await expect(row("LOT-0002")).toContainText("2 · 1.7%"); // 45 m should give 120, 118 cut
  await expect(row("LOT-0002")).toContainText("Within limit");
  await expect(row("LOT-0001")).toContainText("No design card");

  const total = report.getByTestId("mfg-yield-total");
  await expect(total).toContainText("2 lots");
  await expect(total).toContainText("+1 without design card");
  await expect(total).toContainText("12 · 6%"); // 12 short of 200 expected
  await expect(report).toContainText("Short pieces by cutter");
  await expect(report.getByText(/IMRAN \(1 lot\)/)).toBeVisible();
  await expect(report).toContainText("10 pcs · 12.5%");

  await page.getByLabel("Only lots above the limit").click();
  await expect(report.getByTestId("mfg-yield-row")).toHaveCount(1);

  await row("LOT-0003").click();
  await expect(page.getByRole("heading", { name: "LOT-0003" })).toBeVisible();
});

test("SQL 180 not run: the forecast still shows and cutting saves without asking a reason", async ({ page, backend }) => {
  factory(backend);
  backend.onRpc("mfg_save_cutting", () => ({ ok: true }));
  // The table does not exist yet: the gateway answers "not found in the schema cache".
  await page.route("**/rest/v1/mfg_lot_yields*", (route) =>
    route.fulfill({
      status: 404,
      json: { code: "PGRST205", details: null, hint: null, message: "Could not find the table 'public.mfg_lot_yields' in the schema cache" },
    }),
  );
  await openLot(page, "LOT-0004");
  await expect(page.getByTestId("mfg-forecast-expected")).toContainText("80 pcs");
  await page.getByLabel("Pieces cut Navy / M").fill("70");
  await expect(page.getByTestId("mfg-cut-forecast-line")).toContainText("10 short (12.5%)");
  await page.getByRole("button", { name: "Save cutting" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByTestId("mfg-short-reason")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save cutting" }).click();
  await expect.poll(() => backend.rpcCalls("mfg_save_cutting").length).toBe(1);
});
