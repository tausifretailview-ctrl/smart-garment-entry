import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * Product photos from the phone (Dec 2026): in the Field Sales app (when the shop turns it on)
 * and in the owner app, find the article and take a photo or pick one from the gallery. The
 * photo is saved for every size / price of the article's colour.
 */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==",
  "base64",
);
const salesman = { id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "NARAYAN", field_sales_access: true, status: "active", deleted_at: null };
const card = (id: string, name: string, color: string, image: string | null, ids: string[]) => ({
  product_id: id, product_name: name, brand: "RED CHIEF", category: "FOOTWEAR", style: null, color, image_url: image, product_image_url: null,
  sizes: "6, 7, 8", stock_qty: 24, product_ids: ids, photo_count: image ? ids.length : 0, brand_count: 1,
  total_count: 2, all_count: 5, with_photo_count: 3,
});

function setup(backend: import("./support/mockBackend").MockBackend, saleSettings: Record<string, unknown>) {
  backend.tables.settings[0].sale_settings = { ...(backend.tables.settings[0].sale_settings as object), ...saleSettings };
  backend.addRows("employees", [salesman]).addRows("sale_orders", []).addRows("product_color_images", []);
  backend.onRpc("get_product_color_cards", () => [card("a1", "959", "TAN", null, ["a1", "a2", "a3"]), card("b1", "851", "BLACK", null, ["b1"])]);
  backend.onRpc("set_product_color_photo", () => []);
}

async function fakeStorage(page: import("@playwright/test").Page) {
  const uploads: string[] = [];
  await page.route(/\/storage\/v1\/object\//, async (route) => {
    uploads.push(new URL(route.request().url()).pathname);
    await route.fulfill({ json: { Key: "product-images/x.jpg", Id: "x" }, headers: { "access-control-allow-origin": "*" } });
  });
  return uploads;
}

test.use({ viewport: { width: 360, height: 760 } });

test("Field Sales: Home → Product photos, camera photo saved for all sizes of the colour", async ({ page, backend }) => {
  setup(backend, { field_sales_photo_upload: true });
  const uploads = await fakeStorage(page);
  await page.goto(`/${E2E_ORG_SLUG}/salesman`);
  await expect(page.getByTestId("fs-home")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("fs-quick-product-photos").click();
  const screen = page.getByTestId("fs-photos");
  // Full screen, like the catalogue: no bottom bar over the cards.
  await expect(page.getByRole("navigation", { name: "Field Sales" })).toHaveCount(0);
  const cards = screen.getByTestId("phone-photo-card");
  await expect(cards).toHaveCount(2);
  await expect(screen.getByTestId("phone-photo-count")).toHaveText("3 of 5 with photo");
  // Only products without a photo are listed first.
  expect(backend.rpcCalls("get_product_color_cards")[0]).toMatchObject({ p_org_id: E2E_ORG_ID, p_only_missing: true });

  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), cards.first().getByTestId("phone-photo-take").click()]);
  expect(await chooser.element().getAttribute("capture")).toBe("environment");
  await chooser.setFiles({ name: "IMG_0001.png", mimeType: "image/png", buffer: PNG });

  await expect.poll(() => backend.rpcCalls("set_product_color_photo").length).toBe(1);
  const saved = backend.rpcCalls("set_product_color_photo")[0];
  expect(saved).toMatchObject({ p_org_id: E2E_ORG_ID, p_product_ids: ["a1", "a2", "a3"], p_color: "TAN" });
  expect(String(saved.p_image_url)).toContain(`/product-images/${E2E_ORG_ID}/a1/colour-tan-`);
  expect(uploads[0]).toContain(`/product-images/${E2E_ORG_ID}/a1/colour-tan-`);
  await expect(page.getByText("Photo saved: 959 · TAN")).toBeVisible();
  await expect(cards.first().locator("img")).toHaveCount(1);
  await expect(cards.first().getByTestId("phone-photo-take")).toContainText("Retake");
  await page.screenshot({ path: test.info().outputPath("fs-photos.png") });

  // Gallery: no camera capture.
  const [gallery] = await Promise.all([page.waitForEvent("filechooser"), cards.nth(1).getByTestId("phone-photo-pick").click()]);
  expect(await gallery.element().getAttribute("capture")).toBeNull();
});

test("Field Sales: off by default, no Home button and the page says so", async ({ page, backend }) => {
  setup(backend, {});
  await page.goto(`/${E2E_ORG_SLUG}/salesman`);
  await expect(page.getByTestId("fs-home")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("fs-quick-product-photos")).toHaveCount(0);
  await page.goto(`/${E2E_ORG_SLUG}/salesman/photos`);
  await expect(page.getByText("Photo upload is turned off")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("phone-photo-card")).toHaveCount(0);
});

test("owner app: More → Product photos, pick from the gallery", async ({ page, backend }) => {
  setup(backend, {});
  await fakeStorage(page);
  backend.addRows("products", []).addRows("product_variants", []).addRows("sales", []).addRows("purchase_bills", []).addRows("voucher_entries", []);
  await page.goto(`/${E2E_ORG_SLUG}/mobile-more`);
  await page.getByRole("button", { name: /Product photos/ }).filter({ visible: true }).click({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/owner-photos$/);
  const cards = page.getByTestId("owner-photos").getByTestId("phone-photo-card");
  await expect(cards).toHaveCount(2);
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), cards.nth(1).getByTestId("phone-photo-pick").click()]);
  await chooser.setFiles({ name: "851.png", mimeType: "image/png", buffer: PNG });
  await expect.poll(() => backend.rpcCalls("set_product_color_photo").length).toBe(1);
  expect(backend.rpcCalls("set_product_color_photo")[0]).toMatchObject({ p_product_ids: ["b1"], p_color: "BLACK" });
});

test("Settings → Sale: the Field Sales photo switch is saved", async ({ page, backend }) => {
  backend.keepInserts("settings");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/sale-settings`);
  await page.getByRole("tab", { name: /^Sale Order$/ }).filter({ visible: true }).first().click({ timeout: 60_000 });
  const toggle = page.locator("#field_sales_photo_upload").filter({ visible: true });
  await toggle.scrollIntoViewIfNeeded();
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await page.getByRole("button", { name: /Save Settings/i }).filter({ visible: true }).first().click();
  await expect
    .poll(() => (backend.tables.settings[0].sale_settings as Record<string, unknown>).field_sales_photo_upload)
    .toBe(true);
});
