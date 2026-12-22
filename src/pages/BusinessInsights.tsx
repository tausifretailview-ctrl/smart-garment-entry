import { useCallback, useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { ArrowLeft, LineChart } from "lucide-react";
import { useLocation } from "react-router-dom";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { isDeadSlowMovingInsightsState } from "@/utils/dashboardStockHealth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import type { CustomerGroupKey } from "@/lib/data/businessAnalysisData";
import { BusinessOverviewTab, type AttentionTarget } from "@/components/business-insights/BusinessOverviewTab";
import { CustomerAnalysisTab } from "@/components/business-insights/CustomerAnalysisTab";
import {
  comparisonRange,
  matchPreset,
  PERIOD_PRESETS,
  presetRange,
} from "@/components/business-insights/businessAnalysisUtils";
import { ExecutiveSummaryTab } from "@/components/business-insights/ExecutiveSummaryTab";
import { ProfitabilityTab } from "@/components/business-insights/ProfitabilityTab";
import { StockHealthTab } from "@/components/business-insights/StockHealthTab";
import { SupplierAnalysisTab } from "@/components/business-insights/SupplierAnalysisTab";
import { SalesTrendsTab } from "@/components/business-insights/SalesTrendsTab";
import { QuietCustomersTab } from "@/components/business-insights/QuietCustomersTab";
import { ReorderAnalysisTab } from "@/components/business-insights/ReorderAnalysisTab";

type InsightsTabId =
  | "overview"
  | "customers"
  | "executive-summary"
  | "profitability"
  | "stock-health"
  | "supplier-analysis"
  | "sales-trends"
  | "quiet-customers"
  | "reorder-analysis";

const TAB_ITEMS: { id: InsightsTabId; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "customers", label: "Customers" },
  { id: "executive-summary", label: "Executive Summary" },
  { id: "profitability", label: "Profitability" },
  { id: "stock-health", label: "Stock Health" },
  { id: "supplier-analysis", label: "Supplier Analysis" },
  { id: "sales-trends", label: "Sales Trends" },
  { id: "quiet-customers", label: "Quiet Customers" },
  { id: "reorder-analysis", label: "Reorder Analysis" },
];

export default function BusinessInsights() {
  const { orgNavigate } = useOrgNavigation();
  const location = useLocation();
  const openDeadSlowMoving = isDeadSlowMovingInsightsState(location.state);
  const initialRange = useMemo(() => presetRange("month"), []);
  const [startDate, setStartDate] = useState(initialRange.startDate);
  const [endDate, setEndDate] = useState(initialRange.endDate);
  const [selectedTab, setSelectedTab] = useState<InsightsTabId>(
    openDeadSlowMoving ? "stock-health" : "overview",
  );
  const [visitedTabs, setVisitedTabs] = useState<Set<InsightsTabId>>(
    () => new Set(openDeadSlowMoving ? ["stock-health"] : ["overview"]),
  );

  const shouldMountTab = useCallback(
    (tab: InsightsTabId) => visitedTabs.has(tab),
    [visitedTabs],
  );

  const handleTabChange = useCallback((tab: string) => {
    const id = tab as InsightsTabId;
    setSelectedTab(id);
    setVisitedTabs((prev) => (prev.has(id) ? prev : new Set([...prev, id])));
  }, []);

  useEffect(() => {
    if (!openDeadSlowMoving) return;
    handleTabChange("stock-health");
  }, [openDeadSlowMoving, location.key, handleTabChange]);

  const [withLastYear, setWithLastYear] = useState(true);
  const [customerGroup, setCustomerGroup] = useState<CustomerGroupKey | null>(null);
  const [stockSubTab, setStockSubTab] = useState<{ tab: "low-stock" | "slow-moving"; key: number } | null>(null);
  const range = useMemo(() => ({ startDate, endDate }), [startDate, endDate]);
  const compare = useMemo(
    () => (startDate && endDate ? comparisonRange(range, withLastYear) : range),
    [range, startDate, endDate, withLastYear],
  );
  const preset = matchPreset(range);
  const pickRange = useCallback((next: { startDate: string; endDate: string }) => {
    setStartDate(next.startDate);
    setEndDate(next.endDate);
  }, []);
  const openFromOverview = (target: AttentionTarget) => {
    if (target === "at-risk") {
      setCustomerGroup("at_risk");
      handleTabChange("customers");
    } else if (target === "reorder") {
      handleTabChange("reorder-analysis");
    } else {
      setStockSubTab((prev) => ({ tab: "slow-moving", key: (prev?.key ?? 0) + 1 }));
      handleTabChange("stock-health");
    }
  };

  const showCompareSwitch = selectedTab === "overview" || selectedTab === "customers";
  const showSharedDateRange = selectedTab !== "quiet-customers" && selectedTab !== "reorder-analysis";

  return (
    <div className="business-insights-workspace flex flex-col bg-slate-50 px-2 sm:px-3 py-2 min-h-0 h-full overflow-hidden w-full">
      <div className="w-full min-w-0 flex flex-col flex-1 min-h-0 gap-2">
        {/* Toolbar — Vasy-style compact header */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <Button
              variant="outline"
              size="sm"
              className="h-9 px-3 text-sm shrink-0"
              onClick={() => orgNavigate("/reports")}
            >
              <ArrowLeft className="h-4 w-4 mr-1" />
              Reports
            </Button>
            <div className="min-w-0">
              <h1 className="text-xl font-bold text-teal-700 tracking-tight leading-none flex items-center gap-2">
                <LineChart className="h-5 w-5 shrink-0" />
                Business Insights
              </h1>
              <p className="text-sm text-muted-foreground mt-1 truncate">
                Overview · Customers · Executive Summary · Profitability · Stock Health · Supplier · Sales Trends · Quiet
                Customers · Reorder Analysis
              </p>
            </div>
          </div>
          {showSharedDateRange ? (
            <div className="flex flex-wrap items-end gap-3 shrink-0">
              <div className="flex flex-wrap gap-1" role="group" aria-label="Period">
                {PERIOD_PRESETS.map(({ id, label }) => (
                  <Button
                    key={id}
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-pressed={preset === id}
                    className={cn(
                      "h-9 px-3 text-sm font-semibold",
                      preset === id && "border-teal-700 bg-teal-700 text-white hover:bg-teal-800 hover:text-white",
                    )}
                    onClick={() => pickRange(presetRange(id))}
                  >
                    {label}
                  </Button>
                ))}
              </div>
              <div className="space-y-1">
                <Label htmlFor="insights-from-date" className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  From
                </Label>
                <Input
                  id="insights-from-date"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="h-9 w-[9.5rem] text-sm border-slate-200 bg-white"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="insights-to-date" className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  To
                </Label>
                <Input
                  id="insights-to-date"
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="h-9 w-[9.5rem] text-sm border-slate-200 bg-white"
                />
              </div>
              {showCompareSwitch ? (
                <div
                  className="flex h-9 items-center gap-2 rounded-md border border-slate-200 bg-white px-3"
                  title="Off: compares with the same number of days just before"
                >
                  <Switch id="insights-compare" checked={withLastYear} onCheckedChange={setWithLastYear} />
                  <Label htmlFor="insights-compare" className="cursor-pointer text-sm">
                    Compare with last year
                  </Label>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground shrink-0 max-w-xs text-right">
              {selectedTab === "reorder-analysis"
                ? "Reorder Analysis uses its own 90/120/180-day lookback — the shared From/To range does not apply."
                : "Quiet Customers is as-of today — the shared From/To range does not apply."}
            </p>
          )}
        </div>

        <Tabs
          value={selectedTab}
          onValueChange={handleTabChange}
          className="flex flex-col flex-1 min-h-0 gap-2"
        >
          <TabsList className="no-print flex h-auto w-full flex-wrap justify-start gap-1 bg-transparent p-0 shrink-0">
            {TAB_ITEMS.map(({ id, label }) => (
              <TabsTrigger
                key={id}
                value={id}
                className={cn(
                  "h-9 px-4 text-sm font-semibold rounded-md border border-slate-200 bg-white text-slate-600 shadow-sm",
                  "data-[state=active]:bg-slate-700 data-[state=active]:text-white data-[state=active]:border-slate-700",
                )}
              >
                {label}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="overview" className="flex-1 min-h-0 flex flex-col mt-0 data-[state=inactive]:hidden">
            {shouldMountTab("overview") ? (
              <BusinessOverviewTab range={range} compare={compare} onPickRange={pickRange} onOpen={openFromOverview} />
            ) : null}
          </TabsContent>

          <TabsContent value="customers" className="flex-1 min-h-0 flex flex-col mt-0 data-[state=inactive]:hidden">
            {shouldMountTab("customers") ? (
              <CustomerAnalysisTab range={range} compare={compare} group={customerGroup} onGroupChange={setCustomerGroup} />
            ) : null}
          </TabsContent>

          <TabsContent value="executive-summary" className="flex-1 min-h-0 flex flex-col mt-0 data-[state=inactive]:hidden">
            {shouldMountTab("executive-summary") ? (
              <ExecutiveSummaryTab startDate={startDate} endDate={endDate} />
            ) : null}
          </TabsContent>

          <TabsContent value="profitability" className="flex-1 min-h-0 flex flex-col mt-0 data-[state=inactive]:hidden">
            {shouldMountTab("profitability") ? (
              <ProfitabilityTab startDate={startDate} endDate={endDate} />
            ) : null}
          </TabsContent>

          <TabsContent value="stock-health" className="flex-1 min-h-0 flex flex-col mt-0 data-[state=inactive]:hidden">
            {shouldMountTab("stock-health") ? (
              <StockHealthTab
                initialSubTab={stockSubTab?.tab ?? (openDeadSlowMoving ? "slow-moving" : "low-stock")}
                focusKey={stockSubTab ? `overview-${stockSubTab.key}` : openDeadSlowMoving ? location.key : undefined}
              />
            ) : null}
          </TabsContent>

          <TabsContent value="supplier-analysis" className="flex-1 min-h-0 flex flex-col mt-0 data-[state=inactive]:hidden">
            {shouldMountTab("supplier-analysis") ? (
              <SupplierAnalysisTab startDate={startDate} endDate={endDate} />
            ) : null}
          </TabsContent>

          <TabsContent value="sales-trends" className="flex-1 min-h-0 flex flex-col mt-0 data-[state=inactive]:hidden">
            {shouldMountTab("sales-trends") ? (
              <SalesTrendsTab startDate={startDate} endDate={endDate} />
            ) : null}
          </TabsContent>

          <TabsContent value="quiet-customers" className="flex-1 min-h-0 flex flex-col mt-0 data-[state=inactive]:hidden">
            {shouldMountTab("quiet-customers") ? <QuietCustomersTab /> : null}
          </TabsContent>

          <TabsContent value="reorder-analysis" className="flex-1 min-h-0 flex flex-col mt-0 data-[state=inactive]:hidden">
            {shouldMountTab("reorder-analysis") ? <ReorderAnalysisTab /> : null}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
