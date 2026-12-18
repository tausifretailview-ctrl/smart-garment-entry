import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows, fetchInIdBatches } from "@/lib/data/fetchInIdBatches";

/**
 * Purchase rate and landing cost per piece for a Sale Bill line, from the product's latest
 * purchase line. Same rules as computePurchaseBillTotals (src/utils/excelImportUtils.ts):
 *  - the bill discount is shared across lines by line value (line_total, after line discount);
 *  - GST is on the line after that share (none on a DC purchase);
 *  - other charges and round-off are shared by line value too.
 * Landing cost = (line after bill discount + its share of charges) / qty, without GST and with.
 */
export type PurchaseLineForCost = {
  pur_price: number | null;
  qty: number | null;
  line_total: number | null;
  gst_per: number | null;
};

export type PurchaseBillForCost = {
  gross_amount: number | null;
  discount_amount: number | null;
  other_charges: number | null;
  round_off: number | null;
  is_dc_purchase?: boolean | null;
};

export type LandingCost = {
  purchaseRate: number;
  landingWithoutGst: number;
  landingWithGst: number;
};

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * @param billLinesTotal sum of line_total of all (not deleted) lines on the same bill.
 * Null when the line has no quantity or value to divide.
 */
export function landingCostFromPurchase(
  line: PurchaseLineForCost,
  bill: PurchaseBillForCost,
  billLinesTotal: number,
): LandingCost | null {
  const qty = n(line.qty);
  const lineTotal = n(line.line_total);
  if (qty <= 0 || lineTotal <= 0) return null;

  const linesTotal = n(billLinesTotal) > 0 ? n(billLinesTotal) : lineTotal;
  const share = Math.min(1, lineTotal / linesTotal);
  // gross_amount − discount_amount is the bill's taxable amount; what the lines add up to above
  // it is the bill-level discount.
  const taxableBill = n(bill.gross_amount) - n(bill.discount_amount);
  const billDiscount = Math.max(0, linesTotal - taxableBill);
  const taxableLine = lineTotal - billDiscount * share;
  const gst = bill.is_dc_purchase ? 0 : (taxableLine * n(line.gst_per)) / 100;
  const charges = (n(bill.other_charges) + n(bill.round_off)) * share;

  return {
    purchaseRate: round2(n(line.pur_price)),
    landingWithoutGst: round2((taxableLine + charges) / qty),
    landingWithGst: round2((taxableLine + gst + charges) / qty),
  };
}


export type SaleLineCostInfo =
  | ({ source: "purchase"; billNo: string; supplierName: string; billDate: string | null } & LandingCost)
  /** Never bought on a purchase bill (opening stock): only the product's purchase rate. */
  | { source: "product"; purchaseRate: number }
  | { source: "none" };

type PurchaseRow = PurchaseLineForCost & {
  created_at: string | null;
  bill_id: string;
  purchase_bills: PurchaseBillForCost & {
    software_bill_no: string | null;
    supplier_name: string | null;
    bill_date: string | null;
    created_at: string | null;
    is_cancelled: boolean | null;
  };
};

/** Latest first: bill date, then when the bill and the line were saved (as the Stock Report). */
export function pickLatestPurchaseLine<T extends { created_at: string | null; purchase_bills: { bill_date: string | null; created_at: string | null } }>(
  rows: T[],
): T | null {
  const key = (r: T) => [
    r.purchase_bills.bill_date || (r.purchase_bills.created_at || r.created_at || "").slice(0, 10),
    r.purchase_bills.created_at || r.created_at || "",
    r.created_at || "",
  ];
  let best: T | null = null;
  for (const r of rows) {
    if (!best) {
      best = r;
      continue;
    }
    const a = key(r);
    const b = key(best);
    for (let i = 0; i < a.length; i++) {
      if (a[i] === b[i]) continue;
      if (a[i] > b[i]) best = r;
      break;
    }
  }
  return best;
}

/** Read only when the user opens the cost pop-up on a Sale Bill line. */
export async function fetchSaleLineCost(organizationId: string, variantId: string): Promise<SaleLineCostInfo> {
  const { data, error } = await supabase
    .from("purchase_items")
    .select(
      "pur_price, qty, line_total, gst_per, created_at, bill_id, purchase_bills!inner(software_bill_no, supplier_name, bill_date, created_at, gross_amount, discount_amount, other_charges, round_off, is_dc_purchase, is_cancelled, organization_id, deleted_at)",
    )
    .eq("sku_id", variantId)
    .is("deleted_at", null)
    .eq("purchase_bills.organization_id", organizationId)
    .is("purchase_bills.deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw error;
  const rows = ((data ?? []) as unknown as PurchaseRow[]).filter((r) => r.purchase_bills && r.purchase_bills.is_cancelled !== true);
  const latest = pickLatestPurchaseLine(rows);

  if (latest) {
    const billLines = await fetchAllRows(() =>
      supabase.from("purchase_items").select("line_total").eq("bill_id", latest.bill_id).is("deleted_at", null).order("id"),
    );
    const billLinesTotal = billLines.reduce((s, r) => s + (Number((r as { line_total: number | null }).line_total) || 0), 0);
    const cost = landingCostFromPurchase(latest, latest.purchase_bills, billLinesTotal);
    if (cost) {
      return {
        source: "purchase",
        billNo: latest.purchase_bills.software_bill_no || "",
        supplierName: latest.purchase_bills.supplier_name || "",
        billDate: latest.purchase_bills.bill_date,
        ...cost,
      };
    }
  }

  const { data: variant, error: vErr } = await supabase
    .from("product_variants")
    .select("pur_price")
    .eq("id", variantId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (vErr) throw vErr;
  const rate = Number((variant as { pur_price?: number | null } | null)?.pur_price) || 0;
  return rate > 0 ? { source: "product", purchaseRate: round2(rate) } : { source: "none" };
}

type PurchaseRowWithSku = PurchaseRow & { sku_id: string };

const PURCHASE_COST_SELECT =
  "sku_id, pur_price, qty, line_total, gst_per, created_at, bill_id, purchase_bills!inner(software_bill_no, supplier_name, bill_date, created_at, gross_amount, discount_amount, other_charges, round_off, is_dc_purchase, is_cancelled, organization_id, deleted_at)";

/**
 * The same cost as fetchSaleLineCost, for many barcodes at once (Sale Bill Margin column):
 * three batched reads whatever the number of lines, instead of two per line.
 */
export async function fetchSaleLinesCost(
  organizationId: string,
  variantIds: readonly string[],
): Promise<Record<string, SaleLineCostInfo>> {
  const ids = [...new Set(variantIds.filter(Boolean))];
  const out: Record<string, SaleLineCostInfo> = {};
  if (!ids.length) return out;

  const rows = (await fetchInIdBatches(ids, (batch) =>
    supabase
      .from("purchase_items")
      .select(PURCHASE_COST_SELECT)
      .in("sku_id", batch)
      .is("deleted_at", null)
      .eq("purchase_bills.organization_id", organizationId)
      .is("purchase_bills.deleted_at", null)
      .order("id"),
  )) as unknown as PurchaseRowWithSku[];

  const bySku = new Map<string, PurchaseRowWithSku[]>();
  for (const r of rows) {
    if (!r.purchase_bills || r.purchase_bills.is_cancelled === true) continue;
    const list = bySku.get(r.sku_id);
    if (list) list.push(r);
    else bySku.set(r.sku_id, [r]);
  }
  const latestBySku = new Map<string, PurchaseRowWithSku>();
  for (const [sku, list] of bySku) {
    const latest = pickLatestPurchaseLine(list);
    if (latest) latestBySku.set(sku, latest);
  }

  const billIds = [...new Set([...latestBySku.values()].map((r) => r.bill_id))];
  const billLines = (await fetchInIdBatches(billIds, (batch) =>
    supabase.from("purchase_items").select("bill_id, line_total").in("bill_id", batch).is("deleted_at", null).order("id"),
  )) as unknown as { bill_id: string; line_total: number | null }[];
  const billTotals = new Map<string, number>();
  for (const l of billLines) billTotals.set(l.bill_id, (billTotals.get(l.bill_id) ?? 0) + (Number(l.line_total) || 0));

  const needRate: string[] = [];
  for (const id of ids) {
    const latest = latestBySku.get(id);
    const cost = latest ? landingCostFromPurchase(latest, latest.purchase_bills, billTotals.get(latest.bill_id) ?? 0) : null;
    if (latest && cost) {
      out[id] = {
        source: "purchase",
        billNo: latest.purchase_bills.software_bill_no || "",
        supplierName: latest.purchase_bills.supplier_name || "",
        billDate: latest.purchase_bills.bill_date,
        ...cost,
      };
    } else {
      needRate.push(id);
    }
  }

  if (needRate.length) {
    const variants = (await fetchInIdBatches(needRate, (batch) =>
      supabase.from("product_variants").select("id, pur_price").eq("organization_id", organizationId).in("id", batch).order("id"),
    )) as unknown as { id: string; pur_price: number | null }[];
    const rateById = new Map(variants.map((v) => [v.id, Number(v.pur_price) || 0]));
    for (const id of needRate) {
      const rate = rateById.get(id) ?? 0;
      out[id] = rate > 0 ? { source: "product", purchaseRate: round2(rate) } : { source: "none" };
    }
  }
  return out;
}

export type SaleLineMargin = {
  /** Purchase cost of one piece with GST. */
  costEachWithGst: number;
  /** Line total (with GST, after the line discount) less the purchase cost with GST of its quantity. */
  amount: number;
  /** Margin as a share of the line total. Null when the line total is 0. */
  percent: number | null;
};

/**
 * Sale Bill Margin column. Cost with GST is the landing cost of the latest purchase bill
 * (bill discount, charges and GST shared in, as the ▲ cost pop-up shows); for stock never bought
 * on a purchase bill, the product's purchase rate plus its purchase GST. Null when no cost is known.
 */
export function saleLineMargin(input: {
  lineTotal: number;
  /** Pieces (or metres) the line total is for. */
  units: number;
  cost: SaleLineCostInfo | undefined;
  purchaseGstPercent: number;
}): SaleLineMargin | null {
  const { cost } = input;
  if (!cost || cost.source === "none") return null;
  const costEachWithGst =
    cost.source === "purchase" ? cost.landingWithGst : round2(cost.purchaseRate * (1 + n(input.purchaseGstPercent) / 100));
  if (!(costEachWithGst > 0)) return null;
  const sale = n(input.lineTotal);
  const amount = round2(sale - costEachWithGst * n(input.units));
  return { costEachWithGst, amount, percent: sale > 0.005 ? Math.round((amount / sale) * 1000) / 10 : null };
}

export type SaleLineBelowCost = {
  /** Sale rate of one piece after markdown and line discount, without GST. */
  saleRate: number;
  /** Purchase rate of one piece (latest purchase bill line, else the product's purchase rate). */
  purchaseRate: number;
};

/**
 * Sale Bill warning: the line sells at or below its purchase rate. Both rates are per piece and
 * without GST; the sale rate is after markdown and the line's Disc % / Disc ₹ (not the bill's flat
 * discount). Null when the line is fine or its purchase rate is not known.
 */
export function saleLineBelowCost(input: {
  salePrice: number;
  /** Pieces (or metres) the price is multiplied by. */
  units: number;
  markdownAmount?: number;
  discountAmount?: number;
  gstPercent: number;
  priceIncludesGst: boolean;
  cost: SaleLineCostInfo | undefined;
}): SaleLineBelowCost | null {
  const { cost } = input;
  if (!cost || cost.source === "none") return null;
  const purchaseRate = n(cost.purchaseRate);
  if (!(purchaseRate > 0)) return null;
  const units = n(input.units) > 0 ? n(input.units) : 1;
  const afterDiscount = n(input.salePrice) * units - n(input.markdownAmount) - n(input.discountAmount);
  let each = afterDiscount / units;
  if (input.priceIncludesGst) each = each / (1 + n(input.gstPercent) / 100);
  const saleRate = round2(each);
  return saleRate <= purchaseRate + 0.005 ? { saleRate, purchaseRate: round2(purchaseRate) } : null;
}
