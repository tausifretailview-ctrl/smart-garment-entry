/**
 * Purchase entry on the phone: Field Sales app (salesmen given the right) and owner app.
 *
 * Tausif, 1 Jan 2027: give the right from Settings → Sale; existing suppliers in a drop-down,
 * product search, size-wise qty with stock, the shop's Purchase settings of the computer, proper
 * barcode series, and 2-3 users saving at the same time.
 *
 * Nothing is written while the bill is typed. One database function, save_phone_purchase
 * (SQL 246), saves new products, new sizes, their barcodes and the bill together or not at all;
 * it also decides which sizes keep their barcode (Settings → Purchase). This file holds the
 * bill's shape, the size grid, the totals (same maths as the computer's Purchase Bill) and the
 * calls.
 */
import { supabase } from "@/integrations/supabase/client";
import { rpcClient } from "@/lib/data/supabaseRpcClient";
import { fetchAllRows, fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { buildProductTextOrFilter, expandProductSearchTerms } from "@/utils/productSearch";
import { expandBarcodeScanCandidates } from "@/utils/barcodeScanResolve";
import { computePurchaseBillTotals, computePurchaseLineSubTotal } from "@/utils/excelImportUtils";
import { productPurchaseDiscountPercent } from "@/utils/purchaseProductDiscount";
import { isSizeGridBrandBarcodeEnabled, isUniversalBrandBarcode } from "@/utils/sizeGridBrandBarcode";
import { isPerPieceBarcodeEnabled } from "@/utils/purchasePerPieceBarcode";
import { resolveGarmentGstForLine, type GarmentGstRuleSettings } from "@/utils/gstRules";
import { readBarcodeMode, readSameBarcodeSeries, type BarcodeMode } from "@/lib/noBarcodeMode";

/** Size of a product without sizes (same as the computer). */
export const NO_SIZE = "None";

// ---------------------------------------------------------------------------------- settings

export type PhonePurchaseSettings = {
  barcodeMode: BarcodeMode;
  sameBarcodeSeries: boolean;
  /** Branded goods: a new size must be scanned. */
  scanNewBrandSizes: boolean;
  perPieceBarcode: boolean;
  showMrp: boolean;
  defaultGst: number;
  defaultUom: string;
  discountAfterGst: boolean;
  garment: GarmentGstRuleSettings;
  /** Phone shops (IMEI per unit): those items are bought on the computer. */
  imeiShop: boolean;
};

type SettingsLike =
  | { purchase_settings?: unknown; product_settings?: unknown; sale_settings?: unknown; bill_barcode_settings?: unknown }
  | null
  | undefined;

/** The shop's Settings → Purchase, as the computer reads them. */
export function readPhonePurchaseSettings(settings: SettingsLike): PhonePurchaseSettings {
  const p = ((settings?.purchase_settings ?? {}) || {}) as Record<string, unknown>;
  const mobileErp = (
    settings?.product_settings as { mobile_erp?: { enabled?: boolean; imei_scan_enforcement?: boolean } } | null | undefined
  )?.mobile_erp;
  return {
    barcodeMode: readBarcodeMode(settings),
    sameBarcodeSeries: readSameBarcodeSeries(settings),
    scanNewBrandSizes: isSizeGridBrandBarcodeEnabled(p),
    perPieceBarcode: isPerPieceBarcodeEnabled(p),
    showMrp: p.show_mrp === true,
    defaultGst: Number(p.default_tax_rate) || 0,
    defaultUom: String(p.default_uom || "") || "NOS",
    discountAfterGst: p.discount_after_gst === true,
    garment: {
      garment_gst_rule_enabled: p.garment_gst_rule_enabled === true,
      garment_gst_threshold: p.garment_gst_threshold as number | undefined,
      garment_gst_below_rate: p.garment_gst_below_rate as number | undefined,
    },
    imeiShop: mobileErp?.enabled === true && mobileErp.imei_scan_enforcement !== false,
  };
}

// ---------------------------------------------------------------------------------- products

export type PurchaseProduct = {
  id: string;
  product_name: string;
  brand: string | null;
  category: string | null;
  style: string | null;
  color: string | null;
  hsn_code: string | null;
  uom: string | null;
  gst_per: number | null;
  purchase_gst_percent: number | null;
  size_group_id: string | null;
  default_pur_price: number | string | null;
  default_sale_price: number | string | null;
  purchase_discount_type: string | null;
  purchase_discount_value: number | null;
  requires_imei: boolean | null;
};

export type PurchaseVariant = {
  id: string;
  product_id: string;
  size: string | null;
  color: string | null;
  barcode: string | null;
  barcode_source: string | null;
  stock_qty: number | null;
  pur_price: number | string | null;
  sale_price: number | string | null;
  mrp: number | string | null;
  created_at: string | null;
};

const PRODUCT_SELECT =
  "id, product_name, brand, category, style, color, hsn_code, uom, gst_per, purchase_gst_percent, size_group_id, default_pur_price, default_sale_price, purchase_discount_type, purchase_discount_value, requires_imei";
const VARIANT_SELECT =
  "id, product_id, size, color, barcode, barcode_source, stock_qty, pur_price, sale_price, mrp, created_at";

export type Rates = { pur: number; sale: number; mrp: number };

/** One line of the product search: an article at one rate. */
export type ArticleRow = {
  key: string;
  identity: string;
  product: PurchaseProduct;
  rates: Rates;
  sizes: string[];
  colors: string[];
  stock: number;
};

export const norm = (v: string | null | undefined): string => String(v ?? "").trim().toUpperCase();
const num = (v: unknown): number => Number(v) || 0;

export const articleIdentity = (p: Pick<PurchaseProduct, "product_name" | "brand" | "category" | "style">): string =>
  [p.product_name, p.brand, p.category, p.style].map(norm).join("|");

const ratesOf = (v: PurchaseVariant, p: PurchaseProduct | undefined): Rates => ({
  pur: num(v.pur_price) || num(p?.default_pur_price),
  sale: num(v.sale_price) || num(p?.default_sale_price),
  mrp: num(v.mrp),
});
const ratesKey = (r: Rates) => `${r.mrp}|${r.sale}|${r.pur}`;

/** 6, 7, 10, 28, M, XL … numbers first in number order, then letter sizes S → XXXL, then the rest. */
const LETTER_SIZES = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "XXXL", "3XL", "4XL", "5XL", "6XL"];
export function compareSizes(a: string, b: string): number {
  const na = parseFloat(a);
  const nb = parseFloat(b);
  const aNum = /^\d/.test(a) && Number.isFinite(na) && !LETTER_SIZES.includes(norm(a));
  const bNum = /^\d/.test(b) && Number.isFinite(nb) && !LETTER_SIZES.includes(norm(b));
  if (aNum && bNum) return na - nb || a.localeCompare(b);
  if (aNum !== bNum) return aNum ? -1 : 1;
  const la = LETTER_SIZES.indexOf(norm(a));
  const lb = LETTER_SIZES.indexOf(norm(b));
  if (la >= 0 && lb >= 0) return la - lb;
  if (la >= 0 !== lb >= 0) return la >= 0 ? -1 : 1;
  return a.localeCompare(b);
}

function pushUnique(list: string[], raw: string | null | undefined) {
  const v = String(raw ?? "").trim();
  if (v && !list.some((x) => norm(x) === norm(v))) list.push(v);
}

/**
 * Search result lines. Same rule as the computer (31 Dec 2026, RELAXO PFG07): one line per
 * article, and a different MRP, sale price or buy rate is a line of its own. Newest rates of an
 * article first, so the last purchase is on top.
 */
export function groupArticleRows(products: PurchaseProduct[], variants: PurchaseVariant[]): ArticleRow[] {
  const byId = new Map(products.map((p) => [p.id, p]));
  const rows = new Map<string, ArticleRow & { newest: string }>();
  const withVariants = new Set<string>();
  for (const v of variants) {
    const p = byId.get(v.product_id);
    if (!p) continue;
    withVariants.add(p.id);
    const rates = ratesOf(v, p);
    const identity = articleIdentity(p);
    const key = `${identity}#${ratesKey(rates)}`;
    let row = rows.get(key);
    if (!row) {
      row = { key, identity, product: p, rates, sizes: [], colors: [], stock: 0, newest: "" };
      rows.set(key, row);
    }
    row.stock += num(v.stock_qty);
    if (norm(v.size) !== norm(NO_SIZE)) pushUnique(row.sizes, v.size);
    pushUnique(row.colors, v.color);
    if ((v.created_at || "") > row.newest) row.newest = v.created_at || "";
  }
  // A product saved without any size yet.
  for (const p of products) {
    if (withVariants.has(p.id)) continue;
    const identity = articleIdentity(p);
    const rates = { pur: num(p.default_pur_price), sale: num(p.default_sale_price), mrp: 0 };
    const key = `${identity}#${ratesKey(rates)}`;
    if (!rows.has(key)) rows.set(key, { key, identity, product: p, rates, sizes: [], colors: [], stock: 0, newest: "" });
  }
  // Articles in the order found (best match first); their rates newest first.
  const order = new Map<string, number>();
  for (const p of products) {
    const id = articleIdentity(p);
    if (!order.has(id)) order.set(id, order.size);
  }
  return [...rows.values()]
    .sort(
      (a, b) =>
        (order.get(a.identity) ?? 0) - (order.get(b.identity) ?? 0) || b.newest.localeCompare(a.newest) || b.stock - a.stock,
    )
    .map(({ newest: _newest, ...row }) => ({ ...row, sizes: [...row.sizes].sort(compareSizes) }));
}

// ---------------------------------------------------------------------------------- size grid

/** One colour + size box. */
export type GridCell = {
  color: string;
  size: string;
  qty: number;
  /** Barcode scanned for it (scan mode / company barcode). */
  barcode: string;
  /** The stock row the shop has for it; null = a new size. */
  variantId: string | null;
  existingBarcode: string;
  stock: number;
  /** Own rates of this size (sizes at different rates). Blank = the article's rate. */
  pur?: string;
  sale?: string;
  mrp?: string;
};

export const cellKey = (color: string, size: string) => `${norm(color)}\u0000${norm(size)}`;

/** Sizes in the order of the picked size groups, each once. */
export function sizesOfGroups(groups: Array<{ sizes: unknown }>): string[] {
  const out: string[] = [];
  for (const g of groups) {
    const list = Array.isArray(g.sizes) ? g.sizes : typeof g.sizes === "string" ? g.sizes.split(",") : [];
    for (const raw of list) pushUnique(out, String(raw ?? ""));
  }
  return out;
}

/**
 * The grid for the colours × sizes. Typed qty, rates and barcodes in `prev` are kept. Stock is
 * the size's stock in the shop over all its price lots; the row the line goes on is the one at
 * these rates (newest first), else the one with most stock.
 */
export function buildGridCells(
  colors: string[],
  sizes: string[],
  existing: PurchaseVariant[],
  rates: Rates | null,
  prev: GridCell[] = [],
): GridCell[] {
  const colorList = colors.length ? colors : [""];
  const sizeList = sizes.length ? sizes : [NO_SIZE];
  const prevByKey = new Map(prev.map((c) => [cellKey(c.color, c.size), c]));
  const byKey = new Map<string, PurchaseVariant[]>();
  for (const v of existing) {
    const key = cellKey(v.color || "", v.size || NO_SIZE);
    const list = byKey.get(key);
    if (list) list.push(v);
    else byKey.set(key, [v]);
  }
  const atRates = (v: PurchaseVariant) =>
    rates != null && num(v.sale_price) === rates.sale && num(v.mrp) === rates.mrp && num(v.pur_price) === rates.pur;
  const cells: GridCell[] = [];
  for (const color of colorList) {
    for (const size of sizeList) {
      const key = cellKey(color, size);
      const old = prevByKey.get(key);
      const lots = [...(byKey.get(key) ?? [])].sort(
        (a, b) =>
          Number(atRates(b)) - Number(atRates(a)) ||
          num(b.stock_qty) - num(a.stock_qty) ||
          (b.created_at || "").localeCompare(a.created_at || ""),
      );
      cells.push({
        color,
        size,
        qty: old?.qty ?? 0,
        barcode: old?.barcode ?? "",
        pur: old?.pur,
        sale: old?.sale,
        mrp: old?.mrp,
        variantId: lots[0]?.id ?? null,
        existingBarcode: (lots[0]?.barcode || "").trim(),
        stock: lots.reduce((s, v) => s + num(v.stock_qty), 0),
      });
    }
  }
  return cells;
}

/** Copy one colour's qty to every other colour (wholesale sets: same size ratio per colour). */
export function copyColourQtyToAll(cells: GridCell[], fromColor: string): GridCell[] {
  const bySize = new Map<string, number>();
  for (const c of cells) if (norm(c.color) === norm(fromColor)) bySize.set(norm(c.size), c.qty);
  return cells.map((c) => (bySize.has(norm(c.size)) ? { ...c, qty: bySize.get(norm(c.size)) ?? c.qty } : c));
}

// ---------------------------------------------------------------------------------- an article on the bill

export type ArticleForm = {
  productName: string;
  brand: string;
  category: string;
  style: string;
  hsnCode: string;
  gst: number;
  uom: string;
  pur: string;
  sale: string;
  mrp: string;
  /** Line discount %. */
  disc: string;
};

/** One product on the bill with its sizes. Kept whole so it can be opened again and changed. */
export type BillArticle = {
  key: string;
  /** The shop's product; null = a new product, made when the bill is saved. */
  product: PurchaseProduct | null;
  identity: string | null;
  rates: Rates | null;
  form: ArticleForm;
  groupIds: string[];
  colors: string[];
  extraSizes: string[];
  sizeRates: boolean;
  companyBarcode: boolean;
  cells: GridCell[];
};

export const emptyForm = (s: PhonePurchaseSettings): ArticleForm => ({
  productName: "",
  brand: "",
  category: "",
  style: "",
  hsnCode: "",
  gst: s.defaultGst,
  uom: s.defaultUom,
  pur: "",
  sale: "",
  mrp: "",
  disc: "",
});

const money = (n: number) => (n > 0 ? String(Math.round(n * 100) / 100) : "");

/** The form an old article opens with: the rates of the line that was tapped. */
export function formOfArticle(p: PurchaseProduct, rates: Rates, s: PhonePurchaseSettings, supplierBrandDisc?: number | null): ArticleForm {
  const disc = productPurchaseDiscountPercent(p, rates.pur) || Number(supplierBrandDisc) || 0;
  return {
    productName: p.product_name,
    brand: p.brand || "",
    category: p.category || "",
    style: p.style || "",
    hsnCode: p.hsn_code || "",
    gst: Number(p.purchase_gst_percent ?? p.gst_per ?? s.defaultGst) || 0,
    uom: p.uom || "NOS",
    pur: money(rates.pur),
    sale: money(rates.sale),
    mrp: money(rates.mrp),
    disc: disc > 0 ? String(disc) : "",
  };
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const clampDisc = (v: unknown) => Math.min(100, Math.max(0, num(v)));

export type PurchaseLine = {
  article: BillArticle;
  cell: GridCell;
  qty: number;
  pur: number;
  sale: number;
  mrp: number;
  lineTotal: number;
};

export function cellRates(article: Pick<BillArticle, "form" | "sizeRates">, cell: GridCell): Rates {
  const own = article.sizeRates;
  const pick = (a: string | undefined, b: string) => num(own && String(a ?? "").trim() !== "" ? a : b);
  return { pur: pick(cell.pur, article.form.pur), sale: pick(cell.sale, article.form.sale), mrp: pick(cell.mrp, article.form.mrp) };
}

/** The bill lines of one article: every box with a qty. */
export function articleLines(article: BillArticle): PurchaseLine[] {
  const disc = clampDisc(article.form.disc);
  return article.cells
    .filter((c) => c.qty > 0)
    .map((cell) => {
      const r = cellRates(article, cell);
      const sub = computePurchaseLineSubTotal({ qty: cell.qty, pur_price: r.pur, uom: article.form.uom, size: cell.size });
      return { article, cell, qty: cell.qty, ...r, lineTotal: round2(sub * (1 - disc / 100)) };
    });
}

export const articleQty = (a: Pick<BillArticle, "cells">): number => a.cells.reduce((s, c) => s + (c.qty || 0), 0);

export function describeCell(c: Pick<GridCell, "color" | "size">): string {
  const parts = [c.color, c.size && norm(c.size) !== norm(NO_SIZE) ? `size ${c.size}` : ""].filter(Boolean);
  return parts.join(" ") || "this item";
}

/** The product has company (EAN) codes on any of its sizes. */
export function isCompanyCoded(existing: PurchaseVariant[]): boolean {
  return existing.some((v) => isUniversalBrandBarcode(v.barcode, v.barcode_source));
}

/** A new size of this article needs its barcode scanned before it goes on the bill. */
export function newSizeNeedsScan(s: PhonePurchaseSettings, article: Pick<BillArticle, "companyBarcode">, companyCoded: boolean): boolean {
  if (s.barcodeMode === "none") return false;
  return s.barcodeMode === "scan" || article.companyBarcode || (s.scanNewBrandSizes && companyCoded);
}

/** What is wrong with an article, or null. */
export function validateArticle(article: BillArticle, s: PhonePurchaseSettings, companyCoded = false): string | null {
  if (!article.form.productName.trim()) return "Type the product name";
  const lines = articleLines(article);
  if (lines.length === 0) return "Type a qty for at least one size";
  for (const l of lines) {
    const where = lines.length > 1 && article.sizeRates ? ` for ${describeCell(l.cell)}` : "";
    if (!(l.pur > 0)) return `Type the purchase rate${where}`;
    if (!(l.sale > 0)) return `Type the sale price${where}`;
    if (l.mrp > 0 && l.mrp < l.sale) return `MRP is less than the sale price${where}`;
  }
  if (newSizeNeedsScan(s, article, companyCoded)) {
    const missing = lines.find((l) => !l.cell.variantId && !l.cell.barcode.trim());
    if (missing) return `Scan the barcode of ${describeCell(missing.cell)}`;
  }
  const typed = lines.map((l) => l.cell.barcode.trim()).filter(Boolean);
  if (new Set(typed).size !== typed.length) return "The same barcode is on two sizes";
  return null;
}

/** What happens to the barcodes of this article when the bill is saved, in the user's words. */
export function barcodeNote(s: PhonePurchaseSettings, isNew: boolean, companyCoded: boolean): string {
  if (s.barcodeMode === "none") return "This shop works without barcodes.";
  if (isNew) return s.barcodeMode === "scan" ? "Scan each size's barcode." : "New barcodes are made when you save the bill.";
  if (companyCoded || s.sameBarcodeSeries) return "Old sizes keep their barcode. New sizes get the next number.";
  return "New barcodes are made when you save the bill. Old stock keeps its own barcode and price.";
}

// ---------------------------------------------------------------------------------- the bill

export type PhoneBill = {
  supplierId: string | null;
  supplierName: string;
  /** New supplier only. */
  supplierPhone: string;
  supplierGst: string;
  supplierInvoiceNo: string;
  billDate: string;
  isDc: boolean;
  discount: number;
  otherCharges: number;
  articles: BillArticle[];
};

export const emptyBill = (today: string): PhoneBill => ({
  supplierId: null,
  supplierName: "",
  supplierPhone: "",
  supplierGst: "",
  supplierInvoiceNo: "",
  billDate: today,
  isDc: false,
  discount: 0,
  otherCharges: 0,
  articles: [],
});

export const billHasWork = (b: PhoneBill): boolean => b.articles.length > 0 || !!b.supplierId || !!b.supplierName.trim();

const lineGst = (bill: PhoneBill, l: PurchaseLine) => (bill.isDc ? 0 : Math.round(num(l.article.form.gst)));

/** Totals with the computer's own function, so the same bill gives the same net on both. */
export function phoneBillTotals(bill: PhoneBill, s: PhonePurchaseSettings) {
  const lines = bill.articles.flatMap(articleLines);
  const t = computePurchaseBillTotals(
    lines.map((l) => ({
      line_total: l.lineTotal,
      gst_per: lineGst(bill, l),
      qty: l.qty,
      pur_price: l.pur,
      uom: l.article.form.uom,
      size: l.cell.size,
      discount_percent: clampDisc(l.article.form.disc),
    })),
    num(bill.discount),
    num(bill.otherCharges),
    bill.isDc,
    s.discountAfterGst,
  );
  return { ...t, qty: lines.reduce((sum, l) => sum + l.qty, 0), lineCount: lines.length };
}

export function validateBill(bill: PhoneBill): string | null {
  if (!bill.supplierId && !bill.supplierName.trim()) return "Pick the supplier";
  if (bill.articles.every((a) => articleQty(a) <= 0)) return "Add at least one product";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(bill.billDate)) return "Pick the bill date";
  return null;
}

/** What save_phone_purchase gets. */
export function buildPhonePurchasePayload(
  bill: PhoneBill,
  s: PhonePurchaseSettings,
  billEntryAt: string,
  opts: { allowSameInvoice?: boolean } = {},
) {
  const t = phoneBillTotals(bill, s);
  const p_products: Record<string, unknown>[] = [];
  const p_items: Record<string, unknown>[] = [];
  for (const a of bill.articles) {
    const lines = articleLines(a);
    if (lines.length === 0) continue;
    const first = lines[0];
    if (!a.product) {
      p_products.push({
        key: a.key,
        product_name: a.form.productName.trim(),
        brand: a.form.brand.trim(),
        category: a.form.category.trim(),
        style: a.form.style.trim(),
        hsn_code: a.form.hsnCode.trim(),
        color: lines.find((l) => l.cell.color)?.cell.color ?? "",
        uom: a.form.uom,
        size_group_id: a.groupIds[0] ?? null,
        purchase_gst_percent: a.form.gst,
        sale_gst_percent: resolveGarmentGstForLine(first.sale, a.form.gst, a.form.gst, s.garment),
        pur_price: first.pur,
        sale_price: first.sale,
      });
    }
    for (const l of lines) {
      p_items.push({
        ...(a.product ? { product_id: a.product.id } : { product_key: a.key }),
        variant_id: l.cell.variantId,
        size: l.cell.size || NO_SIZE,
        color: l.cell.color,
        barcode: l.cell.barcode.trim(),
        qty: l.qty,
        uom: a.form.uom,
        pur_price: l.pur,
        sale_price: l.sale,
        mrp: l.mrp,
        gst_per: lineGst(bill, l),
        line_total: l.lineTotal,
      });
    }
  }
  const p_bill = {
    supplier_id: bill.supplierId,
    supplier_name: bill.supplierName.trim(),
    supplier_phone: bill.supplierPhone.trim(),
    supplier_gst: bill.supplierGst.trim(),
    supplier_invoice_no: bill.supplierInvoiceNo.trim(),
    allow_same_invoice: opts.allowSameInvoice === true,
    bill_date: bill.billDate,
    bill_entry_at: billEntryAt,
    gross_amount: t.grossBeforeDiscount,
    discount_amount: round2(t.itemDiscount + num(bill.discount)),
    gst_amount: bill.isDc ? 0 : t.gstAmount,
    other_charges: num(bill.otherCharges),
    net_amount: t.netAmount,
    round_off: t.roundOff,
    is_dc_purchase: bill.isDc,
  };
  return { p_bill, p_products, p_items };
}

// ---------------------------------------------------------------------------------- database

export type SavedPurchase = {
  id: string;
  software_bill_no: string;
  supplier_name: string;
  supplier_invoice_no: string | null;
  bill_date: string;
  net_amount: number;
  total_qty: number | null;
  already_saved: boolean;
  items: Array<{
    product_name: string;
    brand: string | null;
    color: string | null;
    size: string | null;
    barcode: string | null;
    qty: number;
    pur_price: number;
    sale_price: number;
    mrp: number | null;
    line_total: number;
  }>;
};

/** Two saves that met in the database (deadlock / serialization): nothing was saved, send again. */
const isBusyError = (e: { message?: string; code?: string } | null) =>
  !!e && (e.code === "40P01" || e.code === "40001" || /deadlock detected/i.test(e.message || ""));

export async function savePhonePurchase(
  organizationId: string,
  payload: ReturnType<typeof buildPhonePurchasePayload>,
): Promise<SavedPurchase> {
  const call = () => rpcClient.rpc("save_phone_purchase", { p_organization_id: organizationId, ...payload });
  let { data, error } = await call();
  if (isBusyError(error)) ({ data, error } = await call());
  if (error) throw error;
  const saved = data as SavedPurchase | null;
  if (!saved?.id) throw new Error("The bill was not saved. Please try again.");
  return saved;
}

/** The database refused because this supplier bill no. is already saved (a second user typed it). */
export const isSameInvoiceError = (e: unknown): boolean =>
  (e as { hint?: string } | null)?.hint === "same_supplier_invoice" ||
  / is already saved as /.test(String((e as { message?: string } | null)?.message ?? ""));

export type MyPurchaseRow = {
  id: string;
  software_bill_no: string | null;
  supplier_name: string;
  supplier_invoice_no: string | null;
  bill_date: string;
  net_amount: number;
  total_qty: number | null;
  total_items: number | null;
  created_at: string;
  is_cancelled: boolean;
};

export async function fetchMyPurchases(organizationId: string): Promise<MyPurchaseRow[]> {
  const { data, error } = await rpcClient.rpc("phone_purchase_bills", { p_organization_id: organizationId, p_limit: 50 });
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? (data as MyPurchaseRow[]) : [];
}

export async function fetchMyPurchase(organizationId: string, billId: string): Promise<SavedPurchase> {
  const { data, error } = await rpcClient.rpc("phone_purchase_bill", { p_organization_id: organizationId, p_bill_id: billId });
  if (error) throw new Error(error.message);
  return data as SavedPurchase;
}

export type SupplierRow = { id: string; supplier_name: string; phone: string | null };

/** Every supplier of the shop, A to Z (the drop-down filters on the phone). */
export async function fetchPurchaseSuppliers(organizationId: string): Promise<SupplierRow[]> {
  const rows = await fetchAllRows<SupplierRow>(() =>
    supabase
      .from("suppliers")
      .select("id, supplier_name, phone")
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .order("supplier_name")
      .order("id"),
  );
  return rows.filter((r) => r.supplier_name?.trim());
}

const productsQuery = (organizationId: string) =>
  supabase
    .from("products")
    .select(PRODUCT_SELECT)
    .eq("organization_id", organizationId)
    .eq("status", "active")
    .neq("product_type", "service")
    .is("deleted_at", null);

async function variantsOfProducts(organizationId: string, productIds: string[]): Promise<PurchaseVariant[]> {
  return fetchInIdBatches<PurchaseVariant>(productIds, (ids) =>
    supabase
      .from("product_variants")
      .select(VARIANT_SELECT)
      .eq("organization_id", organizationId)
      .eq("active", true)
      .is("deleted_at", null)
      .in("product_id", ids)
      .order("id"),
  );
}

const SEARCH_PRODUCTS = 40;

/** Products whose name, brand, style, category or barcode has the typed text. */
export async function searchPurchaseArticles(organizationId: string, typed: string): Promise<ArticleRow[]> {
  const term = typed.trim();
  const or = buildProductTextOrFilter(expandProductSearchTerms(term));
  if (!or) return [];
  const code = term.replace(/[%_,\s]/g, "");
  const [named, byCode] = await Promise.all([
    productsQuery(organizationId).or(or).order("product_name").limit(SEARCH_PRODUCTS),
    code.length >= 4 && /\d/.test(code)
      ? supabase
          .from("product_variants")
          .select("product_id")
          .eq("organization_id", organizationId)
          .is("deleted_at", null)
          .ilike("barcode", `${code}%`)
          .limit(20)
      : Promise.resolve({ data: [] as Array<{ product_id: string }>, error: null }),
  ]);
  if (named.error) throw named.error;
  const products = (named.data ?? []) as unknown as PurchaseProduct[];
  const known = new Set(products.map((p) => p.id));
  const more = [...new Set((byCode.data ?? []).map((r) => r.product_id))].filter((id) => id && !known.has(id));
  if (more.length > 0) {
    const extra = await fetchInIdBatches<PurchaseProduct>(more, (ids) =>
      productsQuery(organizationId).in("id", ids).order("id") as never,
    );
    products.unshift(...extra);
  }
  // A name that starts with the typed text comes before one that only has it inside.
  const want = norm(term);
  const rank = (p: PurchaseProduct) => (norm(p.product_name) === want ? 0 : norm(p.product_name).startsWith(want) ? 1 : 2);
  const sorted = more.length > 0 ? products : [...products].sort((a, b) => rank(a) - rank(b));
  const variants = await variantsOfProducts(organizationId, sorted.map((p) => p.id));
  return groupArticleRows(sorted, variants);
}

/** Every live size of an article (all its price lots), read when its size window opens. */
export async function fetchArticleVariants(organizationId: string, product: PurchaseProduct): Promise<PurchaseVariant[]> {
  const { data, error } = await productsQuery(organizationId).eq("product_name", product.product_name).limit(200);
  if (error) throw error;
  const identity = articleIdentity(product);
  const ids = ((data ?? []) as unknown as PurchaseProduct[]).filter((p) => articleIdentity(p) === identity).map((p) => p.id);
  if (!ids.includes(product.id)) ids.push(product.id);
  return variantsOfProducts(organizationId, ids);
}

export type ScanHit = { row: ArticleRow; color: string; size: string };

/** The article (at its price) a scanned barcode is on; null = the shop does not have it. */
export async function findArticleByBarcode(organizationId: string, raw: string): Promise<ScanHit | null> {
  for (const code of expandBarcodeScanCandidates(raw)) {
    const { data, error } = await supabase
      .from("product_variants")
      .select(VARIANT_SELECT)
      .eq("organization_id", organizationId)
      .eq("active", true)
      .is("deleted_at", null)
      .eq("barcode", code)
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) throw error;
    const hits = (data ?? []) as unknown as PurchaseVariant[];
    if (hits.length === 0) continue;
    const products = await fetchInIdBatches<PurchaseProduct>(
      [...new Set(hits.map((h) => h.product_id))],
      (ids) => productsQuery(organizationId).in("id", ids).order("id") as never,
    );
    for (const v of hits) {
      const product = products.find((p) => p.id === v.product_id);
      if (!product) continue;
      const row = groupArticleRows([product], [v])[0];
      return { row, color: (v.color || "").trim(), size: (v.size || NO_SIZE).trim() };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------------- draft on the phone

const DRAFT_PREFIX = "ezzy_phone_purchase_v1";
export const phoneDraftKey = (organizationId: string, userId: string) => `${DRAFT_PREFIX}:${organizationId}:${userId}`;

/**
 * The bill being typed is kept on the phone (a call, the app closed, no signal). `entryAt` is the
 * time sent with every Save of this same bill: if the first Save reached the database but its
 * answer was lost, the next one gets that bill back instead of a second one.
 */
export type PhoneDraft = { bill: PhoneBill; entryAt: string | null; savedAt: number };

export function readPhoneDraft(storage: Pick<Storage, "getItem">, key: string): PhoneDraft | null {
  try {
    const d = JSON.parse(storage.getItem(key) || "null") as PhoneDraft | null;
    if (!d?.bill || !Array.isArray(d.bill.articles) || !billHasWork(d.bill)) return null;
    return d;
  } catch {
    return null;
  }
}

export function writePhoneDraft(storage: Pick<Storage, "setItem" | "removeItem">, key: string, draft: PhoneDraft): void {
  try {
    if (billHasWork(draft.bill)) storage.setItem(key, JSON.stringify(draft));
    else storage.removeItem(key);
  } catch {
    /* storage full or blocked: the bill on screen is still there */
  }
}
