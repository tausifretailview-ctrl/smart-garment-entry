import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, RotateCcw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { fetchAllRows, fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { mergeOrgSaleSettings } from "@/lib/data/orgSettingsRow";
import { refreshOrgSettingsCache, useOrgSettingsRow } from "@/hooks/useSettings";
import { getGarmentGstBelowRate, getGarmentGstThreshold, isGarmentGstRuleEnabled } from "@/utils/gstRules";
import {
  brandMrpKey,
  brandMrpSalePrice,
  clampBrandMrpPercent,
  readBrandMrpDiscounts,
  readBrandMrpPriceBasis,
  type BrandMrpPriceBasis,
} from "@/lib/brandMrpDiscount";

type ProductRow = { id: string; brand: string | null; product_name: string | null; sale_gst_percent: number | null; gst_per: number | null };
type VariantRow = { id: string; product_id: string; size: string | null; mrp: number | null; sale_price: number | null };
type Change = { id: string; brand: string; product: string; size: string; mrp: number; oldPrice: number; newPrice: number };
type BrandCheck = { sizes: number; ok: number; change: number; grey: number };
type Preview = { changes: Change[]; byBrand: Map<string, BrandCheck> };

const UNDO_KEY = (orgId: string) => `brand-mrp-discount-undo:${orgId}`;
const money = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Brand discount on MRP for all customers: one % per brand; sale prices of the brand's sizes
 * are set from MRP (Tally style, see src/lib/brandMrpDiscount.ts). The list is saved in
 * Settings; "Check" shows what would change, "Update sale prices" writes them.
 */
export function BrandMrpDiscountDialog({
  open,
  onOpenChange,
  organizationId,
  brands,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  brands: string[];
}) {
  const queryClient = useQueryClient();
  const { data: settings } = useOrgSettingsRow(open ? organizationId : undefined);
  const [percents, setPercents] = useState<Record<string, string>>({});
  const [basis, setBasis] = useState<BrandMrpPriceBasis>("exclusive");
  const [filter, setFilter] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<"" | "check" | "save" | "apply" | "undo">("");
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [hasUndo, setHasUndo] = useState(false);

  const saleSettings = (settings as { sale_settings?: unknown } | null)?.sale_settings;
  const purchaseSettings = (settings as { purchase_settings?: Record<string, unknown> } | null)?.purchase_settings;

  useEffect(() => {
    if (!open || !settings || loadedFor === organizationId) return;
    const saved = readBrandMrpDiscounts(saleSettings);
    const next: Record<string, string> = {};
    for (const row of saved) next[brandMrpKey(row.brand)] = String(row.percent);
    setPercents(next);
    setBasis(readBrandMrpPriceBasis(saleSettings));
    setLoadedFor(organizationId);
  }, [open, settings, saleSettings, loadedFor, organizationId]);

  useEffect(() => {
    if (!open) {
      setPreview(null);
      setLoadedFor(null);
      setFilter("");
    } else {
      setHasUndo(!!localStorage.getItem(UNDO_KEY(organizationId)));
    }
  }, [open, organizationId]);

  // One row per brand (shop brands + saved brands), brands with a % first.
  const brandRows = useMemo(() => {
    const names = new Map<string, string>();
    for (const b of brands) {
      const k = brandMrpKey(b);
      if (k && !names.has(k)) names.set(k, b.trim());
    }
    for (const row of readBrandMrpDiscounts(saleSettings)) {
      const k = brandMrpKey(row.brand);
      if (!names.has(k)) names.set(k, row.brand);
    }
    const list = [...names.entries()].map(([key, name]) => ({ key, name }));
    const q = filter.trim().toUpperCase();
    return list
      .filter((r) => !q || r.key.includes(q))
      .sort((a, b) => {
        const pa = clampBrandMrpPercent(percents[a.key]) > 0 ? 0 : 1;
        const pb = clampBrandMrpPercent(percents[b.key]) > 0 ? 0 : 1;
        return pa - pb || a.name.localeCompare(b.name);
      });
  }, [brands, saleSettings, percents, filter]);

  const chosen = useMemo(() => {
    const out: { key: string; brand: string; percent: number }[] = [];
    for (const [key, v] of Object.entries(percents)) {
      const percent = clampBrandMrpPercent(v);
      if (percent > 0) out.push({ key, brand: brandRows.find((r) => r.key === key)?.name || key, percent });
    }
    return out;
  }, [percents, brandRows]);

  const slab = {
    enabled: isGarmentGstRuleEnabled(purchaseSettings as never),
    threshold: getGarmentGstThreshold(purchaseSettings as never),
    belowRate: getGarmentGstBelowRate(purchaseSettings as never),
  };

  const saveList = async () => {
    await mergeOrgSaleSettings(organizationId, {
      brand_mrp_discounts: chosen.map((c) => ({ brand: c.brand, percent: c.percent })),
      brand_mrp_price_basis: basis,
    });
    await refreshOrgSettingsCache(queryClient, organizationId);
  };

  const check = async (): Promise<Preview | null> => {
    if (chosen.length === 0) {
      toast.error("Enter a discount % for at least one brand");
      return null;
    }
    setBusy("check");
    try {
      const pctByBrand = new Map(chosen.map((c) => [c.key, c.percent]));
      const products = (
        await fetchAllRows<ProductRow>(
          () =>
            supabase
              .from("products")
              .select("id, brand, product_name, sale_gst_percent, gst_per")
              .eq("organization_id", organizationId)
              .is("deleted_at", null)
              .not("brand", "is", null)
              .order("id") as never,
        )
      ).filter((p) => pctByBrand.has(brandMrpKey(p.brand)));
      const productById = new Map(products.map((p) => [p.id, p]));
      const variants = await fetchInIdBatches<VariantRow>(
        products.map((p) => p.id),
        (batch) =>
          supabase
            .from("product_variants")
            .select("id, product_id, size, mrp, sale_price")
            .in("product_id", batch)
            .is("deleted_at", null)
            .order("id") as never,
      );
      const byBrand = new Map<string, BrandCheck>();
      const changes: Change[] = [];
      for (const v of variants) {
        const p = productById.get(v.product_id);
        if (!p) continue;
        const key = brandMrpKey(p.brand);
        const stat = byBrand.get(key) ?? { sizes: 0, ok: 0, change: 0, grey: 0 };
        byBrand.set(key, stat);
        const mrp = Number(v.mrp) || 0;
        if (mrp <= 0) continue;
        stat.sizes += 1;
        const r = brandMrpSalePrice({
          mrp,
          percent: pctByBrand.get(key) || 0,
          productGst: Number(p.sale_gst_percent ?? p.gst_per) || 0,
          basis,
          slab,
        });
        if (r.kind === "grey") {
          stat.grey += 1;
        } else if (r.kind === "price") {
          const old = Number(v.sale_price) || 0;
          if (Math.abs(old - r.price) < 0.005) {
            stat.ok += 1;
          } else {
            stat.change += 1;
            changes.push({
              id: v.id,
              brand: p.brand || "",
              product: p.product_name || "",
              size: v.size || "",
              mrp,
              oldPrice: old,
              newPrice: r.price,
            });
          }
        }
      }
      changes.sort((a, b) => a.brand.localeCompare(b.brand) || a.product.localeCompare(b.product) || a.mrp - b.mrp);
      const result = { changes, byBrand };
      setPreview(result);
      return result;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not check prices");
      return null;
    } finally {
      setBusy("");
    }
  };

  // One update per price (ids of that price in batches of 200), 8 at a time. Not an upsert:
  // a partial-row insert trips the table's NOT NULL columns before the conflict is seen.
  const writePrices = async (rows: { id: string; sale_price: number }[]) => {
    const byPrice = new Map<number, string[]>();
    for (const r of rows) byPrice.set(r.sale_price, [...(byPrice.get(r.sale_price) ?? []), r.id]);
    const jobs: { price: number; ids: string[] }[] = [];
    for (const [price, ids] of byPrice) for (let i = 0; i < ids.length; i += 200) jobs.push({ price, ids: ids.slice(i, i + 200) });
    let next = 0;
    const worker = async () => {
      while (next < jobs.length) {
        const job = jobs[next++];
        const { error } = await supabase
          .from("product_variants")
          .update({ sale_price: job.price })
          .eq("organization_id", organizationId)
          .in("id", job.ids);
        if (error) throw new Error(error.message || "Prices not saved");
      }
    };
    await Promise.all(Array.from({ length: Math.min(8, jobs.length) }, worker));
  };

  const apply = async () => {
    const p = preview ?? (await check());
    if (!p) return;
    if (p.changes.length === 0) {
      setBusy("save");
      try {
        await saveList();
        toast.success("All sale prices already match. Brand list saved.");
      } finally {
        setBusy("");
      }
      return;
    }
    if (!window.confirm(`Change the sale price of ${p.changes.length.toLocaleString("en-IN")} sizes? Saved bills are not changed.`)) return;
    setBusy("apply");
    try {
      localStorage.setItem(
        UNDO_KEY(organizationId),
        JSON.stringify({ at: new Date().toISOString(), rows: p.changes.map((c) => ({ id: c.id, sale_price: c.oldPrice })) }),
      );
      await writePrices(p.changes.map((c) => ({ id: c.id, sale_price: c.newPrice })));
      await saveList();
      setHasUndo(true);
      void queryClient.invalidateQueries();
      toast.success(`${p.changes.length.toLocaleString("en-IN")} sale prices updated`);
      setPreview(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update prices");
    } finally {
      setBusy("");
    }
  };

  const undo = async () => {
    const raw = localStorage.getItem(UNDO_KEY(organizationId));
    if (!raw) return;
    let saved: { at?: string; rows?: { id: string; sale_price: number }[] };
    try {
      saved = JSON.parse(raw);
    } catch {
      localStorage.removeItem(UNDO_KEY(organizationId));
      setHasUndo(false);
      return;
    }
    const rows = saved.rows ?? [];
    if (!window.confirm(`Put back the old sale price of ${rows.length.toLocaleString("en-IN")} sizes (changed ${saved.at ? new Date(saved.at).toLocaleString("en-IN") : "last time"})?`)) return;
    setBusy("undo");
    try {
      await writePrices(rows);
      localStorage.removeItem(UNDO_KEY(organizationId));
      setHasUndo(false);
      setPreview(null);
      void queryClient.invalidateQueries();
      toast.success("Old sale prices put back");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not put back prices");
    } finally {
      setBusy("");
    }
  };

  const totals = preview
    ? [...preview.byBrand.values()].reduce(
        (s, b) => ({ sizes: s.sizes + b.sizes, ok: s.ok + b.ok, change: s.change + b.change, grey: s.grey + b.grey }),
        { sizes: 0, ok: 0, change: 0, grey: 0 },
      )
    : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-hidden p-0" data-testid="brand-mrp-discount-dialog">
        <DialogHeader className="border-b bg-slate-50 px-5 py-3">
          <DialogTitle className="text-lg">Brand discount on MRP (all customers)</DialogTitle>
          <DialogDescription className="text-sm">
            Sale price = MRP less the brand %.{" "}
            {basis === "exclusive"
              ? slab.enabled
                ? "Without GST: ÷ 1.05, or ÷ 1.18 when above ₹2,500 a pair (like Tally: 1499 @ 35% → 927.95)."
                : "Without GST: ÷ (1 + the product's GST %)."
              : "With GST: 1499 @ 35% → 974.35."}
          </DialogDescription>
        </DialogHeader>

        <div className="grid max-h-[calc(92vh-64px)] grid-cols-1 gap-0 overflow-hidden md:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
          {/* Brand list */}
          <div className="flex min-h-0 flex-col border-r">
            <div className="space-y-2 border-b px-4 py-3">
              <RadioGroup
                value={basis}
                onValueChange={(v) => {
                  setBasis(v as BrandMrpPriceBasis);
                  setPreview(null);
                }}
                className="flex flex-wrap gap-x-4 gap-y-1"
              >
                <div className="flex items-center gap-1.5">
                  <RadioGroupItem value="exclusive" id="bmd-ex" />
                  <Label htmlFor="bmd-ex" className="text-sm font-normal">Price without GST</Label>
                </div>
                <div className="flex items-center gap-1.5">
                  <RadioGroupItem value="inclusive" id="bmd-in" />
                  <Label htmlFor="bmd-in" className="text-sm font-normal">Price with GST</Label>
                </div>
              </RadioGroup>
              <Input className="h-9" placeholder="Search brand..." value={filter} onChange={(e) => setFilter(e.target.value)} />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-800 text-white">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold">Brand</th>
                    <th className="w-24 px-3 py-2 text-right font-semibold">Disc %</th>
                  </tr>
                </thead>
                <tbody>
                  {brandRows.map((r) => (
                    <tr key={r.key} className="border-b last:border-0">
                      <td className="px-3 py-1.5 font-medium">{r.name}</td>
                      <td className="px-3 py-1">
                        <Input
                          className="h-8 text-right"
                          inputMode="decimal"
                          value={percents[r.key] ?? ""}
                          placeholder="—"
                          data-testid={`bmd-pct-${r.key}`}
                          onChange={(e) => {
                            setPercents((p) => ({ ...p, [r.key]: e.target.value }));
                            setPreview(null);
                          }}
                        />
                      </td>
                    </tr>
                  ))}
                  {brandRows.length === 0 && (
                    <tr>
                      <td colSpan={2} className="px-3 py-6 text-center text-muted-foreground">No brands</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap gap-2 border-t px-4 py-3">
              <Button variant="outline" size="sm" onClick={() => void check()} disabled={!!busy}>
                {busy === "check" && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Check
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!!busy}
                onClick={async () => {
                  setBusy("save");
                  try {
                    await saveList();
                    toast.success("Brand list saved");
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Not saved");
                  } finally {
                    setBusy("");
                  }
                }}
              >
                Save list
              </Button>
              <Button
                size="sm"
                className="bg-teal-600 text-white hover:bg-teal-700"
                disabled={!!busy}
                onClick={() => void apply()}
                data-testid="bmd-apply"
              >
                {busy === "apply" && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Update sale prices
              </Button>
              {hasUndo && (
                <Button variant="ghost" size="sm" disabled={!!busy} onClick={() => void undo()}>
                  <RotateCcw className="mr-1.5 h-4 w-4" />Undo last update
                </Button>
              )}
            </div>
          </div>

          {/* Check result */}
          <div className="min-h-0 overflow-y-auto px-4 py-3">
            {!preview ? (
              <p className="pt-6 text-center text-sm text-muted-foreground">
                Enter each brand's %, then press Check to see which sale prices will change.
              </p>
            ) : (
              <div className="space-y-3">
                <table className="w-full text-sm" data-testid="bmd-summary">
                  <thead className="bg-slate-100">
                    <tr>
                      <th className="px-2 py-1.5 text-left">Brand</th>
                      <th className="px-2 py-1.5 text-right">%</th>
                      <th className="px-2 py-1.5 text-right">Sizes</th>
                      <th className="px-2 py-1.5 text-right">OK</th>
                      <th className="px-2 py-1.5 text-right">Will change</th>
                      <th className="px-2 py-1.5 text-right" title="Discounted MRP ₹2,625–2,950: no GST rate gives the same total. Price these by hand.">Grey band</th>
                    </tr>
                  </thead>
                  <tbody>
                    {chosen.map((c) => {
                      const b = preview.byBrand.get(c.key) ?? { sizes: 0, ok: 0, change: 0, grey: 0 };
                      return (
                        <tr key={c.key} className="border-b">
                          <td className="px-2 py-1 font-medium">{c.brand}</td>
                          <td className="px-2 py-1 text-right">{c.percent}</td>
                          <td className="px-2 py-1 text-right">{b.sizes}</td>
                          <td className="px-2 py-1 text-right text-emerald-700">{b.ok}</td>
                          <td className="px-2 py-1 text-right font-semibold text-amber-700">{b.change}</td>
                          <td className="px-2 py-1 text-right text-slate-500">{b.grey || ""}</td>
                        </tr>
                      );
                    })}
                    {totals && (
                      <tr className="font-bold">
                        <td className="px-2 py-1">Total</td>
                        <td />
                        <td className="px-2 py-1 text-right">{totals.sizes}</td>
                        <td className="px-2 py-1 text-right">{totals.ok}</td>
                        <td className="px-2 py-1 text-right">{totals.change}</td>
                        <td className="px-2 py-1 text-right">{totals.grey || ""}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
                {preview.changes.length > 0 && (
                  <>
                    <p className="text-xs text-muted-foreground">
                      Sizes that will change{preview.changes.length > 300 ? " (first 300)" : ""}:
                    </p>
                    <table className="w-full text-xs">
                      <thead className="bg-slate-100">
                        <tr>
                          <th className="px-2 py-1 text-left">Brand</th>
                          <th className="px-2 py-1 text-left">Article</th>
                          <th className="px-2 py-1 text-left">Size</th>
                          <th className="px-2 py-1 text-right">MRP</th>
                          <th className="px-2 py-1 text-right">Now</th>
                          <th className="px-2 py-1 text-right">New</th>
                        </tr>
                      </thead>
                      <tbody>
                        {preview.changes.slice(0, 300).map((c) => (
                          <tr key={c.id} className="border-b">
                            <td className="px-2 py-0.5">{c.brand}</td>
                            <td className="px-2 py-0.5">{c.product}</td>
                            <td className="px-2 py-0.5">{c.size}</td>
                            <td className="px-2 py-0.5 text-right">{money(c.mrp)}</td>
                            <td className="px-2 py-0.5 text-right text-red-700">{money(c.oldPrice)}</td>
                            <td className="px-2 py-0.5 text-right font-semibold text-emerald-700">{money(c.newPrice)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
