import { describe, expect, it } from "vitest";
import {
  articleLines,
  barcodeNote,
  buildGridCells,
  buildPhonePurchasePayload,
  compareSizes,
  copyColourQtyToAll,
  emptyBill,
  emptyForm,
  formOfArticle,
  groupArticleRows,
  isSameInvoiceError,
  NO_SIZE,
  phoneBillTotals,
  phoneDraftKey,
  readPhoneDraft,
  readPhonePurchaseSettings,
  validateArticle,
  validateBill,
  writePhoneDraft,
  type BillArticle,
  type GridCell,
  type PurchaseProduct,
  type PurchaseVariant,
} from "./phonePurchase";
import { isFieldSalesPurchaseOn } from "./fieldSalesPurchaseSetting";
import { filterSuppliers } from "@/components/mobile/purchase/PurchaseSupplierField";

const settings = readPhonePurchaseSettings({ purchase_settings: { default_tax_rate: 5 } });
const product = (o: Partial<PurchaseProduct> = {}) =>
  ({ id: "p1", product_name: "PFG07", brand: "RELAXO", category: "SHOES", style: null, hsn_code: "6404", gst_per: 5, uom: "PAIR", size_group_id: null, ...o }) as PurchaseProduct;
const variant = (o: Partial<PurchaseVariant> = {}) =>
  ({ id: "v1", product_id: "p1", size: "6", color: "BLACK", barcode: "1001", barcode_source: null, pur_price: 300, sale_price: 450, mrp: 599, stock_qty: 4, created_at: "2026-12-01", ...o }) as PurchaseVariant;
const cell = (o: Partial<GridCell> = {}): GridCell => ({ color: "", size: "6", qty: 1, barcode: "", variantId: null, existingBarcode: "", stock: 0, ...o });
const article = (o: Partial<BillArticle> = {}): BillArticle => ({
  key: "a1", product: null, identity: null, rates: null,
  form: { ...emptyForm(settings), productName: "JOGGER", pur: "200", sale: "350" },
  groupIds: [], colors: [], extraSizes: [], sizeRates: false, companyBarcode: false, cells: [cell()], ...o,
});

describe("search lines", () => {
  it("one line per article, a different buy rate or MRP is its own line, newest first", () => {
    const rows = groupArticleRows(
      [product()],
      [variant(), variant({ id: "v2", size: "7" }), variant({ id: "v3", size: "7", pur_price: 320, created_at: "2026-12-20" })],
    );
    expect(rows.map((r) => [r.rates.pur, r.sizes, r.stock])).toEqual([[320, ["7"], 4], [300, ["6", "7"], 8]]);
  });
  it("two products of one article at the same rates are one line; another brand is not", () => {
    const rows = groupArticleRows(
      [product(), product({ id: "p2" }), product({ id: "p3", brand: "BATA" })],
      [variant(), variant({ id: "v2", product_id: "p2", size: "7" }), variant({ id: "v3", product_id: "p3" })],
    );
    expect(rows.map((r) => [r.product.brand, r.sizes])).toEqual([["RELAXO", ["6", "7"]], ["BATA", ["6"]]]);
  });
  it("a product without sizes yet can still be bought", () => {
    expect(groupArticleRows([product({ default_pur_price: 90 } as Partial<PurchaseProduct>)], [])[0].rates.pur).toBe(90);
  });
  it("sizes run 6, 7, 10 and S, M, XL", () => {
    expect(["10", "6", "XL", "7", "S", "M"].sort(compareSizes)).toEqual(["6", "7", "10", "S", "M", "XL"]);
  });
});

describe("size boxes", () => {
  const lots = [variant({ stock_qty: 2 }), variant({ id: "v9", pur_price: 320, stock_qty: 5 })];
  it("shows the stock of every price lot and books on the lot at the tapped rates", () => {
    const [c] = buildGridCells(["BLACK"], ["6"], lots, { pur: 300, sale: 450, mrp: 599 });
    expect([c.stock, c.variantId]).toEqual([7, "v1"]);
  });
  it("keeps the typed qty when a size or colour is added", () => {
    const first = buildGridCells(["BLACK"], ["6"], lots, null).map((c) => ({ ...c, qty: 3 }));
    const next = buildGridCells(["BLACK", "RED"], ["6", "7"], lots, null, first);
    expect(next.map((c) => `${c.color}${c.size}:${c.qty}`)).toEqual(["BLACK6:3", "BLACK7:0", "RED6:0", "RED7:0"]);
    expect(copyColourQtyToAll(next, "BLACK").map((c) => c.qty)).toEqual([3, 0, 3, 0]);
  });
  it("a product without sizes has one box", () => {
    expect(buildGridCells([], [], [], null).map((c) => c.size)).toEqual([NO_SIZE]);
  });
});

describe("rates, checks and barcodes", () => {
  it("line discount and own rates per size", () => {
    const a = article({ sizeRates: true, cells: [cell({ qty: 2 }), cell({ size: "7", qty: 1, pur: "250" })] });
    a.form.disc = "10";
    expect(articleLines(a).map((l) => l.lineTotal)).toEqual([360, 225]);
    // The switch off again: the article's rate counts.
    expect(articleLines({ ...a, sizeRates: false })[1].pur).toBe(200);
  });
  it("supplier brand discount is the default when the product has none", () => {
    expect(formOfArticle(product(), { pur: 300, sale: 450, mrp: 0 }, settings, 12).disc).toBe("12");
  });
  it("names what is missing", () => {
    expect(validateArticle(article({ cells: [cell({ qty: 0 })] }), settings)).toBe("Type a qty for at least one size");
    expect(validateArticle(article({ form: { ...article().form, sale: "" } }), settings)).toBe("Type the sale price");
    expect(validateArticle(article({ form: { ...article().form, mrp: "300" } }), settings)).toBe("MRP is less than the sale price");
    expect(validateArticle(article(), settings)).toBeNull();
    expect(validateBill(emptyBill("2027-01-01"))).toBe("Pick the supplier");
  });
  it("scan mode and company barcode goods need every new size scanned", () => {
    const scan = readPhonePurchaseSettings({ purchase_settings: { barcode_mode: "scan" } });
    expect(validateArticle(article(), scan)).toBe("Scan the barcode of size 6");
    expect(validateArticle(article({ companyBarcode: true }), settings)).toBe("Scan the barcode of size 6");
    expect(validateArticle(article({ companyBarcode: true, cells: [cell({ barcode: "8901234567894" })] }), settings)).toBeNull();
    expect(validateArticle(article({ cells: [cell({ barcode: "11" }), cell({ size: "7", barcode: "11" })] }), settings)).toBe("The same barcode is on two sizes");
  });
  it("tells what the shop's setting does to the barcodes", () => {
    const same = readPhonePurchaseSettings({ purchase_settings: { same_barcode_series: true } });
    expect(barcodeNote(same, false, false)).toContain("keep their barcode");
    expect(barcodeNote(settings, false, false)).toContain("New barcodes are made");
  });
});

describe("what is sent at Save", () => {
  const bill = {
    ...emptyBill("2027-01-01"),
    supplierId: "s1",
    supplierName: "RELAXO FOOTWEAR",
    articles: [
      article({ colors: ["RED"], cells: [cell({ color: "RED", qty: 2 }), cell({ color: "RED", size: "7", qty: 0 })] }),
      article({ key: "a2", product: product(), form: { ...article().form, pur: "100" }, cells: [cell({ qty: 10, variantId: "v1" })] }),
    ],
  };
  it("new product once, a line for every size with a qty, GST and net like the computer", () => {
    const p = buildPhonePurchasePayload(bill, settings, "2027-01-01T05:00:00.000Z");
    expect(p.p_products).toHaveLength(1);
    expect(p.p_products[0]).toMatchObject({ key: "a1", product_name: "JOGGER", color: "RED", pur_price: 200 });
    expect(p.p_items).toHaveLength(2);
    expect(p.p_items[0]).toMatchObject({ product_key: "a1", variant_id: null, size: "6", color: "RED", qty: 2, line_total: 400 });
    expect(p.p_items[1]).toMatchObject({ product_id: "p1", variant_id: "v1", qty: 10, line_total: 1000 });
    expect(p.p_bill).toMatchObject({ gross_amount: 1400, gst_amount: 70, net_amount: 1470, bill_entry_at: "2027-01-01T05:00:00.000Z", allow_same_invoice: false });
  });
  it("a DC purchase has no GST", () => {
    const dc = { ...bill, isDc: true };
    expect(phoneBillTotals(dc, settings).netAmount).toBe(1400);
    expect(buildPhonePurchasePayload(dc, settings, "x").p_items.every((i) => i.gst_per === 0)).toBe(true);
  });
  it("knows the database's answer for a supplier bill already saved", () => {
    expect(isSameInvoiceError({ hint: "same_supplier_invoice", message: "" })).toBe(true);
    expect(isSameInvoiceError(new Error("Failed to fetch"))).toBe(false);
  });
});

describe("draft on the phone", () => {
  it("comes back with the same bill time; an empty bill leaves nothing", () => {
    const map = new Map<string, string>();
    const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) };
    const key = phoneDraftKey("o", "u");
    writePhoneDraft(storage, key, { bill: { ...emptyBill("2027-01-01"), supplierId: "s1" }, entryAt: "t", savedAt: 1 });
    expect(readPhoneDraft(storage, key)?.entryAt).toBe("t");
    writePhoneDraft(storage, key, { bill: emptyBill("2027-01-01"), entryAt: null, savedAt: 2 });
    expect(map.size).toBe(0);
    map.set(key, "{broken");
    expect(readPhoneDraft(storage, key)).toBeNull();
  });
});

describe("suppliers and right", () => {
  const all = [
    { id: "1", supplier_name: "BATA INDIA", phone: "98200 11111" },
    { id: "2", supplier_name: "RELAXO", phone: null },
    { id: "3", supplier_name: "ALL RELAXO AGENCY", phone: null },
  ];
  it("last used first; typed name or mobile filters", () => {
    expect(filterSuppliers(all, "", ["2"]).map((s) => s.id)).toEqual(["2", "3", "1"]);
    expect(filterSuppliers(all, "relax", []).map((s) => s.id)).toEqual(["2", "3"]);
    expect(filterSuppliers(all, "9820011", []).map((s) => s.id)).toEqual(["1"]);
  });
  it("is off until the owner turns it on", () => {
    expect(isFieldSalesPurchaseOn({})).toBe(false);
    expect(isFieldSalesPurchaseOn({ field_sales_purchase_entry: true })).toBe(true);
  });
});
