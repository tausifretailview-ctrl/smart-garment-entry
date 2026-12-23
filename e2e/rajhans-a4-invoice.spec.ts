import { test, expect } from "./support/test";
import { E2E_ORG_ID, E2E_ORG_SLUG } from "./support/mockBackend";

/**
 * Rajhans A4 (Dec 2026): the Tally bill layout of the shop's suppliers (KRAZYKAT KNITWEAR sample).
 * Items with ART No. (product Style), Size, Quantity, Rate and Amount (Qty × Rate); under them
 * Gross Amount, one Discount line, Taxable Amount, SGST, CGST and Round Off; the Total row with pieces and ₹ total, amount in
 * words and the GST table. Long bills continue on new sheets that repeat the header; an original
 * and a duplicate print one after the other. A Udyam No. typed in the address prints after the GSTIN.
 */
const customer = {
  id: "cust-1", organization_id: E2E_ORG_ID, customer_name: "RAJHANS-KOLSEWADI", phone: "9820012345",
  address: "ARIHANT DARSHAN, OPP. SHIVSENA OFFICE, MARATHA KOLSEWADI KALYAN E", gst_number: "27ADMPG7924L1Z1",
  opening_balance: 0, deleted_at: null,
};
const product = {
  id: "p1", organization_id: E2E_ORG_ID, product_name: "CARLOS T SHIRT", brand: "KRAZYKAT", category: "T SHIRT",
  style: "101", color: null, hsn_code: "61099010", gst_per: 5, status: "active", deleted_at: null,
};
// The Krazykat bill: 78 pcs, 12 % trade discount, 2.5 % + 2.5 % GST, total ₹ 10,437.
const lines = [[22, 21, 130], [24, 21, 140], [26, 15, 145], [28, 6, 150], [30, 6, 160], [34, 3, 170], [36, 6, 180]];

function saleWith(rows: number[][], number: string) {
  const items = rows.map(([size, qty, rate], i) => {
    const taxable = qty * rate * 0.88;
    return {
      id: `si-${number}-${i}`, sale_id: `sale-${number}`, product_id: "p1", variant_id: `v${i}`, product_name: "CARLOS T SHIRT",
      size: String(size), color: null, barcode: `40${String(i).padStart(4, "0")}`, quantity: qty, unit_price: rate, mrp: rate,
      discount_percent: 12, gst_percent: 5, line_total: Math.round(taxable * 1.05 * 100) / 100, hsn_code: "61099010",
      discount_share: 0, deleted_at: null,
    };
  });
  const gross = items.reduce((s, it) => s + it.line_total, 0);
  const net = Math.round(gross);
  const sale = {
    id: `sale-${number}`, organization_id: E2E_ORG_ID, sale_number: number, sale_type: "invoice", tax_type: "exclusive",
    sale_date: new Date(2026, 11, 1).toISOString(), created_at: new Date(2026, 11, 1).toISOString(), customer_id: "cust-1",
    customer_name: customer.customer_name, customer_phone: customer.phone, customer_address: customer.address,
    gross_amount: Math.round(gross * 100) / 100, discount_amount: 0, flat_discount_amount: 0, flat_discount_percent: 0,
    other_charges: 0, round_off: Math.round((net - gross) * 100) / 100, net_amount: net, paid_amount: 0,
    payment_status: "pending", payment_method: "pay_later", delivery_status: "undelivered",
    total_qty: items.reduce((s, it) => s + it.quantity, 0), sale_return_adjust: 0, credit_applied: 0, is_cancelled: false,
    deleted_at: null, sale_items: items, customers: { gst_number: customer.gst_number },
  };
  return { sale, items, net };
}

type Printed = {
  pages: number; shopNames: string[]; invoiceNos: string[]; grandTotals: string[]; totalQty: string[]; words: string[];
  discount: string[]; sgst: string[]; cgst: string[]; itemsAmount: string[]; grossAmount: string[]; lineDiscount: string[]; taxableAmount: string[]; pageNos: string[]; heads: string[]; firstRow: string[];
  jurisdiction: string[]; bank: string[]; firstPageLastSr: number; secondPageFirstSr: string; copies: string[]; addresses: string[]; gstins: string[]; detailLabels: string[]; payment: string[];
  logos: string[]; notes: string[]; rows: string[][];
};

async function printBill(page: import("@playwright/test").Page, number: string): Promise<Printed> {
  await page.goto(`/${E2E_ORG_SLUG}/sales-invoice-dashboard`);
  const row = page.locator("tr", { hasText: number }).first();
  await expect(row).toBeVisible({ timeout: 60_000 });
  await row.getByTitle("Print Invoice").click();
  const preview = page.getByRole("dialog").filter({ hasText: "ORIGINAL FOR RECIPIENT" });
  await expect(preview).toBeVisible({ timeout: 30_000 });
  await expect(preview.getByTestId("rajhans-grand-total").first()).toBeVisible();
  // A tall window shows the whole sheet in the preview for the screenshot.
  await page.setViewportSize({ width: 1400, height: 2000 });
  await preview.locator(".rajhans-a4-page").first().screenshot({ path: test.info().outputPath("rajhans-page.png") });
  if ((await preview.locator(".rajhans-a4-page").count()) > 2) {
    await preview.locator(".rajhans-a4-page").nth(1).screenshot({ path: test.info().outputPath("rajhans-page-2.png") });
  }
  await preview.getByRole("button", { name: /^Print/ }).first().click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __printed?: unknown[] }).__printed?.length ?? 0), { timeout: 30_000 })
    .toBeGreaterThan(0);
  const [printed] = (await page.evaluate(() => (window as unknown as { __printed: unknown[] }).__printed)) as Printed[];
  return printed;
}

test.beforeEach(async ({ page, backend }) => {
  await page.addInitScript(() => {
    window.print = () => {
      const q = (sel: string) => [...document.querySelectorAll(sel)].map((n) => (n.textContent || "").replace(/\s+/g, " ").trim());
      const pages = [...document.querySelectorAll(".rajhans-a4-page")];
      (window.top as unknown as { __printed?: unknown[] }).__printed ??= [];
      (window.top as unknown as { __printed: unknown[] }).__printed.push({
        pages: pages.length,
        shopNames: q('.rajhans-a4-page [data-testid="rajhans-shop-name"]'),
        invoiceNos: q('.rajhans-a4-page [data-testid="rajhans-invoice-no"]'),
        grandTotals: q('.rajhans-a4-page [data-testid="rajhans-grand-total"]'),
        totalQty: q('.rajhans-a4-page [data-testid="rajhans-total-qty"]'),
        words: q('.rajhans-a4-page [data-testid="rajhans-words"]'),
        discount: q('.rajhans-a4-page [data-testid="rajhans-discount"]'),
        sgst: q('.rajhans-a4-page [data-testid="rajhans-sgst"]'),
        cgst: q('.rajhans-a4-page [data-testid="rajhans-cgst"]'),
        itemsAmount: q('.rajhans-a4-page [data-testid="rajhans-items-amount"]'),
        grossAmount: q('.rajhans-a4-page [data-testid="rajhans-gross-amount"]'),
        lineDiscount: q('.rajhans-a4-page [data-testid="rajhans-line-discount"]'),
        taxableAmount: q('.rajhans-a4-page [data-testid="rajhans-taxable-amount"]'),
        pageNos: q('.rajhans-a4-page [data-testid="rajhans-page-no"]'),
        jurisdiction: q('.rajhans-a4-page [data-testid="rajhans-jurisdiction"]'),
        bank: q('.rajhans-a4-page [data-testid="rajhans-bank"]'),
        copies: q('.rajhans-a4-page [data-testid="rajhans-copy-label"]'),
        firstPageLastSr: Number(
          [...(pages[0]?.querySelector("thead")?.closest("table")?.querySelectorAll("tbody tr") || [])].pop()?.querySelector("td")?.textContent || 0,
        ),
        secondPageFirstSr: (pages[1]?.querySelector("thead")?.closest("table")?.querySelector("tbody tr td")?.textContent || "").trim(),
        addresses: q('.rajhans-a4-page [data-testid="rajhans-shop-address"]'),
        gstins: q('.rajhans-a4-page [data-testid="rajhans-shop-gstin"]'),
        payment: q('.rajhans-a4-page [data-testid="rajhans-payment"]'),
        detailLabels: [...(pages[0]?.querySelectorAll(".rajhans-a4-header div") || [])]
          .map((n) => (n.childElementCount === 0 ? (n.textContent || "").trim() : ""))
          .filter(Boolean),
        logos: [...(pages[0]?.querySelectorAll('[data-testid^="rajhans-logo-"]') || [])].map((n) => n.getAttribute("data-testid") || ""),
        notes: [...(pages[0]?.querySelectorAll('[data-testid="rajhans-line-note"]') || [])].map((n) => (n.textContent || "").trim()),
        rows: [...(pages[0]?.querySelector("thead")?.closest("table")?.querySelectorAll("tbody tr") || [])].map((tr) =>
          [...tr.querySelectorAll("td")].map((n) => (n.textContent || "").trim()),
        ),
        heads: [...(pages[0]?.querySelector("thead")?.querySelectorAll("th") || [])].map((n) => (n.textContent || "").trim()),
        firstRow: [...(pages[0]?.querySelector("thead")?.closest("table")?.querySelector("tbody tr")?.querySelectorAll("td") || [])].map(
          (n) => (n.textContent || "").trim(),
        ),
      });
    };
  });
  Object.assign(backend.tables.settings[0], {
    business_name: "RAJHANS",
    // As typed in Settings by the shop: the Udyam No. at the end of the address.
    address: "ARIHANT DARSHAN,OPP SHIV SHENA OFFICE,KOLSEWADI,KALYAN (EAST). UDYAM NO : UDYAM-MH-33-0851058",
    mobile_number: "9820000000",
    gst_number: "27ADMPG7924L1Z1",
    sale_settings: {
      sales_bill_format: "a4",
      invoice_template: "rajhans-a4",
      terms_list: ["Goods once sold will not be taken back.", "Exchange within 7 days with bill.", "Subject to Kalyan jurisdiction."],
      bank_details: { bank_name: "KOTAK MAHINDRA BANK", account_number: "7712053591", ifsc_code: "KKBK0001354", branch: "KALYAN EAST" },
    },
    bill_barcode_settings: { ...(backend.tables.settings[0].bill_barcode_settings || {}), upi_id: "rajhans@upi" },
  });
  backend.addRows("customers", [customer]).addRows("products", [product]);
});

test("Rajhans A4: the Krazykat bill — ART No., size, one 12 % discount under the items, GST, total pieces and ₹ total; original + duplicate", async ({ page, backend }) => {
  const { sale, items } = saleWith(lines, "RJ/26-27/1595");
  backend.addRows("sales", [sale]).addRows("sale_items", items);
  const printed = await printBill(page, "RJ/26-27/1595");

  // One sheet each: the original, then the duplicate.
  expect(printed.pages).toBe(2);
  expect(printed.copies).toEqual(["(ORIGINAL FOR RECIPIENT)", "(DUPLICATE FOR SUPPLIER)"]);
  expect(printed.heads).toEqual([
    "SlNo.", "ART No.", "Description of Goods", "HSN/SAC", "Size", "Quantity", "Rate", "Amount",
  ]);
  // No Disc % per line (23 Dec 2026): Amount = Qty × Rate, the discount is taken once under the items.
  expect(printed.firstRow).toEqual(["1", "101", "CARLOS T SHIRT", "61099010", "22", "21 Pcs", "130.00", "2,730.00"]);
  // Under the items: Gross Amount, Less Discount (the lines' 12 %), Taxable Amount.
  expect(printed.grossAmount).toEqual(["11,295.00", "11,295.00"]);
  expect(printed.lineDiscount).toEqual(["(-)1,355.40", "(-)1,355.40"]);
  expect(printed.taxableAmount).toEqual(["9,939.60", "9,939.60"]);
  expect(printed.itemsAmount).toEqual([]);
  // No flat bill discount line.
  expect(printed.discount).toEqual([]);
  expect(printed.sgst).toEqual(["248.49", "248.49"]);
  expect(printed.cgst).toEqual(["248.49", "248.49"]);
  expect(printed.totalQty).toEqual(["78 Pcs", "78 Pcs"]);
  // ₹ is drawn as a picture (no empty box in the WhatsApp PDF), so the text is the amount only.
  expect(printed.grandTotals).toEqual(["10,437.00", "10,437.00"]);
  expect(printed.words[0]).toBe("INR Ten Thousand Four Hundred Thirty Seven Only");
  expect(printed.invoiceNos).toEqual(["RJ/26-27/1595", "RJ/26-27/1595"]);
  expect(printed.shopNames).toEqual(["RAJHANS", "RAJHANS"]);
  // Udyam No. out of the address, after the GSTIN.
  expect(printed.addresses[0]).toBe("ARIHANT DARSHAN,OPP SHIV SHENA OFFICE,KOLSEWADI,KALYAN (EAST)");
  expect(printed.gstins[0]).toBe("GSTIN No : 27ADMPG7924L1Z1, UDYAM NO : UDYAM-MH-33-0851058, State Name : Maharashtra, Code : 27");
  // No dispatch fields.
  expect(printed.detailLabels).not.toContain("Dispatch Doc No.");
  expect(printed.detailLabels).not.toContain("Dispatched through");
  expect(printed.detailLabels).toContain("Invoice No.");
  // No "Other References" / "Delivery Note Date"; a pay-later bill says Credit.
  expect(printed.detailLabels).not.toContain("Other References");
  expect(printed.detailLabels).not.toContain("Delivery Note Date");
  expect(printed.detailLabels).toContain("Destination");
  expect(printed.payment[0]).toBe("Credit");
  expect(printed.jurisdiction[0]).toBe("Subject to Kalyan jurisdiction.");
  expect(printed.bank[0]).toContain("KOTAK MAHINDRA BANK");
  expect(printed.pageNos).toEqual([]);
});

test("Rajhans A4: a long bill continues on a second sheet with the header; totals on the last sheet only", async ({ page, backend }) => {
  const many = Array.from({ length: 45 }, (_, i) => [20 + (i % 9) * 2, 2, 150 + i]);
  const { sale, items, net } = saleWith(many, "RJ/26-27/1600");
  backend.addRows("sales", [sale]).addRows("sale_items", items);
  const printed = await printBill(page, "RJ/26-27/1600");

  // Two sheets per copy, each with the full header and the page foot.
  expect(printed.pages).toBe(4);
  expect(printed.copies).toEqual([
    "(ORIGINAL FOR RECIPIENT)", "(ORIGINAL FOR RECIPIENT)", "(DUPLICATE FOR SUPPLIER)", "(DUPLICATE FOR SUPPLIER)",
  ]);
  expect(printed.shopNames).toHaveLength(4);
  expect(printed.gstins).toHaveLength(4);
  expect(printed.invoiceNos).toEqual(Array(4).fill("RJ/26-27/1600"));
  expect(printed.pageNos).toEqual(["Continued.. Page 1 of 2", "Page 2 of 2", "Continued.. Page 1 of 2", "Page 2 of 2"]);
  expect(printed.jurisdiction).toHaveLength(4);
  const total = `${net.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
  expect(printed.grandTotals).toEqual([total, total]);
  expect(printed.totalQty).toEqual(["90 Pcs", "90 Pcs"]);
  expect(printed.secondPageFirstSr).toBe(String(printed.firstPageLastSr + 1));
});

test("Rajhans A4: size and description typed in the Sale Bill Qty window print in Size and under the name; logo at both sides", async ({ page, backend }) => {
  backend.tables.settings[0].bill_barcode_settings = {
    ...(backend.tables.settings[0].bill_barcode_settings || {}),
    logo_url: "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='40' height='30'><rect width='40' height='30' fill='%23c00'/></svg>",
  };
  const { sale, items } = saleWith([[22, 2, 2650], [24, 1, 2650]], "RJ/26-27/1610");
  // As the Sale Bill saves them: the typed description after the name, the typed size in Size.
  Object.assign(items[0], { product_name: "CARLOS T SHIRT — DESIGN 45, BLUE CHECK", size: "XL" });
  Object.assign(items[1], { size: "6-8" });
  backend.addRows("sales", [sale]).addRows("sale_items", items);
  const printed = await printBill(page, "RJ/26-27/1610");

  expect(printed.logos).toEqual(["rajhans-logo-left", "rajhans-logo-right"]);
  expect(printed.rows[0].slice(0, 5)).toEqual(["1", "101", "CARLOS T SHIRTDESIGN 45, BLUE CHECK", "61099010", "XL"]);
  expect(printed.notes).toEqual(["DESIGN 45, BLUE CHECK"]);
  expect(printed.rows[1].slice(0, 5)).toEqual(["2", "101", "CARLOS T SHIRT", "61099010", "6-8"]);
});
