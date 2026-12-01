import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { fetchWebsiteStock } from "@/lib/data/websiteStock";

const SHOW_MAX = 300;
const products = (n: number) => `${n} product${n === 1 ? "" : "s"}`;

/**
 * Website → Theme → Check website stock: the products the website lists, with the pieces in
 * stock per size. Read when opened (not with the Theme page). In stock first; sold-out listings
 * are hidden from the store when "Out of stock: remove from website" is on.
 */
export function WebsiteStockDialog({
  orgId,
  open,
  onOpenChange,
  hideOutOfStock,
}: {
  orgId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hideOutOfStock: boolean;
}) {
  const [tab, setTab] = useState<"in" | "out">("in");
  const [search, setSearch] = useState("");
  const query = useQuery({
    queryKey: ["website-stock", orgId],
    enabled: open,
    staleTime: 30_000,
    queryFn: () => fetchWebsiteStock(supabase as never, orgId),
  });
  const summary = query.data;

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (summary?.rows ?? []).filter(
      (r) =>
        (tab === "in" ? !r.soldOut : r.soldOut) &&
        (!term || r.name.toLowerCase().includes(term) || r.brand.toLowerCase().includes(term)),
    );
  }, [summary, tab, search]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl p-5" data-testid="website-stock-dialog">
        <DialogHeader>
          <DialogTitle>Stock on the website</DialogTitle>
          <DialogDescription>
            {hideOutOfStock
              ? "Only products with stock are on the website; sold-out ones come back when stock arrives."
              : "Sold-out products stay on the website, marked out of stock."}
          </DialogDescription>
        </DialogHeader>

        {query.isLoading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Reading the website's products…
          </div>
        ) : query.isError ? (
          <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
            Could not read the website's products. Check the connection and open this again.
          </p>
        ) : summary ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2" data-testid="website-stock-summary">
              <button
                type="button"
                onClick={() => setTab("in")}
                className={cn(
                  "rounded-lg border p-3 text-left",
                  tab === "in" ? "border-emerald-500 bg-emerald-50" : "border-slate-200",
                )}
                data-testid="website-stock-in"
              >
                <div className="text-xs font-semibold text-slate-600">On the website with stock</div>
                <div className="text-lg font-bold tabular-nums text-emerald-700">
                  {products(summary.inStock)} · {summary.pieces.toLocaleString("en-IN")} pcs
                </div>
              </button>
              <button
                type="button"
                onClick={() => setTab("out")}
                className={cn(
                  "rounded-lg border p-3 text-left",
                  tab === "out" ? "border-rose-500 bg-rose-50" : "border-slate-200",
                )}
                data-testid="website-stock-out"
              >
                <div className="text-xs font-semibold text-slate-600">
                  Sold out {hideOutOfStock ? "(not shown on the website)" : "(shown as out of stock)"}
                </div>
                <div className="text-lg font-bold tabular-nums text-rose-700">{products(summary.soldOut)}</div>
              </button>
            </div>

            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search product or brand"
              aria-label="Search website stock"
            />

            <div className="max-h-[50vh] overflow-y-auto rounded-lg border border-slate-200">
              {rows.length === 0 ? (
                <p className="p-4 text-sm text-slate-500">
                  {tab === "in" ? "No product on the website has stock." : "No sold-out product on the website."}
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {rows.slice(0, SHOW_MAX).map((r) => (
                    <li key={r.listingId} className="flex items-start gap-3 px-3 py-2" data-testid="website-stock-row">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-slate-900">
                          {r.name}
                          {r.brand ? <span className="font-normal text-slate-500"> · {r.brand}</span> : null}
                        </div>
                        <div className="mt-0.5 flex flex-wrap gap-1">
                          {r.sizes.map((s, i) => (
                            <span
                              key={`${s.label}-${i}`}
                              className={cn(
                                "rounded px-1.5 py-0.5 text-[11px] tabular-nums",
                                s.qty > 0 ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-400 line-through",
                              )}
                            >
                              {s.label} {s.qty}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="shrink-0 text-sm font-bold tabular-nums text-slate-900" data-testid="website-stock-qty">
                        {r.qty} pcs
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {rows.length > SHOW_MAX ? (
              <p className="text-xs text-slate-500">
                Showing {SHOW_MAX} of {rows.length}. Search to find a product.
              </p>
            ) : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
