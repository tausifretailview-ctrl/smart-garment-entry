import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ListRestart, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { FREE_NUMBERS_SHOWN, fetchFreeInvoiceNumbers } from "@/lib/data/freeInvoiceNumbers";

export const FREE_INVOICE_NUMBERS_QUERY_HEAD = "sale-bill-free-invoice-numbers";

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const dmy = (ymd: string) => (/^\d{4}-\d{2}-\d{2}$/.test(ymd) ? ymd.split("-").reverse().join("/") : ymd);

/**
 * Button inside the Sale Bill's Invoice No box (Settings → Sale "Reuse free invoice numbers"):
 * lists the numbers left free by deleted bills; picking one gives this bill that number.
 */
export function FreeInvoiceNumberPicker({
  orgId,
  saleSettings,
  picked,
  nextNumber,
  onPick,
}: {
  orgId: string;
  saleSettings: Record<string, unknown> | null | undefined;
  picked: string | null;
  nextNumber: string;
  onPick: (number: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const query = useQuery({
    queryKey: [FREE_INVOICE_NUMBERS_QUERY_HEAD, orgId, saleSettings?.invoice_numbering_format ?? "", saleSettings?.invoice_series_start ?? ""],
    enabled: open && !!orgId,
    staleTime: 15_000,
    queryFn: () => fetchFreeInvoiceNumbers(supabase as never, orgId, saleSettings as never),
  });
  const list = query.data ?? [];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md",
            picked ? "bg-amber-500 text-white hover:bg-amber-600" : "text-slate-500 hover:bg-slate-200 hover:text-slate-800",
          )}
          title="Use a free invoice number (left by a deleted bill)"
          aria-label="Free invoice numbers"
          data-testid="free-invoice-numbers-button"
        >
          <ListRestart className="h-4 w-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0" data-testid="free-invoice-numbers">
        <div className="border-b border-slate-100 px-3 py-2">
          <p className="text-[13px] font-bold text-slate-800">Free invoice numbers</p>
          <p className="text-[11px] text-slate-500">Left by deleted bills. This bill takes the number you pick.</p>
        </div>
        <div className="max-h-72 overflow-y-auto py-1">
          <button
            type="button"
            onClick={() => {
              onPick(null);
              setOpen(false);
            }}
            className={cn("flex w-full items-center justify-between px-3 py-2 text-left hover:bg-slate-50", !picked && "bg-blue-50")}
          >
            <span className="font-mono text-[14px] font-bold text-slate-800">{nextNumber}</span>
            <span className="text-[11px] font-semibold text-blue-700">Next number</span>
          </button>
          {query.isLoading ? (
            <div className="flex items-center gap-2 px-3 py-3 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Looking for free numbers…
            </div>
          ) : query.isError ? (
            <p className="px-3 py-3 text-sm text-red-600">Could not read the invoice numbers. Try again.</p>
          ) : list.length === 0 ? (
            <p className="px-3 py-3 text-sm text-slate-500" data-testid="free-invoice-numbers-none">
              No free numbers: the series has no gaps.
            </p>
          ) : (
            list.map((f) => (
              <button
                key={f.number}
                type="button"
                onClick={() => {
                  onPick(f.number);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full items-start justify-between gap-2 px-3 py-2 text-left hover:bg-amber-50",
                  picked === f.number && "bg-amber-50",
                )}
                data-testid="free-invoice-number"
              >
                <span className="font-mono text-[14px] font-bold text-slate-800">{f.number}</span>
                <span className="min-w-0 text-right text-[11px] leading-tight text-slate-500">
                  {f.deleted ? (
                    <>
                      Deleted bill{f.deleted.customerName ? ` · ${f.deleted.customerName}` : ""}
                      <span className="block">
                        {[dmy(f.deleted.date), f.deleted.amount ? inr(f.deleted.amount) : ""].filter(Boolean).join(" · ")}
                      </span>
                    </>
                  ) : (
                    "Free"
                  )}
                </span>
              </button>
            ))
          )}
          {list.length >= FREE_NUMBERS_SHOWN ? (
            <p className="px-3 py-2 text-[11px] text-slate-500">Showing the latest {FREE_NUMBERS_SHOWN} free numbers.</p>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
