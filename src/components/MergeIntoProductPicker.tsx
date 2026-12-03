import { useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import {
  containsPattern,
  toMergeProductInfo,
  type MergeProductInfo,
  type ProductSearchRow,
} from "@/utils/mergeIntoProduct";

export type { MergeProductInfo };

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  /** The product that cannot be deleted (it has bills); it is merged into the one picked. */
  source: { product_id: string; product_name: string } | null;
  onPick: (target: MergeProductInfo) => void;
};

/**
 * Product Dashboard → Delete refused (the product has bills) → "Merge into another product":
 * find the product to keep (duplicate / misspelt name), then Merge Products moves this
 * product's sizes, stock and bill history into it.
 */
export function MergeIntoProductPicker({ open, onOpenChange, organizationId, source, onPick }: Props) {
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<MergeProductInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setRows([]);
      setFailed(false);
    }
  }, [open]);

  useEffect(() => {
    const text = query.trim();
    if (!open || !source || text.length < 2) {
      setRows([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setFailed(false);
      const { data, error } = await supabase
        .from("products")
        .select("id, product_name, brand, category, style, color, product_variants(id, size, color, barcode, stock_qty, deleted_at)")
        .eq("organization_id", organizationId)
        .is("deleted_at", null)
        .neq("id", source.product_id)
        .ilike("product_name", containsPattern(text))
        .order("product_name")
        .limit(20);
      if (cancelled) return;
      setLoading(false);
      if (error) {
        setFailed(true);
        setRows([]);
        return;
      }
      setRows(((data ?? []) as ProductSearchRow[]).map(toMergeProductInfo));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, organizationId, source]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" data-testid="merge-into-picker">
        <DialogHeader>
          <DialogTitle>Merge into another product</DialogTitle>
          <DialogDescription>
            Pick the product to keep. <b>{source?.product_name}</b> — its sizes, stock and bill history — will be
            moved into it, and <b>{source?.product_name}</b> goes to the Recycle Bin.
          </DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            autoFocus
            className="pl-8"
            placeholder="Type the correct product name…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            data-testid="merge-into-search"
          />
        </div>
        <div className="max-h-72 overflow-y-auto space-y-1">
          {loading && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground px-2 py-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Searching…
            </div>
          )}
          {!loading && failed && (
            <div className="text-sm text-destructive px-2 py-2">Could not search products. Try again.</div>
          )}
          {!loading && !failed && query.trim().length >= 2 && rows.length === 0 && (
            <div className="text-sm text-muted-foreground px-2 py-2">No other product with this name.</div>
          )}
          {rows.map((row) => (
            <button
              key={row.product_id}
              type="button"
              className="w-full flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-left hover:bg-accent"
              onClick={() => onPick(row)}
              data-testid="merge-into-option"
            >
              <span className="min-w-0">
                <span className="block font-medium truncate">{row.product_name}</span>
                <span className="block text-xs text-muted-foreground truncate">
                  {[row.brand, row.category, row.style].filter(Boolean).join(" · ") || "—"}
                </span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {row.variants.length} sizes · stock {row.total_stock}
              </span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
