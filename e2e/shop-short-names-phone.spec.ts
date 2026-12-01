import { devices } from "@playwright/test";
import { test, expect } from "./support/test";
import { E2E_ORG_SLUG } from "./support/mockBackend";
import { ownerOfThreeShopsWithShortNames as ownerOfThreeShops } from "./support/allShopsTxnFixture";

/** Shop short names on the owner's phone (Patel R Choice, Dec 2026: long names were cut off). */
test.use({ ...devices["Pixel 7"] });

test("All Shops cards show the short name", async ({ page, backend }) => {
  ownerOfThreeShops(backend);
  backend.addRows("products", []).addRows("product_variants", []).addRows("suppliers", []);
  await page.goto(`/${E2E_ORG_SLUG}/owner-all-shops`);
  const cards = page.getByTestId("owner-all-shops-card");
  await expect(cards).toHaveCount(3, { timeout: 60_000 });
  await expect(cards.filter({ hasText: "PRCM" })).toHaveCount(1);
  await expect(page.getByTestId("owner-all-shops")).not.toContainText("PATEL RCHOICE PRCAMEN");
  // A shop without a short name keeps its full name.
  await expect(cards.filter({ hasText: "PATEL RCHOICE PRCL" })).toHaveCount(1);
  await page.screenshot({ path: test.info().outputPath("phone-short-names.png") });
});
