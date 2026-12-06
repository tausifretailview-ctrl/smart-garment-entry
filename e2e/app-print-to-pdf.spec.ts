import type { Page } from "@playwright/test";
import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Android app (Dec 2026): a WebView has no print window, so Print buttons did nothing there.
 * In the app the same print view is laid out as on paper, made into a PDF and handed to the
 * share sheet (src/lib/nativePrint.ts). Here the layer is switched on in the browser with a
 * stand-in for the share sheet, and the PDFs it makes are checked.
 */
const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "JEANS NARROW", brand: "ACME", category: "JEANS", style: null,
  color: "BLUE", hsn_code: "6203", gst_per: 5, uom: "NOS", product_type: "goods", status: "active", deleted_at: null,
};
const variant = {
  id: "v1", product_id: "p1", organization_id: E2E_ORG_ID, size: "32", color: "BLUE", barcode: "100001",
  sale_price: 849, mrp: 849, pur_price: 500, stock_qty: 10, active: true, deleted_at: null, products: product,
};

type Delivered = { name: string; size: number; head: string; widthPt: number; heightPt: number; pages: number };

/** Switch the app's print layer on, keeping what it would hand to the share sheet. */
async function switchOnAppPrint(page: Page) {
  await page.evaluate(async () => {
    const path = "/src/lib/nativePrint.ts";
    const mod = await import(/* @vite-ignore */ path);
    const w = window as unknown as { __delivered: unknown[]; __printCalls: number };
    w.__delivered = [];
    w.__printCalls = 0;
    const realPrint = window.print;
    window.print = () => {
      w.__printCalls++;
      void realPrint;
    };
    mod.installNativePrint(window, {
      deliver: async (blob: Blob, name: string) => {
        const text = new TextDecoder("latin1").decode(await blob.arrayBuffer());
        const box = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/.exec(text);
        w.__delivered.push({
          name, size: blob.size, head: text.slice(0, 5),
          widthPt: box ? Number(box[1]) : 0, heightPt: box ? Number(box[2]) : 0,
          pages: (text.match(/\/Type\s*\/Page\b/g) ?? []).length,
        });
      },
    });
  });
}

const delivered = (page: Page) => page.evaluate(() => (window as unknown as { __delivered: Delivered[] }).__delivered ?? []);

test("POS receipt: Print in the app makes an 80 mm PDF of the receipt", async ({ page, backend }) => {
  backend.addRows("products", [product]).addRows("product_variants", [variant]);
  backend.onRpc("save_sale_with_items_numbered", (args) => {
    const sale = args.p_sale as Record<string, unknown>;
    return { sale: { ...sale, id: "sale-1", sale_number: "POS/26-27/251" }, items_inserted: 1, settled: true };
  });
  await page.goto(`/${E2E_ORG_SLUG}/pos-sales`);
  const scan = page.getByPlaceholder(/^Scan barcode or search/).filter({ visible: true });
  await expect(scan).toBeVisible({ timeout: 60_000 });
  await switchOnAppPrint(page);
  await scan.fill("100001");
  await scan.press("Enter");
  await expect(page.locator("[data-pos-cart-row]", { hasText: "100001" }).filter({ visible: true })).toHaveCount(1);
  await page.keyboard.press("F1");
  const saved = page.getByRole("alertdialog", { name: "Invoice Saved!" });
  await expect(saved).toBeVisible();
  await saved.getByRole("button", { name: "Print" }).click();
  const preview = page.getByRole("dialog", { name: "Print Preview" });
  await expect(preview).toBeVisible();
  await preview.getByRole("button", { name: "Print", exact: true }).click();

  await expect.poll(async () => (await delivered(page)).length, { timeout: 30_000 }).toBe(1);
  const [pdf] = await delivered(page);
  expect(pdf.head).toBe("%PDF-");
  expect(pdf.name).toMatch(/\.pdf$/);
  // 80 mm roll = 226.8 pt wide; one page as long as the receipt.
  expect(pdf.widthPt).toBeGreaterThan(220);
  expect(pdf.widthPt).toBeLessThan(232);
  expect(pdf.heightPt).toBeGreaterThan(150);
  expect(pdf.pages).toBe(1);
  expect(pdf.size).toBeGreaterThan(5_000);
});

test("A pop-up report: print-only parts are in the PDF view, screen-only parts are not; A4 page", async ({ page, backend }) => {
  backend.addRows("products", []).addRows("product_variants", []).addRows("suppliers", []);
  await page.goto(`/${E2E_ORG_SLUG}/mobile-more`);
  await expect(page.getByRole("button", { name: "Sign Out" })).toBeVisible({ timeout: 60_000 });
  await switchOnAppPrint(page);

  const view = await page.evaluate(async () => {
    const path = "/src/lib/nativePrint.ts";
    const mod = await import(/* @vite-ignore */ path);
    const frame = document.createElement("iframe");
    document.body.appendChild(frame);
    const doc = frame.contentDocument!;
    doc.open();
    doc.write(`<html><head><style>
      .only-print { display: none; } .only-screen { display: block; }
      @media print { .only-print { display: block; } .only-screen { display: none; } }
      @media screen { .screen-note { color: rgb(255, 0, 0); } }
    </style></head><body><p class="only-print">PRINT</p><p class="only-screen">SCREEN</p><p class="screen-note">N</p></body></html>`);
    doc.close();
    mod.emulatePrintMedia(doc);
    const show = (sel: string) => getComputedStyle(doc.querySelector(sel)!).display;
    const out = { print: show(".only-print"), screen: show(".only-screen"), note: getComputedStyle(doc.querySelector(".screen-note")!).color };
    frame.remove();
    return out;
  });
  expect(view.print).toBe("block");
  expect(view.screen).toBe("none");
  expect(view.note).not.toBe("rgb(255, 0, 0)");

  // The way report screens print: open a blank window, write the report, print, close.
  await page.evaluate(() => {
    const w = window.open("", "_blank")!;
    const rows = Array.from({ length: 12 }, (_, i) => `<tr><td>ITEM ${i + 1}</td><td>${i * 3}</td></tr>`).join("");
    w.document.write(`<html><head><title>Stock Summary</title><style>@page { size: A4; margin: 10mm; } table { width: 100%; border-collapse: collapse; } td { border: 1px solid #333; padding: 4px; }</style></head><body><h2>Stock Summary</h2><table>${rows}</table></body></html>`);
    w.document.close();
    w.print();
    w.close();
  });
  await expect.poll(async () => (await delivered(page)).length, { timeout: 30_000 }).toBe(1);
  const [pdf] = await delivered(page);
  expect(pdf.head).toBe("%PDF-");
  expect(pdf.name).toBe("Stock Summary.pdf");
  expect(Math.round(pdf.widthPt)).toBe(595); // A4
  expect(pdf.pages).toBe(1);
  await expect(page.locator("iframe[data-native-print]")).toHaveCount(0);
});
