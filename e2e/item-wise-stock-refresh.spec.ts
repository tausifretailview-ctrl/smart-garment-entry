import { test, expect } from "./support/test";
import { E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Lucky Sales (Dec 2026): Reports → Item Stock showed grey loading rows for a long time each time
 * it opened, although the rows were already loaded: every reload (the report reopening, Refresh,
 * stock changing in another tab or computer) hid the table until the server answered again.
 * The rows now stay on screen while it reloads; "Refreshing…" shows it is updating.
 */
const row = (group_key: string, total_stock: number) => ({
  product_id: null, group_key, total_stock, purchase_value: total_stock * 100, sale_value: total_stock * 130,
  brand: null, category: null, department: null, total_rows: 2,
});

test("Item Stock keeps its rows on screen while it reloads", async ({ page, backend }) => {
  let stockOfA = 150;
  let release: (() => void) | null = null;
  backend
    .onRpc("get_product_wise_stock_filter_options", () => ({ brands: [], categories: [], departments: [], suppliers: [] }))
    .onRpc("get_product_wise_stock_report_totals", () => [
      { total_qty: stockOfA + 81, purchase_value: (stockOfA + 81) * 100, sale_value: (stockOfA + 81) * 130, group_count: 2 },
    ])
    .onRpc("get_product_wise_stock_report", async () => {
      // A slow server answer, held until the test lets it go.
      if (release === null && stockOfA !== 150) await new Promise<void>((resolve) => (release = resolve));
      return [row("ART-A", stockOfA), row("ART-B", 81)];
    });

  await page.goto(`/${E2E_ORG_SLUG}/item-wise-stock`);
  const table = page.getByTestId("item-wise-stock-table").filter({ visible: true });
  await expect(table.getByRole("row", { name: /ART-A/ })).toContainText("150", { timeout: 60_000 });

  // Stock changes; Refresh while the server is slow: the rows stay, marked as refreshing.
  stockOfA = 149;
  await page.getByRole("button", { name: "Refresh" }).filter({ visible: true }).click();
  await expect(page.getByText("Refreshing…").filter({ visible: true })).toBeVisible();
  await expect(table.getByRole("row", { name: /ART-A/ })).toContainText("150");
  await expect(table.getByRole("row", { name: /ART-B/ })).toBeVisible();
  await expect(table).toHaveAttribute("aria-busy", "true");

  // The new numbers replace the old ones when they arrive.
  await expect.poll(() => release !== null).toBe(true);
  release!();
  await expect(table.getByRole("row", { name: /ART-A/ })).toContainText("149");
  await expect(table).toHaveAttribute("aria-busy", "false");
});
