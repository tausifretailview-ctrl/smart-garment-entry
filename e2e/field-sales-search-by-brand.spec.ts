import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * Dec 2026: Field Sales search showed G&D SPUNK and WELCOME SPUNK as one row ("G&D / WELCOME").
 * Settings → Field Sales "a separate row for each brand" shows one row per brand, and each size
 * sheet and order card holds only that brand. Off: one row with both brands, as before.
 */
const customer = { id: "c1", organization_id: E2E_ORG_ID, customer_name: "ABS SHOES", phone: "9822012345", address: "Wadi", opening_balance: 0, deleted_at: null, status: "active" };
const base = { organization_id: E2E_ORG_ID, product_name: "SPUNK", style: null, gst_per: 5, image_url: null, product_type: "goods", status: "active", deleted_at: null, size_group_id: null, color: null };
const gd = { ...base, id: "p-gd", brand: "G&D", category: "SANDAL" };
const welcome = { ...base, id: "p-wel", brand: "WELCOME", category: "KID'S SHOE" };
const v = (id: string, p: typeof gd, color: string, size: string, rate: number) => ({
  id, product_id: p.id, organization_id: E2E_ORG_ID, size, color, barcode: `b-${id}`,
  sale_price: rate, mrp: rate * 1.6, pur_price: rate / 2, stock_qty: 3, active: true, deleted_at: null, products: p,
});
const variants = [
  v("g5", gd, "GREY", "5", 250), v("g6", gd, "GREY", "6", 250),
  v("w2", welcome, "NAVY", "2", 450), v("w3", welcome, "NAVY", "3", 450),
];

test.use({ viewport: { width: 360, height: 760 } });

async function openSearch(page: import("@playwright/test").Page) {
  await page.goto(`/${E2E_ORG_SLUG}/salesman`);
  await expect(page.getByTestId("fs-home")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("fs-nav-new-order").click();
  await page.getByTestId("fs-customer-card").click();
  const customers = page.getByTestId("fs-customer-sheet");
  await customers.getByPlaceholder("Name or phone number").fill("ABS");
  await customers.getByText("ABS SHOES").click();
  await page.getByTestId("fs-product-search").fill("SPUNK");
}

/** The sheet opens with the sizes the search found, then reads every size of the brand's products. */
const fullSheetRead = (page: import("@playwright/test").Page) =>
  page.waitForResponse((r) => r.url().includes("/rest/v1/product_variants") && r.url().includes("product_id=in."));

function seed(backend: import("./support/mockBackend").MockBackend) {
  backend
    .honourInFilters("product_variants") // the sheet asks for its own products' sizes only, as the database answers
    .addRows("employees", [{ id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "JAVED BHAI", field_sales_access: true, status: "active", deleted_at: null }])
    .addRows("customers", [customer]).addRows("sale_orders", []).addRows("sale_order_items", [])
    .addRows("products", [gd, welcome]).addRows("product_variants", variants);
  backend.onRpc("peek_sale_order_number", () => "SO/26-27/71");
  backend.onRpc("generate_sale_order_number", () => "SO/26-27/71");
}

test("Field Sales search: a separate row for each brand when the setting is on", async ({ page, backend }) => {
  Object.assign(backend.tables.settings[0], { sale_settings: { field_sales_search_by_brand: true } });
  seed(backend);
  await openSearch(page);

  const results = page.getByTestId("fs-product-result");
  await expect(results).toHaveCount(2);
  const gdRow = results.filter({ hasText: "G&D" });
  await expect(gdRow).not.toContainText("WELCOME");
  const gdRead = fullSheetRead(page);
  await gdRow.click();
  expect(decodeURIComponent((await gdRead).url())).toContain("product_id=in.(p-gd)");

  // G&D's size sheet: GREY only, not WELCOME's NAVY.
  const sheet = page.getByTestId("size-qty-sheet");
  await expect(sheet.getByTestId("size-colour-card")).toHaveCount(1);
  await expect(sheet).toContainText("GREY");
  await expect(sheet).not.toContainText("NAVY");
  await sheet.getByRole("button", { name: "+1 each size" }).click();
  await sheet.getByTestId("size-confirm").click();

  // WELCOME too: its own row, sheet and lines.
  await page.getByTestId("fs-product-search").fill("SPUNK");
  const welcomeRow = page.getByTestId("fs-product-result").filter({ hasText: "WELCOME" });
  await expect(welcomeRow).toBeVisible();
  const welcomeRead = fullSheetRead(page);
  await welcomeRow.click();
  expect(decodeURIComponent((await welcomeRead).url())).toContain("product_id=in.(p-wel)");
  await expect(sheet).toContainText("NAVY");
  await expect(sheet).not.toContainText("GREY");
  await sheet.getByRole("button", { name: "+1 each size" }).click();
  await sheet.getByTestId("size-confirm").click();

  await page.getByTestId("fs-order-footer").getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => backend.calls.filter((c) => c.kind === "insert" && c.name === "sale_order_items").length).toBe(1);
  const lines = backend.calls.find((c) => c.kind === "insert" && c.name === "sale_order_items")!.body as Array<Record<string, unknown>>;
  expect(lines.map((l) => l.variant_id).sort()).toEqual(["g5", "g6", "w2", "w3"]);
});

test("Field Sales search: one row with both brands when the setting is off", async ({ page, backend }) => {
  seed(backend);
  await openSearch(page);
  const results = page.getByTestId("fs-product-result");
  await expect(results).toHaveCount(1);
  await expect(results).toContainText("G&D / WELCOME");
});
