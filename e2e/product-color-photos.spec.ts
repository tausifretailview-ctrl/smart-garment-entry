import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID } from "./support/mockBackend";

/**
 * Product Master → Photos (Nov 2026): one photo per product colour — not per size, brand, MRP or
 * sale price — added on its card or imported in bulk by file name; Field Sales shows them on the
 * size sheet.
 */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC", "base64");
const card = (product_id: string, product_name: string, color: string, extra: Record<string, unknown> = {}) => ({
  product_id, product_name, brand: "RED CHEIF", category: "CHAPPAL", style: null, color, image_url: null, product_image_url: null,
  sizes: "8, 9, 10", stock_qty: 12, total_count: 3, all_count: 3, with_photo_count: 1, ...extra,
});
const cards = [
  card("p-rc", "RC 5001", "BROWN"),
  card("p-rc", "RC 5001", "BLACK", { image_url: "https://cdn.example.com/rc-black.jpg" }),
  card("p-mr", "MR50", "TAN", { brand: "A WALK" }),
];
/** SQL 79 cards of a shop that saves each size as its own product ("1490 (3095) 6 BLACK" …). */
const sizeProductCards = [
  card("p-6bk", "1490 (3095)", "BLACK", { product_ids: ["p-6bk", "p-7bk", "p-8bk"], product_count: 3, photo_count: 0, sizes: "6, 7, 8" }),
  card("p-6tn", "1490 (3095)", "TAN", {
    product_ids: ["p-6tn", "p-7tn", "p-8tn"], product_count: 3, photo_count: 2, sizes: "6, 7, 8",
    image_url: "https://cdn.example.com/1490-tan.jpg",
  }),
].map((c) => ({ ...c, total_count: 2, all_count: 2, with_photo_count: 1 }));

/** Before SQL 79: the photo-for-all-sizes function is not there yet. */
async function withoutSql79(page: import("@playwright/test").Page) {
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
  await page.route(/\/rest\/v1\/rpc\/set_product_color_photo/, (route) =>
    route.request().method() === "OPTIONS"
      ? route.fulfill({ status: 200, headers: cors, body: "" })
      : route.fulfill({
          status: 404,
          json: { code: "PGRST202", message: "Could not find the function public.set_product_color_photo in the schema cache" },
          headers: cors,
        }),
  );
}

/** Storage: uploads succeed; the saved photos are served as a blank image. Registered after the
 * mock backend (it answers every other request) so these routes win. */
async function stubStorage(page: import("@playwright/test").Page) {
  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
  };
  await page.route(/\/storage\/v1\/object\//, (route) => {
    const method = route.request().method();
    if (method === "OPTIONS") return route.fulfill({ status: 200, headers: cors, body: "" });
    if (method === "GET") return route.fulfill({ contentType: "image/png", body: PNG, headers: cors });
    return route.fulfill({ json: { Key: "product-images/x.jpg", Id: "1" }, headers: cors });
  });
  await page.route("https://cdn.example.com/**", (route) =>
    route.fulfill({ contentType: "image/png", body: PNG, headers: { "access-control-allow-origin": "*" } }),
  );
}

test("Each size saved as its own product: one card per article colour, the photo goes on every size", async ({ page, backend }) => {
  backend.onRpc("get_product_color_cards", () => sizeProductCards);
  await stubStorage(page);
  await page.goto(`/${E2E_ORG_SLUG}/product-master`);
  await page.getByRole("tab", { name: /Photos/ }).filter({ visible: true }).click({ timeout: 60_000 });

  const grid = page.getByTestId("product-color-photos").filter({ visible: true });
  await expect(grid.getByTestId("color-photo-card")).toHaveCount(2);
  const black = grid.getByTestId("color-photo-card").filter({ hasText: "BLACK" });
  await expect(black.getByTestId("color-photo-sizes")).toHaveText("Sizes 6, 7, 8");

  await grid.getByLabel("Photo file 1490 (3095) BLACK").setInputFiles({ name: "black.png", mimeType: "image/png", buffer: PNG });
  await expect.poll(() => backend.rpcCalls("set_product_color_photo").length).toBe(1);
  expect(backend.rpcCalls("set_product_color_photo")[0]).toMatchObject({
    p_org_id: E2E_ORG_ID,
    p_product_ids: ["p-6bk", "p-7bk", "p-8bk"],
    p_color: "BLACK",
    p_image_url: expect.stringContaining(`/product-images/${E2E_ORG_ID}/p-6bk/colour-black-`),
  });
  // One step on the server: no row-by-row writes from the page.
  expect(backend.calls.filter((c) => c.kind === "insert" && c.name.startsWith("product_color_images"))).toHaveLength(0);

  // TAN has the photo on 2 of its 3 sizes (a size added later): one click gives it to all.
  await grid.getByRole("button", { name: "Use this photo for all of 1490 (3095) TAN" }).click();
  await expect.poll(() => backend.rpcCalls("set_product_color_photo").length).toBe(2);
  expect(backend.rpcCalls("set_product_color_photo")[1]).toMatchObject({
    p_product_ids: ["p-6tn", "p-7tn", "p-8tn"],
    p_color: "TAN",
    p_image_url: "https://cdn.example.com/1490-tan.jpg",
  });
});

test("One card for a product saved under several brands; its photo goes on every brand (SQL 105)", async ({ page, backend }) => {
  // BABA SUIT under LITTLE DUDE, PKIDS and TEENSY was three cards (48 in the shop that asked).
  backend.onRpc("get_product_color_cards", () =>
    [
      card("p-b1", "BABA SUIT", "", { brand: null, brand_count: 3, category: null, product_ids: ["p-b1", "p-b2", "p-b3", "p-b4"], product_count: 4, photo_count: 0, sizes: "0, 1, 16, L, M" }),
      card("p-s1", "SHOES", "WHITE", { brand: "BATA", brand_count: 1, category: "3214", product_ids: ["p-s1"], product_count: 1, photo_count: 0 }),
      card("p-a1", "ARKA YOKE", "", {
        brand: null, brand_count: 0, category: null, product_ids: ["p-a1", "p-a2"], product_count: 2, photo_count: 1,
        image_url: "https://cdn.example.com/arka.jpg",
      }),
    ].map((c) => ({ ...c, total_count: 3, all_count: 3, with_photo_count: 1 })),
  );
  await stubStorage(page);
  await page.goto(`/${E2E_ORG_SLUG}/product-master`);
  await page.getByRole("tab", { name: /Photos/ }).filter({ visible: true }).click({ timeout: 60_000 });

  const grid = page.getByTestId("product-color-photos").filter({ visible: true });
  await expect(grid.getByTestId("color-photo-card")).toHaveCount(3);
  const baba = grid.getByTestId("color-photo-card").filter({ hasText: "BABA SUIT" });
  await expect(baba).toHaveCount(1);
  await expect(baba.getByTestId("color-photo-brand")).toHaveText("3 brands");
  await expect(baba.getByTestId("color-photo-sizes")).toHaveText("Sizes 0, 1, 16, L, M");
  // One brand: its name, as before.
  await expect(grid.getByTestId("color-photo-card").filter({ hasText: "SHOES" }).getByTestId("color-photo-brand")).toHaveText("BATA · 3214");
  await page.screenshot({ path: test.info().outputPath("photos-one-card-per-name.png") });

  await grid.getByLabel("Photo file BABA SUIT", { exact: true }).setInputFiles({ name: "baba.png", mimeType: "image/png", buffer: PNG });
  await expect.poll(() => backend.rpcCalls("set_product_color_photo").length).toBe(1);
  expect(backend.rpcCalls("set_product_color_photo")[0]).toMatchObject({
    p_org_id: E2E_ORG_ID,
    p_product_ids: ["p-b1", "p-b2", "p-b3", "p-b4"],
    p_color: "",
  });

  // ARKA YOKE has the photo on 1 of its 2 prices (one was bought later): one click gives it to both.
  const arka = grid.getByTestId("color-photo-card").filter({ hasText: "ARKA YOKE" });
  await expect(arka).toContainText("Photo on 1 of 2 · Use for all");
  await arka.getByRole("button", { name: "Use this photo for all of ARKA YOKE" }).click();
  await expect.poll(() => backend.rpcCalls("set_product_color_photo").length).toBe(2);
  expect(backend.rpcCalls("set_product_color_photo")[1]).toMatchObject({
    p_product_ids: ["p-a1", "p-a2"],
    p_image_url: "https://cdn.example.com/arka.jpg",
  });
});

test("Photos tab: a card per colour, add a photo by clicking a card, progress shown (before SQL 79)", async ({ page, backend }) => {
  backend.onRpc("get_product_color_cards", () => cards);
  await stubStorage(page);
  await withoutSql79(page);
  await page.goto(`/${E2E_ORG_SLUG}/product-master`);
  await page.getByRole("tab", { name: /Photos/ }).filter({ visible: true }).click({ timeout: 60_000 });

  const grid = page.getByTestId("product-color-photos").filter({ visible: true });
  await expect(grid.getByTestId("color-photo-card")).toHaveCount(3);
  await expect(grid.getByTestId("photo-progress-text")).toHaveText("1 of 3 colours have a photo");
  // No sizes / MRP split: one card per colour.
  await expect(grid.getByTestId("color-photo-card").filter({ hasText: "RC 5001" })).toHaveCount(2);

  await grid.getByLabel("Photo file RC 5001 BROWN").setInputFiles({ name: "brown.png", mimeType: "image/png", buffer: PNG });
  await expect
    .poll(() => backend.calls.filter((c) => c.kind === "insert" && c.name.startsWith("product_color_images")).length)
    .toBe(1);
  expect(backend.calls.find((c) => c.kind === "insert" && c.name.startsWith("product_color_images"))!.body).toMatchObject({
    organization_id: E2E_ORG_ID,
    product_id: "p-rc",
    color: "BROWN",
    image_url: expect.stringContaining(`/product-images/${E2E_ORG_ID}/p-rc/colour-brown-`),
  });
  // The product had no main photo: it gets this one too (catalogue, reports).
  await expect
    .poll(() => backend.calls.filter((c) => c.kind === "update" && c.name.startsWith("products")).length)
    .toBe(1);
});

test("Import photos: file names matched to product colours, then uploaded", async ({ page, backend }) => {
  backend.onRpc("get_product_color_cards", (args) => {
    const q = String(args.p_search ?? "").toUpperCase();
    return q ? cards.filter((c) => c.product_name.toUpperCase().includes(q)) : cards;
  });
  await stubStorage(page);
  await page.goto(`/${E2E_ORG_SLUG}/product-master`);
  await page.getByRole("tab", { name: /Photos/ }).filter({ visible: true }).click({ timeout: 60_000 });
  await page.getByRole("button", { name: "Import photos" }).filter({ visible: true }).click();

  const dialog = page.getByRole("dialog", { name: "Import photos" });
  await dialog.getByLabel("Photo files").setInputFiles([
    { name: "RC 5001 BROWN.jpg", mimeType: "image/png", buffer: PNG },
    { name: "mr50.png", mimeType: "image/png", buffer: PNG },
    { name: "XYZ 99 RED.jpg", mimeType: "image/png", buffer: PNG },
  ]);
  const rows = dialog.getByTestId("photo-import-row");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("→ RC 5001 · BROWN");
  await expect(rows.nth(1)).toContainText("→ MR50 · TAN");
  await expect(rows.nth(2)).toContainText("No product colour with this name");

  await dialog.getByRole("button", { name: "Upload 2 photos" }).click();
  await expect.poll(() => backend.rpcCalls("set_product_color_photo").length).toBe(2);
  const saved = backend
    .rpcCalls("set_product_color_photo")
    .map((b) => `${(b.p_product_ids as string[]).join(",")}|${b.p_color}`)
    .sort();
  expect(saved).toEqual(["p-mr|TAN", "p-rc|BROWN"]);
});

test.describe("Field Sales", () => {
  test.use({ viewport: { width: 360, height: 760 } });

  test("booking an order: each colour card on the size sheet shows its photo", async ({ page, backend }) => {
    const product = {
      id: "p1", organization_id: E2E_ORG_ID, product_name: "PUL206", brand: "PUMA STYLE", category: "FOOTWEAR", style: null, color: null,
      gst_per: 5, size_group_id: null, image_url: null, product_type: "goods", status: "active", deleted_at: null, default_sale_price: 499,
    };
    const variants = ["BK", "PISTA"].flatMap((color) =>
      [6, 7].map((size) => ({
        id: `v-${color}-${size}`, product_id: "p1", organization_id: E2E_ORG_ID, size: String(size), color, barcode: `${color}${size}`,
        sale_price: 499, mrp: 699, pur_price: 300, stock_qty: 5, active: true, deleted_at: null, products: product,
      })),
    );
    backend
      .addRows("employees", [{ id: "e1", organization_id: E2E_ORG_ID, user_id: E2E_USER_ID, employee_name: "JAVED BHAI", field_sales_access: true, status: "active", deleted_at: null }])
      .addRows("customers", []).addRows("sale_orders", []).addRows("sale_order_items", [])
      .addRows("products", [product]).addRows("product_variants", variants)
      .addRows("product_color_images", [
        { id: "ci1", organization_id: E2E_ORG_ID, product_id: "p1", color: "BK", image_url: "https://cdn.example.com/pul206-bk.jpg" },
      ]);
    backend.onRpc("peek_sale_order_number", () => "SO/26-27/1");
    await stubStorage(page);

    await page.goto(`/${E2E_ORG_SLUG}/salesman`);
    await expect(page.getByTestId("fs-home")).toBeVisible({ timeout: 60_000 });
    await page.getByTestId("fs-nav-new-order").click();
    await page.getByTestId("fs-product-search").fill("PUL");
    // No main photo: the list shows the colour photo.
    const results = page.getByTestId("fs-product-results");
    await expect(results.locator("img")).toHaveAttribute("src", "https://cdn.example.com/pul206-bk.jpg");
    await results.getByText("PUL206").click();

    const sheet = page.getByTestId("size-qty-sheet");
    const bk = sheet.getByTestId("size-colour-card").filter({ hasText: "BK" });
    await expect(bk.getByTestId("size-colour-photo")).toBeVisible();
    await expect(sheet.getByTestId("size-colour-card").filter({ hasText: "PISTA" }).getByTestId("size-colour-photo")).toHaveCount(0);
  });
});

test("Filters by brand / category / colour, and a photo is edited (turned) and saved", async ({ page, backend }) => {
  const rpcArgs: Array<Record<string, unknown>> = [];
  backend.onRpc("get_product_color_cards", (args) => {
    rpcArgs.push(args);
    const b = String(args.p_brand ?? "").toUpperCase();
    return b ? cards.filter((c) => c.brand === b).map((c) => ({ ...c, total_count: 1 })) : cards;
  });
  backend.onRpc("get_product_color_filter_options", () => [
    { kind: "brand", value: "RED CHEIF", cards: 2 },
    { kind: "brand", value: "A WALK", cards: 1 },
    { kind: "category", value: "CHAPPAL", cards: 3 },
    { kind: "color", value: "BLACK", cards: 1 },
  ]);
  await stubStorage(page);
  await page.goto(`/${E2E_ORG_SLUG}/product-master`);
  await page.getByRole("tab", { name: /Photos/ }).filter({ visible: true }).click({ timeout: 60_000 });
  const grid = page.getByTestId("product-color-photos").filter({ visible: true });
  await expect(grid.getByTestId("color-photo-card")).toHaveCount(3);

  // Brand filter.
  await grid.getByTestId("photo-filter-brand").getByRole("combobox").click();
  await page.getByRole("button", { name: "A WALK" }).filter({ visible: true }).click();
  await expect(grid.getByTestId("color-photo-card")).toHaveCount(1);
  await expect(grid.getByTestId("color-photo-card")).toContainText("MR50");
  await expect.poll(() => rpcArgs[rpcArgs.length - 1]?.p_brand).toBe("A WALK");
  await grid.getByRole("button", { name: "Clear filters" }).click();
  await expect(grid.getByTestId("color-photo-card")).toHaveCount(3);

  // "With photo" is there once the filters SQL has been run.
  await grid.getByRole("button", { name: "With photo" }).click();
  await expect.poll(() => rpcArgs[rpcArgs.length - 1]?.p_photo).toBe("with");
  await grid.getByRole("button", { name: "All", exact: true }).click();

  // Edit: always on the card (no hover needed), turn right, save.
  await grid.getByRole("button", { name: "Edit photo RC 5001 BLACK" }).click();
  const editor = page.getByRole("dialog", { name: "Edit photo" });
  await expect(editor.getByTestId("photo-edit-canvas")).toBeVisible();
  await editor.getByRole("button", { name: "Turn right" }).click();
  await editor.getByRole("button", { name: "Save photo" }).click();
  await expect.poll(() => backend.rpcCalls("set_product_color_photo").length).toBe(1);
  expect(backend.rpcCalls("set_product_color_photo")[0]).toMatchObject({
    p_product_ids: ["p-rc"],
    p_color: "BLACK",
    p_image_url: expect.stringContaining("/colour-black-"),
  });
  await expect(editor).toHaveCount(0);
  // Change is also always on the card.
  await expect(grid.getByRole("button", { name: "Change photo RC 5001 BLACK" })).toBeVisible();
});

