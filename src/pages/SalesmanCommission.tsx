import { istCalendarYmd } from "@/lib/localDayBounds";
import { useState, useMemo, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useToast } from "@/hooks/use-toast";
import type * as XLSXType from "xlsx";
/** Lazily loaded on export — keeps the xlsx bundle off this page's initial chunk. */
let xlsxModulePromise: Promise<typeof XLSXType> | null = null;
const loadXlsx = (): Promise<typeof XLSXType> => (xlsxModulePromise ??= import("xlsx"));

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { format, startOfMonth, endOfMonth, startOfQuarter, endOfQuarter, startOfYear, endOfYear } from "date-fns";
import { TrendingUp, CheckCircle, Download, Plus, Trash2, ArrowLeft, RefreshCw, AlertTriangle, Undo2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ListTableSkeleton } from "@/components/skeletons/ListPageSkeleton";
import { cn } from "@/lib/utils";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import {
  INSIGHTS_BODY_CELL,
  INSIGHTS_BODY_CELL_NUM,
  INSIGHTS_BODY_ROW,
  INSIGHTS_NEUTRAL_TH,
  InsightsKpiCard,
  InsightsPanel,
  InsightsTableHeader,
} from "@/components/business-insights/insightsLayout";
import {
  enrichCommissionsWithSaleItems,
  type EnrichedCommissionRow,
} from "@/utils/salesmanCommissionDisplay";
import { isDailyIncentiveUiOrg } from "@/utils/dailySalesmanIncentive";
import { DailySalesmanIncentivePanel } from "@/components/DailySalesmanIncentivePanel";
import {
  fetchSaleIdsForPeriod,
  findSaleIdsMissingCommission,
  syncSaleCommissions,
  type SyncSaleCommissionsResult,
} from "@/utils/syncSaleCommissions";

const COMMISSION_TAB_TRIGGER = cn(
  "rounded-md px-3 py-1.5 text-sm font-semibold text-slate-600",
  "data-[state=active]:bg-slate-700 data-[state=active]:text-white data-[state=active]:shadow-sm",
);

const RULE_TYPES = [
  { value: "default", label: "Default (all products)" },
  { value: "brand", label: "By Brand" },
  { value: "category", label: "By Category" },
  { value: "style", label: "By Style" },
  { value: "product", label: "By Product" },
];

const PERIODS = [
  { value: "today", label: "Today" },
  { value: "this_month", label: "Monthly" },
  { value: "this_quarter", label: "Quarterly" },
  { value: "this_year", label: "Yearly" },
  { value: "custom", label: "Custom" },
];

const todayYmd = () => format(new Date(), "yyyy-MM-dd");

const getPeriodDates = (period: string, customStart: string, customEnd: string) => {
  const now = new Date();
  switch (period) {
    case "today":
      return { start: todayYmd(), end: todayYmd() };
    case "this_month":
      return { start: format(startOfMonth(now), "yyyy-MM-dd"), end: format(endOfMonth(now), "yyyy-MM-dd") };
    case "this_quarter":
      return { start: format(startOfQuarter(now), "yyyy-MM-dd"), end: format(endOfQuarter(now), "yyyy-MM-dd") };
    case "this_year":
      return { start: format(startOfYear(now), "yyyy-MM-dd"), end: format(endOfYear(now), "yyyy-MM-dd") };
    case "custom":
      return { start: customStart || todayYmd(), end: customEnd || todayYmd() };
    default:
      return { start: todayYmd(), end: todayYmd() };
  }
};

const fmt = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

export default function SalesmanCommission() {
  const { currentOrganization } = useOrganization();
  const { orgNavigate } = useOrgNavigation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [period, setPeriod] = useState("today");
  const [customStart, setCustomStart] = useState(todayYmd);
  const [customEnd, setCustomEnd] = useState(todayYmd);
  const [filterSalesman, setFilterSalesman] = useState("all");
  // "Mark Unpaid" asks once before moving paid commission back to pending.
  const [unpayTarget, setUnpayTarget] = useState<{ ids: string[]; label: string; amount: number } | null>(null);
  const [filterStatus, setFilterStatus] = useState("all");
  const [txSearch, setTxSearch] = useState("");
  const [activeTab, setActiveTab] = useState("overview");

  const [showRuleDialog, setShowRuleDialog] = useState(false);
  const [ruleEmployee, setRuleEmployee] = useState("");
  const [ruleType, setRuleType] = useState("default");
  const [ruleValue, setRuleValue] = useState("");
  const [rulePercent, setRulePercent] = useState(1);
  const [ruleNotes, setRuleNotes] = useState("");
  const [editingRule, setEditingRule] = useState<any>(null);

  const { start, end } = getPeriodDates(period, customStart, customEnd);
  const [showRebuild, setShowRebuild] = useState(false);
  const [rebuildResult, setRebuildResult] = useState<(SyncSaleCommissionsResult & { range: string }) | null>(null);
  const showDailyIncentiveTab = isDailyIncentiveUiOrg(currentOrganization?.id);

  const { data: employees = [], isSuccess: employeesLoaded } = useQuery({
    queryKey: ["employees-commission-page", currentOrganization?.id],
    queryFn: async () => {
      const { data } = await supabase.from("employees").select("id, employee_name, commission_percent, status, designation").eq("organization_id", currentOrganization!.id).is("deleted_at", null).eq("status", "active").order("employee_name");
      return data || [];
    },
    enabled: !!currentOrganization?.id,
  });

  const { data: rules = [], isLoading: rulesLoading } = useQuery({
    queryKey: ["commission-rules-page", currentOrganization?.id],
    queryFn: async () => {
      const { data } = await (supabase.from("commission_rules" as any) as any).select("*").eq("organization_id", currentOrganization!.id).order("employee_name").order("rule_type");
      return data || [];
    },
    enabled: !!currentOrganization?.id,
  });

  // Rebuild the period's commission rows from the bills (Sale Bills, edited / held POS bills,
  // per-line salesman). Paid rows are kept as they are.
  const rebuildMutation = useMutation({
    mutationFn: async () => {
      const orgId = currentOrganization!.id;
      const ids = await fetchSaleIdsForPeriod(orgId, start, end);
      const total: SyncSaleCommissionsResult = { bills: 0, rows: 0, paidKept: 0, noSalesmanBills: 0, noSalesmanAmount: 0 };
      const activeRules = (rules as any[]).filter((r) => r.is_active !== false);
      for (let i = 0; i < ids.length; i += 200) {
        const part = await syncSaleCommissions(orgId, ids.slice(i, i + 200), { employees, rules: activeRules });
        total.bills += part.bills;
        total.rows += part.rows;
        total.paidKept += part.paidKept;
        total.noSalesmanBills += part.noSalesmanBills;
        total.noSalesmanAmount += part.noSalesmanAmount;
      }
      return total;
    },
    onSuccess: (total) => {
      setShowRebuild(false);
      setRebuildResult({ ...total, range: `${start}|${end}` });
      void queryClient.invalidateQueries({ queryKey: ["salesman-commissions-page"] });
      void queryClient.invalidateQueries({ queryKey: ["commission-sale-items-discount"] });
      toast({
        title: "Commission rebuilt from bills",
        description: `${total.bills.toLocaleString("en-IN")} bills checked · ${total.rows.toLocaleString("en-IN")} commission rows${
          total.paidKept ? ` · ${total.paidKept} bills with paid commission kept as they are` : ""
        }`,
      });
    },
    onError: (err: any) => {
      toast({ title: "Could not rebuild commission", description: err?.message || "Try again", variant: "destructive" });
    },
  });

  // Safety net: a bill with a salesman but no commission row at all (the POS books commission
  // in the background right after the save; a print dialog, a closed or reloaded window or an
  // old app version can cut that short) gets its commission when this page shows its dates.
  // Once per period per visit; paid rows are never touched (syncSaleCommissions).
  const filledPeriodRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  useEffect(() => {
    const orgId = currentOrganization?.id;
    if (!orgId || !employeesLoaded || rulesLoading) return;
    const key = `${orgId}|${start}|${end}`;
    if (filledPeriodRef.current === key) return;
    filledPeriodRef.current = key;
    void (async () => {
      try {
        const missing = await findSaleIdsMissingCommission(orgId, start, end);
        if (missing.length === 0) return;
        const activeRules = (rules as any[]).filter((r) => r.is_active !== false);
        let bills = 0;
        for (let i = 0; i < missing.length; i += 200) {
          const part = await syncSaleCommissions(orgId, missing.slice(i, i + 200), { employees, rules: activeRules });
          bills += part.rows > 0 ? part.bills - part.noSalesmanBills : 0;
        }
        if (!mountedRef.current || bills <= 0) return;
        void queryClient.invalidateQueries({ queryKey: ["salesman-commissions-page"] });
        void queryClient.invalidateQueries({ queryKey: ["commission-sale-items-discount"] });
        toast({
          title: "Missing commission added",
          description: `${bills.toLocaleString("en-IN")} bill${bills === 1 ? "" : "s"} had a salesman but no commission.`,
        });
      } catch (err: any) {
        // The page still shows what is booked; Rebuild from bills is the manual route.
        filledPeriodRef.current = null;
        if (!mountedRef.current) return;
        toast({ title: "Could not check for missing commission", description: err?.message || "Try Rebuild from bills", variant: "destructive" });
      }
    })();
  }, [currentOrganization?.id, start, end, employeesLoaded, rulesLoading, employees, rules, queryClient, toast]);

  const { data: commissions = [], isLoading: commissionsLoading } = useQuery({
    queryKey: ["salesman-commissions-page", currentOrganization?.id, start, end, filterSalesman, filterStatus],
    queryFn: async () => {
      const page = (from: number) => {
        let q = (supabase.from("salesman_commissions" as any) as any).select("*").eq("organization_id", currentOrganization!.id).gte("sale_date", start).lte("sale_date", end).order("sale_date", { ascending: false }).order("id");
        if (filterSalesman !== "all") q = q.eq("employee_name", filterSalesman);
        if (filterStatus !== "all") q = q.eq("payment_status", filterStatus);
        return q.range(from, from + 999);
      };
      // Page past the 1000-row API cap so a busy month keeps every commission.
      const rows: any[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await page(from);
        if (error) throw error;
        rows.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      return rows;
    },
    enabled: !!currentOrganization?.id,
  });

  const saleIds = useMemo(
    () => [...new Set(commissions.map((c: any) => c.sale_id).filter(Boolean))] as string[],
    [commissions],
  );

  const { data: saleItems = [], isSuccess: saleItemsLoaded } = useQuery({
    queryKey: ["commission-sale-items-discount", currentOrganization?.id, saleIds.join(",")],
    queryFn: async () => {
      if (saleIds.length === 0) return [];
      // Chunk the sale ids (URL length) and page each chunk past the 1000-row cap:
      // a commission whose items are missing here is hidden as a deleted sale below.
      const rows: any[] = [];
      for (let i = 0; i < saleIds.length; i += 200) {
        const chunk = saleIds.slice(i, i + 200);
        for (let from = 0; ; from += 1000) {
          const { data, error } = await supabase
            .from("sale_items")
            .select("id, sale_id, product_id, product_name, quantity, line_total, discount_share, net_after_discount, discount_percent, salesman")
            .eq("organization_id", currentOrganization!.id)
            .in("sale_id", chunk)
            .is("deleted_at", null)
            .order("id")
            .range(from, from + 999);
          if (error) throw error;
          rows.push(...(data || []));
          if (!data || data.length < 1000) break;
        }
      }
      return rows;
    },
    enabled: !!currentOrganization?.id && saleIds.length > 0,
  });

  const { data: products = [] } = useQuery({
    queryKey: ["products-for-commission", currentOrganization?.id],
    queryFn: async () => {
      const { data } = await supabase.from("products").select("id, product_name, brand, category, style").eq("organization_id", currentOrganization!.id).is("deleted_at", null).order("product_name").limit(500);
      return data || [];
    },
    enabled: !!currentOrganization?.id,
  });

  const brands = [...new Set(products.map((p: any) => p.brand).filter(Boolean))].sort();
  const categories = [...new Set(products.map((p: any) => p.category).filter(Boolean))].sort();
  const styles = [...new Set(products.map((p: any) => p.style).filter(Boolean))].sort();

  // Commission rows are a point-in-time snapshot created when a sale is
  // made, and are never cleaned up if that sale is later cancelled/deleted
  // (confirmed: POS/26-27/283 was deleted 2026-09-20 15:22 but its two
  // commission rows, ₹4,224.30 + ₹4,383.70, remained and were still
  // counted as real revenue). saleItems above already excludes deleted
  // sale_items — reuse it to drop any commission row whose sale no longer
  // has live items, rather than firing an extra query.
  const liveSaleIdsWithItems = useMemo(
    () => new Set(saleItems.map((si: any) => si.sale_id)),
    [saleItems],
  );
  // Only drop rows once the items have loaded: while loading or after a failed
  // fetch, show every commission rather than silently hiding them all.
  const commissionsForLiveSales = useMemo(
    () =>
      saleItemsLoaded
        ? commissions.filter((c: any) => !c.sale_id || liveSaleIdsWithItems.has(c.sale_id))
        : commissions,
    [commissions, liveSaleIdsWithItems, saleItemsLoaded],
  );

  const enrichedCommissions = useMemo(
    () => enrichCommissionsWithSaleItems(commissionsForLiveSales, saleItems),
    [commissionsForLiveSales, saleItems],
  );

  const filteredCommissions = useMemo(() => {
    let list = enrichedCommissions;
    if (txSearch.trim()) {
      const q = txSearch.toLowerCase();
      list = list.filter((c) =>
        String(c.employee_name || "").toLowerCase().includes(q) ||
        String(c.sale_number || "").toLowerCase().includes(q) ||
        String(c.customer_name || "").toLowerCase().includes(q) ||
        String(c.product_name || "").toLowerCase().includes(q) ||
        String(c.brand || "").toLowerCase().includes(q),
      );
    }
    return list;
  }, [enrichedCommissions, txSearch]);

  const totalGross = enrichedCommissions.reduce((s, c) => s + c.grossSale, 0);
  const totalDiscount = enrichedCommissions.reduce((s, c) => s + c.discountAmount, 0);
  const totalNet = enrichedCommissions.reduce((s, c) => s + c.netSale, 0);
  const totalCommission = enrichedCommissions.reduce((s, c) => s + c.displayCommission, 0);
  const pendingCommission = enrichedCommissions
    .filter((c) => c.payment_status === "pending")
    .reduce((s, c) => s + c.displayCommission, 0);
  const paidCommission = enrichedCommissions
    .filter((c) => c.payment_status === "paid")
    .reduce((s, c) => s + c.displayCommission, 0);
  const avgRate = totalNet > 0 ? (totalCommission / totalNet) * 100 : 0;

  const salesmanSummary = useMemo(() => {
    const map: Record<string, {
      name: string;
      sales: number;
      discount: number;
      net: number;
      qty: number;
      commission: number;
      pending: number;
      paid: number;
      txCount: number;
    }> = {};
    enrichedCommissions.forEach((c) => {
      const name = String(c.employee_name || "—");
      if (!map[name]) {
        map[name] = { name, sales: 0, discount: 0, net: 0, qty: 0, commission: 0, pending: 0, paid: 0, txCount: 0 };
      }
      map[name].sales += c.grossSale;
      map[name].discount += c.discountAmount;
      map[name].net += c.netSale;
      map[name].qty += c.qty;
      map[name].commission += c.displayCommission;
      map[name].txCount += 1;
      if (c.payment_status === "pending") map[name].pending += c.displayCommission;
      if (c.payment_status === "paid") map[name].paid += c.displayCommission;
    });
    return Object.values(map).sort((a, b) => b.commission - a.commission);
  }, [enrichedCommissions]);

  const totalQty = enrichedCommissions.reduce((s, c) => s + c.qty, 0);

  const saveRule = useMutation({
    mutationFn: async () => {
      const emp = employees.find((e: any) => e.id === ruleEmployee);
      const payload = {
        organization_id: currentOrganization!.id,
        employee_id: ruleEmployee,
        employee_name: emp?.employee_name || "",
        rule_type: ruleType,
        rule_value: ruleType === "default" ? null : ruleValue,
        commission_percent: rulePercent,
        notes: ruleNotes || null,
        is_active: true,
      };
      if (editingRule) {
        const { error } = await (supabase.from("commission_rules" as any) as any).update(payload).eq("id", editingRule.id);
        if (error) throw error;
      } else {
        const { error } = await (supabase.from("commission_rules" as any) as any).insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["commission-rules-page"] });
      toast({ title: editingRule ? "Rule updated" : "Rule added" });
      resetRuleForm();
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const deleteRule = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await (supabase.from("commission_rules" as any) as any).delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["commission-rules-page"] });
      toast({ title: "Rule deleted" });
    },
  });

  const markPaid = useMutation({
    mutationFn: async (ids: string[]) => {
      // A busy salesman has hundreds of pending bills: one .in("id", ids) puts every
      // id in the URL, which grows past the server limit and the request fails.
      // Send the ids in chunks, like the sale_items fetch above.
      const paidDate = istCalendarYmd();
      for (let i = 0; i < ids.length; i += 150) {
        const { error } = await (supabase.from("salesman_commissions" as any) as any)
          .update({ payment_status: "paid", paid_date: paidDate })
          .eq("organization_id", currentOrganization!.id)
          .in("id", ids.slice(i, i + 150));
        if (error) throw error;
      }
      return ids.length;
    },
    onSuccess: (count: number) => {
      queryClient.invalidateQueries({ queryKey: ["salesman-commissions-page"] });
      toast({ title: "Marked as paid", description: `${count} bill${count === 1 ? "" : "s"} settled` });
    },
    onError: (e: any) => {
      queryClient.invalidateQueries({ queryKey: ["salesman-commissions-page"] });
      toast({ title: "Could not mark as paid", description: e?.message || String(e), variant: "destructive" });
    },
  });

  // Undo a mistaken "Mark Paid": back to pending and clear the paid date.
  const markUnpaid = useMutation({
    mutationFn: async (ids: string[]) => {
      for (let i = 0; i < ids.length; i += 150) {
        const { error } = await (supabase.from("salesman_commissions" as any) as any)
          .update({ payment_status: "pending", paid_date: null })
          .eq("organization_id", currentOrganization!.id)
          .eq("payment_status", "paid")
          .in("id", ids.slice(i, i + 150));
        if (error) throw error;
      }
      return ids.length;
    },
    onSuccess: (count: number) => {
      void queryClient.invalidateQueries({ queryKey: ["salesman-commissions-page"] });
      toast({ title: "Marked as unpaid", description: `${count} bill${count === 1 ? "" : "s"} moved back to pending` });
    },
    onError: (e: any) => {
      void queryClient.invalidateQueries({ queryKey: ["salesman-commissions-page"] });
      toast({ title: "Could not mark as unpaid", description: e?.message || String(e), variant: "destructive" });
    },
  });

  const resetRuleForm = () => {
    setShowRuleDialog(false);
    setEditingRule(null);
    setRuleEmployee("");
    setRuleType("default");
    setRuleValue("");
    setRulePercent(1);
    setRuleNotes("");
  };

  const editRule = (rule: any) => {
    setEditingRule(rule);
    setRuleEmployee(rule.employee_id);
    setRuleType(rule.rule_type);
    setRuleValue(rule.rule_value || "");
    setRulePercent(rule.commission_percent);
    setRuleNotes(rule.notes || "");
    setShowRuleDialog(true);
  };

  const exportToExcel = async () => {
    const data = filteredCommissions.map((c: EnrichedCommissionRow) => ({
      Date: c.sale_date,
      Invoice: c.sale_number,
      Salesman: c.employee_name,
      Customer: c.customer_name,
      Product: c.product_name || "-",
      Brand: c.brand || "-",
      "Sale (Gross)": c.grossSale,
      Discount: c.discountAmount,
      "Net Sale": c.netSale,
      Qty: c.qty,
      "Commission %": c.commission_percent,
      "Commission ₹": c.displayCommission,
      Rule: c.rule_type,
      Status: c.payment_status,
    }));
    const XLSX = await loadXlsx();
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Commission");
    XLSX.writeFile(wb, `Commission_Report_${start}_${end}.xlsx`);
  };

  const getRuleValueOptions = () => {
    switch (ruleType) {
      case "brand": return brands;
      case "category": return categories;
      case "style": return styles;
      case "product": return products.map((p: any) => ({ id: p.id, label: p.product_name }));
      default: return [];
    }
  };

  return (
    <div className="business-insights-workspace flex flex-col bg-slate-50 px-2 sm:px-3 py-2 min-h-0 h-full overflow-hidden w-full">
      <div className="w-full min-w-0 flex flex-col flex-1 min-h-0 gap-2">
        <div className="no-print flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <Button
              variant="outline"
              size="sm"
              className="h-9 px-3 text-sm shrink-0"
              onClick={() => orgNavigate("/")}
            >
              <ArrowLeft className="h-4 w-4 mr-1" />
              Home
            </Button>
            <div className="min-w-0">
              <h1 className="text-xl font-bold text-teal-700 tracking-tight leading-none flex items-center gap-2">
                <TrendingUp className="h-5 w-5 shrink-0" />
                Salesman Commission
              </h1>
              <p className="text-sm text-muted-foreground mt-1 truncate">
                {enrichedCommissions.length.toLocaleString("en-IN")} records · commission on net sale after discount
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="commission-period" className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Date filter
              </Label>
              <Select value={period} onValueChange={setPeriod}>
                <SelectTrigger id="commission-period" className="w-40 h-9 text-sm border-slate-200 bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PERIODS.map((p) => (
                    <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {period === "custom" && (
              <>
                <div className="space-y-1">
                  <Label htmlFor="commission-from" className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    From
                  </Label>
                  <Input
                    id="commission-from"
                    type="date"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    className="w-36 h-9 text-sm no-uppercase border-slate-200 bg-white"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="commission-to" className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    To
                  </Label>
                  <Input
                    id="commission-to"
                    type="date"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    className="w-36 h-9 text-sm no-uppercase border-slate-200 bg-white"
                  />
                </div>
              </>
            )}
            {period !== "custom" && (
              <p className="text-xs text-muted-foreground pb-2 tabular-nums">
                {start === end ? start : `${start} → ${end}`}
              </p>
            )}
            <Button
              variant="outline"
              size="sm"
              className="h-9 px-3 text-sm"
              data-testid="commission-rebuild"
              onClick={() => setShowRebuild(true)}
              disabled={!currentOrganization?.id || rebuildMutation.isPending}
              title="Rebuild this period's commission from the bills (Sale Bills, edited and held bills, per-line salesman)"
            >
              <RefreshCw className={cn("h-4 w-4 mr-1", rebuildMutation.isPending && "animate-spin")} />
              Rebuild from bills
            </Button>
          </div>
        </div>

        {rebuildResult && rebuildResult.range === `${start}|${end}` && rebuildResult.noSalesmanBills > 0 && (
          <div
            data-testid="commission-no-salesman"
            className="no-print flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 shrink-0"
          >
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>
              {(() => {
                const n = rebuildResult.noSalesmanBills;
                const one = n === 1;
                return `${n.toLocaleString("en-IN")} ${one ? "bill" : "bills"} (${fmt(rebuildResult.noSalesmanAmount)}) in this period ${
                  one ? "has" : "have"
                } no salesman, so ${one ? "it earns" : "they earn"} no commission.`;
              })()} Pick the salesman on those bills (POS / Sale Bill edit) and rebuild.
            </span>
          </div>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2 w-full shrink-0">
          <InsightsKpiCard label="Gross sales" value={totalGross} valueFormat="inr" tone="neutral" sub="Before discount" />
          <InsightsKpiCard label="Discount" value={totalDiscount} valueFormat="inr" tone="critical" sub="% off lines" />
          <InsightsKpiCard label="Net sales" value={totalNet} valueFormat="inr" tone="neutral" sub="After discount" />
          <InsightsKpiCard label="Qty" value={totalQty} valueFormat="int" tone="neutral" sub="Pieces sold" />
          <InsightsKpiCard label="Commission" value={totalCommission} valueFormat="inr" tone="positive" sub="On net" />
          <InsightsKpiCard label="Pending" value={pendingCommission} valueFormat="inr" tone={pendingCommission > 0 ? "attention" : "neutral"} sub="Unpaid" />
          <InsightsKpiCard label="Paid" value={paidCommission} valueFormat="inr" tone="positive" sub="Settled" />
          <InsightsKpiCard label="Avg rate" value={`${avgRate.toFixed(2)}%`} tone="neutral" sub="Of net sales" />
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="flex flex-col flex-1 min-h-0 gap-2">
          <TabsList className="no-print flex h-auto w-fit flex-wrap justify-start gap-1 bg-transparent p-0 shrink-0">
            <TabsTrigger value="overview" className={COMMISSION_TAB_TRIGGER}>Overview</TabsTrigger>
            <TabsTrigger value="rules" className={COMMISSION_TAB_TRIGGER}>Rules</TabsTrigger>
            <TabsTrigger value="transactions" className={COMMISSION_TAB_TRIGGER}>Transactions</TabsTrigger>
            <TabsTrigger value="compare" className={COMMISSION_TAB_TRIGGER}>Compare</TabsTrigger>
            {showDailyIncentiveTab ? (
              <TabsTrigger value="daily-incentive" className={COMMISSION_TAB_TRIGGER}>
                Daily incentive
              </TabsTrigger>
            ) : null}
          </TabsList>

          <TabsContent value="overview" className="mt-0 flex flex-1 min-h-0 flex-col data-[state=inactive]:hidden">
            <InsightsPanel
              className="flex-1 min-h-0"
              title="Salesman-wise summary"
              subtitle={
                commissionsLoading
                  ? "Loading…"
                  : `${salesmanSummary.length} salesman · ${totalQty.toLocaleString("en-IN")} pcs`
              }
            >
              {commissionsLoading ? (
                <div className="p-2"><ListTableSkeleton rows={8} columns={10} /></div>
              ) : salesmanSummary.length === 0 ? (
                <p className="text-sm text-muted-foreground py-8 text-center">No commission data for this period</p>
              ) : (
                <Table>
                  <InsightsTableHeader>
                    <TableHead className={INSIGHTS_NEUTRAL_TH}>Salesman</TableHead>
                    <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Sales</TableHead>
                    <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Discount</TableHead>
                    <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Net sale</TableHead>
                    <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Qty</TableHead>
                    <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Commission</TableHead>
                    <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Pending</TableHead>
                    <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Paid</TableHead>
                    <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Bills</TableHead>
                    <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Actions</TableHead>
                  </InsightsTableHeader>
                  <TableBody>
                    {salesmanSummary.map((s) => (
                      <TableRow key={s.name} className={INSIGHTS_BODY_ROW}>
                        <TableCell className={cn(INSIGHTS_BODY_CELL, "font-medium")}>{s.name}</TableCell>
                        <TableCell className={INSIGHTS_BODY_CELL_NUM}>{fmt(s.sales)}</TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL_NUM, "text-rose-600")}>{fmt(s.discount)}</TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL_NUM, "font-semibold")}>{fmt(s.net)}</TableCell>
                        <TableCell className={INSIGHTS_BODY_CELL_NUM}>{s.qty.toLocaleString("en-IN")}</TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL_NUM, "font-semibold")}>{fmt(s.commission)}</TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL_NUM, "text-amber-600")}>{fmt(s.pending)}</TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL_NUM, "text-emerald-600")}>{fmt(s.paid)}</TableCell>
                        <TableCell className={INSIGHTS_BODY_CELL_NUM}>{s.txCount}</TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL, "text-right")}>
                          {s.pending > 0 && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs"
                              disabled={markPaid.isPending}
                              onClick={() => {
                                const pendingIds = enrichedCommissions
                                  .filter((c) => c.employee_name === s.name && c.payment_status === "pending")
                                  .map((c) => c.id);
                                if (pendingIds.length > 0) markPaid.mutate(pendingIds);
                              }}
                            >
                              <CheckCircle className="h-3 w-3 mr-1" />Mark Paid
                            </Button>
                          )}
                          {s.paid > 0 && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 text-xs ml-1 text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                              disabled={markUnpaid.isPending}
                              title="Paid by mistake? Move this salesman's paid commission back to pending"
                              onClick={() => {
                                const paidIds = enrichedCommissions
                                  .filter((c) => c.employee_name === s.name && c.payment_status === "paid")
                                  .map((c) => c.id);
                                if (paidIds.length > 0) setUnpayTarget({ ids: paidIds, label: s.name, amount: s.paid });
                              }}
                            >
                              <Undo2 className="h-3 w-3 mr-1" />Mark Unpaid
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </InsightsPanel>
          </TabsContent>

          <TabsContent value="rules" className="mt-0 flex flex-1 min-h-0 flex-col data-[state=inactive]:hidden">
            <InsightsPanel
              className="flex-1 min-h-0"
              title="Commission rules"
              subtitle={rulesLoading ? "Loading…" : `${rules.length} rules`}
              toolbar={
                <Button size="sm" className="h-8" onClick={() => { resetRuleForm(); setShowRuleDialog(true); }}>
                  <Plus className="h-4 w-4 mr-1" />Add Rule
                </Button>
              }
            >
              {rulesLoading ? (
                <div className="p-2"><ListTableSkeleton rows={5} columns={5} /></div>
              ) : rules.length === 0 ? (
                <p className="text-sm text-muted-foreground py-8 text-center">No custom rules. Default employee commission % will be used.</p>
              ) : (
                <Table>
                  <InsightsTableHeader>
                    <TableHead className={INSIGHTS_NEUTRAL_TH}>Salesman</TableHead>
                    <TableHead className={INSIGHTS_NEUTRAL_TH}>Type</TableHead>
                    <TableHead className={INSIGHTS_NEUTRAL_TH}>Value</TableHead>
                    <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Rate %</TableHead>
                    <TableHead className={INSIGHTS_NEUTRAL_TH}>Status</TableHead>
                    <TableHead className={INSIGHTS_NEUTRAL_TH}>Notes</TableHead>
                    <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Actions</TableHead>
                  </InsightsTableHeader>
                  <TableBody>
                    {rules.map((r: any) => (
                      <TableRow key={r.id} className={INSIGHTS_BODY_ROW}>
                        <TableCell className={cn(INSIGHTS_BODY_CELL, "font-medium")}>{r.employee_name}</TableCell>
                        <TableCell className={INSIGHTS_BODY_CELL}><Badge variant="outline" className="text-xs">{r.rule_type}</Badge></TableCell>
                        <TableCell className={INSIGHTS_BODY_CELL}>{r.rule_value || "All"}</TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL_NUM, "font-semibold")}>{r.commission_percent}%</TableCell>
                        <TableCell className={INSIGHTS_BODY_CELL}><Badge variant={r.is_active ? "default" : "secondary"}>{r.is_active ? "Active" : "Inactive"}</Badge></TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL, "text-xs text-muted-foreground")}>{r.notes || "-"}</TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL, "text-right")}>
                          <div className="flex justify-end gap-1">
                            <Button size="sm" variant="ghost" className="h-7" onClick={() => editRule(r)}>Edit</Button>
                            <Button size="sm" variant="ghost" className="h-7 text-destructive" onClick={() => { if (confirm("Delete this rule?")) deleteRule.mutate(r.id); }}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </InsightsPanel>
          </TabsContent>

          <TabsContent value="transactions" className="mt-0 flex flex-1 min-h-0 flex-col data-[state=inactive]:hidden">
            <InsightsPanel
              className="flex-1 min-h-0"
              title="Commission records"
              subtitle={
                commissionsLoading
                  ? "Loading…"
                  : `${filteredCommissions.length.toLocaleString("en-IN")} rows`
              }
              toolbar={
                <div className="flex flex-wrap items-center gap-2">
                  <Input placeholder="Search..." value={txSearch} onChange={(e) => setTxSearch(e.target.value)} className="max-w-xs h-9 text-sm border-slate-200 bg-white" />
                  <Select value={filterSalesman} onValueChange={setFilterSalesman}>
                    <SelectTrigger className="w-44 h-9 text-sm border-slate-200 bg-white"><SelectValue placeholder="All Salesmen" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Salesmen</SelectItem>
                      {employees.map((e: any) => <SelectItem key={e.id} value={e.employee_name}>{e.employee_name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Select value={filterStatus} onValueChange={setFilterStatus}>
                    <SelectTrigger className="w-32 h-9 text-sm border-slate-200 bg-white"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Status</SelectItem>
                      <SelectItem value="pending">Pending</SelectItem>
                      <SelectItem value="paid">Paid</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button size="sm" variant="outline" className="h-9" onClick={exportToExcel}>
                    <Download className="h-4 w-4 mr-1" />Export
                  </Button>
                </div>
              }
            >
              {commissionsLoading ? (
                <div className="p-2"><ListTableSkeleton rows={8} columns={9} /></div>
              ) : filteredCommissions.length === 0 ? (
                <p className="text-sm text-muted-foreground py-8 text-center">No commission records found</p>
              ) : (
                <Table>
                  <InsightsTableHeader>
                    <TableHead className={INSIGHTS_NEUTRAL_TH}>Date</TableHead>
                    <TableHead className={INSIGHTS_NEUTRAL_TH}>Invoice</TableHead>
                    <TableHead className={INSIGHTS_NEUTRAL_TH}>Salesman</TableHead>
                    <TableHead className={INSIGHTS_NEUTRAL_TH}>Customer</TableHead>
                    <TableHead className={INSIGHTS_NEUTRAL_TH}>Product</TableHead>
                    <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Sale</TableHead>
                    <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Discount</TableHead>
                    <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Net</TableHead>
                    <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Qty</TableHead>
                    <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Rate</TableHead>
                    <TableHead className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Commission</TableHead>
                    <TableHead className={INSIGHTS_NEUTRAL_TH}>Rule</TableHead>
                    <TableHead className={INSIGHTS_NEUTRAL_TH}>Status</TableHead>
                  </InsightsTableHeader>
                  <TableBody>
                    {filteredCommissions.map((c) => (
                      <TableRow key={c.id} className={INSIGHTS_BODY_ROW}>
                        <TableCell className={cn(INSIGHTS_BODY_CELL, "text-xs")}>{String(c.sale_date || "")}</TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL, "text-xs font-mono")}>{String(c.sale_number || "")}</TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL, "font-medium text-sm")}>{String(c.employee_name || "")}</TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL, "text-sm")}>{String(c.customer_name || "-")}</TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL, "text-xs")}>{String(c.product_name || "-")}</TableCell>
                        <TableCell className={INSIGHTS_BODY_CELL_NUM}>{fmt(c.grossSale)}</TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL_NUM, "text-rose-600")}>{fmt(c.discountAmount)}</TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL_NUM, "font-medium")}>{fmt(c.netSale)}</TableCell>
                        <TableCell className={INSIGHTS_BODY_CELL_NUM}>{c.qty.toLocaleString("en-IN")}</TableCell>
                        <TableCell className={INSIGHTS_BODY_CELL_NUM}>{c.commission_percent}%</TableCell>
                        <TableCell className={cn(INSIGHTS_BODY_CELL_NUM, "font-semibold")}>{fmt(c.displayCommission)}</TableCell>
                        <TableCell className={INSIGHTS_BODY_CELL}><Badge variant="outline" className="text-[10px]">{String(c.rule_type || "")}</Badge></TableCell>
                        <TableCell className={INSIGHTS_BODY_CELL}>
                          <Badge
                            variant={c.payment_status === "paid" ? "default" : "secondary"}
                            className={c.payment_status === "pending" ? "bg-amber-100 text-amber-800 border-amber-200" : ""}
                          >
                            {String(c.payment_status || "")}
                          </Badge>
                          {c.payment_status === "paid" && (
                            <button
                              type="button"
                              className="ml-1 inline-flex items-center rounded p-0.5 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                              title="Mark this bill unpaid"
                              disabled={markUnpaid.isPending}
                              onClick={() =>
                                setUnpayTarget({
                                  ids: [c.id],
                                  label: `${String(c.employee_name || "")} · ${String(c.sale_number || "")}`,
                                  amount: c.displayCommission,
                                })
                              }
                            >
                              <Undo2 className="h-3 w-3" />
                            </button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </InsightsPanel>
          </TabsContent>

          <TabsContent value="compare" className="mt-0 flex flex-1 min-h-0 flex-col data-[state=inactive]:hidden">
            <InsightsPanel
              className="flex-1 min-h-0"
              title="Salesman comparison"
              subtitle={salesmanSummary.length === 0 ? "No data" : `${salesmanSummary.length} salesman`}
            >
              <div className="p-3 space-y-3">
                {salesmanSummary.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-8 text-center">No data to compare</p>
                ) : (
                  salesmanSummary.map((s, i) => {
                    const maxNet = Math.max(...salesmanSummary.map((x) => x.net));
                    const maxComm = Math.max(...salesmanSummary.map((x) => x.commission));
                    const netWidth = maxNet > 0 ? (s.net / maxNet) * 100 : 0;
                    const commWidth = maxComm > 0 ? (s.commission / maxComm) * 100 : 0;
                    return (
                      <div key={s.name} className="space-y-1.5 p-3 border border-slate-200 rounded-lg bg-white">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-base text-foreground">{i + 1}. {s.name}</span>
                          <span className="text-sm text-muted-foreground tabular-nums">
                            {s.txCount} bills · {s.qty.toLocaleString("en-IN")} pcs
                          </span>
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground w-16 shrink-0">Net</span>
                            <div className="flex-1 bg-muted rounded-full h-4 overflow-hidden">
                              <div className="bg-primary h-full rounded-full transition-all" style={{ width: `${netWidth}%` }} />
                            </div>
                            <span className="text-xs font-semibold w-24 text-right tabular-nums">{fmt(s.net)}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground w-16 shrink-0">Disc.</span>
                            <span className="text-xs font-semibold text-rose-600 tabular-nums">{fmt(s.discount)}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground w-16 shrink-0">Comm.</span>
                            <div className="flex-1 bg-muted rounded-full h-4 overflow-hidden">
                              <div className="bg-emerald-500 h-full rounded-full transition-all" style={{ width: `${commWidth}%` }} />
                            </div>
                            <span className="text-xs font-semibold w-24 text-right tabular-nums">{fmt(s.commission)}</span>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                          <span>Rate on net: <strong className="text-foreground">{s.net > 0 ? ((s.commission / s.net) * 100).toFixed(2) : 0}%</strong></span>
                          <span>Pending: <strong className="text-amber-600">{fmt(s.pending)}</strong></span>
                          <span>Paid: <strong className="text-emerald-600">{fmt(s.paid)}</strong></span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </InsightsPanel>
          </TabsContent>

          {showDailyIncentiveTab ? (
            <TabsContent value="daily-incentive" className="mt-0 flex flex-1 min-h-0 flex-col data-[state=inactive]:hidden">
              <DailySalesmanIncentivePanel rangeStart={start} rangeEnd={end} />
            </TabsContent>
          ) : null}
        </Tabs>
      </div>

      <Dialog open={showRuleDialog} onOpenChange={(v) => { if (!v) resetRuleForm(); else setShowRuleDialog(true); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editingRule ? "Edit Rule" : "Add Commission Rule"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Salesman *</Label>
              <Select value={ruleEmployee} onValueChange={setRuleEmployee}>
                <SelectTrigger><SelectValue placeholder="Select employee..." /></SelectTrigger>
                <SelectContent>
                  {employees.map((e: any) => <SelectItem key={e.id} value={e.id}>{e.employee_name} ({(e.commission_percent ?? 1)}% default)</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Rule Type</Label>
              <Select value={ruleType} onValueChange={(v) => { setRuleType(v); setRuleValue(""); }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {RULE_TYPES.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {ruleType !== "default" && (
              <div>
                <Label>Value</Label>
                {ruleType === "product" ? (
                  <Select value={ruleValue} onValueChange={setRuleValue}>
                    <SelectTrigger><SelectValue placeholder="Select product..." /></SelectTrigger>
                    <SelectContent>
                      {products.map((p: any) => <SelectItem key={p.id} value={p.id}>{p.product_name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                ) : (
                  <Select value={ruleValue} onValueChange={setRuleValue}>
                    <SelectTrigger><SelectValue placeholder={`Select ${ruleType}...`} /></SelectTrigger>
                    <SelectContent>
                      {(getRuleValueOptions() as string[]).map((v: string) => <SelectItem key={v} value={v}>{v}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
              </div>
            )}
            <div>
              <Label>Commission %</Label>
              <Input type="number" min="0" max="100" step="0.1" value={rulePercent} onChange={(e) => setRulePercent(parseFloat(e.target.value) || 0)} className="w-28" />
            </div>
            <div>
              <Label>Notes</Label>
              <Input value={ruleNotes} onChange={(e) => setRuleNotes(e.target.value)} placeholder="Optional notes..." />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={resetRuleForm}>Cancel</Button>
            <Button onClick={() => saveRule.mutate()} disabled={!ruleEmployee || (ruleType !== "default" && !ruleValue)}>
              {editingRule ? "Update" : "Save"} Rule
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={showRebuild} onOpenChange={(open) => !rebuildMutation.isPending && setShowRebuild(open)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rebuild commission from bills</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 text-sm text-slate-600">
            <p>
              Every bill from <b className="tabular-nums">{start}</b> to <b className="tabular-nums">{end}</b> (POS and
              Sale Bills) gets its commission worked out again from the bill: the line&apos;s salesman, else the bill&apos;s
              salesman, with today&apos;s rules.
            </p>
            <p>Bills whose commission is already marked <b>Paid</b> are kept exactly as they are.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowRebuild(false)} disabled={rebuildMutation.isPending}>
              Cancel
            </Button>
            <Button onClick={() => rebuildMutation.mutate()} disabled={rebuildMutation.isPending} data-testid="commission-rebuild-confirm">
              <RefreshCw className={cn("h-4 w-4 mr-1", rebuildMutation.isPending && "animate-spin")} />
              {rebuildMutation.isPending ? "Rebuilding…" : "Rebuild"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={!!unpayTarget} onOpenChange={(open) => !open && setUnpayTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Mark commission as unpaid?</AlertDialogTitle>
            <AlertDialogDescription>
              {unpayTarget
                ? `${unpayTarget.label}: ${unpayTarget.ids.length} paid bill${unpayTarget.ids.length === 1 ? "" : "s"} (${fmt(
                    unpayTarget.amount,
                  )}) in the selected period will go back to Pending and the paid date will be cleared.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-rose-600 hover:bg-rose-700"
              onClick={() => {
                if (unpayTarget) markUnpaid.mutate(unpayTarget.ids);
                setUnpayTarget(null);
              }}
            >
              Mark Unpaid
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
