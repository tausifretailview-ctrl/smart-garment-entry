import { useState } from "react";
import { History, MapPin } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import type { OlderStockOption } from "@/lib/data/olderStockSameItem";
import { cn } from "@/lib/utils";

const fmtQty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, ""));
const fmtDate = (ymd: string) => {
  const d = new Date(`${ymd}T00:00:00`);
  return Number.isNaN(d.getTime()) ? ymd : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};
const ageText = (days: number) => (days >= 60 ? `${Math.round(days / 30)} months old` : `${days} day${days === 1 ? "" : "s"} old`);

/**
 * Small icon on a Sale Bill line when the same item (product, size, colour) has barcodes bought
 * earlier that still have stock. Opening it lists them, oldest first, with where they are; "Use
 * this" moves the line's qty (as many as the shop has) to that barcode. Screen only, not printed.
 */
export function SaleLineOlderStock({
  productName,
  lineQty,
  options,
  onUse,
}: {
  productName: string;
  lineQty: number;
  options: OlderStockOption[];
  onUse: (variantId: string, qty: number) => void;
}) {
  const [open, setOpen] = useState(false);
  if (options.length === 0) return null;
  const totalOld = options.reduce((s, o) => s + o.stockLeft, 0);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          tabIndex={-1}
          data-testid="sale-line-older-stock-button"
          aria-label={`Older stock of ${productName}: ${fmtQty(totalOld)} pieces`}
          title={`Older stock of this item: ${fmtQty(totalOld)} pcs`}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          className={cn(
            "relative inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-amber-300 bg-amber-50 text-amber-700 shadow-sm hover:bg-amber-100 print:hidden",
            open && "border-amber-500 bg-amber-500 text-white hover:bg-amber-500",
          )}
        >
          <History className="h-3.5 w-3.5" strokeWidth={2.5} />
          <span className="absolute -right-1 -top-1 min-w-[0.875rem] rounded-full bg-amber-600 px-0.5 text-[9px] font-bold leading-[0.875rem] text-white">
            {options.length}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        className="w-[22rem] p-0"
        data-testid="sale-line-older-stock-popover"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b bg-amber-50 px-3 py-2">
          <p className="text-sm font-bold text-amber-900">Older stock of this item</p>
          <p className="truncate text-xs font-semibold text-amber-900/80" title={productName}>
            {productName}
          </p>
          <p className="text-xs text-amber-800/80">Bought before this barcode, still in stock. Sell these first?</p>
        </div>
        <ul className="max-h-72 divide-y overflow-y-auto">
          {options.map((o) => {
            const take = Math.min(lineQty, o.shopQty);
            return (
              <li key={o.variantId} className="px-3 py-2" data-testid="sale-line-older-stock-option">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-sm font-semibold text-blue-700">{o.barcode || "—"}</p>
                    <p className="text-xs text-slate-600">
                      Bought {fmtDate(o.boughtOn)} · <span className="font-semibold text-amber-700">{ageText(o.ageDays)}</span>
                    </p>
                  </div>
                  <div className="shrink-0 text-right text-xs text-slate-600">
                    <p>
                      MRP <span className="font-semibold tabular-nums text-slate-800">{o.mrp}</span>
                    </p>
                    <p>
                      Rate <span className="font-semibold tabular-nums text-slate-800">{o.salePrice}</span>
                    </p>
                  </div>
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                    <span className={cn("font-semibold", o.shopQty > 0 ? "text-emerald-700" : "text-slate-400")}>
                      In shop {fmtQty(o.shopQty)}
                    </span>
                    {o.places.map((p) => (
                      <span key={p.name} className="inline-flex items-center gap-0.5 font-semibold text-violet-700">
                        <MapPin className="h-3 w-3" />
                        {p.name} {fmtQty(p.qty)}
                      </span>
                    ))}
                  </p>
                  {take > 0 ? (
                    <Button
                      size="sm"
                      className="h-7 shrink-0 bg-teal-600 px-2.5 text-xs font-semibold text-white hover:bg-teal-700"
                      aria-label={`Use older barcode ${o.barcode}`}
                      onClick={() => {
                        setOpen(false);
                        onUse(o.variantId, take);
                      }}
                    >
                      {take < lineQty ? `Use ${fmtQty(take)} from this` : "Use this"}
                    </Button>
                  ) : (
                    <span className="shrink-0 text-[11px] text-slate-500">Move to shop first</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="border-t px-3 py-1.5 text-[11px] text-muted-foreground">
          "Use this" bills the older barcode at its own price; the newer piece stays in stock.
        </p>
      </PopoverContent>
    </Popover>
  );
}
