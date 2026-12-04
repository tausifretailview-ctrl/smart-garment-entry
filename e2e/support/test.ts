import { test as base, expect, type Page } from "@playwright/test";
import { MockBackend } from "./mockBackend";

/**
 * `test` with a `backend` fixture: a fresh MockBackend installed on the page and a signed-in
 * cashier. After each test it checks that nothing tried to reach a real backend.
 */
export const test = base.extend<{ backend: MockBackend }>({
  backend: async ({ page, baseURL }, provide, testInfo) => {
    const backend = new MockBackend();
    await backend.install(page, baseURL ?? "http://127.0.0.1");
    if (process.env.E2E_CPU) {
      // Local only: slow the browser like a busy CI runner or shop PC (E2E_CPU=4 → 4x slower).
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.E2E_CPU) });
    }
    await provide(backend);
    if (testInfo.status !== testInfo.expectedStatus) await printScreenState(page);
    expect(backend.blocked.filter((host) => /supabase/i.test(host)), "requests to a real Supabase").toEqual([]);
  },
});

/**
 * On a failure, what was on screen goes into the log: CI keeps traces in an artifact that is not
 * always reachable, and "element not found" alone does not say whether a dialog, a pop-up or a
 * different page was in the way.
 */
async function printScreenState(page: Page) {
  try {
    const state = await page.evaluate(() => {
      const text = (el: Element) => (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 120);
      const w = window as unknown as { __ezzyPosSave?: { json?: () => string }; __ezzyRenderOwner?: { report?: () => string } };
      const scanBoxes = [...document.querySelectorAll<HTMLElement>('input[placeholder^="Scan barcode or search"]')];
      return {
        url: location.pathname + location.search,
        dialogs: [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].map(
          (e) => `${e.getAttribute("role")}[${e.getAttribute("data-state") ?? ""}] ${text(e)}`,
        ),
        popups: [...document.querySelectorAll("[data-radix-popper-content-wrapper]")].map((e) => text(e)),
        toasts: [...document.querySelectorAll("[data-sonner-toast], li[role='status']")].map((e) => text(e)),
        focused: document.activeElement ? `${document.activeElement.tagName} ${document.activeElement.getAttribute("placeholder") ?? document.activeElement.getAttribute("data-testid") ?? ""}` : "",
        posSave: w.__ezzyPosSave?.json?.() ?? null,
        // POS copies in the page (window-tab copy + the one shown), and how many are visible.
        posScanBoxes: `${scanBoxes.length} (${scanBoxes.filter((e) => e.offsetParent !== null).length} visible)`,
        renderOwner: w.__ezzyRenderOwner?.report?.()?.slice(-1500) ?? null,
      };
    });
    console.log(`[screen at failure] ${JSON.stringify(state, null, 1)}`);
  } catch (err) {
    console.log(`[screen at failure] could not read the page: ${String(err).slice(0, 200)}`);
  }
}

export { expect };
