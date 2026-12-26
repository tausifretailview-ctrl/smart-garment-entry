import type { Locator, Page } from "@playwright/test";
import { expect } from "./test";

/**
 * POS prints straight away (the Invoice Preview Dialog setting was removed, Dec 2026), so tests
 * read the bill from the print frame instead of a preview window. Call before page.goto().
 */
export async function capturePrintedBill(page: Page) {
  await page.addInitScript(() => {
    window.print = () => {
      const top = window.top as unknown as { __printedHtml?: string[] };
      top.__printedHtml ??= [];
      top.__printedHtml.push(document.body.innerHTML);
    };
  });
}

/** Wait for the print, then show what was printed in the page and return it as a locator. */
export async function printedBill(page: Page): Promise<Locator> {
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __printedHtml?: string[] }).__printedHtml?.length ?? 0), {
      timeout: 30_000,
    })
    .toBeGreaterThan(0);
  await page.evaluate(() => {
    const html = (window as unknown as { __printedHtml: string[] }).__printedHtml[0];
    const box = document.createElement("div");
    box.id = "e2e-printed-bill";
    box.innerHTML = html;
    document.body.appendChild(box);
  });
  return page.locator("#e2e-printed-bill");
}
