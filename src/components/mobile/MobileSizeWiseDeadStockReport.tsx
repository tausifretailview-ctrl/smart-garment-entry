import { useMemo, useRef, useState } from "react";
import { differenceInCalendarDays, format, subDays } from "date-fns";
import { CalendarIcon, X } from "lucide-react";
import { useSlowMovingStock, type SlowMovingStockRow } from "@/hooks/useBusinessInsights";
import { filterSlowMovingStockRows } from "@/utils/slowMovingStockFilter";
import {
  groupDeadStockBySize,
  inPurchaseRange,
  sizeOf,
  type SizeDeadStockSummaryRow,
} from "@/utils/sizeWiseDeadStock";
import { MobileReportSearchBar } from "@/components/mobile/MobileReportSearchBar";
import { MobileReportTable, type ReportTableColumn } from "@/components/mobile/MobileReportTable";
import { ReportExportButton } from "@/components/mobile/ReportExportButton";
import { MetricCard } from "@/components/mobile/MobileReportMetricCard";
import { buildCsvFromReportTable } from "@/utils/reportCsvExport";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const fmt = (v: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(v);

const QUICK_DAYS = [30, 60, 90, 180];
const ITEM_LIMIT = 500;

function DateButton({
  label,
  value,
  onChange,
  align = "start",
}: {
  label: string;
  value: Date | null;
  onChange: (d: Date) => void;
  align?: "start" | "end";
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="text-xs flex-1 justify-start">
          <CalendarIcon className="h-3 w-3 mr-1" />
          {value ? format(value, "dd-MM-yyyy") : label}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align={align}>
        <Calendar
          mode="single"
          selected={value ?? undefined}
          disabled={(d) => d > new Date()}
          onSelect={(d) => {
            if (d) {
              onChange(d);
              setOpen(false);
            }
          }}
          className="p-3 pointer-events-auto"
        />
      </PopoverContent>
    </Popover>
  );
}

export function MobileSizeWiseDeadStockReport({ orgId }: { orgId?: string }) {
  const today = useMemo(() => new Date(), []);
  const [noSaleSince, setNoSaleSince] = useState<Date>(() => subDays(new Date(), 90));
  const [boughtFrom, setBoughtFrom] = useState<Date | null>(null);
  const [boughtTo, setBoughtTo] = useState<Date | null>(null);
  const [search, setSearch] = useState("");
  const [selectedSize, setSelectedSize] = useState<string | null>(null);
  const sizeTableRef = useRef<HTMLDivElement>(null);
  const itemTableRef = useRef<HTMLDivElement>(null);

  // RPC keeps rows whose last sale is before (today − days) → before the picked date.
  const daysThreshold = Math.max(0, differenceInCalendarDays(today, noSaleSince));
  const { data, isLoading, isError, refetch } = useSlowMovingStock(orgId, daysThreshold);

  const filtered = useMemo(() => {
    const list = (data || []).filter((r) => inPurchaseRange(r.last_purchase_date, boughtFrom, boughtTo));
    return filterSlowMovingStockRows(list, search);
  }, [data, boughtFrom, boughtTo, search]);

  const sizeRows = useMemo(() => groupDeadStockBySize(filtered), [filtered]);

  const totals = useMemo(
    () =>
      sizeRows.reduce(
        (a, r) => ({ items: a.items + r.items, stock: a.stock + r.stock, value: a.value + r.value }),
        { items: 0, stock: 0, value: 0 },
      ),
    [sizeRows],
  );

  const activeSize = selectedSize && sizeRows.some((r) => r.size === selectedSize) ? selectedSize : null;

  const itemRows = useMemo(() => {
    if (!activeSize) return [];
    return filtered.filter((r) => sizeOf(r) === activeSize).slice(0, ITEM_LIMIT);
  }, [filtered, activeSize]);

  const sizeColumns: ReportTableColumn<SizeDeadStockSummaryRow>[] = [
    {
      key: "size",
      header: "Size",
      sticky: true,
      csvText: (r) => r.size,
      render: (r) => (
        <span className={cn("font-bold", r.size === activeSize ? "text-primary" : "text-foreground")}>{r.size}</span>
      ),
    },
    { key: "items", header: "Items", align: "right", csvText: (r) => String(r.items), render: (r) => r.items },
    {
      key: "stock",
      header: "Stock",
      align: "right",
      csvText: (r) => String(r.stock),
      render: (r) => <span className="font-bold text-orange-600">{r.stock}</span>,
    },
    { key: "value", header: "Value", align: "right", csvText: (r) => fmt(r.value), render: (r) => fmt(r.value) },
  ];

  const itemColumns: ReportTableColumn<SlowMovingStockRow>[] = [
    {
      key: "product",
      header: "Product Name",
      sticky: true,
      minWidth: "min-w-[130px]",
      csvText: (r) => (r.brand ? `${r.product_name} — ${r.brand}` : r.product_name || ""),
      render: (r) => (
        <div className="min-w-[130px] max-w-[170px]">
          <p className="font-semibold truncate">{r.product_name}</p>
          <p className="text-[11px] text-muted-foreground truncate">
            {[r.brand, r.color].filter(Boolean).join(" · ") || r.barcode || ""}
          </p>
        </div>
      ),
    },
    { key: "size", header: "Size", align: "right", csvText: (r) => r.size || "", render: (r) => r.size },
    {
      key: "stock",
      header: "Stock",
      align: "right",
      csvText: (r) => String(r.current_stock ?? 0),
      render: (r) => <span className="font-bold text-orange-600">{r.current_stock ?? 0}</span>,
    },
    {
      key: "value",
      header: "Value",
      align: "right",
      csvText: (r) => fmt(Number(r.stock_value) || 0),
      render: (r) => fmt(Number(r.stock_value) || 0),
    },
    {
      key: "lastSold",
      header: "Last Sold",
      align: "right",
      csvText: (r) => (r.last_sold_date ? format(new Date(r.last_sold_date), "dd/MM/yy") : "Never"),
      render: (r) => (
        <span className={cn("text-[11px]", !r.last_sold_date && "text-destructive font-semibold")}>
          {r.last_sold_date ? format(new Date(r.last_sold_date), "dd/MM/yy") : "Never"}
        </span>
      ),
    },
    {
      key: "bought",
      header: "Last Bought",
      align: "right",
      csvText: (r) => (r.last_purchase_date ? format(new Date(r.last_purchase_date), "dd/MM/yy") : ""),
      render: (r) => (
        <span className="text-[11px]">
          {r.last_purchase_date ? format(new Date(r.last_purchase_date), "dd/MM/yy") : "—"}
        </span>
      ),
    },
  ];

  const sinceLabel = format(noSaleSince, "dd-MM-yyyy");
  const fileDate = format(noSaleSince, "ddMMyyyy");

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-border/40 bg-card p-2.5 space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">No sale since</p>
        <div className="flex gap-1.5 flex-wrap">
          {QUICK_DAYS.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setNoSaleSince(subDays(today, d))}
              className={cn(
                "px-2.5 py-1.5 rounded-md text-xs font-semibold touch-manipulation",
                daysThreshold === d ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
              )}
            >
              {d}d+
            </button>
          ))}
        </div>
        <DateButton label="Pick date" value={noSaleSince} onChange={setNoSaleSince} />

        <p className="pt-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Purchased between (optional)
        </p>
        <div className="flex gap-2 items-center">
          <DateButton label="From" value={boughtFrom} onChange={setBoughtFrom} />
          <DateButton label="To" value={boughtTo} onChange={setBoughtTo} align="end" />
          {boughtFrom || boughtTo ? (
            <button
              type="button"
              aria-label="Clear purchase dates"
              onClick={() => {
                setBoughtFrom(null);
                setBoughtTo(null);
              }}
              className="p-1.5 rounded-md text-muted-foreground touch-manipulation"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </div>

      <MobileReportSearchBar value={search} onChange={setSearch} placeholder="Search product, brand…" />

      {isLoading ? (
        <div className="space-y-2">{[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-10 rounded-lg" />)}</div>
      ) : isError ? (
        <div className="text-center py-12 space-y-3">
          <p className="text-muted-foreground text-sm">Could not load dead stock.</p>
          <button type="button" onClick={() => refetch()} className="text-sm font-semibold text-primary">
            Try again
          </button>
        </div>
      ) : !sizeRows.length ? (
        <div className="text-center py-12">
          <p className="text-muted-foreground text-sm">No dead stock for these dates.</p>
        </div>
      ) : (
        <>
          <div className="flex gap-2">
            <MetricCard label="Sizes" value={String(sizeRows.length)} />
            <MetricCard label="Stock Qty" value={String(totals.stock)} color="text-orange-600" />
            <MetricCard label="Stuck Value" value={fmt(totals.value)} color="text-destructive" />
          </div>

          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-sky-700">Size-wise (no sale since {sinceLabel})</p>
            <ReportExportButton
              fileBaseName={`dead-stock-size-wise-${fileDate}`}
              buildCsv={() => buildCsvFromReportTable(sizeColumns, sizeRows)}
              tableRef={sizeTableRef}
            />
          </div>
          <p className="text-[11px] text-muted-foreground -mt-2">Tap a size to see its items.</p>
          <MobileReportTable
            ref={sizeTableRef}
            variant="statement"
            columns={sizeColumns}
            rows={sizeRows}
            rowKey={(r) => r.size}
            onRowClick={(r) => setSelectedSize((cur) => (cur === r.size ? null : r.size))}
          />

          {activeSize ? (
            <>
              <div className="flex items-center justify-between pt-2">
                <p className="text-sm font-semibold text-sky-700">Size {activeSize} items</p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedSize(null)}
                    className="text-xs font-semibold text-muted-foreground touch-manipulation"
                  >
                    Close
                  </button>
                  <ReportExportButton
                    fileBaseName={`dead-stock-size-${activeSize.replace(/[^\w-]+/g, "_")}-${fileDate}`}
                    buildCsv={() => buildCsvFromReportTable(itemColumns, itemRows)}
                    tableRef={itemTableRef}
                  />
                </div>
              </div>
              <MobileReportTable
                ref={itemTableRef}
                variant="statement"
                columns={itemColumns}
                rows={itemRows}
                rowKey={(r) => r.variant_id}
              />
              {itemRows.length >= ITEM_LIMIT ? (
                <p className="text-[11px] text-muted-foreground">Showing first {ITEM_LIMIT} items. Use search to narrow.</p>
              ) : null}
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
