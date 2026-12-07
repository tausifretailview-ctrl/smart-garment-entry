import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_SUPABASE_URL, e2eOrganization } from "./support/mockBackend";

const photo = (w: number, h: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="#d8c3a5"/><rect x="${w * 0.6}" y="0" width="${w * 0.4}" height="${h}" fill="#7a5c3e"/></svg>`;
/** A round pink badge on white, like a boutique's logo. */
const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300"><rect width="300" height="300" fill="#ffffff"/><circle cx="150" cy="150" r="120" fill="none" stroke="#d6246e" stroke-width="34"/><rect x="110" y="110" width="80" height="80" fill="#d6246e"/></svg>`;

const products = Array.from({ length: 8 }, (_, i) => ({
  id: `w${i}`, product_id: `p${i}`, name: `Suit ${i + 1}`, brand: "LICHIS", category: ["SAREE", "SUIT"][i % 2], display_order: i,
  display_price: 1500 + i * 100, photo_urls: [`https://img.example/p${i}.svg`], stock_status: "in_stock", stock_left: 5,
  variants: [{ id: `v${i}`, size: "M", color: "PINK", display_price: 1500 + i * 100, stock_status: "in_stock", stock_left: 3 }],
}));

const MENUS = ["SAREES", "UNSTITCHED SUITS", "KURTA SETS", "DESIGNER WEAR"].map((label, i) => ({
  id: `m${i}`, label, category_filter: i % 2 ? "SUIT" : "SAREE", display_order: i, parent_id: null,
}));

type Fixtures = Parameters<Parameters<typeof test>[2]>[0];

async function openStore(
  { page, backend }: Pick<Fixtures, "page" | "backend">,
  opts: { shop?: Record<string, unknown>; org?: Record<string, unknown>; settings?: Record<string, unknown>; logo?: string | null } = {},
) {
  backend.onRpc("get_public_storefront", () => ({
    published: true,
    shop: { name: "WHATSINLICHIS DESIGNER STUDIO LLP", slug: E2E_ORG_SLUG, whatsapp_number: "9876543210", ...opts.shop },
    products,
    menus: MENUS,
  }));
  backend.onRpc("get_org_public_info", () => ({
    id: E2E_ORG_ID, name: "WHATSINLICHIS DESIGNER STUDIO LLP", slug: E2E_ORG_SLUG,
    business_name: "WHATSINLICHIS DESIGNER STUDIO LLP",
    store_features: ["store_profile"],
    bill_barcode_settings: opts.logo === null ? {} : { logo_url: opts.logo ?? "https://img.example/logo.svg" },
    settings: {
      storefront_theme: "street",
      storefront_videos: [{ id: "vid1", video_url: "https://img.example/clip.mp4", caption: "Festive edit", target: "" }],
      ...opts.settings,
    },
    ...opts.org,
  }));
  await page.route("https://img.example/**", (route) => {
    const url = route.request().url();
    return route.fulfill({
      contentType: "image/svg+xml",
      headers: { "access-control-allow-origin": "*" },
      body: url.includes("logo") ? LOGO : photo(600, 800),
    });
  });
  await page.goto(`/${E2E_ORG_SLUG}/store`);
  await page.waitForSelector(".street-store .st-hero", { timeout: 60_000 });
}

const noticeColour = (page: Fixtures["page"]) =>
  page.locator(".st-notice").first().evaluate((el) => getComputedStyle(el).backgroundColor);

/**
 * Street theme on a computer (user report, Dec 2026): the menu ran under the small centred
 * logo, the videos and the 3D slideshow did not suit a wide screen, the store was black
 * whatever the shop's logo looked like, and the footer had no address.
 */
test("Street store on a computer: large logo first, menu beside it, logo colours, address, no videos or 3D slideshow", async ({ page, backend }) => {
  await page.setViewportSize({ width: 1700, height: 950 });
  await openStore({ page, backend }, {
    settings: { storefront_profile: { name: "Whats In Lichis", address: "Shop 12, Ring Road, Surat, Gujarat 395002" } },
  });

  // Store profile name instead of the company's legal name.
  const logo = page.locator(".st-header .st-brand-logo");
  await expect(logo).toHaveAttribute("alt", "Whats In Lichis");
  await expect.poll(async () => (await logo.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(84);

  // Every menu link fits beside the logo: nothing overlaps, "All products" is its own link.
  const links = page.locator(".st-header .st-nav:not(.st-nav-ghost) .st-nav-link");
  await expect(links).toHaveText(["Home", "SAREES", "UNSTITCHED SUITS", "KURTA SETS", "DESIGNER WEAR", "All products"]);
  const brand = (await page.locator(".st-header .st-brand").boundingBox())!;
  const first = (await links.first().boundingBox())!;
  const last = (await links.last().boundingBox())!;
  const icons = (await page.locator(".st-header-right").boundingBox())!;
  expect(brand.x + brand.width).toBeLessThanOrEqual(first.x);
  expect(last.x + last.width).toBeLessThanOrEqual(icons.x);
  expect(brand.x).toBeLessThan(first.x);

  // Videos and the 3D slideshow are for phones.
  await expect(page.locator(".st-reel")).toHaveCount(0);
  await expect(page.locator(".st-show-stage")).toHaveCount(0);

  // The store takes its colour from the pink logo (no accent colour was picked).
  await expect(page.locator(".street-store")).toHaveAttribute("data-st-brand", "");
  // (the bar fades from black to the colour, so wait for it to settle)
  await expect
    .poll(async () => {
      const [r, g, b] = (await noticeColour(page)).match(/\d+/g)!.map(Number);
      return r > 120 && r > g * 2 && r > b;
    })
    .toBe(true);

  // Address in the footer, with directions.
  const footer = page.locator(".st-footer");
  await expect(footer.locator(".st-footer-brand")).toHaveText("Whats In Lichis");
  await expect(footer.locator(".st-footer-address")).toHaveText("Shop 12, Ring Road, Surat, Gujarat 395002");
  await expect(footer.getByRole("link", { name: "Get directions" })).toHaveAttribute("href", /google\.com\/maps\/search/);
  await page.screenshot({ path: test.info().outputPath("street-brand-top.png") });

  // Scrolled: the header tightens and the logo gets smaller.
  await page.mouse.wheel(0, 700);
  await expect(page.locator(".street-store")).toHaveAttribute("data-st-scrolled", "");
  await expect.poll(async () => (await logo.boundingBox())?.height ?? 999).toBeLessThanOrEqual(58);
  // …and it stays at the top of the window (it used to scroll away with the page).
  expect((await page.locator(".st-header").boundingBox())!.y).toBe(0);

  // A narrower computer screen: the links that do not fit go under "More", still no overlap.
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(links.last()).toHaveText("More");
  await expect.poll(async () => {
    const b2 = (await page.locator(".st-header .st-brand").boundingBox())!;
    const f2 = (await links.first().boundingBox())!;
    const l2 = (await links.last().boundingBox())!;
    const i2 = (await page.locator(".st-header-right").boundingBox())!;
    return b2.x + b2.width <= f2.x && l2.x + l2.width <= i2.x;
  }).toBe(true);
  await links.last().hover();
  await expect(page.locator(".st-nav-drop").filter({ hasText: "All products" })).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 800 } });

  test("Street store on a phone keeps the videos and the 3D slideshow", async ({ page, backend }) => {
    await openStore({ page, backend });
    await expect(page.locator(".st-reel").first()).toBeAttached();
    await expect(page.locator(".st-show-stage")).toBeAttached();
    await expect(page.locator(".st-tabbar")).toBeVisible();
    // The pink logo colours the phone store too.
    await expect(page.locator(".street-store")).toHaveAttribute("data-st-brand", "");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});

test("Street store with no logo and no accent colour stays black and white; the bill address shows in the footer", async ({ page, backend }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStore({ page, backend }, { logo: null, org: { company_address: "Shop 4, Textile Market, Surat" } });
  await expect(page.locator(".st-header .st-brand")).toHaveText("WHATSINLICHIS DESIGNER STUDIO LLP");
  await expect(page.locator(".street-store")).not.toHaveAttribute("data-st-brand", "");
  expect(await noticeColour(page)).toBe("rgb(11, 11, 11)");
  await expect(page.locator(".st-footer .st-footer-address")).toHaveText("Shop 4, Textile Market, Surat");
});

test("An accent colour picked in Store profile wins over the logo colour", async ({ page, backend }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStore({ page, backend }, { shop: { theme_accent_color: "#0f766e" } });
  await expect(page.locator(".street-store")).toHaveAttribute("data-st-brand", "");
  await expect
    .poll(async () => {
      const [r, g] = (await noticeColour(page)).match(/\d+/g)!.map(Number);
      return g > 60 && g > r * 2;
    })
    .toBe(true);
});

/**
 * Website → Store profile: the store's own name, logo and address, and the colour taken from
 * the logo. Saving writes organizations.settings.storefront_profile; the company's own name,
 * logo and address (bills) are not touched.
 */
test("Store profile: set the store name, logo and address; colour follows the logo", async ({ page, backend }) => {
  const org = { ...e2eOrganization, settings: { optional_menus: { website: true }, other_key: "kept" } };
  backend.tables.organizations = [org];
  backend.tables.organization_members = backend.tables.organization_members.map((m) => ({ ...m, organizations: org }));
  backend.tables.settings = backend.tables.settings.map((row) => ({
    ...row,
    business_name: "WHATSINLICHIS DESIGNER STUDIO LLP",
    address: "Shop 4, Textile Market, Surat",
    bill_barcode_settings: { logo_url: "https://img.example/logo.svg" },
  }));
  // The database has not had the store-profile update yet.
  backend.onRpc("get_org_public_info", () => ({ id: E2E_ORG_ID, store_features: ["reserve_try"] }));
  await page.route("https://img.example/**", (route) =>
    route.fulfill({ contentType: "image/svg+xml", headers: { "access-control-allow-origin": "*" }, body: LOGO }),
  );
  let uploads = 0;
  await page.route(`${E2E_SUPABASE_URL}/storage/v1/object/**`, (route) => {
    if (route.request().method() === "POST") {
      uploads += 1;
      return route.fulfill({ json: { Key: "website-photos/logo.png" } });
    }
    return route.fulfill({ contentType: "image/svg+xml", headers: { "access-control-allow-origin": "*" }, body: LOGO });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/website`);
  await page.getByRole("tab", { name: "Store profile" }).filter({ visible: true }).first().click({ timeout: 60_000 });

  const identity = page.getByTestId("store-identity").filter({ visible: true });
  await expect(identity).toContainText("Empty shows the company name: WHATSINLICHIS DESIGNER STUDIO LLP.");
  await expect(identity).toContainText("SQL 166");
  await expect(identity).toContainText("Showing the company logo");
  await expect(identity.getByLabel("Store address")).toHaveAttribute("placeholder", "Shop 4, Textile Market, Surat");

  // The colour comes from the logo unless the shop picks one.
  const colour = page.getByTestId("store-colour").filter({ visible: true });
  await expect(colour.getByRole("switch")).toBeChecked();
  await expect(colour.getByTestId("store-logo-colour")).toContainText(/Logo colour #D[0-9A-F]2[0-9A-F]7[0-9A-F]/);

  await identity.getByLabel("Store name").fill("Whats In Lichis");
  await identity.getByLabel("Store address").fill("Shop 12, Ring Road, Surat 395002");
  await identity.getByLabel("Store logo file").setInputFiles({
    name: "logo.png",
    mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"),
  });
  await expect(identity).toContainText("This logo is used on the website only.");
  expect(uploads).toBe(1);
  await page.screenshot({ path: test.info().outputPath("store-profile.png"), fullPage: true });

  await page.getByRole("button", { name: "Save profile" }).filter({ visible: true }).click();
  await expect(page.getByText("Store profile saved")).toBeVisible();

  const orgUpdate = backend.calls.filter((c) => c.kind === "update" && c.name === "organizations").at(-1)!.body as {
    settings: Record<string, unknown>;
  };
  const saved = orgUpdate.settings.storefront_profile as Record<string, string>;
  expect(saved.name).toBe("Whats In Lichis");
  expect(saved.address).toBe("Shop 12, Ring Road, Surat 395002");
  expect(saved.logo_url).toMatch(new RegExp(`^${E2E_SUPABASE_URL}/storage/v1/object/public/website-photos/${E2E_ORG_ID}/logo/.+\\.png$`));
  // The shop's other organisation settings ride along untouched.
  expect(orgUpdate.settings.other_key).toBe("kept");
  // "From the logo" stores no accent colour.
  const website = backend.calls.filter((c) => c.kind === "upsert" && c.name === "website_settings").at(-1)!.body as Record<string, unknown>;
  expect(website.theme_accent_color).toBeNull();
  // The company's name and address (bills) are not written by this tab.
  const settingsWrites = backend.calls.filter((c) => c.kind === "update" && c.name === "settings");
  for (const write of settingsWrites) {
    expect(Object.keys(write.body as object)).toEqual(["bill_barcode_settings"]);
  }
});
