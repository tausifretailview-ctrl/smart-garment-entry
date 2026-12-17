import { supabase } from "@/integrations/supabase/client";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { billLineValue, lineTaxableAndGst, resolveReportTaxType } from "@/utils/gstOutwardTotals";
import { isInterState, type SaleSettingsTaxDefaults } from "@/utils/gstRegisterUtils";

/**
 * Sales Invoice Dashboard (Sales Report) Excel export: taxable value, GST and the other bill
 * figures, per bill (17 Dec 2026). The export had only Gross / Discount / Net, so a shop could
 * not see the GST in a bill or why Net differs from Gross − Discount (round off, other charges).
 *
 * GST uses the same line rules as GSTR-1 / GSTR-3B (gstOutwardTotals.ts): the bill discount
 * comes off each line before the split, the shop's default tax type applies to a bill without
 * one, and a sale to another state is IGST. DC (no GST) lines count as 0% GST.
 */

export type ExportGstLine = {
  sale_id: string;
  line_total?: number | null;
  discount_share?: number | null;
  gst_percent?: number | null;
  is_dc_item?: boolean | null;
};

export type ExportBillGst = {
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  gst: number;
  /** GST rates on the bill, e.g. "5%" or "5%, 12%". */
  rates: string;
};

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export function billGstForExport(
  bill: { sale_type?: string | null; tax_type?: string | null; customerGstin?: string | null },
  lines: readonly ExportGstLine[],
  opts: { businessGstin: string; saleSettings?: SaleSettingsTaxDefaults | null },
): ExportBillGst {
  const taxType = resolveReportTaxType(bill.tax_type, bill.sale_type, opts.saleSettings);
  const gstin = String(bill.customerGstin || "").trim().toUpperCase();
  const interState = isInterState(opts.businessGstin, gstin);
  let taxable = 0;
  let gst = 0;
  const rateSet = new Set<number>();
  for (const line of lines) {
    const dc = line.is_dc_item === true;
    const rate = dc ? 0 : Number(line.gst_percent) || 0;
    const value = billLineValue(
      { line_total: line.line_total, discount_share: line.discount_share, gst_percent: rate },
      taxType,
      bill.sale_type,
    );
    const split = lineTaxableAndGst(value, rate, dc ? "no_gst" : taxType);
    taxable += split.taxable;
    gst += split.gst;
    if (taxType !== "no_gst" && rate > 0) rateSet.add(rate);
  }
  gst = r2(gst);
  const half = r2(gst / 2);
  return {
    taxable: r2(taxable),
    gst,
    igst: interState ? gst : 0,
    cgst: interState ? 0 : half,
    sgst: interState ? 0 : r2(gst - half),
    rates: [...rateSet].sort((a, b) => a - b).map((r) => `${r}%`).join(", "),
  };
}

type ExtraSaleCols = { id: string; other_charges: number | null; round_off: number | null };

/**
 * Lines (for GST) and the bill columns the dashboard list does not load (other charges, round
 * off), for the bills being exported.
 */
export async function fetchSalesExportExtras(saleIds: readonly string[]): Promise<{
  linesBySale: Map<string, ExportGstLine[]>;
  extrasBySale: Map<string, ExtraSaleCols>;
}> {
  const ids = [...new Set(saleIds.filter(Boolean).map(String))];
  const [lines, extras] = await Promise.all([
    fetchInIdBatches<ExportGstLine>(ids, (batch) =>
      supabase
        .from("sale_items")
        .select("id, sale_id, line_total, discount_share, gst_percent, is_dc_item")
        .in("sale_id", batch)
        .is("deleted_at", null)
        .order("id") as never,
    ),
    fetchInIdBatches<ExtraSaleCols>(ids, (batch) =>
      supabase.from("sales").select("id, other_charges, round_off").in("id", batch).order("id") as never,
    ),
  ]);
  const linesBySale = new Map<string, ExportGstLine[]>();
  for (const l of lines) {
    const key = String(l.sale_id);
    const list = linesBySale.get(key);
    if (list) list.push(l);
    else linesBySale.set(key, [l]);
  }
  const extrasBySale = new Map<string, ExtraSaleCols>();
  for (const e of extras) extrasBySale.set(String(e.id), e);
  return { linesBySale, extrasBySale };
}

/** Dashboard list row fields the export reads. */
export type SalesExportInvoice = {
  sale_number?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  shop_name?: string | null;
  sale_type?: string | null;
  tax_type?: string | null;
  total_qty?: number | null;
  gross_amount?: number | null;
  discount_amount?: number | null;
  flat_discount_amount?: number | null;
  net_amount?: number | null;
  paid_amount?: number | null;
  delivery_status?: string | null;
  salesman?: string | null;
  customers?: { gst_number?: string | null } | null;
};

export type SalesExportRowInput = {
  inv: SalesExportInvoice;
  lines: readonly ExportGstLine[];
  extras?: { other_charges?: number | null; round_off?: number | null } | null;
  balance: number;
  creditNoteAdj: number;
  paymentStatus: string;
  formattedDate: string;
  businessGstin: string;
  saleSettings?: SaleSettingsTaxDefaults | null;
  cancelled: boolean;
};

/** One Excel row. Money columns are numbers rounded to 2 decimals. */
export function buildSalesExportRow(p: SalesExportRowInput): Record<string, string | number> {
  const { inv } = p;
  const customerGstin = String(inv.customers?.gst_number || "").trim().toUpperCase();
  const g = billGstForExport(
    { sale_type: inv.sale_type, tax_type: inv.tax_type, customerGstin },
    p.lines,
    { businessGstin: p.businessGstin, saleSettings: p.saleSettings },
  );
  const taxType = resolveReportTaxType(inv.tax_type, inv.sale_type, p.saleSettings);
  const taxTypeLabel = taxType === "exclusive" ? "Exclusive" : taxType === "inclusive" ? "Inclusive" : "No GST";
  return {
    "Invoice No": inv.sale_number || "",
    Date: p.formattedDate,
    Customer: inv.customer_name || "",
    Phone: inv.customer_phone || "",
    "Customer GSTIN": customerGstin,
    Shop: inv.shop_name || "",
    "Tax Type": taxTypeLabel,
    Qty: Number(inv.total_qty) || 0,
    "Gross Amount": r2(inv.gross_amount),
    Discount: r2((Number(inv.discount_amount) || 0) + (Number(inv.flat_discount_amount) || 0)),
    "Taxable Amount": g.taxable,
    "GST %": g.rates,
    CGST: g.cgst,
    SGST: g.sgst,
    IGST: g.igst,
    "Total GST": g.gst,
    "Other Charges": r2(p.extras?.other_charges ?? 0),
    "Round Off": r2(p.extras?.round_off ?? 0),
    "Net Amount": r2(inv.net_amount),
    "Paid Amount": r2(inv.paid_amount),
    Balance: r2(p.balance),
    "Credit Note Adj.": r2(p.creditNoteAdj),
    "Payment Status": p.paymentStatus,
    "Delivery Status": inv.delivery_status || "",
    Salesman: inv.salesman || "",
    Status: p.cancelled ? "Cancelled" : "",
  };
}

const TOTAL_COLUMNS = [
  "Qty",
  "Gross Amount",
  "Discount",
  "Taxable Amount",
  "CGST",
  "SGST",
  "IGST",
  "Total GST",
  "Other Charges",
  "Round Off",
  "Net Amount",
  "Paid Amount",
  "Balance",
  "Credit Note Adj.",
] as const;

/** TOTAL row under the bills; cancelled bills are left out of the sums. */
export function salesExportTotalRow(rows: readonly Record<string, string | number>[]): Record<string, string | number> {
  const total: Record<string, string | number> = { "Invoice No": "TOTAL" };
  for (const col of TOTAL_COLUMNS) {
    let sum = 0;
    for (const row of rows) {
      if (row.Status === "Cancelled") continue;
      sum += Number(row[col]) || 0;
    }
    total[col] = r2(sum);
  }
  return total;
}
