import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Website → Theme → "Out of stock: remove from website" (Nov 2026, Ella'Noor): on, products with
 * stock 0 in every size are not on the store; off, they show marked out of stock.
 */
const product = (id: string, name: string, left: number) => ({
  id: `w-${id}`, product_id: `p-${id}`, name, brand: "NOOR", category: "KURTA", display_order: 1,
  display_price: 1499, photo_urls: [`https://img.example/${id}.svg`],
  stock_status: left > 0 ? "in_stock" : "out_of_stock", stock_left: left,
  variants: [{ id: `v-${id}`, size: "M", color: "RED", display_price: 1499, stock_status: left > 0 ? "in_stock" : "out_of_stock", stock_left: left }],
});

function store(backend: import("./support/mockBackend").MockBackend, hide: boolean) {
  backend.onRpc("get_public_storefront", () => ({
    published: true,
    shop: { name: "ELLA NOOR", slug: E2E_ORG_SLUG },
    products: [product("a", "Silk Kurta", 4), product("b", "Cotton Kurti", 0)],
    menus: [],
  }));
  backend.onRpc("get_org_public_info", () => ({
    id: E2E_ORG_ID, name: "ELLA NOOR", slug: E2E_ORG_SLUG, store_features: [],
    settings: { storefront_theme: "ella-noor", storefront_hide_out_of_stock: { enabled: hide } },
  }));
}

for (const hide of [true, false]) {
  test(`store with "remove out of stock" ${hide ? "on: sold-out product is gone" : "off: sold-out product shows"}`, async ({ page, backend }) => {
    store(backend, hide);
    await page.route("https://img.example/**", (route) =>
      route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="80"><rect width="100%" height="100%" fill="#d8c3a5"/></svg>' }),
    );
    await page.goto(`/${E2E_ORG_SLUG}/store`);
    await expect(page.getByText("Silk Kurta").first()).toBeVisible({ timeout: 60_000 });
    if (hide) await expect(page.getByText("Cotton Kurti")).toHaveCount(0);
    else await expect(page.getByText("Cotton Kurti").first()).toBeVisible();
  });
}
