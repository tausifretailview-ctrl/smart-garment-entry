import { useCallback, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Loader2, Printer, Save, Tag, Trash2, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { WorkspacePage } from "@/components/workspace/WorkspacePage";
import { ProductSearchDropdown } from "@/components/ProductSearchDropdown";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormPageSkeleton } from "@/components/skeletons/FormPageSkeleton";
import { cn, displayBarcode } from "@/lib/utils";
import { findVariantIdByExtraBarcode, type VariantBarcodesDb } from "@/lib/data/variantBarcodes";
import { bestEffortWrite } from "@/lib/rollbackStep";
import { warnTransferredPriceGaps } from "@/utils/transferredPriceWarning";
import {
  applyQuickSet,
  barcodeItemsFromRows,
  effectiveMrp,
  effectiveSalePrice,
  mergePriceChangeRows,
  priceChangeRowFromVariant,
  priceChangeUpdate,
  saleAboveMrp,
  saleAtOrBelowCost,
  type PriceChangeRow,
  type QuickSetMode,
  type VariantForPriceChange,
} from "@/lib/priceChange";

const VARIANT_COLUMNS =
  "id, product_id, barcode, size, color, stock_qty, pur_price, sale_price, mrp, products!inner(product_name, brand, category, style, color, deleted_at)";

const QUICK_SET_OPTIONS: { value: QuickSetMode; label: string; suffix: string }[] = [
  { value: "sale_set", label: "New sale price =", suffix: "₹" },
  { value: "sale_pct_change", label: "Sale price + / − %", suffix: "%" },
  { value: "sale_pct_on_cost", label: "Sale price = cost + %", suffix: "%" },
  { value: "sale_pct_off_mrp", label: "Sale price = MRP − %", suffix: "%" },
  { value: "mrp_set", label: "New MRP =", suffix: "₹" },
];

/** bulk_update_history is not in the generated types (same table Bulk Update writes). */
type HistoryDb = { from: (t: string) => { insert: (row: Record<string, unknown>) => PromiseLike<unknown> } };

const money = (n: number) => (Number.isFinite(n) ? n.toLocaleString("en-IN", { maximumFractionDigits: 2 }) : "0");
const th = "sticky top-0 z-10 bg-slate-800 px-2 py-2 text-left text-[11px] font-bold uppercase tracking-wide text-white";
const td = "px-2 py-1 align-middle text-sm";

export default function PriceChange() {
  const { currentOrganization, loading: orgLoading } = useOrganization();
  const { orgNavigate } = useOrgNavigation();
  const orgId = currentOrganization?.id ?? null;

  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<PriceChangeRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [quickMode, setQuickMode] = useState<QuickSetMode>("sale_set");
  const [quickValue, setQuickValue] = useState("");
  const scanRef = useRef<HTMLDivElement>(null);

  const focusScan = () => {
    requestAnimationFrame(() => scanRef.current?.querySelector("input")?.focus());
  };

  const addVariants = useCallback((variants: VariantForPriceChange[], label: string) => {
    if (variants.length === 0) {
      toast.error(`No product found for ${label}`);
      return;
    }
    setRows((prev) => {
      const { rows: next, added } = mergePriceChangeRows(prev, variants.map(priceChangeRowFromVariant));
      if (added === 0) toast.info("Already in the list");
      return next;
    });
  }, []);

  const baseQuery = useCallback(
    () =>
      supabase
        .from("product_variants")
        .select(VARIANT_COLUMNS)
        .eq("organization_id", orgId as string)
        .eq("active", true)
        .is("deleted_at", null)
        .is("products.deleted_at", null),
    [orgId],
  );

  /** Scan / Enter: every item with this barcode (a code with several sale prices brings each price). */
  const loadByBarcode = useCallback(
    async (raw: string) => {
      const code = raw.trim();
      if (!code || !orgId) return;
      setBusy(true);
      try {
        const { data, error } = await baseQuery().eq("barcode", code).limit(100);
        if (error) throw error;
        let found = (data ?? []) as unknown as VariantForPriceChange[];
        if (found.length === 0) {
          const extraId = await findVariantIdByExtraBarcode(supabase as unknown as VariantBarcodesDb, orgId, code);
          if (extraId) {
            const byId = await baseQuery().eq("id", extraId).limit(1);
            found = (byId.data ?? []) as unknown as VariantForPriceChange[];
          }
        }
        addVariants(found, code);
        setSearch("");
      } catch (e) {
        console.error("Price change barcode load failed", e);
        toast.error("Could not load that barcode. Check the internet and try again.");
      } finally {
        setBusy(false);
        focusScan();
      }
    },
    [orgId, baseQuery, addVariants],
  );

  /** Picked from the list: all sizes / colours of that product. */
  const loadProduct = useCallback(
    async (productId: string, fallbackVariantId: string) => {
      if (!orgId) return;
      setBusy(true);
      try {
        const { data, error } = await baseQuery()
          .eq("product_id", productId)
          .order("size")
          .limit(300);
        if (error) throw error;
        let found = (data ?? []) as unknown as VariantForPriceChange[];
        if (found.length === 0) {
          const byId = await baseQuery().eq("id", fallbackVariantId).limit(1);
          found = (byId.data ?? []) as unknown as VariantForPriceChange[];
        }
        addVariants(found, "this product");
        setSearch("");
      } catch (e) {
        console.error("Price change product load failed", e);
        toast.error("Could not load that product. Check the internet and try again.");
      } finally {
        setBusy(false);
        focusScan();
      }
    },
    [orgId, baseQuery, addVariants],
  );

  const updateRow = (variantId: string, patch: Partial<PriceChangeRow>) =>
    setRows((prev) => prev.map((r) => (r.variant_id === variantId ? { ...r, ...patch } : r)));

  const changedRows = useMemo(() => rows.filter((r) => priceChangeUpdate(r) !== null), [rows]);
  const totalLabels = useMemo(() => barcodeItemsFromRows(rows).reduce((s, it) => s + it.qty, 0), [rows]);

  const applyQuick = () => {
    const v = Number(quickValue);
    if (quickValue.trim() === "" || !Number.isFinite(v)) {
      toast.error("Type a number first");
      return;
    }
    if (rows.length === 0) return;
    setRows((prev) => applyQuickSet(prev, quickMode, v));
  };

  /** Saves changed prices; returns false when nothing could be saved. */
  const savePrices = async (): Promise<boolean> => {
    if (!orgId) return false;
    const work = rows
      .map((r) => ({ r, upd: priceChangeUpdate(r) }))
      .filter((x): x is { r: PriceChangeRow; upd: NonNullable<ReturnType<typeof priceChangeUpdate>> } => x.upd !== null);
    if (work.length === 0) return true;
    setSaving(true);
    const saved: PriceChangeRow[] = [];
    const failed: PriceChangeRow[] = [];
    try {
      for (let i = 0; i < work.length; i += 10) {
        const chunk = work.slice(i, i + 10);
        const results = await Promise.all(
          chunk.map(({ r, upd }) =>
            supabase
              .from("product_variants")
              .update(upd as never)
              .eq("organization_id", orgId)
              .eq("id", r.variant_id),
          ),
        );
        results.forEach((res, j) => (res.error ? failed : saved).push(chunk[j].r));
      }
      if (saved.length > 0) {
        const savedIds = new Set(saved.map((r) => r.variant_id));
        // What was typed is now the saved price: the row shows it as "old" again.
        setRows((prev) =>
          prev.map((r) =>
            savedIds.has(r.variant_id)
              ? { ...r, old_sale_price: effectiveSalePrice(r), old_mrp: effectiveMrp(r), new_sale_price: "", new_mrp: "" }
              : r,
          ),
        );
        const { data: auth } = await supabase.auth.getUser();
        await bestEffortWrite(
          "price-change:history",
          () =>
            (supabase as unknown as HistoryDb).from("bulk_update_history").insert({
              organization_id: orgId,
              update_type: "update_prices",
              filters: { source: "price_change_page" },
              config: { source: "price_change_page" },
              items_count: saved.length,
              items_summary: saved.slice(0, 20).map((r) => ({
                name: r.product_name,
                barcode: r.barcode,
                size: r.size,
                from: r.old_sale_price,
                to: effectiveSalePrice(r),
                mrp_from: r.old_mrp,
                mrp_to: effectiveMrp(r),
                type: "variant",
              })),
              created_by: auth?.user?.id,
            }),
          { organizationId: orgId },
        );
        void warnTransferredPriceGaps(orgId, saved.map((r) => r.variant_id));
        toast.success(`New price saved for ${saved.length} item${saved.length === 1 ? "" : "s"}`);
      }
      if (failed.length > 0) {
        toast.error(`${failed.length} item${failed.length === 1 ? "" : "s"} not saved. Try Save again.`);
        return false;
      }
      return true;
    } catch (e) {
      console.error("Price change save failed", e);
      toast.error("Prices not saved. Check the internet and try again.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const printLabels = (list: PriceChangeRow[]) => {
    const items = barcodeItemsFromRows(list);
    if (items.length === 0) {
      toast.error("Set a label qty of 1 or more");
      return;
    }
    orgNavigate("/barcode-printing", { state: { purchaseItems: items } });
  };

  const saveAndPrint = async () => {
    const ok = await savePrices();
    if (!ok) return;
    printLabels(rows);
  };

  if (orgLoading || !currentOrganization) {
    return <FormPageSkeleton groups={1} fieldsPerGroup={3} />;
  }

  return (
    <WorkspacePage
      icon={Tag}
      title="Price Change & Barcode"
      subtitle="Scan a barcode or pick a product, type the new sale price or MRP, save, and print new labels."
      back={{ label: "Products", to: "/products" }}
      scrollBody={false}
      bodyClassName="gap-2"
      testId="price-change-page"
    >
      <div className="flex shrink-0 flex-wrap items-end gap-2 rounded-lg border border-slate-200 bg-white p-2 shadow-sm">
        <div ref={scanRef} className="min-w-[18rem] flex-1" data-testid="price-change-scan">
          <div className="mb-1 text-xs font-semibold text-slate-600">Scan barcode or type product name</div>
          <div className="relative">
            <ProductSearchDropdown
              value={search}
              onChange={setSearch}
              onSelect={(p) => void loadProduct(p.product_id, p.variant_id)}
              placeholder="Scan barcode, or type name and pick"
              className="h-10"
              exactShortBarcode
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  const v = (e.target as HTMLInputElement).value || search;
                  void loadByBarcode(v);
                }
              }}
            />
            {busy ? <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-slate-400" /> : null}
          </div>
        </div>
        <div className="flex items-end gap-1.5">
          <div>
            <div className="mb-1 text-xs font-semibold text-slate-600">Set for all rows</div>
            <Select value={quickMode} onValueChange={(v: QuickSetMode) => setQuickMode(v)}>
              <SelectTrigger className="h-10 w-52" aria-label="Set for all rows">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {QUICK_SET_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Input
            aria-label="Value for all rows"
            className="h-10 w-24"
            inputMode="decimal"
            placeholder={QUICK_SET_OPTIONS.find((o) => o.value === quickMode)?.suffix}
            value={quickValue}
            onChange={(e) => setQuickValue(e.target.value.replace(/[^0-9.-]/g, ""))}
            onKeyDown={(e) => {
              if (e.key === "Enter") applyQuick();
            }}
          />
          <Button type="button" variant="outline" className="h-10" onClick={applyQuick} disabled={rows.length === 0}>
            Apply
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-slate-200 bg-white shadow-sm">
        {rows.length === 0 ? (
          <div className="flex h-full min-h-[12rem] flex-col items-center justify-center gap-1 text-center text-sm text-slate-500">
            <Tag className="h-8 w-8 text-slate-300" />
            <div className="font-semibold text-slate-600">Scan a barcode to start</div>
            <div>Each scanned item comes here with its old price. Type the new price, then Save or Save &amp; Print.</div>
          </div>
        ) : (
          <table className="w-full border-collapse" data-testid="price-change-table">
            <thead>
              <tr>
                <th className={cn(th, "w-10")}>#</th>
                <th className={th}>Barcode</th>
                <th className={th}>Product</th>
                <th className={th}>Size</th>
                <th className={th}>Colour</th>
                <th className={cn(th, "text-right")}>Stock</th>
                <th className={cn(th, "text-right")}>Cost</th>
                <th className={cn(th, "text-right")}>Old Sale</th>
                <th className={cn(th, "w-28 bg-sky-700")}>New Sale</th>
                <th className={cn(th, "text-right")}>Old MRP</th>
                <th className={cn(th, "w-28 bg-sky-700")}>New MRP</th>
                <th className={cn(th, "w-20")}>Labels</th>
                <th className={cn(th, "w-10")} />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const changed = priceChangeUpdate(r) !== null;
                const aboveMrp = saleAboveMrp(r);
                const belowCost = saleAtOrBelowCost(r);
                return (
                  <tr
                    key={r.variant_id}
                    className={cn("border-b border-slate-100 even:bg-slate-50/70 hover:bg-sky-50/70", changed && "bg-amber-50/80 even:bg-amber-50/80")}
                  >
                    <td className={cn(td, "text-slate-500")}>{rows.length - i}</td>
                    <td className={cn(td, "font-mono text-xs")}>{displayBarcode(r.barcode) || "—"}</td>
                    <td className={td}>
                      <div className="font-semibold text-slate-800">{r.product_name}</div>
                      {r.brand ? <div className="text-xs text-slate-500">{r.brand}</div> : null}
                    </td>
                    <td className={td}>{r.size || "—"}</td>
                    <td className={td}>{r.color || "—"}</td>
                    <td className={cn(td, "text-right tabular-nums")}>{money(r.stock_qty)}</td>
                    <td className={cn(td, "text-right tabular-nums text-slate-500")}>{money(r.pur_price)}</td>
                    <td className={cn(td, "text-right font-semibold tabular-nums")}>{money(r.old_sale_price)}</td>
                    <td className={td}>
                      <Input
                        aria-label={`New sale price ${r.product_name} ${r.size}`}
                        inputMode="decimal"
                        className={cn("h-8 text-right font-bold", (aboveMrp || belowCost) && "border-amber-500")}
                        placeholder={money(r.old_sale_price)}
                        value={r.new_sale_price}
                        onChange={(e) => updateRow(r.variant_id, { new_sale_price: e.target.value.replace(/[^0-9.]/g, "") })}
                        title={aboveMrp ? "Above MRP" : belowCost ? "At or below cost" : undefined}
                      />
                      {aboveMrp || belowCost ? (
                        <div className="mt-0.5 flex items-center gap-1 text-[10px] font-semibold text-amber-700">
                          <AlertTriangle className="h-3 w-3" />
                          {aboveMrp ? "above MRP" : "at/below cost"}
                        </div>
                      ) : null}
                    </td>
                    <td className={cn(td, "text-right tabular-nums")}>{money(r.old_mrp)}</td>
                    <td className={td}>
                      <Input
                        aria-label={`New MRP ${r.product_name} ${r.size}`}
                        inputMode="decimal"
                        className="h-8 text-right"
                        placeholder={money(r.old_mrp)}
                        value={r.new_mrp}
                        onChange={(e) => updateRow(r.variant_id, { new_mrp: e.target.value.replace(/[^0-9.]/g, "") })}
                      />
                    </td>
                    <td className={td}>
                      <Input
                        aria-label={`Labels ${r.product_name} ${r.size}`}
                        inputMode="numeric"
                        className="h-8 text-right"
                        value={r.label_qty}
                        onChange={(e) => updateRow(r.variant_id, { label_qty: e.target.value.replace(/[^0-9]/g, "") })}
                      />
                    </td>
                    <td className={td}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-slate-400 hover:text-red-600"
                        aria-label={`Remove ${r.product_name} ${r.size}`}
                        onClick={() => setRows((prev) => prev.filter((x) => x.variant_id !== r.variant_id))}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-white">
        <div className="text-sm">
          <span className="font-bold">{rows.length}</span> items · <span className="font-bold text-amber-300">{changedRows.length}</span> price
          changed · <span className="font-bold">{totalLabels}</span> labels
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button
            type="button"
            variant="ghost"
            className="text-slate-200 hover:bg-slate-700 hover:text-white"
            disabled={rows.length === 0 || saving}
            onClick={() => {
              setRows([]);
              focusScan();
            }}
          >
            <Trash2 className="mr-1.5 h-4 w-4" /> Clear
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={rows.length === 0 || saving}
            // Barcode Printing reads prices from the product, so unsaved typed prices are not printed.
            onClick={() => printLabels(rows.map((r) => ({ ...r, new_sale_price: "", new_mrp: "" })))}
            title="Labels with the saved prices (typed new prices are not saved)"
          >
            <Printer className="mr-1.5 h-4 w-4" /> Print only
          </Button>
          <Button
            type="button"
            className="bg-sky-600 hover:bg-sky-700"
            disabled={changedRows.length === 0 || saving}
            onClick={() => void savePrices()}
          >
            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />} Save prices
          </Button>
          <Button
            type="button"
            className="bg-emerald-600 hover:bg-emerald-700"
            disabled={rows.length === 0 || saving}
            onClick={() => void saveAndPrint()}
          >
            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Printer className="mr-1.5 h-4 w-4" />} Save &amp; Print
          </Button>
        </div>
      </div>
    </WorkspacePage>
  );
}
