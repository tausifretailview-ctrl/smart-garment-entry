import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, e2eOrganization } from "./support/mockBackend";

/**
 * Website → Order Book (Tausif, 22 Dec 2026): the ordered size shows the photo the shopper saw on
 * the website (Catalogue → Photos), not "No photo", when Product Master has no photo. Status tiles
 * filter the list like the Sale Order Dashboard.
 */
const PHOTO = "https://e2e-mock.supabase.invalid/storage/v1/object/public/website/kurti.jpg";

test("Order Book shows website listing photo and filters by status tiles", async ({ page, backend }) => {
  const org = { ...e2eOrganization, settings: { optional_menus: { website: true } } };
  backend.tables.organizations = [org];
  backend.tables.organization_members = backend.tables.organization_members.map((m) => ({ ...m, organizations: org }));
  backend
    .addRows("website_products", [
      { id: "w1", organization_id: E2E_ORG_ID, product_id: "p1", variant_id: null, is_active: true, display_order: 1, photo_urls: [PHOTO] },
    ])
    .addRows("products", [{ id: "p1", organization_id: E2E_ORG_ID, product_name: "ELN-A2-1603", image_url: null, deleted_at: null }])
    .addRows("product_variants", [
      {
        id: "v1", product_id: "p1", organization_id: E2E_ORG_ID, size: "M", color: null, barcode: "90011198", stock_qty: 3,
        deleted_at: null, products: { product_name: "ELN-A2-1603", color: null },
      },
    ])
    .addRows("website_enquiries", [
      {
        id: "o1", organization_id: E2E_ORG_ID, product_id: null, customer_name: "Ayesha Khan", customer_phone: "+917656930224",
        status: "contacted", kind: "order", created_at: "2026-12-21T10:15:00Z",
        order_lines: [{ variant_id: "v1", product_id: "p1", qty: 1, reserved: true }],
        message: "STORE ORDER · ELN-A2-1603 x1 @₹3,300 · Total ₹3,300 · Pay UPI — paid in full · Paid now ₹3,300 · UTR 111545877504",
      },
    ]);
  await page.route("**/website/kurti.jpg", (route) =>
    route.fulfill({
      contentType: "image/png",
      body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64"),
    }),
  );

  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto(`/${E2E_ORG_SLUG}/website`);
  await page.getByRole("tab", { name: /^Order Book/ }).filter({ visible: true }).first().click({ timeout: 60_000 });

  await expect(page.getByTestId("website-order-filter-contacted")).toContainText("1");
  await page.getByTestId("website-order-filter-contacted").click();
  const row = page.getByTestId("website-order-row");
  await expect(row).toHaveCount(1);
  await expect(row.getByTestId("website-order-piece-photo")).toHaveAttribute("src", PHOTO);
  await expect(row).not.toContainText("No photo");
  await expect(row.getByTestId("website-order-status-pill")).toHaveText("Payment approved");

  await page.getByTestId("website-order-filter-converted").click();
  await expect(row).toHaveCount(0);
});
