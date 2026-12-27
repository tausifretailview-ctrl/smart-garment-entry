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
  banners: Array<Record<string, unknown>> = [
    { id: "b1", image_url: "https://img.example/banner.svg", heading: "The Wedding Edit", subheading: "", target: "" },
  ],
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
      storefront_banners: banners,
    },
  }));
  await page.route("https://img.example/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: route.request().url().includes("phone-tall")
        ? svg(1080, 2400)
        : route.request().url().includes("phone")
          ? svg(1080, 1620)
          : route.request().url().includes("banner")
            ? svg(2400, 1000)
            : svg(600, 800),
    }),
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
  await expect(page.locator(".zr-trust-item strong")).toHaveText(["Live stock", "Secure online payment", "WhatsApp support", "Visit our store"]);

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
  // No size is picked for the shopper: the button asks for one and nothing goes in the bag.
  await expect(page.locator(".st-pdp-info .st-size.st-on")).toHaveCount(0);
  await page.locator(".st-pdp-actions").getByRole("button", { name: "Select size" }).click();
  await expect(page.locator(".st-pdp-info .st-stock")).toHaveText("Please select a size first");
  await expect(page.locator(".zr-header").getByRole("button", { name: "Bag" }).locator(".st-count")).toHaveCount(0);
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

/**
 * Launch polish: the currency (with a drawn flag, since Windows shows flag emoji as letters)
 * sits in the header; a banner in the middle of the page opens a collection; the running words
 * are a medium size; the footer shows the logo; one product photo fits in the window; the chat
 * button has no blurry pulse; a phone shows the whole banner photo.
 */
test("Zari store: currency flag in the header, middle banner, footer logo, product photo fits, crisp chat button", async ({ page, backend }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await openZariStore({ page, backend }, { logo_url: "https://img.example/logo.svg" });

  const currency = page.locator(".zr-header .st-header-right .st-currency-btn");
  await expect(currency).toContainText("INR");
  await expect(currency.locator("svg.st-currency-flag")).toBeVisible();
  await expect(page.locator(".st-currency")).toHaveCount(1);
  await currency.click();
  await expect(page.locator(".st-currency-option svg.st-currency-flag")).toHaveCount(7);
  await page.keyboard.press("Escape");

  // Running words: medium, not the old 96px.
  const bandSize = await page.locator(".zr-band-word").first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(bandSize).toBeLessThanOrEqual(56);

  // Chat button: no pulsing halo around it.
  const wa = page.locator(".zr-float-wa");
  expect(await wa.evaluate((el) => getComputedStyle(el, "::before").content)).toBe("none");

  // Footer: the store logo above the name.
  await page.locator(".zr-footer").scrollIntoViewIfNeeded();
  await expect(page.locator(".zr-footer .zr-footer-logo")).toBeVisible();
  await expect(page.locator(".zr-footer .zr-footer-name")).toHaveText("Meera Boutique");

  // Middle banner: the largest collection that is not the row just above it.
  const feature = page.locator(".st-feature-card");
  await feature.scrollIntoViewIfNeeded();
  await expect(feature.locator(".st-feature-title")).toHaveText("Sarees");
  await expect(feature.locator(".st-feature-frame img")).toHaveCount(3);
  await feature.click();
  await expect(page.locator(".st-collection .st-h1")).toHaveText("Sarees");

  // One product photo: as tall as fits under the header, not the full column width.
  await page.locator(".st-collection .st-card-open").first().click();
  const photo = await page.locator(".st-gallery-item").first().boundingBox();
  expect(photo!.height).toBeLessThanOrEqual(768 - 148 - 100);
  expect(photo!.height).toBeGreaterThan(300);
});

test("Zari store on a phone: the whole banner photo shows, and the product photo leaves room for the price", async ({ page, backend }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openZariStore({ page, backend });
  // The banner photo is 2400 × 1000, so the banner is 390 × 162.5 — nothing cut off the sides.
  await expect.poll(async () => Math.round((await page.locator(".st-hero").boundingBox())!.height)).toBe(163);
  await expect(page.locator(".zr-header .st-currency-btn svg.st-currency-flag")).toBeVisible();
  await page.locator(".st-card-open").first().click();
  const photo = await page.locator(".st-gallery-item").first().boundingBox();
  expect(photo!.height).toBeLessThanOrEqual(Math.ceil(844 * 0.54));
});

test("Zari store on a phone: a banner with a phone photo is tall, like big fashion stores; a computer keeps the wide photo", async ({
  page,
  backend,
}) => {
  const banners = [
    {
      id: "b1",
      image_url: "https://img.example/banner.svg",
      mobile_image_url: "https://img.example/banner-phone.svg",
      heading: "The Wedding Edit",
      subheading: "Handpicked for the season",
      target: "",
    },
  ];
  await page.setViewportSize({ width: 390, height: 844 });
  await openZariStore({ page, backend }, {}, banners);
  // The phone photo is 1080 × 1620 (2 : 3), so the banner is 390 × 585 — tall, the whole photo.
  await expect.poll(async () => Math.round((await page.locator(".st-hero").boundingBox())!.height)).toBe(585);
  await expect(page.locator(".st-hero")).toHaveClass(/st-hero-phone-photo/);
  await expect(page.locator(".st-slide.st-on .st-slide-photo")).toHaveJSProperty("currentSrc", "https://img.example/banner-phone.svg");
  await expect(page.locator(".st-slide.st-on .st-slide-sub")).toBeVisible();
  const noSideScroll = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(noSideScroll).toBe(true);

  // A computer shows the wide photo.
  await page.setViewportSize({ width: 1366, height: 800 });
  await expect(page.locator(".st-slide.st-on .st-slide-photo")).toHaveJSProperty("currentSrc", "https://img.example/banner.svg");
});

test("Zari store on a phone: a very tall phone photo is never taller than the screen under the header", async ({ page, backend }) => {
  const banners = [
    { id: "b1", image_url: "https://img.example/banner.svg", mobile_image_url: "https://img.example/banner-phone-tall.svg", heading: "", subheading: "", target: "" },
  ];
  await page.setViewportSize({ width: 390, height: 700 });
  await openZariStore({ page, backend }, {}, banners);
  await expect(page.locator(".st-slide.st-on .st-slide-photo")).toHaveJSProperty("currentSrc", "https://img.example/banner-phone-tall.svg");
  const headerH = await page.evaluate(() =>
    parseFloat(getComputedStyle(document.querySelector(".street-store")!).getPropertyValue("--st-header-h")),
  );
  // 1080 × 2400 would be 780px tall at 390px wide; the screen leaves 700 − header.
  await expect.poll(async () => Math.round((await page.locator(".st-hero").boundingBox())!.height)).toBe(Math.round(700 - headerH));
});
