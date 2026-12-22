import { useMemo, useState } from "react";
import { Barcode } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ellaSizeSortKey } from "@/storefront/ellaVariants";

export type WebsiteBarcodeRow = {
  id?: string;
  size?: string | null;
  color?: string | null;
  barcode?: string | null;
  stock_qty?: number | null;
};

/** Size order (S, M, L … or 6, 8, 10), then barcode. */
export function sortWebsiteBarcodeRows<T extends WebsiteBarcodeRow>(rows: readonly T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      ellaSizeSortKey(String(a.size ?? "")) - ellaSizeSortKey(String(b.size ?? "")) ||
      String(a.size ?? "").localeCompare(String(b.size ?? ""), "en", { numeric: true }) ||
      String(a.barcode ?? "").localeCompare(String(b.barcode ?? ""), "en", { numeric: true }),
  );
}

/**
 * Website tables: the Barcode column is one button; the sizes, colours, barcodes and stock of the
 * product open in a window, one line per barcode (the long "size · barcode" text was hard to read).
 */
export function WebsiteBarcodesButton({
  productName,
  rows,
  showStock = true,
}: {
  productName: string;
  rows: readonly WebsiteBarcodeRow[];
  /** Off where stock is not loaded (Enquiries), so the window does not show a false 0. */
  showStock?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const sorted = useMemo(() => sortWebsiteBarcodeRows(rows), [rows]);
  const withBarcode = rows.filter((r) => (r.barcode ?? "").trim()).length;
  if (rows.length === 0) return <span className="text-muted-foreground">—</span>;
  const showColour = rows.some((r) => (r.color ?? "").trim());
  const total = rows.reduce((sum, r) => sum + Math.max(0, Number(r.stock_qty) || 0), 0);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 gap-1 px-2 text-xs whitespace-nowrap"
        onClick={() => setOpen(true)}
        data-testid="website-barcodes-button"
      >
        <Barcode className="h-3.5 w-3.5" />
        Barcodes ({withBarcode || rows.length})
      </Button>
      {open ? (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent className="max-w-lg" data-testid="website-barcodes-window">
            <DialogHeader>
              <DialogTitle>{productName}</DialogTitle>
              <DialogDescription>
                {rows.length} size line{rows.length === 1 ? "" : "s"}
                {showStock ? ` · ${total.toLocaleString("en-IN")} in stock` : ""}
              </DialogDescription>
            </DialogHeader>
            <div className="max-h-[60vh] overflow-auto rounded-md border border-slate-200">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-800 text-left text-xs font-bold uppercase tracking-wide text-white">
                  <tr>
                    <th className="px-3 py-2">Size</th>
                    {showColour ? <th className="px-3 py-2">Colour</th> : null}
                    <th className="px-3 py-2">Barcode</th>
                    {showStock ? <th className="px-3 py-2 text-right">Stock</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((r, i) => (
                    <tr key={r.id ?? `${r.barcode}-${i}`} className="border-t border-slate-200 even:bg-slate-50">
                      <td className="px-3 py-1.5 font-semibold">{(r.size ?? "").trim() || "—"}</td>
                      {showColour ? <td className="px-3 py-1.5">{(r.color ?? "").trim() || "—"}</td> : null}
                      <td className="px-3 py-1.5 font-mono tabular-nums">{(r.barcode ?? "").trim() || "—"}</td>
                      {showStock ? (
                        <td className="px-3 py-1.5 text-right tabular-nums">{Math.max(0, Number(r.stock_qty) || 0)}</td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
