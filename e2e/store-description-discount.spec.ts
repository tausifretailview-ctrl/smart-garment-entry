import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, e2eOrganization } from "./support/mockBackend";

/**
 * Website store (Dec 2026):
 * - the description typed in Website → Edit details shows on the Street / Zari product page, read
 *   through get_public_website_product_details (SQL 171), or the table when that is missing;
 * - Website → Theme → "Discount on all products" (% or ₹ off): old price struck through, the new
 *   price in the bag.
 */
type Fixtures = Parameters<Parameters<typeof test>[2]>[0];

const listing = {
  id: "w1", product_id: "p1", name: "AJR-Z11", brand: "MEERA", category: "KURTI", display_order: 1,
  display_price: 14300, photo_urls: ["https://img.example/p1.svg"], stock_status: "in_stock", stock_left: 5,
  variants: [{ id: "v1", size: "M", color: "ROSE", display_price: 14300, stock_status: "in_stock", stock_left: 3 }],
};

async function openStore(
  { page, backend }: Pick<Fixtures, "page" | "backend">,
  settings: Record<string, unknown>,
) {
  backend.onRpc("get_public_storefront", () => ({
    published: true,
    shop: { name: "MEERA BOUTIQUE", slug: E2E_ORG_SLUG, whatsapp_number: "9876543210" },
    products: [listing],
    menus: [],
  }));
  backend.onRpc("get_org_public_info", () => ({ id: E2E_ORG_ID, name: "MEERA BOUTIQUE", slug: E2E_ORG_SLUG, settings }));
  await page.route("https://img.example/**", (route) =>
    route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"/>' }),
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/store`);
}

for (const theme of ["street", "zari"] as const) {
  test(`${theme} store: the website description shows on the product page (server function)`, async ({ page, backend }) => {
    // The table read gives nothing (as when its public read rules block it); the function has it.
    backend.onRpc("get_public_website_product_details", () => [
      { id: "w1", display_name: "Rose silk kurta set", description: "Pure silk kurta with dupatta. Dry clean only.", spin_urls: [] },
    ]);
    await openStore({ page, backend }, { storefront_theme: theme });
    await page.locator(".st-card-open").first().click({ timeout: 60_000 });
    await expect(page.locator(".st-pdp-name")).toHaveText("Rose silk kurta set");
    await expect(page.locator(".st-pdp-info .st-acc").filter({ hasText: "Description" })).toContainText(
      "Pure silk kurta with dupatta. Dry clean only.",
    );
  });
}

test("store: without the server function the description is read from the table as before", async ({ page, backend }) => {
  backend.addRows("website_products", [
    { id: "w1", organization_id: E2E_ORG_ID, product_id: "p1", is_active: true, display_name: null, description: "Hand embroidered." },
  ]);
  await openStore({ page, backend }, { storefront_theme: "street" });
  await page.locator(".st-card-open").first().click({ timeout: 60_000 });
  await expect(page.locator(".st-pdp-info .st-acc").filter({ hasText: "Description" })).toContainText("Hand embroidered.");
});

test("zari store: ₹300 off all products — old price struck through, new price in the bag", async ({ page, backend }, testInfo) => {
  await openStore({ page, backend }, { storefront_theme: "zari", storefront_discount: { enabled: true, type: "amount", value: 300 } });
  const card = page.locator(".st-card").first();
  await expect(card.locator(".st-price-now")).toHaveText("₹14,000", { timeout: 60_000 });
  await expect(card.locator(".st-price-was")).toHaveText("₹14,300");
  await expect(card.locator(".st-price-off")).toHaveText("₹300 off");

  await page.locator(".st-card-open").first().click();
  const pdp = page.locator(".st-pdp-price");
  await expect(pdp.locator(".st-price-now")).toHaveText("₹14,000");
  await expect(pdp.locator(".st-price-was")).toHaveText("₹14,300");
  await page.screenshot({ path: testInfo.outputPath("zari-discount-pdp.png") });

  await page.locator(".st-pdp-info .st-size").first().click();
  await page.getByRole("button", { name: "Add to bag" }).click();
  await page.locator(".zr-header").getByRole("button", { name: "Bag" }).click();
  const bag = page.getByRole("dialog").filter({ hasText: "AJR-Z11" });
  await expect(bag).toContainText("₹14,000");
  await expect(bag).not.toContainText("₹14,300");
});

test("street store: 10% off; switched off or no setting shows the normal price", async ({ page, backend }) => {
  await openStore({ page, backend }, { storefront_theme: "street", storefront_discount: { enabled: true, type: "percent", value: 10 } });
  const card = page.locator(".st-card").first();
  await expect(card.locator(".st-price-now")).toHaveText("₹12,870", { timeout: 60_000 });
  await expect(card.locator(".st-price-off")).toHaveText("10% off");

  await openStore({ page, backend }, { storefront_theme: "street", storefront_discount: { enabled: false, type: "percent", value: 10 } });
  await expect(page.locator(".st-card .st-card-price").first()).toHaveText("₹14,300", { timeout: 60_000 });
  await expect(page.locator(".st-price-was")).toHaveCount(0);
});

test("Website → Theme: set ₹300 off all products and switch it on", async ({ page, backend }) => {
  const org = { ...e2eOrganization, settings: { optional_menus: { website: true } } };
  backend.tables.organizations = [org];
  backend.tables.organization_members = backend.tables.organization_members.map((m) => ({ ...m, organizations: org }));
  backend.keepInserts("organizations");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/website`);
  await page.getByRole("tab", { name: "Theme" }).filter({ visible: true }).first().click({ timeout: 60_000 });
  const box = page.getByTestId("store-discount-setting").filter({ visible: true });
  await expect(box).toContainText("Discount on all products");
  await box.getByTestId("store-discount-type-amount").click();
  await box.getByTestId("store-discount-value").fill("300");
  await expect(box.getByTestId("store-discount-example")).toContainText("₹700");
  await box.getByRole("switch", { name: "Discount on all products" }).click();
  await expect(box).toContainText("Enabled");
  await expect
    .poll(() => (backend.tables.organizations[0] as { settings?: Record<string, unknown> }).settings?.storefront_discount)
    .toEqual({ enabled: true, type: "amount", value: 300 });

  // Changing the amount while on asks for Save.
  await box.getByTestId("store-discount-value").fill("500");
  await box.getByTestId("store-discount-save").click();
  await expect
    .poll(() => (backend.tables.organizations[0] as { settings?: Record<string, unknown> }).settings?.storefront_discount)
    .toEqual({ enabled: true, type: "amount", value: 500 });
});
