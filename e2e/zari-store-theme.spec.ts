import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

const svg = (w: number, h: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="#e8c9c9"/><rect x="${w * 0.35}" y="${h * 0.3}" width="${w * 0.3}" height="${h * 0.7}" fill="#8f2d4f"/></svg>`;

const CATEGORIES = ["KURTI", "SAREE", "LEHENGA", "DUPATTA"];
const products = Array.from({ length: 12 }, (_, i) => ({
  id: `w${i}`, product_id: `p${i}`, name: `Style ${i + 1}`, brand: "MEERA", category: CATEGORIES[i % 4], display_order: i,
  display_price: 900 + i * 100, photo_urls: [`https://img.example/p${i}.svg`], stock_status: "in_stock", stock_left: 5,
  variants: [
    { id: `v${i}a`, size: "S", color: "ROSE", display_price: 900 + i * 100, stock_status: "in_stock", stock_left: 3 },
    { id: `v${i}b`, size: "M", color: "ROSE", display_price: 900 + i * 100, stock_status: "in_stock", stock_left: 2 },
  ],
}));

type Fixtures = Parameters<Parameters<typeof test>[2]>[0];

async function openZariStore(
  { page, backend }: Pick<Fixtures, "page" | "backend">,
  shop: Record<string, unknown> = {},
) {
  backend.onRpc("get_public_storefront", () => ({
    published: true,
    shop: {
      name: "MEERA BOUTIQUE", slug: E2E_ORG_SLUG, upi_id: "meera@upi", whatsapp_number: "9876543210",
      instagram_url: "https://instagram.com/meera", address: "12 Zari Bazaar, Ring Road, Surat, Gujarat 395002", ...shop,
    },
    products,
    menus: [
      { id: "m1", label: "Kurtis", category_filter: "KURTI", display_order: 1, parent_id: null },
      { id: "m2", label: "Sarees", category_filter: "SAREE", display_order: 2, parent_id: null },
      { id: "m3", label: "Lehengas", category_filter: "LEHENGA", display_order: 3, parent_id: null },
    ],
  }));
  backend.onRpc("get_org_public_info", () => ({
    id: E2E_ORG_ID, name: "MEERA BOUTIQUE", slug: E2E_ORG_SLUG,
    // The store's UPI id comes from the shop's bill settings, not from the website profile.
    bill_barcode_settings: { upi_id: "meera@upi" },
    settings: {
      storefront_theme: "zari",
      storefront_banners: [{ id: "b1", image_url: "https://img.example/banner.svg", heading: "The Wedding Edit", subheading: "", target: "" }],
    },
  }));
  await page.route("https://img.example/**", (route) =>
    route.fulfill({ contentType: "image/svg+xml", body: route.request().url().includes("banner") ? svg(2400, 1000) : svg(600, 800) }),
  );
  await page.goto(`/${E2E_ORG_SLUG}/store`);
  await page.waitForSelector(".zari-store .st-hero", { timeout: 60_000 });
}

/**
 * "Zari" store theme (Website → Theme): the Street store drawn in a boutique style. The shop's
 * name is the script logo, the menu sits in its own row, and the page has the promise strip,
 * follow-us band, visit-us form and four-column footer. Buying works as it does in Street.
 */
test("Zari store on a desktop: script logo, menu row, promise strip, visit-us form, and buying still works", async ({ page, backend }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openZariStore({ page, backend });

  // A name typed in capitals is shown in title case for the script logo; the PIN code is left out.
  await expect(page.locator(".zr-header .zr-wordmark")).toHaveText("Meera Boutique");
  await expect(page.locator(".zr-header .zr-tagline")).toHaveText("Surat · Gujarat");
  // Colour: no accent chosen, so the theme's own rose (not the store's fallback gold).
  expect(await page.locator(".zari-store").evaluate((el) => getComputedStyle(el).getPropertyValue("--zr-accent").trim())).toBe("#b3124f");

  const menu = page.locator(".zr-nav .st-nav-link");
  await expect(menu).toHaveText(["Home", "Kurtis", "Sarees", "Lehengas", "All collections", "Contact us"]);
  await expect(page.locator(".st-slide.st-on .st-slide-title")).toHaveText("The Wedding Edit");
  await expect(page.locator(".st-slide.st-on .zr-ornament")).toBeVisible();

  // Only what the shop has set up is promised: live stock, UPI, WhatsApp, a shop to visit.
  await expect(page.locator(".zr-trust-item strong")).toHaveText(["Live stock", "Secure UPI payment", "WhatsApp support", "Visit our store"]);

  // Blocks start hidden and appear once scrolled to.
  const visit = page.locator(".zr-visit-card");
  await visit.scrollIntoViewIfNeeded();
  await expect(visit).toHaveAttribute("data-zr-in", "");
  await expect(visit).toContainText("12 Zari Bazaar, Ring Road, Surat, Gujarat 395002");
  await expect(visit.getByRole("link", { name: "Get directions" })).toHaveAttribute("href", /google\.com\/maps\/search\/\?api=1&query=12%20Zari%20Bazaar/);
  await expect(page.locator(".zr-visit-form").getByRole("button", { name: "Send message" })).toBeVisible();
  await expect(page.locator(".zr-social-title")).toBeVisible();
  await expect(page.locator(".zr-footer .st-footer-head")).toHaveText(["Quick links", "Categories", "Contact"]);
  // The scroll line along the header has moved on from the start.
  const progress = await page.locator(".zari-store").evaluate((el) => Number(el.style.getPropertyValue("--zr-progress")));
  expect(progress).toBeGreaterThan(0.3);
  // The header (and its scroll line) stays at the top of the window while the page scrolls.
  expect((await page.locator(".st-header").boundingBox())!.y).toBe(0);

  // Menu → collection → product → bag, as in Street.
  await menu.filter({ hasText: "Sarees" }).click();
  await expect(page.locator(".st-collection .st-h1")).toHaveText("Sarees");
  await expect(page.locator(".st-collection .st-card")).toHaveCount(3);
  await page.locator(".st-collection .st-card-open").first().click();
  await expect(page.locator(".st-pdp-name")).toBeVisible();
  await page.locator(".st-pdp-info .st-size").first().click();
  await page.getByRole("button", { name: "Add to bag" }).click();
  await expect(page.locator(".zr-header").getByRole("button", { name: "Bag" }).locator(".st-count")).toHaveText("1");

  // "Contact us" in the menu opens the enquiry sheet.
  await menu.filter({ hasText: "Contact us" }).click();
  await expect(page.getByRole("dialog", { name: "Contact us" })).toBeVisible();
});

test("Zari store on a phone: one-row header, bottom bar, no sideways scroll, and the shop's own accent colour", async ({ page, backend }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openZariStore({ page, backend }, { theme_accent_color: "#0F766E" });

  expect(await page.locator(".zari-store").evaluate((el) => getComputedStyle(el).getPropertyValue("--zr-accent").trim())).toBe("#0f766e");
  await expect(page.locator(".zr-header .zr-wordmark")).toBeVisible();
  await expect(page.locator(".zr-nav")).toBeHidden();
  await expect(page.locator(".st-tabbar")).toBeVisible();
  // The script name fits between the menu and the bag.
  const name = await page.locator(".zr-header .zr-wordmark").boundingBox();
  expect(name!.x).toBeGreaterThan(80);
  expect(name!.x + name!.width).toBeLessThan(350);

  // Nothing is wider than the screen at the top or at the foot of the page.
  for (const where of ["top", "foot"]) {
    if (where === "foot") await page.locator(".zr-footer").scrollIntoViewIfNeeded();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `page is wider than the phone at the ${where}`).toBeLessThanOrEqual(0);
  }

  await page.getByRole("button", { name: "Menu" }).click();
  await page.locator(".st-drawer-link", { hasText: "Kurtis" }).click();
  await expect(page.locator(".st-collection .st-h1")).toHaveText("Kurtis");
});

test("Zari store with 'reduce motion' on: nothing is hidden waiting for a scroll", async ({ page, backend }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await openZariStore({ page, backend });
  await expect(page.locator(".zari-store")).not.toHaveAttribute("data-zr-motion", "");
  expect(await page.locator("[data-zr-reveal]").count()).toBe(0);
  expect(await page.locator(".zr-footer-col").first().evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
});
