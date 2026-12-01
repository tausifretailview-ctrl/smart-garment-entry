import type { Page } from "@playwright/test";

/**
 * The customers' Bills & Offers app (src/customer) runs on its own dev server in the browser
 * tests (playwright.config.ts). It talks to one edge function, customer-app, with an `action`
 * in the body: tests answer each action here. Nothing reaches the live backend.
 */
export const CUSTOMER_APP_PORT = 8094;
export const CUSTOMER_APP_URL = `http://127.0.0.1:${CUSTOMER_APP_PORT}`;

export type CustomerAppAnswers = Record<string, unknown | ((body: Record<string, unknown>) => unknown)>;

/** Answers customer-app calls by action; an action with no answer gets `unknown_action`. Returns the calls made. */
export async function mockCustomerApp(page: Page, answers: CustomerAppAnswers): Promise<Array<{ action: string; body: Record<string, unknown> }>> {
  const calls: Array<{ action: string; body: Record<string, unknown> }> = [];
  await page.route("**/functions/v1/customer-app", async (route) => {
    if (route.request().method() === "OPTIONS") {
      return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } });
    }
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    const action = String(body.action ?? "");
    calls.push({ action, body });
    const answer = answers[action];
    const data = typeof answer === "function" ? (answer as (b: Record<string, unknown>) => unknown)(body) : answer;
    return route.fulfill({
      status: data === undefined ? 400 : 200,
      headers: { "access-control-allow-origin": "*", "content-type": "application/json" },
      body: JSON.stringify(data === undefined ? { error: "unknown_action" } : { ok: true, ...(data as object) }),
    });
  });
  return calls;
}

/** Logged in already: the session token the app keeps per shop ("demo" in the tests). */
export async function loggedInCustomer(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem("ezzy_cust_session:demo", "e2e-session-token-0123456789abcdef"));
}
