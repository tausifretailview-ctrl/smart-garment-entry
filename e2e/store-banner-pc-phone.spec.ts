import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_SUPABASE_URL, e2eOrganization } from "./support/mockBackend";

/**
 * Store banners have two photos (Website → Theme → Home page banners): a wide PC photo and an
 * optional tall phone photo. A PC always shows the banner wide (at least 2 : 1, full width) —
 * also a PC window under 1024px wide (Windows display scaling at 125–150%), which used to take
 * the tall phone photo and draw a narrow tall box. Phones (taller than wide) take the phone photo.
 */
const svg = (w: number, h: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="#e8c9c9"/></svg>`;

const BANNER = {
  id: "b1",
  image_url: "https://img.example/square.svg",
  mobile_image_url: "https://img.example/phone.svg",
  heading: "Festive Edit",
  subheading: "",
  target: "",
};

type Fixtures = Parameters<Parameters<typeof test>[2]>[0];

async function openStore({ page, backend }: Pick<Fixtures, "page" | "backend">, theme: string, width: number, height: number) {
  backend.onRpc("get_public_storefront", () => ({
    published: true,
    shop: { name: "ELLA NOOR", slug: E2E_ORG_SLUG },
    products: [],
    menus: [],
  }));
  backend.onRpc("get_org_public_info", () => ({
    id: E2E_ORG_ID,
    name: "ELLA NOOR",
    slug: E2E_ORG_SLUG,
    settings: { storefront_theme: theme, storefront_banners: [BANNER] },
  }));
  // The PC photo here is square (1000 × 1000), the phone photo tall (1080 × 1620).
  await page.route("https://img.example/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: route.request().url().includes("phone") ? svg(1080, 1620) : svg(1000, 1000),
    }),
  );
  await page.setViewportSize({ width, height });
  await page.goto(`/${E2E_ORG_SLUG}/store`);
  await page.waitForSelector(".st-hero .st-slide-photo", { timeout: 60_000 });
}

const heroSize = async (page: Fixtures["page"]) => {
  const box = (await page.locator(".st-hero").boundingBox())!;
  return { w: Math.round(box.width), h: Math.round(box.height) };
};

for (const theme of ["zari", "street"]) {
  test(`${theme}: a PC window under 1024px wide shows the PC photo as a wide, full-width banner`, async ({ page, backend }) => {
    await openStore({ page, backend }, theme, 1000, 700);
    await expect(page.locator(".st-slide.st-on .st-slide-photo")).toHaveJSProperty("currentSrc", BANNER.image_url);
    // Square photo, but the banner is 2 : 1 across the whole width (was 424 × 636 with the phone photo).
    await expect.poll(() => heroSize(page)).toEqual({ w: 1000, h: 500 });
  });

  test(`${theme}: a computer shows a square PC photo as a wide banner`, async ({ page, backend }) => {
    await openStore({ page, backend }, theme, 1366, 768);
    await expect(page.locator(".st-slide.st-on .st-slide-photo")).toHaveJSProperty("currentSrc", BANNER.image_url);
    // 2 : 1 would be 683 tall; the window keeps it to 80% of 768.
    await expect.poll(() => heroSize(page)).toEqual({ w: 1366, h: 614 });
  });
}

test("zari: a phone still shows the tall phone photo, full width", async ({ page, backend }) => {
  await openStore({ page, backend }, "zari", 390, 844);
  await expect(page.locator(".st-slide.st-on .st-slide-photo")).toHaveJSProperty("currentSrc", BANNER.mobile_image_url);
  await expect.poll(() => heroSize(page)).toEqual({ w: 390, h: 585 });
  // Turned sideways, the phone is wider than tall: the wide PC photo, 2 : 1.
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator(".st-slide.st-on .st-slide-photo")).toHaveJSProperty("currentSrc", BANNER.image_url);
  await expect.poll(async () => (await heroSize(page)).w).toBe(844);
});

test("Website → Theme: each banner has a PC photo and a phone photo, each with its own upload", async ({ page, backend }) => {
  const org = {
    ...e2eOrganization,
    settings: {
      optional_menus: { website: true },
      storefront_banners: [{ ...BANNER, mobile_image_url: "" }],
    },
  };
  backend.tables.organizations = [org];
  backend.tables.organization_members = backend.tables.organization_members.map((m) => ({ ...m, organizations: org }));
  backend.keepInserts("organizations");
  await page.route("https://img.example/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: svg(1000, 1000) }));
  let uploads = 0;
  await page.route(`${E2E_SUPABASE_URL}/storage/v1/object/**`, (route) => {
    if (route.request().method() === "POST") {
      uploads += 1;
      return route.fulfill({ json: { Key: "website-photos/banner.jpg" } });
    }
    return route.fulfill({ contentType: "image/svg+xml", body: svg(1080, 1620) });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/website`);
  await page.getByRole("tab", { name: "Theme" }).filter({ visible: true }).first().click({ timeout: 60_000 });

  const pc = page.getByTestId("banner-1-pc-slot").filter({ visible: true });
  const phone = page.getByTestId("banner-1-phone-slot").filter({ visible: true });
  await expect(pc).toContainText("PC photo (wide)");
  await expect(pc.locator("img")).toHaveAttribute("src", BANNER.image_url);
  await expect(phone).toContainText("Phone photo (tall)");
  await expect(phone).toContainText("None");
  await expect(page.getByRole("button", { name: "Add banner (PC photo)" }).filter({ visible: true })).toBeVisible();

  const png = {
    name: "photo.png",
    mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"),
  };
  // Add the phone photo.
  const [phoneChooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    phone.getByRole("button", { name: "Banner 1 phone photo", exact: true }).click(),
  ]);
  await phoneChooser.setFiles(png);
  await expect(phone.getByRole("button", { name: "Banner 1 phone photo", exact: true })).toHaveText("Change");
  await expect(phone.locator("img")).toHaveAttribute("src", /\/website-photos\/.+\/banners\/.+\.(webp|jpg)$/);
  // Change the PC photo.
  const [pcChooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    pc.getByRole("button", { name: "Banner 1 pc photo", exact: true }).click(),
  ]);
  await pcChooser.setFiles(png);
  await expect(pc.locator("img")).toHaveAttribute("src", /\/website-photos\/.+\/banners\/.+\.(webp|jpg)$/);
  expect(uploads).toBe(2);
  await pc.locator("xpath=ancestor::li").screenshot({ path: test.info().outputPath("banner-slots.png") });

  await page.getByRole("button", { name: "Save banners" }).filter({ visible: true }).click();
  await expect
    .poll(() => {
      const settings = (backend.tables.organizations[0] as { settings?: Record<string, unknown> }).settings;
      const saved = (settings?.storefront_banners as Array<Record<string, string>> | undefined)?.[0];
      return saved ? [saved.image_url !== BANNER.image_url, /banners\//.test(saved.mobile_image_url)] : null;
    })
    .toEqual([true, true]);

  // The phone photo can be removed; the PC photo cannot (it is the banner).
  await phone.getByRole("button", { name: "Remove banner 1 phone photo" }).click();
  await expect(phone).toContainText("None");
  await expect(pc.getByRole("button", { name: /Remove/ })).toHaveCount(0);
});
