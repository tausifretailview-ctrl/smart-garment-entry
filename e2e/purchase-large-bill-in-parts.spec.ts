import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG, E2E_USER_ID, type MockBackend } from "./support/mockBackend";

/**
 * A large purchase bill is saved in parts (SQL 108, Dec 2026). An Excel import of 5,036 lines
 * failed with "canceling statement due to statement timeout (57014)": the whole bill went to the
 * database in one statement. Now the first lines make the bill and the rest is added a few hundred
 * at a time; a part that cannot be saved leaves the bill partly saved and the next Save finishes it.
 */
const LINES = 620;
const supplier = { id: "sup-1", organization_id: E2E_ORG_ID, supplier_name: "OPENNING STOCK", deleted_at: null };
const lines = Array.from({ length: LINES }, (_, i) => ({
  temp_id: `import_${i + 1}`,
  product_id: `p${i + 1}`,
  sku_id: `v${i + 1}`,
  product_name: `0491108-GENTS-CAMEL-WOODLAND-SANDAL-${i + 1}`,
  size: "42",
  qty: 1,
  pur_price: 100,
  sale_price: 150,
  mrp: 200,
  gst_per: 0,
  hsn_code: "6403",
  barcode: `J${10000 + i}`,
  discount_percent: 0,
  line_total: 100,
  color: "",
}));

type Part = { first: number; count: number; firstBarcode: string };

/** The two database functions, keeping the bill's lines by line number like the real ones. */
function mockPartsFunctions(backend: MockBackend) {
  const saved = new Map<number, Record<string, unknown>>();
  const creates: number[] = [];
  const appends: Part[] = [];
  backend.onRpc("save_purchase_bill_with_items_atomic", (args) => {
    const items = args.p_items as Record<string, unknown>[];
    creates.push(items.length);
    items.forEach((it, i) => saved.set(i + 1, it));
    const bill = {
      ...(args.p_bill as Record<string, unknown>),
      id: "bill-1", software_bill_no: "PUR/26-27/1", organization_id: E2E_ORG_ID, total_items: saved.size, deleted_at: null, is_cancelled: false,
    };
    backend.addRows("purchase_bills", [bill]);
    return bill;
  });
  backend.onRpc("append_purchase_bill_items_atomic", (args) => {
    const items = args.p_items as Record<string, unknown>[];
    if (items.length === 0) return { ok: true, inserted: 0 };
    const first = Number(args.p_first_line_number);
    appends.push({ first, count: items.length, firstBarcode: String(items[0].barcode) });
    let inserted = 0;
    items.forEach((it, i) => {
      if (!saved.has(first + i)) {
        saved.set(first + i, it);
        inserted += 1;
      }
    });
    return { ok: true, bill_id: args.p_bill_id, inserted, skipped: items.length - inserted, total_items: saved.size };
  });
  return { saved, creates, appends };
}

async function openDraft(page: import("@playwright/test").Page, backend: MockBackend) {
  backend.addRows("suppliers", [supplier]);
  await page.addInitScript(
    ({ key, draft }) => {
      if (sessionStorage.getItem("__e2e_seeded")) return; // seed once; the screen rewrites it
      sessionStorage.setItem("__e2e_seeded", "1");
      sessionStorage.setItem(key, JSON.stringify(draft));
    },
    {
      key: `purchaseEntryState:${E2E_ORG_ID}:${E2E_USER_ID}`,
      draft: { lineItems: lines, billData: { supplier_id: "", supplier_name: "", supplier_invoice_no: "" }, entryMode: "inline", savedAt: Date.now() },
    },
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${E2E_ORG_SLUG}/purchase-entry`);
  await expect(page.locator("tr.purchase-bill-line-row").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(`Large bill: ${LINES} items`)).toBeVisible();
  await page.locator("#supplier_name").click();
  await page.getByRole("option", { name: "OPENNING STOCK" }).click();
  await page.locator("#supplier_invoice_no").fill("1");
}

const saveButton = (page: import("@playwright/test").Page) => page.locator("footer.entry-page-footer").getByRole("button", { name: /Save Bill|Saving/ });

test("a 620-line bill is saved in parts: one bill, every line once, in order", async ({ page, backend }) => {
  const db = mockPartsFunctions(backend);
  await openDraft(page, backend);
  await page.locator("footer.entry-page-footer").getByRole("button", { name: /Save Bill/ }).click();
  await expect(page.getByRole("dialog", { name: /Bill Saved Successfully/ })).toBeVisible({ timeout: 90_000 });

  // The first part makes the bill with 250 lines; the rest is added after it.
  expect(db.creates).toEqual([250]);
  expect(db.appends.length).toBeGreaterThanOrEqual(1);
  let next = 251;
  for (const part of db.appends) {
    expect(part.first).toBe(next);
    expect(part.firstBarcode).toBe(`J${10000 + next - 1}`);
    next += part.count;
  }
  expect(next).toBe(LINES + 1);
  expect(db.saved.size).toBe(LINES);
  expect(db.saved.get(LINES)).toMatchObject({ barcode: `J${10000 + LINES - 1}`, sku_id: `v${LINES}`, qty: 1 });
  // The bill's totals are those of the whole bill, sent with the first part.
  const bill = backend.rpcCalls("save_purchase_bill_with_items_atomic")[0].p_bill as Record<string, unknown>;
  expect(Number(bill.gross_amount)).toBe(LINES * 100);
  // The old step-by-step insert path must not run as well.
  expect(backend.calls.filter((c) => c.kind === "insert" && (c.name === "purchase_bills" || c.name === "purchase_items"))).toEqual([]);
});

test("a part that keeps timing out leaves the bill partly saved; Save again adds the rest to the same bill", async ({ page, backend }) => {
  const db = mockPartsFunctions(backend);
  let failing = true;
  let refused = 0;
  // The database runs out of time on every part after the first (the check with no items still answers).
  await page.route(/\/rest\/v1\/rpc\/append_purchase_bill_items_atomic/, async (route) => {
    const body = (route.request().postDataJSON() ?? {}) as { p_items?: unknown[] };
    if (route.request().method() !== "POST" || !failing || !body.p_items?.length) return route.fallback();
    refused += 1;
    await route.fulfill({
      status: 500,
      json: { code: "57014", message: "canceling statement due to statement timeout" },
      headers: { "access-control-allow-origin": "*" },
    });
  });
  await openDraft(page, backend);
  await page.locator("footer.entry-page-footer").getByRole("button", { name: /Save Bill/ }).click();

  // While it tries, the button shows how far it is.
  await expect(page.getByTestId("purchase-save-progress")).toContainText(`Saving 250/${LINES}`, { timeout: 60_000 });
  await expect(page.getByText("Bill partly saved — click Save again")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(`PUR/26-27/1 is partly saved: 250 of ${LINES} lines are in.`)).toBeVisible();
  await expect(page.getByText(/Stopped by: canceling statement due to statement timeout/)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("purchase-partly-saved.png") });
  // Tried four times, smaller each time, then stopped. Nothing was rolled back and no second bill made.
  expect(refused).toBe(4);
  expect(db.creates).toEqual([250]);
  expect(db.saved.size).toBe(250);
  expect(backend.calls.filter((c) => c.kind === "delete" && c.name === "purchase_items")).toEqual([]);
  const ok = page.getByRole("alertdialog").getByRole("button", { name: "OK" });
  if (await ok.isVisible().catch(() => false)) await ok.click();

  // The lines are still on screen. The database is back: Save again finishes the same bill.
  await expect(page.locator("tr.purchase-bill-line-row").first()).toBeVisible();
  failing = false;
  await saveButton(page).click();
  await expect(page.getByRole("dialog", { name: /Bill Saved Successfully/ })).toBeVisible({ timeout: 90_000 });
  // No "this bill already exists" warning, no second bill: the rest was added from line 251.
  expect(db.creates).toEqual([250]);
  expect(db.appends[0].first).toBe(251);
  expect(db.saved.size).toBe(LINES);
  expect(await page.evaluate((k) => localStorage.getItem(k), `ezzy-purchase-partly-saved:${E2E_ORG_ID}:${E2E_USER_ID}`)).toBeNull();
});

test("before SQL 108 a large bill is still saved in one step (never started in parts it could not finish)", async ({ page, backend }) => {
  const creates: number[] = [];
  backend.onRpc("save_purchase_bill_with_items_atomic", (args) => {
    creates.push((args.p_items as unknown[]).length);
    return { ...(args.p_bill as Record<string, unknown>), id: "bill-1", software_bill_no: "PUR/26-27/1", organization_id: E2E_ORG_ID };
  });
  // The database does not have the function yet.
  await page.route(/\/rest\/v1\/rpc\/append_purchase_bill_items_atomic/, (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 404,
          json: { code: "PGRST202", message: "Could not find the function public.append_purchase_bill_items_atomic in the schema cache" },
          headers: { "access-control-allow-origin": "*" },
        })
      : route.fallback(),
  );
  await openDraft(page, backend);
  await page.locator("footer.entry-page-footer").getByRole("button", { name: /Save Bill/ }).click();
  await expect(page.getByRole("dialog", { name: /Bill Saved Successfully/ })).toBeVisible({ timeout: 90_000 });
  expect(creates).toEqual([LINES]);
});
