import { useState, useMemo, useRef } from "react";
import { useDashboardFilterPersistence } from "@/hooks/useDashboardFilterPersistence";
import { restoreDashboardFilters, WINDOW_FILTER_IDS } from "@/lib/dashboardFilterPersistence";
import { format, startOfMonth, endOfMonth, startOfQuarter, endOfQuarter, subMonths } from "date-fns";
import {
  FileSpreadsheet,
  Download,
  Calendar,
  Building2,
  FileText,
  BarChart3,
  BookOpen,
  ArrowUpRight,
  Package,
  AlertTriangle,
  ArrowLeft,
  Search,
  ShieldCheck,
  Upload,
  CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type * as XLSXType from "xlsx";
/** Lazily loaded on export — keeps the xlsx bundle off this page's initial chunk. */
let xlsxModulePromise: Promise<typeof XLSXType> | null = null;
const loadXlsx = (): Promise<typeof XLSXType> => (xlsxModulePromise ??= import("xlsx"));

import {
  isInterState,
  normalizeGstTaxType,
  resolvePosDefaultTaxType,
  resolveSaleDefaultTaxType,
  type GstTaxType,
  type SaleSettingsTaxDefaults,
} from "@/utils/gstRegisterUtils";
import { fetchAllSaleItems, fetchProductsByIds, fetchSaleReturnItemsWithDcFlag } from "@/utils/fetchAllRows";
import { isHeldOrCancelledSale, isParkedHoldNumberSale } from "@/utils/posHoldBill";
import { allDcDocumentIds, saleReturnAmountsWithoutDc, withoutDcLines } from "@/utils/gstDcExclusion";
import { buildGstr3bJson, buildHsnSummaryJson, downloadJson, returnPeriod } from "@/utils/gstReportJson";
import { buildGstr1Json, type Gstr1Bill, type Gstr1Build, type Gstr1Input, type Gstr1Issue } from "@/utils/gstr1Json";
import { debitNoteGstr1Lines, debitNoteTaxHeads, isDebitNoteSale } from "@/utils/debitNote";
import { fetchDebitNoteDetailsByIds, fetchPeriodDebitNoteTaxHeads } from "@/utils/debitNoteData";
import { useIndustrialMode } from "@/hooks/useIndustrialMode";
import { computeGstSetOff } from "@/utils/gstAnalysis";
import { gstr1SupplyOf } from "@/utils/zeroRatedSupplies";
import { fetchPeriodZeroRatedOutward, fetchSupplyTypesBySaleNumber } from "@/utils/zeroRatedSuppliesData";
import { resolveGstFilingPrefs, type GstFilingScheme } from "@/utils/gstReadiness";
import { useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { orgSettingsQueryKey } from "@/hooks/useSettings";
import {
  parsePortalErrorReport,
  periodForDate,
  resolveGstFilings,
  withGstFilingRecord,
  type GstFilings,
  type PortalErrorReport,
} from "@/utils/gstFiling";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  InsightsKpiCard,
  InsightsTableHeader,
  InsightsStaticTh,
  INSIGHTS_BODY_ROW,
  INSIGHTS_BODY_CELL,
  INSIGHTS_BODY_CELL_NUM,
  INSIGHTS_SUB_TAB_LIST,
  INSIGHTS_SUB_TAB_TRIGGER,
} from "@/components/business-insights/insightsLayout";
import { ResetPersistedFiltersButton } from "@/components/ResetPersistedFiltersButton";
import { cn } from "@/lib/utils";
import { addGstHsnReportLine, type GstHsnReportRow } from "@/utils/gstHsnReport";
import { billLineValue, inwardTotalsForGstr3b, lineTaxableAndGst, outwardTotalsFromBills, resolveReportTaxType } from "@/utils/gstOutwardTotals";

/**
 * Sale returns with DC (No GST) lines taken out; returns of only DC lines are dropped.
 * Also hands back each kept return's non-DC lines (the GSTR-1 file needs them rate- and HSN-wise).
 */
async function saleReturnsWithoutDcAndLines<
  T extends { id: string; net_amount: number | null; gst_amount: number | null },
>(returns: T[]): Promise<{ returns: T[]; linesByReturn: Map<string, any[]> }> {
  const linesByReturn = new Map<string, any[]>();
  if (returns.length === 0) return { returns, linesByReturn };
  const lines = await fetchSaleReturnItemsWithDcFlag(
    returns.map((r) => r.id),
    "return_id, gst_percent, line_total, hsn_code, quantity, product_id, product_name",
  );
  lines.forEach((l: any) => {
    const key = String(l.return_id);
    const list = linesByReturn.get(key) || [];
    list.push(l);
    linesByReturn.set(key, list);
  });
  const out: T[] = [];
  returns.forEach((r) => {
    const key = String(r.id);
    const amounts = saleReturnAmountsWithoutDc(r, linesByReturn.get(key));
    if (amounts) {
      out.push({ ...r, ...amounts });
      linesByReturn.set(key, withoutDcLines(linesByReturn.get(key)));
    } else {
      linesByReturn.delete(key);
    }
  });
  return { returns: out, linesByReturn };
}

async function saleReturnsWithoutDc<
  T extends { id: string; net_amount: number | null; gst_amount: number | null },
>(returns: T[]): Promise<T[]> {
  return (await saleReturnsWithoutDcAndLines(returns)).returns;
}

/** Products' units in batches of 200 ids (a longer `.in()` list is over the gateway URL limit). */
async function fetchProductUnits(productIds: string[]): Promise<Map<string, string>> {
  const ids = Array.from(new Set(productIds.filter(Boolean)));
  const units = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const rows = await fetchProductsByIds(ids.slice(i, i + 200), "id, uom");
    rows.forEach((p: any) => units.set(String(p.id), String(p.uom || "")));
  }
  return units;
}

/** Held carts (F7 Hold) are not documents issued; cancelled bills are, and count as cancelled. */
function isHeldCart(sale: { sale_number?: string | null; payment_status?: string | null; payment_method?: string | null }): boolean {
  return String(sale.payment_status || "").toLowerCase() === "hold" || isParkedHoldNumberSale(sale);
}

/** PostgREST returns at most 1000 rows per request. */
const SALES_PAGE_SIZE = 1000;

/** Every page of a range-able query; throws on the first error instead of returning nothing. */
async function fetchAllPages<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += SALES_PAGE_SIZE) {
    const { data, error } = await page(from, from + SALES_PAGE_SIZE - 1);
    if (error) throw error;
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < SALES_PAGE_SIZE) return rows;
  }
}

function errorText(error: unknown): string {
  const e = error as { message?: string; details?: string } | null;
  return String(e?.message || e?.details || error || "Unknown error");
}

type PeriodType = "custom" | "this-month" | "last-month" | "this-quarter" | "last-quarter" | "this-fy" | "last-fy";
type ReportType = "gstr1" | "b2b" | "gstr2" | "gstr3b" | "hsn-summary" | "register";

interface GSTR1Data {
  b2b: any[];
  /** Bills whose customer has a GSTIN that is not 15 characters — reported as B2C. */
  b2bInvalidGstin: { invoiceNo: string; partyName: string; gstin: string }[];
  b2cs: any[];
  cdnr: any[];
  cdnur: any[];
  hsn: any[];
  /** Export bills (Industrial mode); absent for other shops. */
  exp?: any[];
  summary: {
    totalInvoices: number;
    totalTaxableValue: number;
    totalIGST: number;
    totalCGST: number;
    totalSGST: number;
    totalCess: number;
  };
}

interface GSTR3BSummary {
  outwardSupplies: {
    taxable: number;
    igst: number;
    cgst: number;
    sgst: number;
  };
  inwardSupplies: {
    taxable: number;
    igst: number;
    cgst: number;
    sgst: number;
  };
  itcAvailable: {
    igst: number;
    cgst: number;
    sgst: number;
  };
  netTaxPayable: {
    igst: number;
    cgst: number;
    sgst: number;
  };
  /**
   * 3.1 as the earlier database summary (get_gst_summary) gave it, shown beside the new figure
   * for one month after the switch (owner decision, 12 Nov 2026).
   */
  earlierOutward?: { taxable: number; igst: number; cgst: number; sgst: number };
  itcCarryForward?: {
    igst: number;
    cgst: number;
    sgst: number;
  };
  /** 3.1(b) export / SEZ bills (Industrial mode), included in outwardSupplies. */
  zeroRated?: { taxable: number; igst: number; count: number; returns?: number };
}

type HSNSummary = GstHsnReportRow;

const GSTReports = () => {
  const { toast } = useToast();
  const { currentOrganization } = useOrganization();
  // Industrial mode: export / SEZ bills are zero-rated IGST. Other shops run the old queries.
  const industrial = useIndustrialMode().enabled;
  const { orgNavigate } = useOrgNavigation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  // GST Filing opens a period directly: /gst-reports?from=YYYY-MM-DD&to=YYYY-MM-DD
  const urlPeriod = useMemo(() => {
    const from = searchParams.get("from") || "";
    const to = searchParams.get("to") || "";
    const ymd = /^\d{4}-\d{2}-\d{2}$/;
    return ymd.test(from) && ymd.test(to) && from <= to ? { from, to } : null;
  }, [searchParams]);
  const today = new Date();

  const handleBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      window.history.back();
      return;
    }
    orgNavigate("/reports");
  };

  const [fromDate, setFromDate] = useState(urlPeriod?.from || format(startOfMonth(today), "yyyy-MM-dd"));
  const [toDate, setToDate] = useState(urlPeriod?.to || format(endOfMonth(today), "yyyy-MM-dd"));
  const [periodType, setPeriodType] = useState<PeriodType>(urlPeriod ? "custom" : "this-month");
  const [activeReport, setActiveReport] = useState<ReportType>("gstr1");
  const [isLoading, setIsLoading] = useState(false);
  const [gstr1Data, setGstr1Data] = useState<GSTR1Data | null>(null);
  const [gstr3bData, setGstr3bData] = useState<GSTR3BSummary | null>(null);
  const [hsnData, setHsnData] = useState<HSNSummary[]>([]);
  const [hsnGenerated, setHsnGenerated] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [b2bSearch, setB2bSearch] = useState("");
  const [businessInfo, setBusinessInfo] = useState<{ name: string; gstin: string }>({ name: "", gstin: "" });
  /** What the GSTR-1 file is built from: the bills of the last Generate, with their period. */
  const [gstr1Source, setGstr1Source] = useState<Omit<Gstr1Input, "skipB2cHsn"> | null>(null);
  const [gstr1Check, setGstr1Check] = useState<Gstr1Build | null>(null);
  const [gstr1CheckOpen, setGstr1CheckOpen] = useState(false);
  const [skipB2cHsn, setSkipB2cHsn] = useState(false);
  /** Filed marks and scheme from settings (GST Filing page), for the "mark as filed" step. */
  const [gstFilings, setGstFilings] = useState<GstFilings>({});
  const [filingScheme, setFilingScheme] = useState<GstFilingScheme | null>(null);
  const [markArn, setMarkArn] = useState("");
  const [markingFiled, setMarkingFiled] = useState(false);
  const [portalErrors, setPortalErrors] = useState<PortalErrorReport | null>(null);
  const errorFileRef = useRef<HTMLInputElement>(null);

  const { clearPersistedFilters } = useDashboardFilterPersistence(
    WINDOW_FILTER_IDS.gstReports,
    currentOrganization?.id,
    useMemo(() => ({ fromDate, toDate, periodType, activeReport }), [fromDate, toDate, periodType, activeReport]),
    (saved) => {
      if (urlPeriod) return; // a period opened from GST Filing wins over the remembered filter
      restoreDashboardFilters(saved, {
        strings: [
          ["fromDate", setFromDate],
          ["toDate", setToDate],
          ["periodType", (v) => setPeriodType(v as PeriodType)],
          ["activeReport", (v) => setActiveReport(v as ReportType)],
        ],
      });
    },
  );

  const defaultFromDate = format(startOfMonth(today), "yyyy-MM-dd");
  const defaultToDate = format(endOfMonth(today), "yyyy-MM-dd");
  const gstReportsFiltersDirty =
    periodType !== "this-month" ||
    fromDate !== defaultFromDate ||
    toDate !== defaultToDate ||
    activeReport !== "gstr1";

  const resetGstReportsFilters = () => {
    const now = new Date();
    setFromDate(format(startOfMonth(now), "yyyy-MM-dd"));
    setToDate(format(endOfMonth(now), "yyyy-MM-dd"));
    setPeriodType("this-month");
    setActiveReport("gstr1");
    clearPersistedFilters();
  };

  // Get current financial year
  const getCurrentFY = () => {
    const month = today.getMonth();
    const year = today.getFullYear();
    if (month >= 3) {
      return { start: new Date(year, 3, 1), end: new Date(year + 1, 2, 31) };
    } else {
      return { start: new Date(year - 1, 3, 1), end: new Date(year, 2, 31) };
    }
  };

  const handlePeriodChange = (value: PeriodType) => {
    setPeriodType(value);
    let start: Date, end: Date;

    switch (value) {
      case "this-month":
        start = startOfMonth(today);
        end = endOfMonth(today);
        break;
      case "last-month":
        const lastMonth = subMonths(today, 1);
        start = startOfMonth(lastMonth);
        end = endOfMonth(lastMonth);
        break;
      case "this-quarter":
        start = startOfQuarter(today);
        end = endOfQuarter(today);
        break;
      case "last-quarter":
        const lastQuarter = subMonths(today, 3);
        start = startOfQuarter(lastQuarter);
        end = endOfQuarter(lastQuarter);
        break;
      case "this-fy":
        const currentFY = getCurrentFY();
        start = currentFY.start;
        end = currentFY.end;
        break;
      case "last-fy":
        const lastFY = getCurrentFY();
        start = new Date(lastFY.start.getFullYear() - 1, 3, 1);
        end = new Date(lastFY.start.getFullYear(), 2, 31);
        break;
      default:
        return;
    }

    setFromDate(format(start, "yyyy-MM-dd"));
    setToDate(format(end, "yyyy-MM-dd"));
  };

  const fetchBusinessInfo = async () => {
    if (!currentOrganization?.id) return null;
    
    const { data: settings } = await supabase
      .from("settings")
      .select("business_name, gst_number, sale_settings, report_settings")
      .eq("organization_id", currentOrganization.id)
      .maybeSingle();

    setBusinessInfo({
      name: settings?.business_name || currentOrganization.name || "Business",
      gstin: settings?.gst_number || ""
    });
    // GST Readiness preference: under ₹5 crore, HSN is optional on retail lines of the GSTR-1 file.
    setSkipB2cHsn(resolveGstFilingPrefs(settings).turnoverUnder5Cr);
    setFilingScheme(resolveGstFilingPrefs(settings).scheme);
    setGstFilings(resolveGstFilings(settings));

    return settings;
  };

  const generateGSTR1 = async () => {
    if (!currentOrganization?.id) {
      toast({ title: "Error", description: "Organization not found", variant: "destructive" });
      return;
    }

    setIsLoading(true);
    try {
      // FIX G1: Capture businessGSTIN from fetchBusinessInfo
      const settings = await fetchBusinessInfo();
      const businessGSTIN = settings?.gst_number || "";
      const saleSettings = ((settings as { sale_settings?: SaleSettingsTaxDefaults | null } | null)?.sale_settings) || null;
      
      // India day bounds, as the HSN tab and GST Analysis use. `new Date("yyyy-mm-dd")` is
      // 5:30 am in India: a bill made before that on the 1st was in no month's return.
      const fromDateObj = new Date(`${fromDate}T00:00:00+05:30`);
      const toDateObj = new Date(`${toDate}T23:59:59.999+05:30`);

      // Fetch all sales for the period (paged: a busy month has more than 1000 bills)
      const salesFetched = await fetchAllPages<any>((from, to) =>
        supabase
          .from("sales")
          .select(`
            id, sale_number, sale_date, sale_type, customer_name, net_amount, gross_amount, discount_amount, tax_type,
            payment_status, payment_method, is_cancelled, customer_id, customers(gst_number, address)
          ` + (industrial ? ", b2b_details" : ""))
          .eq("organization_id", currentOrganization.id)
          .is("deleted_at", null)
          .eq("is_cancelled", false)
          .gt("net_amount", 0)
          .gte("sale_date", fromDateObj.toISOString())
          .lte("sale_date", toDateObj.toISOString())
          .order("sale_date", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      );
      // Held carts (Hold/ bills) and cancelled bills are not supplies.
      // Debit notes (Industrial mode) are not bills: they go to CDNR / CDNUR as note type D below.
      const salesData = salesFetched.filter((s) => !isHeldOrCancelledSale(s) && !isDebitNoteSale(s));
      const debitNoteSales = salesFetched.filter((s) => !isHeldOrCancelledSale(s) && isDebitNoteSale(s));
      // No query runs when the period has no debit notes.
      const debitNoteDetails = await fetchDebitNoteDetailsByIds(debitNoteSales.map((s) => String(s.id)));

      // Every document issued in the period, cancelled ones included, for Table 13 of the GSTR-1 file.
      const periodDocuments = await fetchAllPages<any>((from, to) =>
        supabase
          .from("sales")
          .select("sale_number, sale_type, is_cancelled, payment_status, payment_method")
          .eq("organization_id", currentOrganization.id)
          .is("deleted_at", null)
          .gte("sale_date", fromDateObj.toISOString())
          .lte("sale_date", toDateObj.toISOString())
          .order("id", { ascending: true })
          .range(from, to),
      );

      const saleIds = salesData?.map(s => s.id) || [];
      const allSaleItems = saleIds.length > 0 ? await fetchAllSaleItems(saleIds) : [];
      // DC (No GST) lines stay out; a bill of only DC lines is left out entirely.
      const allDcSaleIds = allDcDocumentIds(allSaleItems, "sale_id");
      const gstSales = (salesData || []).filter((s) => !allDcSaleIds.has(String(s.id)));
      const saleItems = withoutDcLines(allSaleItems);
      /** Bills in the shape the GSTR-1 file builder wants (filled in the loop below). */
      const sourceBills: Gstr1Bill[] = [];
      // Mixed bills: the invoice value comes from the GST lines, not the bill net (which has the DC part).
      const salesWithDcLine = new Set(
        allSaleItems.filter((i: any) => i.is_dc_item === true).map((i: any) => String(i.sale_id)),
      );

      // Group items by sale
      const productUnits = await fetchProductUnits(saleItems.map((i: any) => String(i.product_id || "")));

      const saleItemsMap = new Map<string, typeof saleItems>();
      saleItems?.forEach(item => {
        const sid = String(item.sale_id);
        const existing = saleItemsMap.get(sid) || [];
        existing.push(item);
        saleItemsMap.set(sid, existing);
      });

      // B2B - Sales to registered dealers
      const b2b: any[] = [];
      /** Export bills (Industrial mode): their own EXP table, never B2CS. */
      const exp: any[] = [];
      const b2bInvalidGstin: GSTR1Data["b2bInvalidGstin"] = [];
      // FIX G2: B2CS aggregated by rate (not per-invoice)
      const b2csMap = new Map<string, { rate: number; taxableValue: number; cgst: number; sgst: number; igst: number }>();
      // HSN Summary
      const hsnMap = new Map<string, HSNSummary>();

      let totalTaxableValue = 0;
      let totalIGST = 0;
      let totalCGST = 0;
      let totalSGST = 0;

      gstSales.forEach(sale => {
        const customerGSTIN = String((sale.customers as any)?.gst_number || "").trim().toUpperCase();
        const items = saleItemsMap.get(String(sale.id)) || [];
        const isB2B = customerGSTIN.length === 15;
        // Export / SEZ bill (Industrial mode): zero-rated, always IGST.
        const zeroSupply = industrial ? gstr1SupplyOf((sale as { b2b_details?: unknown }).b2b_details) : null;
        const exportBill = zeroSupply?.exportDetails != null;
        // An export buyer has no Indian GSTIN ("URP" or blank): not a GSTIN problem.
        if (customerGSTIN && !isB2B && !exportBill) {
          b2bInvalidGstin.push({ invoiceNo: sale.sale_number, partyName: sale.customer_name, gstin: customerGSTIN });
        }
        // FIX G1: Inter-state detection
        const interState = zeroSupply != null || isInterState(businessGSTIN, customerGSTIN);
        const saleType = (sale as { sale_type?: string | null }).sale_type;
        const taxType = resolveReportTaxType(
          (sale as { tax_type?: string | null }).tax_type,
          saleType,
          saleSettings,
        );

        let saleGstAmount = 0;
        let saleTaxableFromLines = 0;
        items.forEach(item => {
          const rate = item.gst_percent || 0;
          // Bill (flat) discount comes off the line before the GST split — same rule as GST Analysis.
          const lineTotal = billLineValue(item, taxType, saleType);
          const { taxable: taxableValue, gst: gstAmount } = lineTaxableAndGst(lineTotal, rate, taxType);

          saleGstAmount += gstAmount;
          saleTaxableFromLines += taxableValue;
          totalTaxableValue += taxableValue;

          // FIX G1: Split based on inter-state
          if (interState) {
            totalIGST += gstAmount;
          } else {
            totalCGST += gstAmount / 2;
            totalSGST += gstAmount / 2;
          }

          addGstHsnReportLine(hsnMap, {
            hsn: item.hsn_code, description: item.product_name,
            uom: productUnits.get(String(item.product_id)),
            qty: Number(item.quantity) || 0, rate,
            taxable: taxableValue, gst: gstAmount, interState,
          });
        });

        const taxableValue = saleTaxableFromLines;
        const invoiceValue = salesWithDcLine.has(String(sale.id))
          ? Math.round((saleTaxableFromLines + saleGstAmount) * 100) / 100
          : Number(sale.net_amount) || 0;
        sourceBills.push({
          id: String(sale.id),
          number: String(sale.sale_number || ""),
          date: String(sale.sale_date || ""),
          gstin: customerGSTIN,
          billValue: invoiceValue,
          taxType,
          lines: items.map((item) => ({
            hsn: item.hsn_code,
            rate: item.gst_percent,
            qty: item.quantity,
            value: billLineValue(item, taxType, saleType),
            uom: productUnits.get(String(item.product_id)),
            productName: item.product_name,
          })),
          ...(zeroSupply ? { supplyType: zeroSupply.supplyType, exportDetails: zeroSupply.exportDetails } : {}),
        });

        if (exportBill) {
          const sb = zeroSupply?.exportDetails;
          exp.push({
            exportType: zeroSupply?.supplyType === "EXPWOP" ? "Without IGST (LUT)" : "With IGST",
            partyName: sale.customer_name,
            invoiceNo: sale.sale_number,
            invoiceDate: format(new Date(sale.sale_date), "dd-MM-yyyy"),
            invoiceValue,
            taxableValue,
            igst: saleGstAmount,
            portCode: sb?.portCode || "",
            shippingBillNo: sb?.shipBillNo || "",
            shippingBillDate: sb?.shipBillDate ? format(new Date(sb.shipBillDate), "dd-MM-yyyy") : "",
          });
        } else if (isB2B) {
          b2b.push({
            gstin: customerGSTIN,
            partyName: sale.customer_name,
            invoiceNo: sale.sale_number,
            invoiceDate: format(new Date(sale.sale_date), "dd-MM-yyyy"),
            invoiceValue,
            taxableValue: taxableValue,
            gstRate: items[0]?.gst_percent || 0,
            cgst: interState ? 0 : saleGstAmount / 2,
            sgst: interState ? 0 : saleGstAmount / 2,
            igst: interState ? saleGstAmount : 0
          });
        } else {
          // FIX G2: Aggregate B2CS by rate
          items.forEach(item => {
            const rate = item.gst_percent || 0;
            const lineTotal = billLineValue(item, taxType, saleType);
            const { taxable, gst } = lineTaxableAndGst(lineTotal, rate, taxType);
            const key = `${rate}`;
            const existing = b2csMap.get(key) || { rate, taxableValue: 0, cgst: 0, sgst: 0, igst: 0 };
            existing.taxableValue += taxable;
            if (interState) {
              existing.igst += gst;
            } else {
              existing.cgst += gst / 2;
              existing.sgst += gst / 2;
            }
            b2csMap.set(key, existing);
          });
        }
      });

      // Convert B2CS map to array
      const b2cs = Array.from(b2csMap.values()).map((row, i) => ({
        sno: i + 1,
        supplyType: row.igst > 0 ? "Inter-State" : "Intra-State",
        rate: row.rate,
        taxableValue: Math.round(row.taxableValue * 100) / 100,
        cgst: Math.round(row.cgst * 100) / 100,
        sgst: Math.round(row.sgst * 100) / 100,
        igst: Math.round(row.igst * 100) / 100,
      }));

      // Fetch credit notes / sale returns for CDNR
      const saleReturns = await fetchAllPages<any>((from, to) =>
        supabase
          .from("sale_returns")
          .select(`
            id, return_number, return_date, customer_name, net_amount, gst_amount,
            customer_id, original_sale_number
          `)
          .eq("organization_id", currentOrganization.id)
          .is("deleted_at", null)
          .gte("return_date", fromDate)
          .lte("return_date", toDate)
          .order("id", { ascending: true })
          .range(from, to),
      );

      // sale_returns has no foreign key to customers, so a customers(...) embed fails: look GSTINs up by id.
      const returnCustomerIds = Array.from(
        new Set(saleReturns.map((r) => r.customer_id).filter(Boolean).map(String)),
      );
      const gstinByCustomer = new Map<string, string>();
      for (let i = 0; i < returnCustomerIds.length; i += 200) {
        const { data: custRows, error: custError } = await supabase
          .from("customers")
          .select("id, gst_number")
          .eq("organization_id", currentOrganization.id)
          .in("id", returnCustomerIds.slice(i, i + 200));
        if (custError) throw custError;
        (custRows || []).forEach((c) => {
          const gstin = String(c.gst_number || "").trim().toUpperCase();
          if (gstin) gstinByCustomer.set(String(c.id), gstin);
        });
      }
      const saleReturnsWithGstin = saleReturns.map((r) => ({
        ...r,
        customers: { gst_number: gstinByCustomer.get(String(r.customer_id)) || "" },
      }));

      const { returns: gstSaleReturns, linesByReturn: returnLinesByReturn } =
        await saleReturnsWithoutDcAndLines(saleReturnsWithGstin);
      // Industrial mode: returns of export / SEZ bills follow their bill (IGST, EXP / SEZ notes). No query for other shops.
      const returnSupply = industrial
        ? await fetchSupplyTypesBySaleNumber(currentOrganization.id, gstSaleReturns.map((r) => r.original_sale_number))
        : null;
      const returnSupplyOf = (ret: { original_sale_number?: string | null }) =>
        returnSupply?.get(String(ret.original_sale_number || "").trim()) ?? null;
      const noteHeads = (ret: { gst_amount?: number | null; original_sale_number?: string | null }) => {
        const gst = ret.gst_amount || 0;
        return returnSupplyOf(ret) ? { cgst: 0, sgst: 0, igst: gst } : { cgst: gst / 2, sgst: gst / 2, igst: 0 };
      };

      const cdnr = gstSaleReturns
        .filter(ret => (ret.customers as any)?.gst_number)
        .map(ret => ({
          gstin: (ret.customers as any)?.gst_number || "",
          partyName: ret.customer_name,
          noteType: "C",
          noteNo: ret.return_number,
          noteDate: format(new Date(ret.return_date), "dd-MM-yyyy"),
          originalInvoice: ret.original_sale_number || "",
          noteValue: ret.net_amount,
          taxableValue: ret.net_amount - (ret.gst_amount || 0),
          ...noteHeads(ret),
        }));

      // CDNUR - Unregistered (B2C) customer credit/debit notes
      const cdnur = gstSaleReturns
        .filter(ret => !(ret.customers as any)?.gst_number && (ret.net_amount || 0) > 0)
        .map(ret => ({
          noteType: "C",
          noteNo: ret.return_number,
          noteDate: format(new Date(ret.return_date), "dd-MM-yyyy"),
          partyName: ret.customer_name,
          originalInvoice: ret.original_sale_number || "",
          noteValue: ret.net_amount,
          taxableValue: ret.net_amount - (ret.gst_amount || 0),
          ...noteHeads(ret),
        }));

      // Debit notes: CDNR (registered buyer) / CDNUR rows with note type D, and their lines in the HSN summary.
      const debitNotes: Gstr1Bill[] = [];
      for (const dn of debitNoteSales) {
        const details = debitNoteDetails.get(String(dn.id));
        if (!details) continue;
        const gstin = String((dn.customers as any)?.gst_number || "").trim().toUpperCase();
        const heads = debitNoteTaxHeads(details);
        const lines = debitNoteGstr1Lines(details);
        debitNotes.push({
          id: String(dn.id),
          number: String(dn.sale_number || ""),
          date: String(dn.sale_date || ""),
          gstin,
          billValue: Number(dn.net_amount) || 0,
          taxType: "exclusive",
          lines,
        });
        const row = {
          noteType: "D",
          noteNo: dn.sale_number,
          noteDate: format(new Date(dn.sale_date), "dd-MM-yyyy"),
          partyName: dn.customer_name,
          originalInvoice: details.against_sale_number,
          noteValue: Number(dn.net_amount) || 0,
          taxableValue: heads.taxable,
          cgst: heads.cgst,
          sgst: heads.sgst,
          igst: heads.igst,
        };
        if (gstin) cdnr.push({ gstin, ...row });
        else cdnur.push(row);
        details.lines.forEach((l, i) => {
          addGstHsnReportLine(hsnMap, {
            hsn: l.hsn, description: l.description, uom: lines[i]?.uom,
            qty: Number(lines[i]?.qty) || 0, rate: l.gst_percent,
            taxable: l.taxable, gst: l.gst_amount, interState: details.inter_state,
          });
        });
      }

      const hsnRows = Array.from(hsnMap.values());

      // Source for the GSTR-1 file: GST bills and credit notes with their lines, plus every number issued.
      const returnProductIds = Array.from(returnLinesByReturn.values()).flat().map((l: any) => String(l.product_id || ""));
      const returnUnits = await fetchProductUnits(returnProductIds.filter((id) => !productUnits.has(id)));
      setPortalErrors(null);
      setGstr1Source({
        shopGstin: businessGSTIN,
        fromYmd: fromDate,
        toYmd: toDate,
        bills: sourceBills,
        notes: gstSaleReturns.map((ret) => ({
          id: String(ret.id),
          number: String(ret.return_number || ""),
          date: String(ret.return_date || ""),
          gstin: String((ret.customers as any)?.gst_number || ""),
          billValue: Number(ret.net_amount) || 0,
          // Return lines are saved tax-inclusive, whichever way the original bill was priced.
          taxType: "inclusive" as const,
          lines: (returnLinesByReturn.get(String(ret.id)) || []).map((l: any) => ({
            hsn: l.hsn_code,
            rate: l.gst_percent,
            qty: l.quantity,
            value: l.line_total,
            uom: productUnits.get(String(l.product_id)) ?? returnUnits.get(String(l.product_id)),
            productName: l.product_name,
          })),
          ...(returnSupplyOf(ret) ? { supplyType: returnSupplyOf(ret) } : {}),
        })),
        debitNotes,
        documents: {
          invoices: periodDocuments
            .filter((d) => !isHeldCart(d) && !isDebitNoteSale(d))
            .map((d) => ({
              number: String(d.sale_number || ""),
              cancelled: d.is_cancelled === true || String(d.payment_status || "").toLowerCase() === "cancelled",
            })),
          creditNotes: saleReturns.map((r) => ({ number: String(r.return_number || ""), cancelled: false })),
          debitNotes: periodDocuments
            .filter((d) => isDebitNoteSale(d))
            .map((d) => ({ number: String(d.sale_number || ""), cancelled: d.is_cancelled === true })),
        },
      });
      setGstr1Check(null);

      setGstr1Data({
        b2b,
        b2bInvalidGstin,
        b2cs,
        cdnr,
        cdnur,
        hsn: hsnRows,
        ...(exp.length > 0 ? { exp } : {}),
        summary: {
          totalInvoices: gstSales.length,
          totalTaxableValue,
          totalIGST,
          totalCGST,
          totalSGST,
          totalCess: 0
        }
      });
      // Keep HSN Summary tab in sync with the same exclusive-aware totals
      setHsnData(hsnRows.sort((a, b) => b.totalValue - a.totalValue));
      setHsnGenerated(true);

      toast({
        title: "Success",
        description: gstSales.length > 0
          ? `GSTR-1 generated from ${gstSales.length} GST bill(s)${debitNotes.length > 0 ? ` and ${debitNotes.length} debit note(s)` : ""}`
          : debitNotes.length > 0
            ? `GSTR-1 generated from ${debitNotes.length} debit note(s)`
            : "No GST sale bills found in this period",
      });
    } catch (error) {
      console.error("Error generating GSTR-1:", error);
      setReportError(errorText(error));
      toast({ title: "Error", description: `Failed to generate GSTR-1: ${errorText(error)}`, variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  const generateGSTR3B = async () => {
    if (!currentOrganization?.id) return;

    setIsLoading(true);
    try {
      // FIX G5: Capture businessGSTIN
      const settings = await fetchBusinessInfo();
      const businessGSTIN = settings?.gst_number || "";

      const saleSettings = ((settings as { sale_settings?: SaleSettingsTaxDefaults | null } | null)?.sale_settings) || null;

      // 3.1 outward supplies with the SAME rules as the GSTR-1 file (Plan Phase 3, B4, 12 Nov 2026):
      // bill discount off each line, shop default tax type, held / cancelled / debit-note bills
      // out, DC lines out, inter-state and export / SEZ bills as IGST.
      const fromIso = new Date(`${fromDate}T00:00:00+05:30`);
      const toIso = new Date(`${toDate}T23:59:59.999+05:30`);
      type OutwardSaleRow = {
        id: string;
        sale_number: string | null;
        sale_type: string | null;
        tax_type: string | null;
        payment_status: string | null;
        payment_method: string | null;
        is_cancelled: boolean | null;
        customers: { gst_number?: string | null } | null;
        b2b_details?: unknown;
      };
      const outwardSales = await fetchAllPages<OutwardSaleRow>((from, to) =>
        supabase
          .from("sales")
          .select(
            "id, sale_number, sale_type, tax_type, payment_status, payment_method, is_cancelled, customers(gst_number)" +
              (industrial ? ", b2b_details" : ""),
          )
          .eq("organization_id", currentOrganization.id)
          .is("deleted_at", null)
          .eq("is_cancelled", false)
          .gt("net_amount", 0)
          .gte("sale_date", fromIso.toISOString())
          .lte("sale_date", toIso.toISOString())
          .order("sale_date", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to) as unknown as PromiseLike<{ data: OutwardSaleRow[] | null; error: unknown }>,
      );
      const outwardBills = outwardSales.filter((s) => !isHeldOrCancelledSale(s) && !isDebitNoteSale(s));
      const outwardLines = outwardBills.length
        ? withoutDcLines(await fetchAllSaleItems(outwardBills.map((s) => String(s.id))))
        : [];
      const billOutward = outwardTotalsFromBills(
        outwardBills.map((s) => ({
          id: String(s.id),
          sale_type: s.sale_type,
          tax_type: s.tax_type,
          customerGstin: s.customers?.gst_number ?? "",
          zeroRated: industrial ? gstr1SupplyOf(s.b2b_details) != null : false,
        })),
        outwardLines as never,
        { businessGstin: businessGSTIN, saleSettings },
      );

      // Earlier method (database summary), kept only to show beside the new figure.
      const { data: gstSummary, error: rpcError } = await supabase.rpc('get_gst_summary', {
        p_organization_id: currentOrganization.id,
        p_from_date: fromDate,
        p_to_date: toDate,
      });
      if (rpcError) throw rpcError;

      let outwardTaxable = 0;
      let outwardGST = 0;
      (gstSummary || []).forEach((row: any) => {
        outwardTaxable += Number(row.taxable_amount) || 0;
        outwardGST += (Number(row.cgst_amount) || 0) + (Number(row.sgst_amount) || 0);
      });

      // FIX G4: Deduct sale returns from outward supplies
      // Paged: the server gives at most 1,000 rows per request and drops the rest silently.
      const saleReturnsData = await fetchAllPages<{
        id: string;
        net_amount: number | null;
        gst_amount: number | null;
        customer_id: string | null;
        original_sale_number?: string | null;
      }>((from, to) =>
        supabase
          .from("sale_returns")
          // Industrial mode also reads the bill number, to find returns of export / SEZ bills.
          .select((industrial ? "id, net_amount, gst_amount, customer_id, original_sale_number" : "id, net_amount, gst_amount, customer_id") as "id, net_amount, gst_amount, customer_id")
          .eq("organization_id", currentOrganization.id)
          .is("deleted_at", null)
          .gte("return_date", fromDate)
          .lte("return_date", toDate)
          // Every return, as in GSTR-1: a return refunded in cash reduces the tax as well. Only
          // credit-note and exchange returns were taken here, so 3B showed more tax than GSTR-1.
          .order("id", { ascending: true })
          .range(from, to),
      );

      const gstSaleReturns = await saleReturnsWithoutDc(saleReturnsData || []);

      const returnTaxable = gstSaleReturns.reduce((sum, r) => {
        const gst = r.gst_amount || 0;
        return sum + ((r.net_amount || 0) - gst);
      }, 0);
      const returnGST = gstSaleReturns.reduce((sum, r) => sum + (r.gst_amount || 0), 0);

      // Debit notes (Industrial mode) add to outward supplies; none exist for other shops.
      const dnFrom = new Date(`${fromDate}T00:00:00+05:30`);
      const dnTo = new Date(`${toDate}T23:59:59.999+05:30`);
      const debitNoteHeads = await fetchPeriodDebitNoteTaxHeads(currentOrganization.id, dnFrom.toISOString(), dnTo.toISOString());

      const netOutwardTaxable = outwardTaxable - returnTaxable + debitNoteHeads.taxable;
      const netOutwardGST = outwardGST - returnGST + debitNoteHeads.gst;

      // 3.1(b) Export / SEZ bills (Industrial mode), less their returns: their GST is IGST, not CGST / SGST.
      const zeroRatedBills = industrial ? await fetchPeriodZeroRatedOutward(currentOrganization.id, fromDate, toDate) : null;
      const billNumberOf = (r: object) => String((r as { original_sale_number?: string | null }).original_sale_number || "").trim();
      const zeroReturnBills = industrial
        ? await fetchSupplyTypesBySaleNumber(currentOrganization.id, gstSaleReturns.map(billNumberOf))
        : null;
      const zeroReturns = zeroReturnBills ? gstSaleReturns.filter((r) => zeroReturnBills.has(billNumberOf(r))) : [];
      const zeroRated = zeroRatedBills && (zeroRatedBills.count > 0 || zeroReturns.length > 0)
        ? {
            taxable: zeroRatedBills.taxable - zeroReturns.reduce((s, r) => s + ((r.net_amount || 0) - (r.gst_amount || 0)), 0),
            igst: zeroRatedBills.igst - zeroReturns.reduce((s, r) => s + (r.gst_amount || 0), 0),
            count: zeroRatedBills.count,
            returns: zeroReturns.length,
          }
        : null;
      const zeroRatedIgst = zeroRated ? zeroRated.igst : 0;

      // Returns of sales to another state (or of export / SEZ bills) reduce IGST, the rest CGST / SGST.
      const returnCustomerIds = [...new Set(gstSaleReturns.map((r) => String((r as { customer_id?: string | null }).customer_id || "")).filter(Boolean))];
      const returnGstinById = new Map<string, string>();
      for (let i = 0; i < returnCustomerIds.length; i += 200) {
        const { data: custRows } = await supabase
          .from("customers")
          .select("id, gst_number")
          .in("id", returnCustomerIds.slice(i, i + 200));
        for (const c of custRows || []) returnGstinById.set(String(c.id), String(c.gst_number || ""));
      }
      const zeroReturnIds = new Set(zeroReturns.map((r) => String(r.id)));
      const returnIgst = gstSaleReturns.reduce((sum, r) => {
        const gstin = returnGstinById.get(String((r as { customer_id?: string | null }).customer_id || "")) || "";
        const inter = zeroReturnIds.has(String(r.id)) || isInterState(businessGSTIN, gstin.trim().toUpperCase());
        return inter ? sum + (r.gst_amount || 0) : sum;
      }, 0);
      const returnIntraGst = returnGST - returnIgst;

      // Fetch purchases
      type InwardRow = {
        net_amount: number | null;
        gst_amount: number | null;
        suppliers: { gst_number: string | null } | null;
      };
      // Cancelled bills give no input credit (GST Analysis already leaves them out).
      const purchaseData = await fetchAllPages<InwardRow>((from, to) =>
        supabase
          .from("purchase_bills")
          .select("net_amount, gst_amount, suppliers(gst_number)")
          .eq("organization_id", currentOrganization.id)
          .is("deleted_at", null)
          // Not cancelled; a bill saved before the column existed has no value there.
          .not("is_cancelled", "is", true)
          .or("is_dc_purchase.is.null,is_dc_purchase.eq.false")
          .gte("bill_date", fromDate)
          .lte("bill_date", toDate)
          .order("id", { ascending: true })
          .range(from, to),
      );
      // Goods sent back to the supplier take their input credit back with them.
      const purchaseReturnData = await fetchAllPages<InwardRow>((from, to) =>
        supabase
          .from("purchase_returns")
          .select("net_amount, gst_amount, suppliers(gst_number)")
          .eq("organization_id", currentOrganization.id)
          .is("deleted_at", null)
          .eq("is_dc", false)
          .gte("return_date", fromDate)
          .lte("return_date", toDate)
          .order("id", { ascending: true })
          .range(from, to),
      );
      const inward = inwardTotalsForGstr3b(purchaseData, purchaseReturnData, businessGSTIN);
      const inwardTaxable = inward.taxable;
      const inwardGST = inward.gst;

      // Earlier method's 3.1 (all CGST / SGST except export IGST), shown beside the new one.
      const earlierOutward = {
        taxable: netOutwardTaxable,
        igst: zeroRatedIgst,
        cgst: (netOutwardGST - zeroRatedIgst) / 2,
        sgst: (netOutwardGST - zeroRatedIgst) / 2,
      };
      // 3.1 now: GSTR-1 bill totals, less returns, plus debit notes (debit notes stay CGST / SGST).
      const liabilityIGST = billOutward.igst - returnIgst;
      const liabilityCGST = billOutward.cgst - returnIntraGst / 2 + debitNoteHeads.gst / 2;
      const liabilitySGST = billOutward.sgst - returnIntraGst / 2 + debitNoteHeads.gst / 2;
      const newOutwardTaxable = billOutward.taxable - returnTaxable + debitNoteHeads.taxable;

      // A purchase from another state carries IGST; it was always shown as CGST + SGST.
      const itcIGST = inward.igst;
      const itcCGST = (inwardGST - inward.igst) / 2;
      const itcSGST = (inwardGST - inward.igst) / 2;

      // Step 1: Apply IGST ITC against IGST liability
      let remainingIGST_ITC = Math.max(0, itcIGST - liabilityIGST);
      const payableIGST = Math.max(0, liabilityIGST - itcIGST);

      // Step 2: Apply remaining IGST ITC against CGST
      const cgstAfterIGST = Math.max(0, liabilityCGST - remainingIGST_ITC);
      remainingIGST_ITC = Math.max(0, remainingIGST_ITC - liabilityCGST);

      // Step 3: Apply CGST ITC
      const payableCGST = Math.max(0, cgstAfterIGST - itcCGST);
      const carryForwardCGST = Math.max(0, itcCGST - cgstAfterIGST);

      // Step 4: Apply remaining IGST ITC against SGST, then SGST ITC
      const sgstAfterIGST = Math.max(0, liabilitySGST - remainingIGST_ITC);
      const payableSGST = Math.max(0, sgstAfterIGST - itcSGST);
      const carryForwardSGST = Math.max(0, itcSGST - sgstAfterIGST);

      // With IGST to pay on exports, CGST / SGST credit may pay it too (s.49, Rule 88A).
      const zeroSetOff = liabilityIGST > 0
        ? computeGstSetOff(
            { igst: liabilityIGST, cgst: liabilityCGST, sgst: liabilitySGST },
            { igst: itcIGST, cgst: itcCGST, sgst: itcSGST },
          )
        : null;

      setGstr3bData({
        outwardSupplies: {
          taxable: newOutwardTaxable,
          igst: liabilityIGST,
          cgst: liabilityCGST,
          sgst: liabilitySGST
        },
        inwardSupplies: {
          taxable: inwardTaxable,
          igst: 0,
          cgst: inwardGST / 2,
          sgst: inwardGST / 2
        },
        itcAvailable: {
          igst: itcIGST,
          cgst: itcCGST,
          sgst: itcSGST
        },
        netTaxPayable: zeroSetOff
          ? zeroSetOff.cash
          : {
              igst: payableIGST,
              cgst: payableCGST,
              sgst: payableSGST
            },
        itcCarryForward: zeroSetOff
          ? zeroSetOff.carryForward
          : {
              igst: 0,
              cgst: carryForwardCGST,
              sgst: carryForwardSGST
            },
        ...(zeroRated ? { zeroRated } : {}),
        earlierOutward,
      });

      toast({ title: "Success", description: "GSTR-3B summary generated" });
    } catch (error) {
      console.error("Error generating GSTR-3B:", error);
      setReportError(errorText(error));
      toast({ title: "Error", description: `Failed to generate GSTR-3B: ${errorText(error)}`, variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  const generateHSNSummary = async () => {
    if (!currentOrganization?.id) return;

    setIsLoading(true);
    try {
      const settings = await fetchBusinessInfo();
      const saleSettings = ((settings as { sale_settings?: SaleSettingsTaxDefaults | null } | null)?.sale_settings) || null;
      
      const fromDateObj = new Date(`${fromDate}T00:00:00+05:30`);
      const toDateObj = new Date(`${toDate}T23:59:59.999+05:30`);

      const salesFetched = await fetchAllPages<any>((from, to) =>
        supabase
          .from("sales")
          .select("id, tax_type, sale_type, sale_number, payment_status, payment_method, is_cancelled, customers(gst_number)")
          .eq("organization_id", currentOrganization.id)
          .is("deleted_at", null)
          .eq("is_cancelled", false)
          .gt("net_amount", 0)
          .gte("sale_date", fromDateObj.toISOString())
          .lte("sale_date", toDateObj.toISOString())
          .order("id", { ascending: true })
          .range(from, to),
      );

      const salesData = salesFetched.filter((s) => !isHeldOrCancelledSale(s));
      const businessGSTIN = String((settings as { gst_number?: string } | null)?.gst_number || "");
      const interStateBySale = new Map(salesData.map((s) => [String(s.id), isInterState(businessGSTIN, String(s.customers?.gst_number || ""))]));

      // Debit notes have no sale lines; their stored GST lines are added below.
      const hsnDebitNoteIds = (salesData || []).filter((s) => isDebitNoteSale(s)).map((s) => String(s.id));
      const saleIds = salesData?.map(s => s.id) || [];
      const saleTypeBySale = new Map(
        (salesData || []).map((s) => [String(s.id), (s as { sale_type?: string | null }).sale_type ?? null]),
      );
      const taxTypeBySale = new Map(
        (salesData || []).map((s) => [
          String(s.id),
          resolveReportTaxType(
            (s as { tax_type?: string | null }).tax_type,
            (s as { sale_type?: string | null }).sale_type,
            saleSettings,
          ),
        ]),
      );
      const saleItems = saleIds.length > 0 ? (await fetchAllSaleItems(saleIds)).filter((i: any) => !i.is_dc_item) : [];

      const productUnits = await fetchProductUnits(saleItems.map((i: any) => String(i.product_id || "")));
      const hsnMap = new Map<string, HSNSummary>();

      saleItems?.forEach(item => {
        const rate = item.gst_percent || 0;
        const taxType = taxTypeBySale.get(String(item.sale_id)) || "inclusive";
        const lineTotal = billLineValue(item, taxType, saleTypeBySale.get(String(item.sale_id)));
        const { taxable: taxableValue, gst: gstAmount } = lineTaxableAndGst(lineTotal, rate, taxType);

        addGstHsnReportLine(hsnMap, {
          hsn: item.hsn_code, description: item.product_name,
          uom: productUnits.get(String(item.product_id)),
          qty: Number(item.quantity) || 0, rate,
          taxable: taxableValue, gst: gstAmount,
          interState: interStateBySale.get(String(item.sale_id)) === true,
        });
      });

      if (hsnDebitNoteIds.length > 0) {
        const dnDetails = await fetchDebitNoteDetailsByIds(hsnDebitNoteIds);
        dnDetails.forEach((details) => {
          const qtyLines = debitNoteGstr1Lines(details);
          details.lines.forEach((l, i) => {
            addGstHsnReportLine(hsnMap, {
              hsn: l.hsn, description: l.description, uom: qtyLines[i]?.uom,
              qty: Number(qtyLines[i]?.qty) || 0, rate: l.gst_percent,
              taxable: l.taxable, gst: l.gst_amount, interState: details.inter_state,
            });
          });
        });
      }

      setHsnData(Array.from(hsnMap.values()).sort((a, b) => b.totalValue - a.totalValue));
      setHsnGenerated(true);
      toast({ title: "Success", description: "HSN Summary generated" });
    } catch (error) {
      console.error("Error generating HSN Summary:", error);
      setReportError(errorText(error));
      toast({ title: "Error", description: `Failed to generate HSN Summary: ${errorText(error)}`, variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  /** Check the generated bills against the portal's rules and open the result; the file downloads from there. */
  const checkGstr1Json = (skipRetailHsn = skipB2cHsn) => {
    if (!gstr1Source) {
      toast({ title: "Generate first", description: "Click Generate Report, then download the GSTR-1 file." });
      return;
    }
    setGstr1Check(buildGstr1Json({ ...gstr1Source, skipB2cHsn: skipRetailHsn }));
    setGstr1CheckOpen(true);
  };

  const downloadGstr1Json = () => {
    const json = gstr1Check?.json;
    if (!json) return;
    const blob = new Blob([JSON.stringify(json)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `GSTR1_${json.gstin}_${json.fp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setGstr1CheckOpen(false);
    toast({ title: "GSTR-1 file downloaded", description: `Upload ${a.download} on the GST portal: Returns → GSTR-1 → Prepare Offline.` });
  };

  const gstr1FiledRecord = gstr1Check?.fp ? gstFilings.GSTR1?.[gstr1Check.fp] : undefined;
  // Marking needs the generated range to be exactly one filing period of the shop's scheme
  // (a QRMP shop must generate the whole quarter, not one month of it).
  const gstr1MarkablePeriod = gstr1Source && gstr1Check?.fp ? periodForDate(gstr1Source.fromYmd, filingScheme) : null;
  const gstr1CanMark =
    !!gstr1MarkablePeriod &&
    gstr1MarkablePeriod.fp === gstr1Check?.fp &&
    gstr1MarkablePeriod.fromYmd === gstr1Source?.fromYmd &&
    gstr1MarkablePeriod.toYmd === gstr1Source?.toYmd;

  /** Record on the shop's settings that this period's GSTR-1 was filed on the portal; locks its bills. */
  const markGstr1Filed = async () => {
    const fp = gstr1Check?.fp;
    if (!fp || !currentOrganization?.id || !gstr1CanMark) return;
    setMarkingFiled(true);
    try {
      // Re-read the row first so a save from another tab or page is not overwritten.
      const { data: fresh, error: readError } = await supabase
        .from("settings")
        .select("report_settings")
        .eq("organization_id", currentOrganization.id)
        .maybeSingle();
      if (readError) throw readError;
      const next = withGstFilingRecord(fresh?.report_settings, "GSTR1", fp, {
        filedAt: new Date().toISOString(),
        filedBy: user?.email || "",
        arn: markArn.trim().toUpperCase() || undefined,
        totals: {
          taxable: gstr1Check?.summary.taxable ?? 0,
          tax: gstr1Check?.summary.tax ?? 0,
          bills: gstr1Source?.bills.length ?? 0,
        },
      });
      const { error: writeError } = await supabase
        .from("settings")
        .update({ report_settings: next as any })
        .eq("organization_id", currentOrganization.id);
      if (writeError) throw writeError;
      setGstFilings(resolveGstFilings({ report_settings: next }));
      setMarkArn("");
      void queryClient.invalidateQueries({ queryKey: orgSettingsQueryKey(currentOrganization.id) });
      toast({
        title: `GSTR-1 for ${filingPeriodLabel(fp)} marked as filed`,
        description: "Bills of this period are now locked against edits and deletes. Undo from the GST Filing page if needed.",
      });
    } catch (error) {
      toast({ title: "Could not save", description: errorText(error), variant: "destructive" });
    } finally {
      setMarkingFiled(false);
    }
  };

  /** Read the error report the portal gives after "Processed with Error" and list the failed rows. */
  const importPortalErrors = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed = parsePortalErrorReport(JSON.parse(await file.text()));
      setPortalErrors(parsed);
      if (parsed.errors.length === 0) {
        toast({ title: "No error rows in this file", description: "If the portal still shows errors, generate and download the error report again." });
      }
    } catch {
      toast({
        title: "Not a portal error report",
        description: "Choose the JSON file downloaded from the GST portal (Prepare Offline → Generate error report).",
        variant: "destructive",
      });
    }
    if (errorFileRef.current) errorFileRef.current.value = "";
  };

  const exportToExcel = async (data: any[], fileName: string, sheetName: string) => {
    // xlsx is lazy-loaded — a failed chunk fetch must surface, not fail silently.
    try {
      const XLSX = await loadXlsx();
      const ws = XLSX.utils.json_to_sheet(data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, sheetName);
      XLSX.writeFile(wb, `${fileName}_${fromDate}_to_${toDate}.xlsx`);
    } catch (error) {
      console.error("Excel export failed:", error);
      toast({ title: "Export failed", description: "Could not generate the Excel file. Please retry.", variant: "destructive" });
    }
  };

  /** Flatten nested GSTR-3B summary into rows json_to_sheet can serialize. */
  const flattenGstr3bForExcel = (data: GSTR3BSummary) => {
    const rows: { Section: string; Label: string; Amount: number }[] = [
      { Section: "3.1 Outward Supplies", Label: "Taxable Value", Amount: data.outwardSupplies.taxable },
      { Section: "3.1 Outward Supplies", Label: "IGST", Amount: data.outwardSupplies.igst },
      { Section: "3.1 Outward Supplies", Label: "CGST", Amount: data.outwardSupplies.cgst },
      { Section: "3.1 Outward Supplies", Label: "SGST", Amount: data.outwardSupplies.sgst },
      { Section: "3.1 Outward Supplies", Label: "Total Tax", Amount: data.outwardSupplies.igst + data.outwardSupplies.cgst + data.outwardSupplies.sgst },
      { Section: "4 Inward Supplies / ITC", Label: "Taxable Value", Amount: data.inwardSupplies.taxable },
      { Section: "4 Inward Supplies / ITC", Label: "ITC IGST", Amount: data.itcAvailable.igst },
      { Section: "4 Inward Supplies / ITC", Label: "ITC CGST", Amount: data.itcAvailable.cgst },
      { Section: "4 Inward Supplies / ITC", Label: "ITC SGST", Amount: data.itcAvailable.sgst },
      { Section: "6.1 Net Tax Payable", Label: "IGST", Amount: data.netTaxPayable.igst },
      { Section: "6.1 Net Tax Payable", Label: "CGST", Amount: data.netTaxPayable.cgst },
      { Section: "6.1 Net Tax Payable", Label: "SGST", Amount: data.netTaxPayable.sgst },
      {
        Section: "6.1 Net Tax Payable",
        Label: "Total Tax Liability",
        Amount: data.netTaxPayable.igst + data.netTaxPayable.cgst + data.netTaxPayable.sgst,
      },
    ];
    if (data.zeroRated) {
      rows.splice(
        5,
        0,
        { Section: "3.1(b) Zero-rated: export / SEZ (included above)", Label: "Taxable Value", Amount: data.zeroRated.taxable },
        { Section: "3.1(b) Zero-rated: export / SEZ (included above)", Label: "IGST", Amount: data.zeroRated.igst },
      );
    }
    if (data.itcCarryForward) {
      rows.push(
        { Section: "ITC Carry Forward", Label: "IGST", Amount: data.itcCarryForward.igst },
        { Section: "ITC Carry Forward", Label: "CGST", Amount: data.itcCarryForward.cgst },
        { Section: "ITC Carry Forward", Label: "SGST", Amount: data.itcCarryForward.sgst },
      );
    }
    return rows;
  };

  const exportGstr3bToExcel = async () => {
    if (!gstr3bData) return;
    await exportToExcel(flattenGstr3bForExcel(gstr3bData), "GSTR3B_Summary", "Summary");
  };

  /** GSTR-3B in the GSTN return format (for GST software / CA); the portal fills 3B online. */
  const exportGstr3bToJson = () => {
    if (!gstr3bData) return;
    const json = buildGstr3bJson({
      gstin: businessInfo.gstin,
      fromYmd: fromDate,
      toYmd: toDate,
      outward: gstr3bData.outwardSupplies,
      zeroRated: gstr3bData.zeroRated,
      itc: gstr3bData.itcAvailable,
    });
    downloadJson(json, `GSTR3B_${json.gstin || "GSTIN"}_${json.ret_period}`);
  };

  const exportHsnToJson = () => {
    const json = buildHsnSummaryJson(businessInfo.gstin, fromDate, toDate, hsnData);
    downloadJson(json, `HSN_Summary_${fromDate}_to_${toDate}`);
  };

  // UI-3: Combined GSTR-1 Excel export
  const exportGSTR1ToExcel = async () => {
    if (!gstr1Data) return;
    try {
      const XLSX = await loadXlsx();
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(gstr1Data.b2b), "B2B");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(gstr1Data.b2cs), "B2CS");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(gstr1Data.cdnr), "CDNR");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(gstr1Data.cdnur), "CDNUR");
      if (gstr1Data.exp?.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(gstr1Data.exp), "EXP");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(gstr1Data.hsn), "HSN");
      XLSX.writeFile(wb, `GSTR1_${format(new Date(fromDate), "MMM-yyyy")}.xlsx`);
    } catch (error) {
      console.error("GSTR-1 export failed:", error);
      toast({ title: "Export failed", description: "Could not generate the GSTR-1 file. Please retry.", variant: "destructive" });
    }
  };

  const handleGenerateReport = () => {
    setReportError(null);
    switch (activeReport) {
      case "gstr1":
      case "b2b":
        void generateGSTR1();
        break;
      case "gstr3b":
        void generateGSTR3B();
        break;
      case "hsn-summary":
        void generateHSNSummary();
        break;
      default:
        break;
    }
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      minimumFractionDigits: 2
    }).format(amount);
  };

  const reportTabs: { id: ReportType; title: string; icon: typeof ArrowUpRight }[] = [
    { id: "gstr1", title: "GSTR-1", icon: ArrowUpRight },
    { id: "b2b", title: "B2B Sales", icon: Building2 },
    { id: "gstr3b", title: "GSTR-3B", icon: BarChart3 },
    { id: "hsn-summary", title: "HSN Summary", icon: Package },
    { id: "register", title: "GST Register", icon: BookOpen },
  ];

  const reportTabTriggerClass =
    "rounded-none border-b-2 border-transparent px-3 py-2 text-xs sm:text-sm font-semibold shrink-0 data-[state=active]:border-teal-600 data-[state=active]:bg-white data-[state=active]:text-teal-700 flex items-center gap-1.5";

  const b2bRows = useMemo(() => {
    const rows = gstr1Data?.b2b || [];
    const q = b2bSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      [r.invoiceNo, r.partyName, r.gstin].some((v) => String(v || "").toLowerCase().includes(q)),
    );
  }, [gstr1Data, b2bSearch]);

  const b2bTotals = useMemo(
    () =>
      b2bRows.reduce(
        (t, r) => ({
          taxable: t.taxable + (Number(r.taxableValue) || 0),
          cgst: t.cgst + (Number(r.cgst) || 0),
          sgst: t.sgst + (Number(r.sgst) || 0),
          igst: t.igst + (Number(r.igst) || 0),
          total: t.total + (Number(r.invoiceValue) || 0),
        }),
        { taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 },
      ),
    [b2bRows],
  );

  const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

  const exportB2BSales = async () => {
    await exportToExcel(
      b2bRows.map((r) => ({
        "Bill No": r.invoiceNo,
        Date: r.invoiceDate,
        "Customer Name": r.partyName,
        GSTIN: r.gstin,
        "Taxable Value": round2(r.taxableValue),
        CGST: round2(r.cgst),
        SGST: round2(r.sgst),
        IGST: round2(r.igst),
        Total: round2(r.invoiceValue),
      })),
      "B2B_Sales",
      "B2B Sales",
    );
  };

  const exportB2BSalesJson = () => {
    downloadJson(
      {
        gstin: businessInfo.gstin.trim().toUpperCase(),
        fp: returnPeriod(fromDate, toDate),
        from: fromDate,
        to: toDate,
        bills: b2bRows.map((r) => ({
          billNo: r.invoiceNo,
          date: r.invoiceDate,
          customerName: r.partyName,
          gstin: r.gstin,
          taxableValue: round2(r.taxableValue),
          cgst: round2(r.cgst),
          sgst: round2(r.sgst),
          igst: round2(r.igst),
          total: round2(r.invoiceValue),
        })),
        totals: {
          taxableValue: round2(b2bTotals.taxable),
          cgst: round2(b2bTotals.cgst),
          sgst: round2(b2bTotals.sgst),
          igst: round2(b2bTotals.igst),
          total: round2(b2bTotals.total),
        },
      },
      `B2B_Sales_${fromDate}_to_${toDate}`,
    );
  };

  const showEmptyState =
    ((activeReport === "gstr1" || activeReport === "b2b") && !gstr1Data) ||
    (activeReport === "gstr3b" && !gstr3bData) ||
    (activeReport === "hsn-summary" && hsnData.length === 0);
  const emptyStateTitle = reportError
    ? "Report could not be generated"
    : activeReport === "hsn-summary" && hsnGenerated
      ? "No GST sales in this period"
      : "No Data Generated";

  return (
    <div className="business-insights-workspace flex flex-col bg-slate-50 px-2 sm:px-3 py-2 min-h-0 h-full overflow-hidden w-full">
      <div className="w-full min-w-0 flex flex-col flex-1 min-h-0 gap-3 overflow-auto">
        {/* Toolbar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <Button
              variant="outline"
              size="sm"
              className="h-9 px-3 text-sm shrink-0"
              onClick={handleBack}
            >
              <ArrowLeft className="h-4 w-4 mr-1" />
              Back
            </Button>
            <div className="min-w-0">
              <h1 className="text-xl font-bold text-teal-700 tracking-tight leading-none flex items-center gap-2">
                <FileSpreadsheet className="h-5 w-5 shrink-0" />
                GST Reports
              </h1>
              <p className="text-sm text-muted-foreground mt-1 truncate">
                Generate GST returns and reports for compliance
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {businessInfo.gstin && (
              <Badge variant="outline" className="h-8 px-3 text-xs font-semibold border-slate-200 bg-white text-slate-700">
                <Building2 className="h-3 w-3 mr-1" />
                GSTIN: {businessInfo.gstin}
              </Badge>
            )}
            <Button
              variant="outline"
              className="h-9 gap-2 shrink-0"
              onClick={() => orgNavigate("/gst-analysis")}
            >
              <BarChart3 className="h-4 w-4" />
              GST Analysis
            </Button>
            <Button
              variant="outline"
              className="h-9 gap-2 shrink-0"
              onClick={() => orgNavigate("/gst-readiness")}
            >
              <ShieldCheck className="h-4 w-4" />
              GST Readiness
            </Button>
            {activeReport !== "register" && (
              <Button
                onClick={handleGenerateReport}
                disabled={isLoading}
                className="h-9 gap-2 shrink-0 bg-blue-600 hover:bg-blue-700 text-white"
              >
                <FileText className="h-4 w-4" />
                {isLoading ? "Generating…" : "Generate Report"}
              </Button>
            )}
          </div>
        </div>

        {!businessInfo.gstin && gstr1Data && (
          <Alert variant="destructive" className="shrink-0">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>GSTIN Not Configured</AlertTitle>
            <AlertDescription>
              Inter-state detection requires your business GSTIN in Settings → Business Info.
              Without it, all transactions are treated as intra-state (CGST+SGST).
            </AlertDescription>
          </Alert>
        )}

        {/* Period filters */}
        <div className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-3 shadow-sm">
          <div className="flex items-center gap-2 mb-3">
            <Calendar className="h-4 w-4 text-teal-700" />
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Select Period
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Quick Select
              </Label>
              <Select value={periodType} onValueChange={(v) => handlePeriodChange(v as PeriodType)}>
                <SelectTrigger className="h-9 text-sm border-slate-200 bg-white">
                  <SelectValue placeholder="Select period" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="this-month">This Month</SelectItem>
                  <SelectItem value="last-month">Last Month</SelectItem>
                  <SelectItem value="this-quarter">This Quarter</SelectItem>
                  <SelectItem value="last-quarter">Last Quarter</SelectItem>
                  <SelectItem value="this-fy">This Financial Year</SelectItem>
                  <SelectItem value="last-fy">Last Financial Year</SelectItem>
                  <SelectItem value="custom">Custom Range</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label
                htmlFor="gst-reports-from"
                className="text-[11px] font-semibold uppercase tracking-wide text-slate-500"
              >
                From Date
              </Label>
              <Input
                id="gst-reports-from"
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPeriodType("custom");
                }}
                className="h-9 text-sm border-slate-200 bg-white"
              />
            </div>
            <div className="space-y-1">
              <Label
                htmlFor="gst-reports-to"
                className="text-[11px] font-semibold uppercase tracking-wide text-slate-500"
              >
                To Date
              </Label>
              <Input
                id="gst-reports-to"
                type="date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setPeriodType("custom");
                }}
                className="h-9 text-sm border-slate-200 bg-white"
              />
            </div>
            <div className="flex items-center gap-2 min-h-9 text-xs text-slate-500">
              <ResetPersistedFiltersButton
                visible={gstReportsFiltersDirty}
                onReset={resetGstReportsFilters}
              />
              <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-teal-700" />
              <span className="leading-snug">
                GSTR-1 · B2B Sales · GSTR-3B · HSN Summary · GST Register
              </span>
            </div>
          </div>
        </div>

        {/* Report type tabs */}
        <div className="shrink-0 rounded-lg border border-slate-200 bg-white shadow-sm overflow-hidden">
          <div className="w-full h-auto p-0 bg-slate-50/80 flex flex-nowrap justify-start overflow-x-auto gap-0">
            {reportTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeReport === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveReport(tab.id);
                    setReportError(null);
                  }}
                  className={cn(
                    reportTabTriggerClass,
                    "text-slate-700 hover:bg-white hover:text-teal-700 hover:border-teal-400",
                    active && "border-teal-600 bg-white text-teal-700",
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="whitespace-nowrap">{tab.title}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* GSTR-1 */}
        {activeReport === "gstr1" && gstr1Data && (
          <div className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-3 shadow-sm space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-teal-700">GSTR-1 — Outward Supplies</h2>
                <p className="text-sm text-muted-foreground">
                  Details of outward supplies for {format(new Date(fromDate), "MMM yyyy")}
                </p>
              </div>
              <div className="flex gap-1.5 flex-wrap">
                <Button
                  size="sm"
                  className="h-8 bg-blue-600 hover:bg-blue-700 text-white"
                  onClick={() => checkGstr1Json()}
                  disabled={!gstr1Source}
                >
                  <FileText className="h-3.5 w-3.5 mr-1" />
                  GSTR-1 JSON
                </Button>
                <Button variant="outline" size="sm" className="h-8 border-slate-200" onClick={exportGSTR1ToExcel}>
                  <Download className="h-3.5 w-3.5 mr-1" />
                  All Excel
                </Button>
                <Button variant="outline" size="sm" className="h-8 border-slate-200" onClick={() => void exportToExcel(gstr1Data.b2b, "GSTR1_B2B", "B2B")}>
                  <Download className="h-3.5 w-3.5 mr-1" />
                  B2B
                </Button>
                <Button variant="outline" size="sm" className="h-8 border-slate-200" onClick={() => void exportToExcel(gstr1Data.b2cs, "GSTR1_B2CS", "B2CS")}>
                  <Download className="h-3.5 w-3.5 mr-1" />
                  B2CS
                </Button>
                <Button variant="outline" size="sm" className="h-8 border-slate-200" onClick={() => void exportToExcel(gstr1Data.hsn, "GSTR1_HSN", "HSN")}>
                  <Download className="h-3.5 w-3.5 mr-1" />
                  HSN
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              <InsightsKpiCard label="B2B Invoices" value={gstr1Data.b2b.length} valueFormat="int" tone="neutral" />
              <InsightsKpiCard label="B2CS Rates" value={gstr1Data.b2cs.length} valueFormat="int" tone="positive" />
              <InsightsKpiCard label="Credit Notes" value={gstr1Data.cdnr.length} valueFormat="int" tone="attention" />
              <InsightsKpiCard label="Taxable Value" value={gstr1Data.summary.totalTaxableValue} valueFormat="inr" tone="neutral" />
              <InsightsKpiCard
                label="Total Tax"
                value={gstr1Data.summary.totalCGST + gstr1Data.summary.totalSGST + gstr1Data.summary.totalIGST}
                valueFormat="inr"
                tone="critical"
              />
            </div>

            <Tabs defaultValue="b2b" className="space-y-2">
              <TabsList className={INSIGHTS_SUB_TAB_LIST}>
                <TabsTrigger value="b2b" className={INSIGHTS_SUB_TAB_TRIGGER}>B2B ({gstr1Data.b2b.length})</TabsTrigger>
                <TabsTrigger value="b2cs" className={INSIGHTS_SUB_TAB_TRIGGER}>B2CS ({gstr1Data.b2cs.length})</TabsTrigger>
                <TabsTrigger value="cdnr" className={INSIGHTS_SUB_TAB_TRIGGER}>CDNR ({gstr1Data.cdnr.length})</TabsTrigger>
                <TabsTrigger value="cdnur" className={INSIGHTS_SUB_TAB_TRIGGER}>CDNUR ({gstr1Data.cdnur.length})</TabsTrigger>
                {gstr1Data.exp && gstr1Data.exp.length > 0 && (
                  <TabsTrigger value="exp" className={INSIGHTS_SUB_TAB_TRIGGER}>EXP ({gstr1Data.exp.length})</TabsTrigger>
                )}
              </TabsList>
              <TabsContent value="b2b" className="mt-0">
                <ScrollArea className="h-[300px] rounded-md border border-slate-200">
                  <Table>
                    <InsightsTableHeader>
                      <InsightsStaticTh label="GSTIN" />
                      <InsightsStaticTh label="Party Name" />
                      <InsightsStaticTh label="Invoice No" />
                      <InsightsStaticTh label="Date" />
                      <InsightsStaticTh label="Taxable" className="text-right" />
                      <InsightsStaticTh label="CGST" className="text-right" />
                      <InsightsStaticTh label="SGST" className="text-right" />
                      <InsightsStaticTh label="IGST" className="text-right" />
                      <InsightsStaticTh label="Total" className="text-right" />
                    </InsightsTableHeader>
                    <TableBody>
                      {gstr1Data.b2b.map((row, idx) => (
                        <TableRow key={idx} className={INSIGHTS_BODY_ROW}>
                          <TableCell className={cn(INSIGHTS_BODY_CELL, "font-mono text-xs")}>{row.gstin}</TableCell>
                          <TableCell className={INSIGHTS_BODY_CELL}>{row.partyName}</TableCell>
                          <TableCell className={INSIGHTS_BODY_CELL}>{row.invoiceNo}</TableCell>
                          <TableCell className={INSIGHTS_BODY_CELL}>{row.invoiceDate}</TableCell>
                          <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(row.taxableValue)}</TableCell>
                          <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(row.cgst)}</TableCell>
                          <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(row.sgst)}</TableCell>
                          <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(row.igst)}</TableCell>
                          <TableCell className={cn(INSIGHTS_BODY_CELL_NUM, "font-medium")}>{formatCurrency(row.invoiceValue)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </ScrollArea>
              </TabsContent>
              {gstr1Data.exp && gstr1Data.exp.length > 0 && (
                <TabsContent value="exp" className="mt-0">
                  <ScrollArea className="h-[300px] rounded-md border border-slate-200">
                    <Table>
                      <InsightsTableHeader>
                        <InsightsStaticTh label="Export Type" />
                        <InsightsStaticTh label="Party Name" />
                        <InsightsStaticTh label="Invoice No" />
                        <InsightsStaticTh label="Date" />
                        <InsightsStaticTh label="Port" />
                        <InsightsStaticTh label="Shipping Bill" />
                        <InsightsStaticTh label="Taxable" className="text-right" />
                        <InsightsStaticTh label="IGST" className="text-right" />
                        <InsightsStaticTh label="Total" className="text-right" />
                      </InsightsTableHeader>
                      <TableBody>
                        {gstr1Data.exp.map((row, idx) => (
                          <TableRow key={idx} className={INSIGHTS_BODY_ROW}>
                            <TableCell className={INSIGHTS_BODY_CELL}>{row.exportType}</TableCell>
                            <TableCell className={INSIGHTS_BODY_CELL}>{row.partyName}</TableCell>
                            <TableCell className={INSIGHTS_BODY_CELL}>{row.invoiceNo}</TableCell>
                            <TableCell className={INSIGHTS_BODY_CELL}>{row.invoiceDate}</TableCell>
                            <TableCell className={cn(INSIGHTS_BODY_CELL, "font-mono text-xs")}>{row.portCode || "—"}</TableCell>
                            <TableCell className={INSIGHTS_BODY_CELL}>
                              {row.shippingBillNo ? `${row.shippingBillNo}${row.shippingBillDate ? ` dt ${row.shippingBillDate}` : ""}` : "—"}
                            </TableCell>
                            <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(row.taxableValue)}</TableCell>
                            <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(row.igst)}</TableCell>
                            <TableCell className={cn(INSIGHTS_BODY_CELL_NUM, "font-medium")}>{formatCurrency(row.invoiceValue)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </ScrollArea>
                </TabsContent>
              )}
              <TabsContent value="b2cs" className="mt-0">
                <ScrollArea className="h-[300px] rounded-md border border-slate-200">
                  <Table>
                    <InsightsTableHeader>
                      <InsightsStaticTh label="S.No" />
                      <InsightsStaticTh label="Supply Type" />
                      <InsightsStaticTh label="Rate %" className="text-right" />
                      <InsightsStaticTh label="Taxable Value" className="text-right" />
                      <InsightsStaticTh label="CGST" className="text-right" />
                      <InsightsStaticTh label="SGST" className="text-right" />
                      <InsightsStaticTh label="IGST" className="text-right" />
                    </InsightsTableHeader>
                    <TableBody>
                      {gstr1Data.b2cs.map((row, idx) => (
                        <TableRow key={idx} className={INSIGHTS_BODY_ROW}>
                          <TableCell className={INSIGHTS_BODY_CELL}>{row.sno}</TableCell>
                          <TableCell className={INSIGHTS_BODY_CELL}>{row.supplyType}</TableCell>
                          <TableCell className={INSIGHTS_BODY_CELL_NUM}>{row.rate}%</TableCell>
                          <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(row.taxableValue)}</TableCell>
                          <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(row.cgst)}</TableCell>
                          <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(row.sgst)}</TableCell>
                          <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(row.igst)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </ScrollArea>
              </TabsContent>
              <TabsContent value="cdnr" className="mt-0">
                <ScrollArea className="h-[300px] rounded-md border border-slate-200">
                  <Table>
                    <InsightsTableHeader>
                      <InsightsStaticTh label="GSTIN" />
                      <InsightsStaticTh label="Note No" />
                      <InsightsStaticTh label="Date" />
                      <InsightsStaticTh label="Original Invoice" />
                      <InsightsStaticTh label="Value" className="text-right" />
                    </InsightsTableHeader>
                    <TableBody>
                      {gstr1Data.cdnr.map((row, idx) => (
                        <TableRow key={idx} className={INSIGHTS_BODY_ROW}>
                          <TableCell className={cn(INSIGHTS_BODY_CELL, "font-mono text-xs")}>{row.gstin}</TableCell>
                          <TableCell className={INSIGHTS_BODY_CELL}>{row.noteNo}</TableCell>
                          <TableCell className={INSIGHTS_BODY_CELL}>{row.noteDate}</TableCell>
                          <TableCell className={INSIGHTS_BODY_CELL}>{row.originalInvoice}</TableCell>
                          <TableCell className={cn(INSIGHTS_BODY_CELL_NUM, "font-medium")}>{formatCurrency(row.noteValue)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </ScrollArea>
              </TabsContent>
              <TabsContent value="cdnur" className="mt-0">
                <div className="rounded-md border border-slate-200 px-4 py-8 text-center text-sm text-muted-foreground">
                  CDNUR rows ({gstr1Data.cdnur.length}) — export via All Excel / JSON
                </div>
              </TabsContent>
            </Tabs>
          </div>
        )}

        {/* B2B Sales */}
        {activeReport === "b2b" && gstr1Data && (
          <div className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-3 shadow-sm space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-teal-700">B2B Sales — Business to Business</h2>
                <p className="text-sm text-muted-foreground">
                  Bills to customers with a 15-character GSTIN, {format(new Date(fromDate), "dd MMM yyyy")} to{" "}
                  {format(new Date(toDate), "dd MMM yyyy")}
                </p>
              </div>
              <div className="flex gap-1.5 flex-wrap items-center">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
                  <Input
                    value={b2bSearch}
                    onChange={(e) => setB2bSearch(e.target.value)}
                    placeholder="Bill no, customer, GSTIN"
                    className="h-8 w-56 pl-7 text-sm border-slate-200"
                  />
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 border-slate-200"
                  onClick={() => void exportB2BSales()}
                  disabled={b2bRows.length === 0}
                >
                  <Download className="h-3.5 w-3.5 mr-1" />
                  Export Excel
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 border-slate-200"
                  onClick={exportB2BSalesJson}
                  disabled={b2bRows.length === 0}
                >
                  <FileText className="h-3.5 w-3.5 mr-1" />
                  Export JSON
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              <InsightsKpiCard label="B2B Bills" value={b2bRows.length} valueFormat="int" tone="neutral" />
              <InsightsKpiCard label="Taxable Value" value={b2bTotals.taxable} valueFormat="inr" tone="neutral" />
              <InsightsKpiCard label="CGST + SGST" value={b2bTotals.cgst + b2bTotals.sgst} valueFormat="inr" tone="attention" />
              <InsightsKpiCard label="IGST" value={b2bTotals.igst} valueFormat="inr" tone="attention" />
              <InsightsKpiCard label="Bill Total" value={b2bTotals.total} valueFormat="inr" tone="positive" />
            </div>

            {gstr1Data.b2bInvalidGstin.length > 0 && (
              <Alert className="border-amber-200 bg-amber-50 text-amber-900">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>{gstr1Data.b2bInvalidGstin.length} bill(s) have an incomplete customer GSTIN</AlertTitle>
                <AlertDescription className="text-xs">
                  These are counted as B2C because the GSTIN is not 15 characters. Fix the GSTIN in Customer Master:{" "}
                  {gstr1Data.b2bInvalidGstin
                    .slice(0, 10)
                    .map((r) => `${r.invoiceNo} (${r.partyName || "-"}: ${r.gstin})`)
                    .join(", ")}
                  {gstr1Data.b2bInvalidGstin.length > 10 ? ` and ${gstr1Data.b2bInvalidGstin.length - 10} more` : ""}
                </AlertDescription>
              </Alert>
            )}

            {b2bRows.length === 0 ? (
              <div className="rounded-md border border-slate-200 px-4 py-10 text-center text-sm text-muted-foreground">
                {b2bSearch.trim()
                  ? "No B2B bills match your search."
                  : "No B2B bills in this period. A bill is B2B when its customer has a GSTIN in Customer Master."}
              </div>
            ) : (
              <ScrollArea className="h-[420px] rounded-md border border-slate-200">
                <Table>
                  <InsightsTableHeader>
                    <InsightsStaticTh label="Bill No" />
                    <InsightsStaticTh label="Date" />
                    <InsightsStaticTh label="Customer Name" />
                    <InsightsStaticTh label="GSTIN" />
                    <InsightsStaticTh label="Taxable" className="text-right" />
                    <InsightsStaticTh label="CGST" className="text-right" />
                    <InsightsStaticTh label="SGST" className="text-right" />
                    <InsightsStaticTh label="IGST" className="text-right" />
                    <InsightsStaticTh label="Total" className="text-right" />
                  </InsightsTableHeader>
                  <TableBody>
                    {b2bRows.map((row, idx) => (
                      <TableRow key={`${row.invoiceNo}-${idx}`} className={INSIGHTS_BODY_ROW}>
                        <TableCell className={cn(INSIGHTS_BODY_CELL, "font-medium")}>{row.invoiceNo}</TableCell>
                        <TableCell className={INSIGHTS_BODY_CELL}>{row.invoiceDate}</TableCell>
                        <TableCell className={INSIGHTS_BODY_CELL}>{row.partyName}</TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL, "font-mono text-xs")}>{row.gstin}</TableCell>
                        <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(row.taxableValue)}</TableCell>
                        <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(row.cgst)}</TableCell>
                        <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(row.sgst)}</TableCell>
                        <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(row.igst)}</TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL_NUM, "font-medium")}>{formatCurrency(row.invoiceValue)}</TableCell>
                      </TableRow>
                    ))}
                    <TableRow className={cn(INSIGHTS_BODY_ROW, "font-bold bg-slate-100/80")}>
                      <TableCell className={INSIGHTS_BODY_CELL} colSpan={4}>Total</TableCell>
                      <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(b2bTotals.taxable)}</TableCell>
                      <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(b2bTotals.cgst)}</TableCell>
                      <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(b2bTotals.sgst)}</TableCell>
                      <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(b2bTotals.igst)}</TableCell>
                      <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(b2bTotals.total)}</TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </ScrollArea>
            )}
          </div>
        )}

        {/* GSTR-3B */}
        {activeReport === "gstr3b" && gstr3bData && (
          <div className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-3 shadow-sm space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-teal-700">GSTR-3B — Summary Return</h2>
                <p className="text-sm text-muted-foreground">
                  Monthly summary for {format(new Date(fromDate), "MMM yyyy")}
                </p>
              </div>
              <div className="flex gap-1.5 flex-wrap">
                <Button variant="outline" size="sm" className="h-8 border-slate-200" onClick={exportGstr3bToExcel}>
                  <Download className="h-3.5 w-3.5 mr-1" />
                  Export Excel
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 border-slate-200"
                  onClick={exportGstr3bToJson}
                  title="GSTR-3B in the GSTN JSON format, for GST software or your CA"
                >
                  <FileText className="h-3.5 w-3.5 mr-1" />
                  Export JSON
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-2">
                <Badge variant="outline" className="h-5 px-1.5 text-[10px] border-slate-200">3.1</Badge>
                Outward Supplies (net of returns)
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <InsightsKpiCard label="Taxable Value" value={gstr3bData.outwardSupplies.taxable} valueFormat="inr" tone="positive" />
                <InsightsKpiCard label="IGST" value={gstr3bData.outwardSupplies.igst} valueFormat="inr" tone="neutral" />
                <InsightsKpiCard label="CGST" value={gstr3bData.outwardSupplies.cgst} valueFormat="inr" tone="neutral" />
                <InsightsKpiCard label="SGST" value={gstr3bData.outwardSupplies.sgst} valueFormat="inr" tone="neutral" />
              </div>
              {gstr3bData.earlierOutward &&
                (["taxable", "igst", "cgst", "sgst"] as const).some(
                  (k) => Math.abs((gstr3bData.earlierOutward?.[k] ?? 0) - gstr3bData.outwardSupplies[k]) > 1,
                ) && (
                  <Alert className="border-amber-200 bg-amber-50 py-2">
                    <AlertTitle className="text-sm text-amber-900">Changed from the earlier GSTR-3B summary</AlertTitle>
                    <AlertDescription className="text-xs text-amber-900 space-y-1">
                      <p>
                        Earlier method: Taxable ₹{Math.round(gstr3bData.earlierOutward.taxable).toLocaleString("en-IN")} · IGST ₹
                        {Math.round(gstr3bData.earlierOutward.igst).toLocaleString("en-IN")} · CGST ₹
                        {Math.round(gstr3bData.earlierOutward.cgst).toLocaleString("en-IN")} · SGST ₹
                        {Math.round(gstr3bData.earlierOutward.sgst).toLocaleString("en-IN")}
                      </p>
                      <p>
                        3.1 now uses the same rules as GSTR-1: bill discounts are taken off before GST, held bills are left out,
                        and sales to another state are IGST. File with the figures above.
                      </p>
                    </AlertDescription>
                  </Alert>
                )}
            </div>

            {gstr3bData.zeroRated && (
              <div className="space-y-2 border-t border-slate-100 pt-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-2">
                  <Badge variant="outline" className="h-5 px-1.5 text-[10px] border-sky-200 text-sky-700">3.1(b)</Badge>
                  Zero-rated: export / SEZ ({gstr3bData.zeroRated.count} bill{gstr3bData.zeroRated.count === 1 ? "" : "s"}
                  {gstr3bData.zeroRated.returns ? `, less ${gstr3bData.zeroRated.returns} return${gstr3bData.zeroRated.returns === 1 ? "" : "s"}` : ""}, included above)
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <InsightsKpiCard label="Taxable Value" value={gstr3bData.zeroRated.taxable} valueFormat="inr" tone="positive" />
                  <InsightsKpiCard label="IGST" value={gstr3bData.zeroRated.igst} valueFormat="inr" tone="neutral" />
                </div>
              </div>
            )}

            <div className="space-y-2 border-t border-slate-100 pt-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-2">
                <Badge variant="outline" className="h-5 px-1.5 text-[10px] border-slate-200">4</Badge>
                Eligible ITC
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <InsightsKpiCard label="Inward Taxable" value={gstr3bData.inwardSupplies.taxable} valueFormat="inr" tone="neutral" />
                <InsightsKpiCard label="ITC IGST" value={gstr3bData.itcAvailable.igst} valueFormat="inr" tone="neutral" />
                <InsightsKpiCard label="ITC CGST" value={gstr3bData.itcAvailable.cgst} valueFormat="inr" tone="neutral" />
                <InsightsKpiCard label="ITC SGST" value={gstr3bData.itcAvailable.sgst} valueFormat="inr" tone="neutral" />
              </div>
            </div>

            <div className="space-y-2 border-t border-slate-100 pt-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-2">
                <Badge variant="outline" className="h-5 px-1.5 text-[10px] border-slate-200">6</Badge>
                Net Tax Payable
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <InsightsKpiCard label="IGST Payable" value={gstr3bData.netTaxPayable.igst} valueFormat="inr" tone="attention" />
                <InsightsKpiCard label="CGST Payable" value={gstr3bData.netTaxPayable.cgst} valueFormat="inr" tone="attention" />
                <InsightsKpiCard label="SGST Payable" value={gstr3bData.netTaxPayable.sgst} valueFormat="inr" tone="attention" />
                <InsightsKpiCard
                  label="Total Tax Liability"
                  value={gstr3bData.netTaxPayable.igst + gstr3bData.netTaxPayable.cgst + gstr3bData.netTaxPayable.sgst}
                  valueFormat="inr"
                  tone="critical"
                />
              </div>
            </div>

            {gstr3bData.itcCarryForward &&
              (gstr3bData.itcCarryForward.cgst > 0 ||
                gstr3bData.itcCarryForward.sgst > 0 ||
                gstr3bData.itcCarryForward.igst > 0) && (
                <div className="space-y-2 border-t border-slate-100 pt-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    ITC Carry-Forward (Excess Credit)
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <InsightsKpiCard label="IGST" value={gstr3bData.itcCarryForward.igst} valueFormat="inr" tone="positive" />
                    <InsightsKpiCard label="CGST" value={gstr3bData.itcCarryForward.cgst} valueFormat="inr" tone="positive" />
                    <InsightsKpiCard label="SGST" value={gstr3bData.itcCarryForward.sgst} valueFormat="inr" tone="positive" />
                  </div>
                </div>
              )}
          </div>
        )}

        {/* HSN Summary */}
        {activeReport === "hsn-summary" && hsnData.length > 0 && (
          <div className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-3 shadow-sm space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-teal-700">HSN-wise Summary</h2>
                <p className="text-sm text-muted-foreground">Summary of outward supplies by HSN code</p>
              </div>
              <div className="flex gap-1.5 flex-wrap">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 border-slate-200"
                  onClick={() => void exportToExcel(hsnData, "HSN_Summary", "HSN")}
                >
                  <Download className="h-3.5 w-3.5 mr-1" />
                  Export Excel
                </Button>
                <Button variant="outline" size="sm" className="h-8 border-slate-200" onClick={exportHsnToJson}>
                  <FileText className="h-3.5 w-3.5 mr-1" />
                  Export JSON
                </Button>
              </div>
            </div>
            <ScrollArea className="h-[400px] rounded-md border border-slate-200">
              <Table>
                <InsightsTableHeader>
                  <InsightsStaticTh label="HSN Code" />
                  <InsightsStaticTh label="Description" />
                  <InsightsStaticTh label="UQC" />
                  <InsightsStaticTh label="Qty" className="text-right" />
                  <InsightsStaticTh label="Total Value" className="text-right" />
                  <InsightsStaticTh label="Taxable Value" className="text-right" />
                  <InsightsStaticTh label="Rate %" className="text-right" />
                  <InsightsStaticTh label="CGST" className="text-right" />
                  <InsightsStaticTh label="SGST" className="text-right" />
                  <InsightsStaticTh label="IGST" className="text-right" />
                </InsightsTableHeader>
                <TableBody>
                  {hsnData.map((row, idx) => (
                    <TableRow key={idx} className={INSIGHTS_BODY_ROW}>
                      <TableCell className={cn(INSIGHTS_BODY_CELL, "font-mono")}>{row.hsnCode || "Missing HSN"}</TableCell>
                      <TableCell className={cn(INSIGHTS_BODY_CELL, "max-w-[300px] whitespace-normal break-words")}>{row.description}</TableCell>
                      <TableCell className={INSIGHTS_BODY_CELL}>{row.uqc}</TableCell>
                      <TableCell className={INSIGHTS_BODY_CELL_NUM}>{row.totalQty}</TableCell>
                      <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(row.totalValue)}</TableCell>
                      <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(row.taxableValue)}</TableCell>
                      <TableCell className={INSIGHTS_BODY_CELL_NUM}>{row.rate}%</TableCell>
                      <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(row.cgst)}</TableCell>
                      <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(row.sgst)}</TableCell>
                      <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(row.igst)}</TableCell>
                    </TableRow>
                  ))}
                  <TableRow className={cn(INSIGHTS_BODY_ROW, "font-bold bg-slate-100/80")}>
                    <TableCell className={INSIGHTS_BODY_CELL} colSpan={3}>Total</TableCell>
                    <TableCell className={INSIGHTS_BODY_CELL_NUM}>{hsnData.reduce((a, b) => a + b.totalQty, 0)}</TableCell>
                    <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(hsnData.reduce((a, b) => a + b.totalValue, 0))}</TableCell>
                    <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(hsnData.reduce((a, b) => a + b.taxableValue, 0))}</TableCell>
                    <TableCell className={INSIGHTS_BODY_CELL} />
                    <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(hsnData.reduce((a, b) => a + b.cgst, 0))}</TableCell>
                    <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(hsnData.reduce((a, b) => a + b.sgst, 0))}</TableCell>
                    <TableCell className={INSIGHTS_BODY_CELL_NUM}>{formatCurrency(hsnData.reduce((a, b) => a + b.igst, 0))}</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </ScrollArea>
          </div>
        )}

        {/* GST Register link */}
        {activeReport === "register" && (
          <div className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-10 shadow-sm text-center">
            <BookOpen className="h-12 w-12 mx-auto text-teal-700 mb-3" />
            <h3 className="text-base font-bold text-teal-700 mb-1">GST Sale &amp; Purchase Register</h3>
            <p className="text-sm text-muted-foreground mb-4 max-w-md mx-auto">
              Generate detailed GST register with rate-wise breakup for Sales, POS Sales, Purchase, and Returns
            </p>
            <Button
              className="h-9 gap-2 bg-blue-600 hover:bg-blue-700 text-white"
              onClick={() => orgNavigate("/gst-register")}
            >
              <FileSpreadsheet className="h-4 w-4" />
              Open GST Register
            </Button>
          </div>
        )}

        {/* Empty state */}
        {showEmptyState && (
          <div className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-12 shadow-sm text-center">
            <FileText className="h-12 w-12 mx-auto text-slate-300 mb-3" />
            <h3 className="text-base font-semibold text-slate-700 mb-1">{emptyStateTitle}</h3>
            {reportError ? (
              <p className="text-sm text-red-600 max-w-xl mx-auto break-words">{reportError}</p>
            ) : (
              <p className="text-sm text-muted-foreground">
                Select a period and click Generate Report to view{" "}
                {activeReport === "b2b" ? "B2B sales" : activeReport.toUpperCase()} data
              </p>
            )}
          </div>
        )}
      </div>

      <Dialog open={gstr1CheckOpen} onOpenChange={setGstr1CheckOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              GSTR-1 file check{gstr1Check?.fp ? ` — ${filingPeriodLabel(gstr1Check.fp)}` : ""}
            </DialogTitle>
            <DialogDescription>
              The file is checked against the GST portal's rules before you download it. Fix the red items in
              Ezzy ERP, then click Generate Report again.
            </DialogDescription>
          </DialogHeader>

          {gstr1Check && (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  ["B2B bills", gstr1Check.summary.b2bInvoices],
                  ["B2CL bills", gstr1Check.summary.b2clInvoices],
                  ["B2CS rows", gstr1Check.summary.b2csRows],
                  ["Credit notes", gstr1Check.summary.cdnrNotes + gstr1Check.summary.cdnurNotes - gstr1Check.summary.debitNotes],
                  ...(gstr1Check.summary.debitNotes > 0 ? [["Debit notes", gstr1Check.summary.debitNotes]] : []),
                  ...(gstr1Check.summary.expInvoices > 0 ? [["Export bills", gstr1Check.summary.expInvoices]] : []),
                  ...(gstr1Check.summary.sezInvoices > 0 ? [["SEZ bills (in B2B)", gstr1Check.summary.sezInvoices]] : []),
                  ["HSN rows", gstr1Check.summary.hsnRows],
                  ["Bill series", gstr1Check.summary.docSeries],
                  ["Taxable", formatCurrency(gstr1Check.summary.taxable)],
                  ["Tax", formatCurrency(gstr1Check.summary.tax)],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5">
                    <div className="text-[11px] uppercase tracking-wide text-slate-500">{label}</div>
                    <div className="font-semibold tabular-nums text-slate-800">{value}</div>
                  </div>
                ))}
              </div>

              {gstr1Check.errors.length > 0 && (
                <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2">
                  <p className="font-semibold text-red-700 mb-1">Fix before filing</p>
                  {renderGstr1Issues(gstr1Check.errors, "text-red-800")}
                </div>
              )}
              {gstr1Check.warnings.length > 0 && (
                <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2">
                  <p className="font-semibold text-amber-800 mb-1">Please check</p>
                  {renderGstr1Issues(gstr1Check.warnings, "text-amber-900")}
                </div>
              )}
              {gstr1Check.errors.length === 0 && gstr1Check.warnings.length === 0 && (
                <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800">
                  No problems found. Download the file and upload it on the portal.
                </div>
              )}

              <label className="flex items-start gap-2 rounded-md border border-slate-200 px-3 py-2 cursor-pointer">
                <Checkbox
                  id="gstr1-skip-b2c-hsn"
                  checked={skipB2cHsn}
                  onCheckedChange={(v) => {
                    const next = v === true;
                    setSkipB2cHsn(next);
                    checkGstr1Json(next);
                  }}
                  className="mt-0.5"
                />
                <span>
                  <span className="font-medium">Turnover under ₹5 crore: HSN not needed on retail (B2C) lines.</span>
                  <span className="block text-xs text-slate-500">
                    Retail lines without HSN are then left out of the HSN summary instead of blocking the file. HSN
                    stays compulsory on bills to GST-registered buyers.
                  </span>
                </span>
              </label>

              <div className="rounded-md border border-slate-200 px-3 py-2">
                <p className="font-semibold text-slate-700 mb-1">Next, on gst.gov.in</p>
                <ol className="list-decimal pl-5 space-y-0.5 text-slate-700">
                  <li>Log in → Returns Dashboard → pick the period → GSTR-1 → <b>Prepare Offline</b> → Upload the file.</li>
                  <li>Wait for “Processed”. If it says “Processed with Errors”, download the error report and tell us what it says.</li>
                  <li>Open <b>Prepare Online</b>, check the totals against this screen, then Generate Summary → Submit.</li>
                  <li><b>File with EVC</b>: enter the OTP sent to the owner's registered mobile and email.</li>
                  <li>Come back here and press <b>Mark as filed</b>, so Ezzy ERP locks the period and the reminder stops.</li>
                </ol>
              </div>

              <div className="rounded-md border border-slate-200 px-3 py-2 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="font-semibold text-slate-700">Portal said “Processed with Errors”?</p>
                  <input
                    ref={errorFileRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => void importPortalErrors(e.target.files?.[0])}
                  />
                  <Button type="button" variant="outline" size="sm" className="h-8 gap-1" onClick={() => errorFileRef.current?.click()}>
                    <Upload className="h-3.5 w-3.5" />
                    Import error report
                  </Button>
                </div>
                {portalErrors &&
                  (portalErrors.errors.length > 0 ? (
                    <div className="max-h-48 overflow-y-auto rounded border border-red-200">
                      <table className="w-full text-xs">
                        <thead className="bg-red-50 text-red-800">
                          <tr>
                            <th className="text-left px-2 py-1">Table</th>
                            <th className="text-left px-2 py-1">Bill / row</th>
                            <th className="text-left px-2 py-1">Error</th>
                          </tr>
                        </thead>
                        <tbody>
                          {portalErrors.errors.map((e, i) => (
                            <tr key={i} className="border-t border-red-100 align-top">
                              <td className="px-2 py-1 whitespace-nowrap">{e.table}</td>
                              <td className="px-2 py-1 font-mono">{e.ref || "—"}</td>
                              <td className="px-2 py-1">
                                {e.code && <span className="font-mono text-red-700 mr-1">{e.code}</span>}
                                {e.message}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-xs text-emerald-700">No error rows in that file.</p>
                  ))}
                <p className="text-xs text-slate-500">
                  On the portal: Prepare Offline → <b>Generate error report</b> → download. Import it here to see which bills
                  failed, fix them in Ezzy ERP, then Generate and upload again.
                </p>
              </div>

              <div className={cn("rounded-md border px-3 py-2", gstr1FiledRecord ? "border-emerald-200 bg-emerald-50" : "border-slate-200")}>
                {gstr1FiledRecord ? (
                  <p className="text-emerald-800">
                    <b>Filed</b> on {format(new Date(gstr1FiledRecord.filedAt), "d MMM yyyy")}
                    {gstr1FiledRecord.filedBy ? ` by ${gstr1FiledRecord.filedBy}` : ""}
                    {gstr1FiledRecord.arn ? ` · ARN ${gstr1FiledRecord.arn}` : ""}. Bills of this period are locked; undo it on{" "}
                    <button type="button" className="underline font-semibold" onClick={() => orgNavigate("/gst-filing")}>
                      GST Filing
                    </button>
                    .
                  </p>
                ) : gstr1CanMark ? (
                  <>
                    <p className="font-semibold text-slate-700 mb-1">After filing on the portal</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        value={markArn}
                        onChange={(e) => setMarkArn(e.target.value.toUpperCase())}
                        placeholder="ARN from the portal (optional)"
                        className="h-8 w-60 font-mono text-xs"
                        maxLength={20}
                      />
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white"
                        onClick={() => void markGstr1Filed()}
                        disabled={markingFiled}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                        Mark {gstr1Check.fp ? filingPeriodLabel(gstr1Check.fp) : "period"} as filed
                      </Button>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Locks the bills of this period against edits and deletes, so the filed return and Ezzy ERP stay the same.
                      The due-date reminder for this return stops.
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-slate-500">
                    {filingScheme === "qrmp" || filingScheme === "composition"
                      ? "This shop files quarterly: generate the whole quarter (for example Oct–Dec) to mark it filed."
                      : "Generate exactly one month to mark it filed here, or use the GST Filing page."}
                  </p>
                )}
              </div>
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setGstr1CheckOpen(false)}>Close</Button>
            <Button
              className="bg-blue-600 hover:bg-blue-700 text-white"
              onClick={downloadGstr1Json}
              disabled={!gstr1Check?.json}
            >
              <Download className="h-4 w-4 mr-1" />
              Download JSON
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

/** "102026" → "Oct 2026". */
function filingPeriodLabel(fp: string): string {
  const month = Number(fp.slice(0, 2));
  const year = Number(fp.slice(2));
  if (!month || !year) return fp;
  return format(new Date(year, month - 1, 1), "MMM yyyy");
}

function renderGstr1Issues(issues: Gstr1Issue[], tone: string) {
  return (
    <ul className={cn("list-disc pl-5 space-y-1", tone)}>
      {issues.map((issue, i) => (
        <li key={`${issue.code}-${i}`}>
          {issue.message}
          {issue.refs && issue.refs.length > 0 && (
            <span className="block text-xs opacity-80 break-words">
              {issue.refs.join(", ")}
              {issue.refs.length >= 25 ? ", …" : ""}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

export default GSTReports;
