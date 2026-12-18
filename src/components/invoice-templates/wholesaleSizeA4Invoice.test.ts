import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WholesaleSizeA4Template } from "./WholesaleSizeA4Template";
import {
  groupWholesaleSizeRows,
  lineAmountBeforeGst,
  wholesaleBrandSizeColumns,
  wholesaleSizeColumns,
} from "@/utils/wholesaleSizeInvoice";

const line = (sr: number, particulars: string, color: string, size: string, qty: number, rate: number, extra: Record<string, unknown> = {}) => ({
  sr, particulars, color, size, qty, rate, total: rate * qty, mrp: 495, hsn: "62121000", gstPercent: 5, brand: "SONARI", barcode: "", sp: rate, ...extra,
});

// Like the ARIHA bill: KIRTIKA white 34/36/38/40, KIRTIKA skin, a second brand.
const items = [
  line(1, "KIRTIKA (D)", "WHITE", "34", 2, 322),
  line(2, "KIRTIKA (D)", "WHITE", "36", 2, 322),
  line(3, "KIRTIKA (D)", "WHITE", "38", 5, 322),
  line(4, "KIRTIKA (D)", "WHITE", "40", 2, 322),
  line(5, "KIRTIKA (D)", "SKIN", "34", 2, 322),
  line(6, "KIRTIKA (D)", "SKIN", "38", 1, 322),
  line(7, "NIGHT SUIT", "BLUE", "XL", 3, 650, { brand: "KYANDO", hsn: "62082100", mrp: 999 }),
];

describe("WholesaleSizeA4Template", () => {
  it("groups product × colour rows under brand / HSN and totals each size", () => {
    const g = groupWholesaleSizeRows(items, ["34", "36", "38", "40", "XL"]);
    expect(g.groups.map((x) => [x.brand, x.hsn, x.rows.length])).toEqual([
      ["SONARI", "62121000", 2],
      ["KYANDO", "62082100", 1],
    ]);
    expect(g.groups[0].rows[0]).toMatchObject({ productName: "KIRTIKA (D)", color: "WHITE", totalPairs: 11, amount: 3542 });
    expect(g.columnQtyTotals).toEqual({ "34": 4, "36": 2, "38": 6, "40": 2, XL: 3 });
    expect(g.totalPcs).toBe(17);
    expect(g.totalAmount).toBe(322 * 14 + 650 * 3);
  });

  it("prints logo, buyer / ship-to, transport, size columns, HSN summary, bank, QR and bill amount", () => {
    const html = renderToStaticMarkup(
      createElement(WholesaleSizeA4Template, {
        businessName: "M/S SHELL MODERN WEAR",
        address: "NARAYANGUDA, HYDERABAD-500029",
        mobile: "7702910143",
        gstNumber: "36ANZPP5354Q1ZP",
        logoUrl: "https://example.com/logo.png",
        invoiceNumber: "TI/26-27/859",
        invoiceDate: new Date(2026, 10, 20),
        customerName: "ARIHA (LINGERIE & NIGHT WEAR)",
        customerAddress: "2-4-43 MAHATMA GANDHI ROAD, SECUNDERABAD",
        shippingAddress: "GODOWN 7, BEGUM BAZAR, HYDERABAD",
        customerGSTIN: "36ADDPM3428Q1Z4",
        b2bDetails: { transporter_name: "LOCAL DELIVERY", vehicle_no: "TS09AB1234", lr_no: "LR-55", lr_date: "2026-11-20", customer_po_no: "00790" },
        taxType: "exclusive",
        // Sale Bill line totals on a GST-exclusive bill carry their GST.
        items: items.map((it) => ({ ...it, total: Math.round(it.total * 1.05 * 100) / 100 })),
        subtotal: 6458,
        taxableAmount: 6458,
        cgstAmount: 161.45,
        sgstAmount: 161.45,
        roundOff: -0.9,
        otherCharges: 1,
        grandTotal: 6781,
        bankDetails: { bank_name: "ICICI BANK", account_number: "194105500522", ifsc_code: "ICIC0001941" },
        qrCodeUrl: "data:image/png;base64,AAAA",
        upiId: "shell@icici",
        sizeColumnHints: ["28", "30", "32", "34", "36", "38", "40", "42", "XL"],
      }),
    );
    expect(html).toContain('data-testid="wsa4-logo"');
    expect(html).toContain("M/S SHELL MODERN WEAR");
    expect(html).toContain("GODOWN 7, BEGUM BAZAR, HYDERABAD");
    expect(html).not.toContain("Same as buyer");
    for (const v of ["LOCAL DELIVERY", "TS09AB1234", "LR-55", "20/11/2026", "00790"]) expect(html).toContain(v);
    // Two brands with different sizes: each brand row prints its own sizes (SONARI 34 … 40, KYANDO XL).
    for (const sz of ["34", "36", "38", "40", "XL"]) expect(html).toContain(`>${sz}</th>`);
    expect(html).not.toContain(">28</th>");
    expect(html).not.toContain(">42</th>");
    // HSN and Color in their own columns (Color right after the description, before HSN).
    expect(html).toContain(">HSN</th>");
    expect(html).toContain(">Color</th>");
    expect(html.indexOf(">Description of Goods</th>")).toBeLessThan(html.indexOf(">Color</th>"));
    expect(html.indexOf(">Color</th>")).toBeLessThan(html.indexOf(">HSN</th>"));
    expect(html).not.toContain("HSN 62121000");
    expect((html.match(/data-testid="wsa4-hsn-cell">62121000</g) || []).length).toBe(2);
    expect(html).toContain('data-testid="wsa4-hsn-cell">62082100<');
    expect(html).toMatch(/data-testid="wsa4-group"[^>]*>SONARI</);
    expect(html).toMatch(/data-testid="wsa4-group"[^>]*>KYANDO</);
    expect(html).toMatch(/>KIRTIKA \(D\)<\/td>/);
    expect(html).toMatch(/data-testid="wsa4-color">WHITE</);
    expect((html.match(/data-testid="wsa4-row"/g) || []).length).toBe(3);
    expect(html).toContain('data-testid="wsa4-hsn"');
    expect(html).toContain("ICICI BANK");
    expect(html).toContain("shell@icici");
    expect(html).toContain("6,781.00");
    expect(html).toContain("BILL AMOUNT");
    // Sale Bill "Charges" print as transport charges, before Round Off and the bill amount.
    const totals = html.slice(html.indexOf('data-testid="wsa4-totals"'));
    expect(totals).toContain("Add: Transport Charges");
    expect(totals.indexOf("Add: Transport Charges")).toBeLessThan(totals.indexOf("Round Off"));
    expect(totals.indexOf("Round Off")).toBeLessThan(totals.indexOf("BILL AMOUNT"));
  });

  it("no charges → no transport charges row; no brand → no group rows", () => {
    const html = renderToStaticMarkup(
      createElement(WholesaleSizeA4Template, {
        businessName: "KLEAR TRADING CO",
        address: "BHIWANDI",
        mobile: "7387426529",
        invoiceNumber: "INV/26-27/6",
        invoiceDate: new Date(2026, 10, 21),
        customerName: "SHOE WORLD (DOMBIVALI)",
        taxType: "inclusive",
        items: [
          line(1, "FWR MEN SLPPR GP 6081023", "OGREEN", "40", 1, 1712.74, { brand: "", hsn: "64039990", mrp: 2595 }),
          line(2, "FWR MEN SHOE GC 6245124", "CAMEL", "41", 1, 2500, { brand: "", hsn: "64051000", gstPercent: 18, mrp: 3995 }),
        ],
        grandTotal: 4212.74,
      }),
    );
    expect(html).not.toContain("Transport Charges");
    expect(html).not.toContain('data-testid="wsa4-group"');
    expect(html).toContain('data-testid="wsa4-hsn-cell">64039990<');
    expect(html).toContain('data-testid="wsa4-hsn-cell">64051000<');
    expect(html).toMatch(/data-testid="wsa4-color">OGREEN</);
  });

  it("size columns follow the shop's size group, first to last size sold", () => {
    const group = ["28", "30", "32", "34", "36", "M", "L", "XL", "2XL"];
    const sold = (sizes: string[]) => sizes.map((size, i) => line(i, "A", "B", size, 1, 10));
    expect(wholesaleSizeColumns(sold(["XL", "32", "34"]), group)).toEqual(["32", "34", "36", "M", "L", "XL"]);
    expect(wholesaleSizeColumns(sold(["L", "M"]), group)).toEqual(["M", "L"]);
    // A size outside the group: sizes on the bill only.
    expect(wholesaleSizeColumns(sold(["M", "FREE"]), group)).toEqual(expect.arrayContaining(["M", "FREE"]));
    expect(wholesaleSizeColumns(sold(["S", "M"]), null)).toEqual(["S", "M"]);
  });

  it("no ship-to → buyer's address, marked same as buyer; no transport → dashes", () => {
    const html = renderToStaticMarkup(
      createElement(WholesaleSizeA4Template, {
        businessName: "SHOP",
        address: "",
        mobile: "",
        invoiceNumber: "1",
        invoiceDate: new Date(2026, 10, 20),
        customerName: "BUYER",
        customerAddress: "MAIN ROAD",
        items: [line(1, "TEE", "RED", "M", 2, 100, { brand: "", hsn: "" })],
        grandTotal: 200,
        taxType: "no_gst",
      }),
    );
    expect(html).toContain("Same as buyer");
    expect(html).toContain("Bill of Supply");
    expect(html).not.toContain('data-testid="wsa4-hsn"');
    expect(html).not.toContain('data-testid="wsa4-group"');
  });

  it("GST-exclusive bill: rate and amount without GST, GST %, Disc % after Rate, GST in the totals, no Sub Total", () => {
    // Like the JINDAL bill: 5 pairs at ₹1,168.30 + 5% GST (line total 6,133.58), and a line with 10% off.
    const html = renderToStaticMarkup(
      createElement(WholesaleSizeA4Template, {
        businessName: "JINDAL TRADING COMPANY",
        address: "WADKI, PUNE",
        mobile: "9422005324",
        gstNumber: "27AAEFJ9507H1Z7",
        invoiceNumber: "INV/26-27/4",
        invoiceDate: new Date(2026, 10, 28),
        customerName: "CASH",
        taxType: "exclusive",
        items: [
          line(1, "RC 5001-LEATHER-RED CHEIF-CHAPPAL", "BROWN", "10", 5, 1168.3, { brand: "RED CHEIF", hsn: "", mrp: 0, total: 6133.58 }),
          line(2, "RC 7002-SANDAL", "BLACK", "9", 2, 1000, { brand: "RED CHEIF", hsn: "", mrp: 0, discountPercent: 10, total: 1890 }),
        ],
        subtotal: 7641.5,
        taxableAmount: 7641.5,
        cgstAmount: 191.04,
        sgstAmount: 191.04,
        roundOff: 0.42,
        grandTotal: 8024,
      }),
    );
    const rates = [...html.matchAll(/data-testid="wsa4-rate-cell">([^<]*)</g)].map((m) => m[1]);
    const discs = [...html.matchAll(/data-testid="wsa4-disc-cell">([^<]*)</g)].map((m) => m[1]);
    const amounts = [...html.matchAll(/data-testid="wsa4-amount-cell">([^<]*)</g)].map((m) => m[1]);
    const gst = [...html.matchAll(/data-testid="wsa4-gst-cell">([^<]*)</g)].map((m) => m[1]);
    expect(rates).toEqual(["1,168.30", "1,000.00"]);
    expect(discs).toEqual(["", "10%"]);
    expect(amounts).toEqual(["5,841.50", "1,800.00"]);
    expect(gst).toEqual(["5%", "5%"]);
    expect(html).not.toContain("1,226.72");
    // Disc % sits right after Rate.
    expect(html.indexOf(">Disc %</th>")).toBeGreaterThan(html.indexOf(">Rate</th>"));
    expect(html.indexOf(">Disc %</th>")).toBeLessThan(html.indexOf(">Amount ₹</th>"));
    // Items total is the value before GST; GST is added below.
    expect(html).toMatch(/data-testid="wsa4-total-row"[\s\S]*7,641.50/);
    const totals = html.slice(html.indexOf('data-testid="wsa4-totals"'));
    expect(totals).not.toContain("Sub Total");
    expect(totals).toContain("Taxable Value");
    expect(totals).toContain("191.04");
    expect(totals).toContain("8,024.00");
  });

  it("before-GST value only for exclusive bills", () => {
    expect(lineAmountBeforeGst(6133.58, 5, true)).toBe(5841.5);
    expect(lineAmountBeforeGst(6133.58, 5, false)).toBe(6133.58);
    expect(lineAmountBeforeGst(500, 0, true)).toBe(500);
  });

  it("sale order no, salesman and dispatch details (cartons, rolls, vehicle) in place of due date", () => {
    const html = renderToStaticMarkup(
      createElement(WholesaleSizeA4Template, {
        businessName: "JINDAL TRADING COMPANY",
        address: "PUNE",
        mobile: "1",
        invoiceNumber: "INV/26-27/1915",
        invoiceDate: new Date(2026, 11, 15),
        dueDate: new Date(2026, 11, 30),
        customerName: "SHOE WORLD",
        taxType: "exclusive",
        saleOrderNumber: "SO/26-27/41",
        orderSalesman: "RAHUL",
        dispatchDetails: { cartons: 3, rolls: 2, transporter_name: "VRL", vehicle_no: "MH12AB1234", lr_no: "778", lr_date: "2026-12-15" },
        items: [line(1, "DHL HEEL SOFT 4", "BLACK", "5", 2, 318.5, { brand: "DHL", hsn: "640220" })],
        grandTotal: 669,
      }),
    );
    expect(html).not.toContain("Due Date");
    expect(html).not.toContain("30/12/2026");
    expect(html).toContain('data-testid="wsa4-order-no">SO/26-27/41<');
    expect(html).toContain('data-testid="wsa4-salesman">RAHUL<');
    const strip = html.slice(html.indexOf('data-testid="wsa4-dispatch"'), html.indexOf("<table", html.indexOf('data-testid="wsa4-dispatch"')));
    for (const v of ["Cartons", ">3<", "Bundles", ">2<", "VRL", "MH12AB1234", "778 dt 15/12/2026"]) expect(strip).toContain(v);
    // MRP column always there; compact signatory box.
    expect(html).toContain(">MRP</th>");
    expect(html).toContain('data-testid="wsa4-sign"');
    expect((html.match(/data-testid="wsa4-page"/g) || []).length).toBe(1);
  });

  it("GST summary lists nil-rated HSNs so it adds up to the taxable value", () => {
    const html = renderToStaticMarkup(
      createElement(WholesaleSizeA4Template, {
        businessName: "S",
        address: "",
        mobile: "",
        invoiceNumber: "1",
        invoiceDate: new Date(2026, 11, 15),
        customerName: "B",
        taxType: "exclusive",
        items: [
          line(1, "HEEL", "BLACK", "5", 16, 318.5, { brand: "DHL", hsn: "640220", total: 318.5 * 16 * 1.05 }),
          line(2, "ORTHO", "BROWN", "7", 4, 325, { brand: "DHL", hsn: "640399", gstPercent: 0, total: 1300 }),
        ],
        taxableAmount: 5096 + 1300,
        cgstAmount: 127.4,
        sgstAmount: 127.4,
        grandTotal: 6650.8,
      }),
    );
    expect(html).toContain('data-testid="wsa4-hsn-nil"');
    const gst = html.slice(html.indexOf('data-testid="wsa4-hsn"'));
    expect(gst).toContain("640399");
    expect(gst).toContain("6,396.00");
    expect(gst).toContain("254.80");
    expect(html).toContain('data-testid="wsa4-tax-words"');
  });

  it("long bill: every page has the header and page no, earlier pages carry forward, last page the totals", () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      line(i + 1, `ARTICLE ${1000 + i}`, i % 2 ? "BLACK" : "BROWN", String(6 + (i % 5)), 2, 300 + i, { brand: i < 30 ? "DHL" : "RED CHIEF", hsn: "640220" }),
    );
    const html = renderToStaticMarkup(
      createElement(WholesaleSizeA4Template, {
        businessName: "JINDAL TRADING COMPANY",
        address: "PUNE",
        mobile: "1",
        invoiceNumber: "INV/9",
        invoiceDate: new Date(2026, 11, 15),
        customerName: "SHOE WORLD",
        taxType: "inclusive",
        items: many,
        grandTotal: many.reduce((s, it) => s + it.total, 0),
      }),
    );
    const pages = html.split('data-testid="wsa4-page"').slice(1);
    expect(pages.length).toBeGreaterThan(1);
    pages.forEach((p, i) => {
      expect(p).toContain("JINDAL TRADING COMPANY");
      expect(p).toContain("SHOE WORLD");
      expect(p).toContain(">Description of Goods</th>");
      expect(p).toContain(`Page ${i + 1} of ${pages.length}`);
      const last = i === pages.length - 1;
      expect(p.includes('data-testid="wsa4-cf-row"')).toBe(!last);
      expect(p.includes('data-testid="wsa4-totals"')).toBe(last);
    });
    // Every product printed once; a page that starts inside a brand repeats it (contd.).
    expect((html.match(/data-testid="wsa4-row"/g) || []).length).toBe(60);
    expect(html).toContain("(contd.)");
  });

  it("landscape: A4 landscape page, Color always, MRP before HSN, dispatch beside invoice details", () => {
    const html = renderToStaticMarkup(
      createElement(WholesaleSizeA4Template, {
        businessName: "JINDAL TRADING COMPANY",
        address: "PUNE",
        mobile: "1",
        invoiceNumber: "INV/10",
        invoiceDate: new Date(2026, 11, 16),
        customerName: "SHOE WORLD",
        taxType: "inclusive",
        dispatchDetails: { cartons: 4, transporter_name: "VRL", vehicle_no: "MH12AB1" },
        items: items.map((it) => ({ ...it, color: "" })),
        grandTotal: items.reduce((s, it) => s + it.total, 0),
        landscape: true,
      }),
    );
    expect(html).toContain("size: A4 landscape");
    expect(html).toContain("wsa4-landscape-page");
    const head = html.slice(html.indexOf(">Description of Goods</th>"));
    const order = ["Color", "MRP", "HSN", "GST %", "Pcs", "Rate"].map((h) => head.indexOf(`>${h}</th>`));
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    const row = html.slice(html.indexOf('data-testid="wsa4-row"'));
    expect(row.indexOf("wsa4-mrp-cell")).toBeLessThan(row.indexOf("wsa4-hsn-cell"));
    // No dispatch strip: the details sit in a column beside the invoice details.
    expect(html).toContain("VRL");
    expect(html).toContain("MH12AB1");
  });

  it("landscape: packed cartons / bundles as boxed counts, packing note printed", () => {
    const html = renderToStaticMarkup(
      createElement(WholesaleSizeA4Template, {
        businessName: "X", address: "", mobile: "", invoiceNumber: "INV/26-27/1928", invoiceDate: new Date(2026, 11, 17),
        customerName: "INFINITY FOOTCARE", items, grandTotal: 1, landscape: true,
        dispatchDetails: { cartons: 3, rolls: 2, transporter_name: "VRL", packing_note: "FRAGILE" } as never,
      }),
    );
    const counts = html.slice(html.indexOf('data-testid="wsa4-packing-counts"'), html.indexOf("<table", html.indexOf('data-testid="wsa4-packing-counts"')));
    for (const v of ["Cartons", ">3<", "Bundles", ">2<"]) expect(counts).toContain(v);
    expect(html).toContain("Packing &amp; Dispatch");
    expect(html).toContain('data-testid="wsa4-packing-note">FRAGILE<');
  });

  it("portrait stays as before: MRP after Pcs, A4 portrait", () => {
    const html = renderToStaticMarkup(
      createElement(WholesaleSizeA4Template, {
        businessName: "X", address: "", mobile: "", invoiceNumber: "1", invoiceDate: new Date(2026, 11, 16),
        customerName: "Y", items, grandTotal: 1,
      }),
    );
    expect(html).toContain("size: A4 portrait");
    const head = html.slice(html.indexOf(">Description of Goods</th>"));
    expect(head.indexOf(">HSN</th>")).toBeLessThan(head.indexOf(">MRP</th>"));
    expect(head.indexOf(">Pcs</th>")).toBeLessThan(head.indexOf(">MRP</th>"));
  });

  describe("brands with different size groups", () => {
    const shoe = (particulars: string, brand: string, size: string, qty: number) =>
      line(0, particulars, "NAVY", size, qty, 900, { brand, hsn: "64041990", mrp: 1499 });
    const shoes = [
      shoe("CAMPUS-ROCKEE PRO", "CAMPUS", "6", 1),
      shoe("CAMPUS-ROCKEE PRO", "CAMPUS", "9", 2),
      shoe("CAMPUS-SLAY", "CAMPUS", "10", 1),
      shoe("BINGO VELCRO", "BINGO", "12", 2),
      shoe("BINGO VELCRO", "BINGO", "1", 1),
      shoe("BINGO KIDS", "BINGO", "3", 4),
    ];
    const groupsOfShop = [["6", "7", "8", "9", "10"], ["11", "12", "13", "1"], ["1", "2", "3", "4", "5"], ["11", "12", "13", "1", "2", "3", "4", "5"]];

    it("gives each brand its own size group columns", () => {
      const cols = wholesaleBrandSizeColumns(shoes, null, groupsOfShop);
      expect(cols?.get("CAMPUS")).toEqual(["6", "7", "8", "9", "10"]);
      expect(cols?.get("BINGO")).toEqual(["12", "13", "1", "2", "3"]);
    });

    it("keeps one size header when every brand prints the same sizes", () => {
      const same = shoes.filter((s) => s.brand === "CAMPUS").concat([shoe("LIFTO", "LIFTO", "7", 1)]);
      expect(wholesaleBrandSizeColumns(same, null, groupsOfShop)).toBeNull();
      expect(wholesaleBrandSizeColumns(shoes.filter((s) => s.brand === "CAMPUS"), null, groupsOfShop)).toBeNull();
    });

    for (const landscape of [false, true]) {
      it(`prints sizes on each brand row and fills them per brand (${landscape ? "landscape" : "portrait"})`, () => {
        const html = renderToStaticMarkup(
          createElement(WholesaleSizeA4Template, {
            businessName: "DEEJAY & SONS",
            invoiceNumber: "INV/26-27/6",
            invoiceDate: new Date(2026, 11, 18),
            customerName: "SHOE KINGS",
            items: shoes,
            grandTotal: 9900,
            sizeGroupHints: groupsOfShop,
            landscape,
          }),
        );
        const brandSizes = [...html.matchAll(/data-testid="wsa4-brand-size"[^>]*>([^<]*)<\/th>/g)].map((m) => m[1]);
        expect(brandSizes).toEqual(["6", "7", "8", "9", "10", "12", "13", "1", "2", "3"]);
        expect(html).toContain("sizes on brand row");
        // BINGO KIDS: 4 pcs of size 3 sit in the 5th size column, under BINGO's "3".
        const row = html.split('data-testid="wsa4-row"').find((r) => r.includes("BINGO KIDS"))!;
        const sizeCells = [...row.matchAll(/font-weight:700">([^<]*)<\/td>/g)].map((m) => m[1]);
        expect(sizeCells.slice(0, 5)).toEqual(["", "", "", "", "4"]);
      });
    }
  });
});

