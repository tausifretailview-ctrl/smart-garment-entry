import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * KS Footwear (Dec 2026): "11S-1S" and "11S,TO 1S" (same sizes) and "2S-5S" made by mistake.
 * Settings → Product → Merge size groups: keep "11S-1S", the copies' products move to it, it takes
 * their sizes, and the copies are deleted.
 */
const group = (id: string, group_name: string, sizes: string[]) => ({
  id, organization_id: E2E_ORG_ID, group_name, sizes, created_at: "2026-01-01T00:00:00Z",
});
const product = (id: string, sizeGroupId: string) => ({
  id, organization_id: E2E_ORG_ID, product_name: id, size_group_id: sizeGroupId, deleted_at: null,
});

test("Settings → Product: merge size groups moves products and deletes the copies", async ({ page, backend }) => {
  backend
    .addRows("size_groups", [
      group("g-free", "Free Size", ["Free"]),
      group("g-keep", "11S-1S", ["11S", "12S", "13S", "1S"]),
      group("g-copy", "11S,TO 1S", ["11S", "12S", "13S", "1S"]),
      group("g-25", "2S-5S", ["2S", "3S", "4S", "5S"]),
      group("g-38", "3-8", ["3", "4", "5", "6", "7", "8"]),
    ])
    .addRows("products", [product("p1", "g-copy"), product("p2", "g-copy"), product("p3", "g-25"), product("p4", "g-keep")])
    .keepInserts("size_groups")
    .keepInserts("products")
    .exposeCounts("products");

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  await page.getByRole("tab", { name: /^Product$/ }).filter({ visible: true }).first().click({ timeout: 60_000 });
  const mergeButton = page.getByTestId("size-group-merge-button").filter({ visible: true });
  await mergeButton.scrollIntoViewIfNeeded({ timeout: 60_000 });
  await mergeButton.click();

  const dialog = page.getByTestId("size-group-merge-dialog");
  await dialog.getByTestId("size-group-merge-keep").click();
  await page.getByRole("option", { name: /^11S-1S/ }).click();

  // The copy with the same sizes is listed first and ticked for the user; Free Size is not offered.
  const rows = dialog.getByTestId("size-group-merge-row");
  await expect(rows.first()).toContainText("11S,TO 1S");
  await expect(rows.first()).toContainText("Same sizes");
  await expect(rows.first().getByRole("checkbox")).toBeChecked();
  await expect(dialog.getByTestId("size-group-merge-list")).not.toContainText("Free Size");
  await expect(rows.first()).toContainText("2 products");

  // Also merge 2S-5S: its sizes are added to the kept group.
  await rows.filter({ hasText: "2S-5S" }).getByRole("checkbox").click();
  await expect(dialog.getByTestId("size-group-merge-sizes")).toHaveText("Sizes after merge: 11S, 12S, 13S, 1S, 2S, 3S, 4S, 5S");
  await expect(dialog.getByTestId("size-group-merge-summary")).toContainText('3 products move to "11S-1S"');
  await page.screenshot({ path: test.info().outputPath("size-group-merge.png") });
  await dialog.getByTestId("size-group-merge-confirm").click();

  await expect(dialog).toBeHidden();
  await expect(page.getByText("Size groups merged").first()).toBeVisible();
  const productGroups = Object.fromEntries(backend.tables.products.map((p) => [p.id, p.size_group_id]));
  expect(productGroups).toEqual({ p1: "g-keep", p2: "g-keep", p3: "g-keep", p4: "g-keep" });
  const groups = backend.tables.size_groups.map((g) => g.id);
  expect(groups).toEqual(["g-free", "g-keep", "g-38"]);
  expect(backend.tables.size_groups.find((g) => g.id === "g-keep")!.sizes).toEqual(["11S", "12S", "13S", "1S", "2S", "3S", "4S", "5S"]);
});
