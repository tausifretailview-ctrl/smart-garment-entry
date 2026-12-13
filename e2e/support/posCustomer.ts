import { expect, type Page } from "@playwright/test";

/**
 * Type a customer's name in POS and pick them from the list.
 *
 * As POS opens it puts the cursor back in the scan box. Typing the customer in that moment lands
 * in the scan box ("No products found.") and the customer list never opens, so the name is typed
 * again until the list shows.
 */
export async function pickPosCustomer(page: Page, typed: string, name: RegExp) {
  const field = page.getByPlaceholder("Enter customer name or phone").filter({ visible: true });
  const option = page.getByRole("option", { name });
  await expect(async () => {
    await field.fill(typed, { timeout: 60_000 });
    await expect(option).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 75_000 });
  await option.click();
}
