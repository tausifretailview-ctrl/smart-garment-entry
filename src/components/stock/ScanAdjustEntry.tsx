import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { adjustVariantStock } from "@/lib/data/adjustVariantStock";
import { findVariantIdByExtraBarcode, type VariantBarcodesDb } from "@/lib/data/variantBarcodes";
import {
  addScannedItem,
  deltasByItem,
  scanItemLabel,
  stockAfter,
  type ScanAdjustDirection,
  type ScanAdjustItem,
  type ScanAdjustLine,
} from "@/lib/stockAdjustScanLines";
import { invalidateStatusBarSummary } from "@/utils/invalidateDashboardQueries";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ScanLine, Save, Trash2, Minus, Plus } from "lucide-react";

const SELECT = "id, barcode, size, color, stock_qty, sale_price, mrp, products!inner(product_name, brand)";

/**
 * Scan or pick an item, say Add / Less and the qty, save: one Stock Adjustment for all lines.
 * Asked by PATEL R CHOICE (Dec 2026) to work like the old software's Stock Adjustment voucher.
 */
export function ScanAdjustEntry({ organizationId, onSaved }: { organizationId: string; onSaved: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [term, setTerm] = useState("");
  const [direction, setDirection] = useState<ScanAdjustDirection>("add");
  const [reason, setReason] = useState("");
  const [lines, setLines] = useState<ScanAdjustLine[]>([]);
  const [results, setResults] = useState<ScanAdjustItem[]>([]);
  const [pickTitle, setPickTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const enterBusy = useRef(false);

  const base = () =>
    supabase
      .from("product_variants")
      .select(SELECT)
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .is("products.deleted_at", null);

  // Suggestions while typing a name (a scan ends with Enter and is looked up exactly).
  useEffect(() => {
    const q = term.trim();
    if (q.length < 3 || /^\d+$/.test(q)) {
      if (!pickTitle) setResults([]);
      return;
    }
    let live = true;
    const timer = setTimeout(async () => {
      const { data } = await base()
        .ilike("products.product_name", `%${q.replace(/[%_,]/g, "")}%`)
        .order("stock_qty", { ascending: false })
        .limit(30);
      if (live) {
        setPickTitle("");
        setResults((data ?? []) as unknown as ScanAdjustItem[]);
      }
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term, organizationId]);

  const take = (it: ScanAdjustItem) => {
    setLines((prev) => addScannedItem(prev, it, direction, reason));
    setTerm("");
    setResults([]);
    setPickTitle("");
    inputRef.current?.focus();
  };

  const onEnter = async () => {
    const code = term.trim();
    if (!code || enterBusy.current) return;
    enterBusy.current = true;
    try {
      // Exact barcode first: one code can be on several items (price lots at PRC), so read all.
      const { data: exact } = await base().eq("barcode", code).limit(50);
      let rows = (exact ?? []) as unknown as ScanAdjustItem[];
      if (rows.length === 0) {
        const extraId = await findVariantIdByExtraBarcode(supabase as unknown as VariantBarcodesDb, organizationId, code);
        if (extraId) {
          const { data } = await base().eq("id", extraId).limit(1);
          rows = (data ?? []) as unknown as ScanAdjustItem[];
        }
      }
      if (rows.length === 1) return take(rows[0]);
      if (rows.length > 1) {
        setPickTitle(`Barcode ${code} is on ${rows.length} items — pick one`);
        setResults(rows);
        return;
      }
      // Not a barcode: show name matches to pick from.
      const { data: byName } = await base()
        .ilike("products.product_name", `%${code.replace(/[%_,]/g, "")}%`)
        .order("stock_qty", { ascending: false })
        .limit(30);
      const named = (byName ?? []) as unknown as ScanAdjustItem[];
      if (named.length === 1) return take(named[0]);
      if (named.length === 0) {
        toast({ title: "Not found", description: `No item with barcode or name "${code}"`, variant: "destructive" });
        setTerm("");
        return;
      }
      setPickTitle(`${named.length} items match "${code}" — pick one`);
      setResults(named);
    } finally {
      enterBusy.current = false;
    }
  };

  const updateLine = (key: string, patch: Partial<ScanAdjustLine>) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const changes = deltasByItem(lines);
  const totalAdd = lines.filter((l) => l.direction === "add").reduce((s, l) => s + (l.qty || 0), 0);
  const totalLess = lines.filter((l) => l.direction === "less").reduce((s, l) => s + (l.qty || 0), 0);

  const save = async () => {
    if (changes.length === 0 || saving) return;
    setSaving(true);
    const billNumber = `ADJ-${format(new Date(), "yyyyMMdd-HHmmss")}`;
    const { data: authData } = await supabase.auth.getUser();
    const userId = authData?.user?.id ?? null;
    const done = new Set<string>();
    try {
      for (const c of changes) {
        await adjustVariantStock({
          organizationId,
          variantId: c.itemId,
          delta: c.delta,
          notes: c.reasons.length ? `Stock Adjustment (${c.reasons.join(", ")})` : "Stock Adjustment",
          billNumber,
          userId,
        });
        done.add(c.itemId);
      }
      toast({ title: "Stock adjusted", description: `${changes.length} item(s) saved as ${billNumber}` });
      setLines([]);
    } catch (e) {
      // Keep only the lines not yet saved, so pressing Save again does not count them twice.
      setLines((prev) => prev.filter((l) => !done.has(l.item.id)));
      toast({
        title: "Save stopped",
        description: `${done.size} item(s) saved. ${(e as Error)?.message || "Please try again."}`,
        variant: "destructive",
      });
    } finally {
      setSaving(false);
      invalidateStatusBarSummary(queryClient, organizationId);
      onSaved();
      inputRef.current?.focus();
    }
  };

  return (
    <Card data-testid="scan-adjust-entry">
      <CardHeader className="py-3">
        <CardTitle className="text-base flex items-center gap-2">
          <ScanLine className="h-4 w-4" /> Scan entry
        </CardTitle>
        <CardDescription>
          Scan a barcode or type a product name and press Enter. Scanning the same item again adds 1. Choose Add (stock in) or Less (stock out) before scanning.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 py-3">
        <div className="flex flex-col gap-2 md:flex-row md:items-center">
          <div className="flex rounded-md border p-0.5">
            <Button
              type="button"
              size="sm"
              variant={direction === "add" ? "default" : "ghost"}
              className={direction === "add" ? "bg-green-600 hover:bg-green-700" : ""}
              onClick={() => setDirection("add")}
              data-testid="scan-adjust-add"
            >
              <Plus className="h-4 w-4 mr-1" /> Add
            </Button>
            <Button
              type="button"
              size="sm"
              variant={direction === "less" ? "default" : "ghost"}
              className={direction === "less" ? "bg-red-600 hover:bg-red-700" : ""}
              onClick={() => setDirection("less")}
              data-testid="scan-adjust-less"
            >
              <Minus className="h-4 w-4 mr-1" /> Less
            </Button>
          </div>
          <Input
            ref={inputRef}
            autoFocus
            value={term}
            onChange={(e) => {
              setTerm(e.target.value);
              if (pickTitle) setPickTitle("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void onEnter();
              } else if (e.key === "Escape") {
                setTerm("");
                setResults([]);
                setPickTitle("");
              }
            }}
            placeholder="Scan barcode or type product name, then Enter"
            className="md:flex-1 font-mono"
            data-testid="scan-adjust-input"
          />
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason (damaged, found, gift…)"
            className="md:w-64"
          />
        </div>

        {results.length > 0 ? (
          <div className="rounded-md border" data-testid="scan-adjust-results">
            {pickTitle ? <div className="border-b bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">{pickTitle}</div> : null}
            <div className="max-h-56 overflow-y-auto">
              {results.map((it) => (
                <button
                  type="button"
                  key={it.id}
                  className="flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-sm hover:bg-slate-50"
                  onClick={() => take(it)}
                >
                  <span className="font-medium">{scanItemLabel(it)}</span>
                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    {it.barcode || "—"} · Sale ₹{Number(it.sale_price) || 0} · MRP ₹{Number(it.mrp) || 0} · Stock {Number(it.stock_qty) || 0}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {lines.length > 0 ? (
          <>
            <div className="rounded-md border overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">#</TableHead>
                    <TableHead>Barcode</TableHead>
                    <TableHead>Product</TableHead>
                    <TableHead className="text-right">Sale</TableHead>
                    <TableHead className="text-right">Stock</TableHead>
                    <TableHead>Add / Less</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">New Stock</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lines.map((l, i) => {
                    const after = stockAfter(l);
                    return (
                      <TableRow key={l.key} className={l.direction === "less" ? "bg-red-50/60" : "bg-green-50/60"}>
                        <TableCell>{lines.length - i}</TableCell>
                        <TableCell className="font-mono text-xs">{l.item.barcode || "—"}</TableCell>
                        <TableCell className="font-medium">{scanItemLabel(l.item)}</TableCell>
                        <TableCell className="text-right">₹{Number(l.item.sale_price) || 0}</TableCell>
                        <TableCell className="text-right">{Number(l.item.stock_qty) || 0}</TableCell>
                        <TableCell>
                          <select
                            className="h-8 rounded-md border bg-background px-2 text-sm"
                            value={l.direction}
                            onChange={(e) => updateLine(l.key, { direction: e.target.value as ScanAdjustDirection })}
                          >
                            <option value="add">Add (+)</option>
                            <option value="less">Less (−)</option>
                          </select>
                        </TableCell>
                        <TableCell className="text-right">
                          <Input
                            type="number"
                            min="0"
                            value={l.qty}
                            onChange={(e) => updateLine(l.key, { qty: Math.max(0, parseInt(e.target.value) || 0) })}
                            className="ml-auto h-8 w-20 text-right"
                          />
                        </TableCell>
                        <TableCell className={`text-right font-semibold ${after < 0 ? "text-destructive" : ""}`}>{after}</TableCell>
                        <TableCell>
                          <Input value={l.reason} onChange={(e) => updateLine(l.key, { reason: e.target.value })} className="h-8 w-40" />
                        </TableCell>
                        <TableCell>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}
                            aria-label="Remove line"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm text-muted-foreground">
                {lines.length} line(s) · <span className="text-green-700 font-medium">Add {totalAdd}</span> ·{" "}
                <span className="text-red-700 font-medium">Less {totalLess}</span>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setLines([])} disabled={saving}>
                  Clear
                </Button>
                <Button type="button" onClick={() => void save()} disabled={saving || changes.length === 0} data-testid="scan-adjust-save">
                  <Save className="h-4 w-4 mr-2" />
                  {saving ? "Saving..." : `Save ${changes.length} item(s)`}
                </Button>
              </div>
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
