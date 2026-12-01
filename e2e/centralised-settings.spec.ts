import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Settings → Company Profile → Centralised settings (SQL 84): the owner groups their shops and
 * switches on common customers, suppliers and loyalty points.
 */
const SHOP_B = "33333333-3333-4333-8333-333333333333";
const SHOP_C = "44444444-4444-4444-8444-444444444444";

test("owner creates a shop group with common customers and points", async ({ page, backend }) => {
  let saved: Record<string, unknown> | null = null;
  backend.onRpc("get_sibling_shops", () => [
    { id: SHOP_B, name: "P RCHOICE-PRCM", slug: "prcm" },
    { id: SHOP_C, name: "P RCHOICE-PRCB", slug: "prcb" },
  ]);
  backend.onRpc("get_org_group", () => saved);
  backend.onRpc("save_org_group", (args) => {
    saved = {
      id: "g1",
      name: args.p_name,
      main_organization_id: E2E_ORG_ID,
      share_customers: args.p_share_customers,
      share_suppliers: args.p_share_suppliers,
      share_points: args.p_share_points,
      shops: [
        { id: E2E_ORG_ID, name: "MAIN SHOP", slug: E2E_ORG_SLUG, is_main: true },
        ...((args.p_shop_ids as string[]) ?? []).map((id) => ({ id, name: id === SHOP_B ? "P RCHOICE-PRCM" : "P RCHOICE-PRCB", slug: "x", is_main: false })),
      ],
    };
    return { ...saved, sync: { customers_copied: 12, suppliers_copied: 0, points_updated: 4 } };
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  const card = page.getByTestId("centralised-settings").filter({ visible: true });
  // Wait for the card's content first. While Settings is still loading the page can be mounted
  // again; scrollIntoViewIfNeeded does not retry when its element is replaced ("Element is not
  // attached to the DOM", CI 1 Dec 2026), a retrying check does.
  await expect(card.getByTestId("org-group-shops")).toContainText("P RCHOICE-PRCM", { timeout: 60_000 });
  await expect(async () => card.scrollIntoViewIfNeeded({ timeout: 5_000 })).toPass({ timeout: 60_000 });
  await expect(card.getByTestId("org-group-shops")).toContainText("P RCHOICE-PRCB");

  await card.getByLabel("P RCHOICE-PRCM").check();
  await card.locator("#org-group-share_customers").click();
  await card.locator("#org-group-share_points").click();
  await card.getByRole("button", { name: "Create shop group" }).click();

  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("common customers, common loyalty points");
  await expect(dialog).toContainText("added together into one balance");
  await dialog.getByRole("button", { name: "Yes, save" }).click();

  await expect.poll(() => backend.rpcCalls("save_org_group").length).toBe(1);
  const args = backend.rpcCalls("save_org_group")[0];
  expect(args.p_organization_id).toBe(E2E_ORG_ID);
  expect(args.p_shop_ids).toEqual([SHOP_B]);
  expect([args.p_share_customers, args.p_share_suppliers, args.p_share_points]).toEqual([true, false, true]);
  await expect(page.getByText(/12 customers copied, points joined for 4 customer records/)).toBeVisible();
  await expect(page.getByTestId("org-group-status").filter({ visible: true })).toHaveText("2 shops linked");
  await expect(card.getByRole("button", { name: "Save centralised settings" })).toBeVisible();

  // Saving again with nothing newly switched on does not ask again.
  await card.getByRole("button", { name: "Save centralised settings" }).click();
  await expect.poll(() => backend.rpcCalls("save_org_group").length).toBe(2);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("centralised-settings.png") });
});

test("before SQL 84 is run the card says so", async ({ page, backend }) => {
  void backend;
  await page.route(/\/rest\/v1\/rpc\/get_org_group/, (route) =>
    route.fulfill({
      status: 404,
      json: { code: "PGRST202", message: "Could not find the function public.get_org_group(p_organization_id) in the schema cache" },
      headers: { "access-control-allow-origin": "*" },
    }),
  );
  await page.goto(`/${E2E_ORG_SLUG}/settings`);
  const card = page.getByTestId("centralised-settings").filter({ visible: true });
  await expect(card).toContainText("need SQL 84", { timeout: 60_000 });
});
