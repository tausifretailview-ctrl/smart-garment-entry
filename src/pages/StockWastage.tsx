import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/contexts/OrganizationContext";
import { WorkspacePage } from "@/components/workspace/WorkspacePage";
import {
  INSIGHTS_BODY_CELL,
  INSIGHTS_BODY_CELL_NUM,
  INSIGHTS_BODY_ROW,
  INSIGHTS_NEUTRAL_TH,
} from "@/components/business-insights/insightsLayout";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { VariantPicker } from "@/components/stock/VariantPicker";
import { variantPickerLabel, type PickedVariant } from "@/lib/variantPickerLabel";
import { istCalendarYmd } from "@/lib/localDayBounds";
import {
  WASTAGE_REASONS,
  fetchWastageRows,
  recordStockWastage,
  reverseStockWastage,
  wastageReasonLabel,
  wastageTotalsByReason,
  type WastageDb,
  type WastageReason,
} from "@/lib/data/stockWastage";
import { invalidateStockReportQueries } from "@/utils/invalidateDashboardQueries";

/**
 * Inventory → Wastage / Damage (supermarket phase 2, Nov 2026): take broken, spoiled,
 * expired or missing stock out with a reason; the report shows quantity and cost by reason.
 */
const db = supabase as unknown as WastageDb;
type Line = { item: PickedVariant; quantity: string; reason: WastageReason; notes: string };

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const StockWastage = () => {
  const { currentOrganization } = useOrganization();
  const orgId = currentOrganization?.id;
  const queryClient = useQueryClient();
  const today = istCalendarYmd();
  const [lines, setLines] = useState<Line[]>([]);
  const [picked, setPicked] = useState<PickedVariant | null>(null);
  const [defaultReason, setDefaultReason] = useState<WastageReason>("breakage");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);

  const reportKey = ["stock-wastage", orgId, from, to] as const;
  const { data: rows, isLoading } = useQuery({
    queryKey: reportKey,
    enabled: !!orgId,
    queryFn: () => fetchWastageRows(db, orgId!, from, to),
  });
  const missingSql = rows === null;
  const totals = useMemo(() => wastageTotalsByReason(rows ?? []), [rows]);
  const grandCost = totals.reduce((s, t) => s + t.cost, 0);
  const docs = useMemo(() => {
    const map = new Map<string, NonNullable<typeof rows>>();
    for (const r of rows ?? []) {
      if (!map.has(r.doc_number)) map.set(r.doc_number, []);
      map.get(r.doc_number)!.push(r);
    }
    return [...map.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [rows]);

  const addPicked = (it: PickedVariant | null) => {
    setPicked(null);
    if (!it) return;
    if (lines.some((l) => l.item.id === it.id)) {
      toast.message("Already on the list", { description: variantPickerLabel(it) });
      return;
    }
    setLines((prev) => [...prev, { item: it, quantity: "1", reason: defaultReason, notes: "" }]);
  };

  const save = async () => {
    if (!orgId) return;
    setSaving(true);
    try {
      const res = await recordStockWastage(
        db,
        orgId,
        lines.map((l) => ({ variantId: l.item.id, quantity: Number(l.quantity) || 0, reason: l.reason, notes: l.notes })),
        notes,
      );
      toast.success(`Wastage saved (${res.docNumber})`, { description: `${res.totalQty} units · cost ${inr(res.totalCost)}` });
      setLines([]);
      setNotes("");
      void queryClient.invalidateQueries({ queryKey: ["stock-wastage", orgId] });
      invalidateStockReportQueries(queryClient, orgId);
    } catch (e) {
      toast.error("Not saved", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setSaving(false);
    }
  };

  const reverse = async (doc: string) => {
    if (!orgId || !window.confirm(`Reverse ${doc}? The stock goes back.`)) return;
    try {
      await reverseStockWastage(db, orgId, doc);
      toast.success(`${doc} reversed`);
      void queryClient.invalidateQueries({ queryKey: ["stock-wastage", orgId] });
      invalidateStockReportQueries(queryClient, orgId);
    } catch (e) {
      toast.error("Not reversed", { description: e instanceof Error ? e.message : undefined });
    }
  };

  const canSave = lines.length > 0 && lines.every((l) => Number(l.quantity) > 0) && !saving && !missingSql;

  return (
    <WorkspacePage
      icon={Trash2}
      title="Wastage / Damage"
      subtitle="Take broken, spoiled, expired or missing stock out with a reason; the report shows quantity and cost by reason."
      bodyClassName="gap-3"
    >
      {missingSql ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Run SQL 72 (wastage) in the database first.
        </p>
      ) : null}

      {orgId ? (
        <Card className="shrink-0 overflow-hidden rounded-lg border-slate-200 p-0 shadow-sm">
          <div className="border-b border-slate-100 bg-white px-3 py-2">
            <h2 className="text-sm font-bold text-slate-800">New entry</h2>
          </div>
          <div className="space-y-3 p-3">
          <div className="grid gap-3 md:grid-cols-[1fr_12rem]">
            <VariantPicker label="Item" organizationId={orgId} value={picked} onChange={addPicked} testId="wastage-picker" />
            <div className="space-y-1.5">
              <Label>Reason for new lines</Label>
              <Select value={defaultReason} onValueChange={(v: WastageReason) => setDefaultReason(v)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {WASTAGE_REASONS.map((r) => (
                    <SelectItem key={r.value} value={r.value}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {lines.length > 0 ? (
            <div className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200" data-testid="wastage-lines">
              {lines.map((l, i) => (
                <div key={l.item.id} className="grid items-center gap-2 px-3 py-2 even:bg-slate-50/80 hover:bg-sky-50/70 md:grid-cols-[1fr_6rem_10rem_1fr_2rem]">
                  <div className="text-sm">
                    <div className="font-semibold">{variantPickerLabel(l.item)}</div>
                    <div className="text-xs text-muted-foreground">
                      stock {Number(l.item.stock_qty) || 0} · cost ₹{Number(l.item.pur_price) || 0}
                    </div>
                  </div>
                  <Input
                    aria-label={`Quantity ${variantPickerLabel(l.item)}`}
                    inputMode="decimal"
                    value={l.quantity}
                    onChange={(e) => {
                      const v = e.target.value.replace(/[^0-9.]/g, "");
                      setLines((prev) => prev.map((x, j) => (j === i ? { ...x, quantity: v } : x)));
                    }}
                  />
                  <Select
                    value={l.reason}
                    onValueChange={(v: WastageReason) => setLines((prev) => prev.map((x, j) => (j === i ? { ...x, reason: v } : x)))}
                  >
                    <SelectTrigger aria-label={`Reason ${variantPickerLabel(l.item)}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {WASTAGE_REASONS.map((r) => (
                        <SelectItem key={r.value} value={r.value}>
                          {r.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    placeholder="Note (optional)"
                    value={l.notes}
                    onChange={(e) => setLines((prev) => prev.map((x, j) => (j === i ? { ...x, notes: e.target.value } : x)))}
                  />
                  <Button type="button" variant="ghost" size="icon" aria-label="Remove line" onClick={() => setLines((prev) => prev.filter((_, j) => j !== i))}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Scan or search the items that were broken, spoiled, expired or lost.</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Input className="max-w-md" placeholder="Note for this entry (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
            <span className="ml-auto text-sm text-muted-foreground">
              Cost{" "}
              {inr(lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.item.pur_price) || 0), 0))}
            </span>
            <Button
              type="button"
              size="sm"
              className="h-9 bg-teal-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-teal-700"
              disabled={!canSave}
              onClick={() => void save()}
              data-testid="wastage-save"
            >
              {saving ? "Saving…" : "Save wastage"}
            </Button>
          </div>
          </div>
        </Card>
      ) : null}

      <Card className="shrink-0 overflow-hidden rounded-lg border-slate-200 p-0 shadow-sm">
        <div className="flex flex-wrap items-end gap-2 border-b border-slate-100 bg-white px-3 py-2">
          <h2 className="mr-auto self-center text-sm font-bold text-slate-800">Wastage report</h2>
          <div className="space-y-1">
            <Label htmlFor="wst-from" className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">From</Label>
            <Input id="wst-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-[9.5rem] border-slate-200 bg-white text-sm" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="wst-to" className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">To</Label>
            <Input id="wst-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-[9.5rem] border-slate-200 bg-white text-sm" />
          </div>
        </div>
        <div className="space-y-3 p-3">
        <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4" data-testid="wastage-totals">
          <div className="min-w-0 rounded-lg border border-l-[3px] border-slate-200 border-l-rose-500 bg-rose-50 px-3 py-2 shadow-sm">
            <div className="truncate text-[11px] font-semibold uppercase leading-tight tracking-wide text-slate-500">Total cost</div>
            <div className="mt-1 truncate text-lg font-black leading-tight tabular-nums text-rose-700">{inr(grandCost)}</div>
          </div>
          {totals.map((t) => (
            <div key={t.reason} className="min-w-0 rounded-lg border border-l-[3px] border-slate-200 border-l-slate-300 bg-white px-3 py-2 shadow-sm">
              <div className="truncate text-[11px] font-semibold uppercase leading-tight tracking-wide text-slate-500">{wastageReasonLabel(t.reason)}</div>
              <div className="mt-1 truncate text-lg font-black leading-tight tabular-nums text-slate-900">{inr(t.cost)}</div>
              <div className="mt-0.5 truncate text-xs text-slate-500">{t.quantity} units · {t.lines} line(s)</div>
            </div>
          ))}
        </div>
        {isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
        {docs.length > 0 ? (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full min-w-[640px] text-left">
              <thead>
                <tr className="bg-slate-800">
                  <th className={INSIGHTS_NEUTRAL_TH}>Item</th>
                  <th className={INSIGHTS_NEUTRAL_TH}>Reason</th>
                  <th className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Qty</th>
                  <th className={cn(INSIGHTS_NEUTRAL_TH, "text-right")}>Cost</th>
                </tr>
              </thead>
              {docs.map(([doc, docRows]) => {
                const reversed = docRows.every((r) => r.reversed_at);
                return (
                  <tbody key={doc} className={reversed ? "opacity-60" : undefined}>
                    <tr className="border-b border-slate-200 bg-slate-100">
                      <td colSpan={4} className="px-3 py-1.5">
                        <div className="flex items-center gap-2 text-sm">
                          <span className="font-mono font-semibold text-slate-800">{doc}</span>
                          <span className="text-muted-foreground">{docRows[0].wasted_on}</span>
                          {reversed ? <span className="text-xs font-semibold text-slate-500">REVERSED</span> : null}
                          {!reversed ? (
                            <Button type="button" variant="ghost" size="sm" className="ml-auto h-7" onClick={() => void reverse(doc)}>
                              <Undo2 className="h-3.5 w-3.5 mr-1" /> Reverse
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                    {docRows.map((r) => (
                      <tr key={r.id} className={INSIGHTS_BODY_ROW}>
                        <td className={INSIGHTS_BODY_CELL}>
                          {r.product_variants?.products?.product_name ?? "Item"}
                          {r.product_variants?.size && r.product_variants.size !== "None" ? ` (${r.product_variants.size})` : ""}
                          {r.notes ? <span className="text-muted-foreground"> · {r.notes}</span> : null}
                        </td>
                        <td className={cn(INSIGHTS_BODY_CELL, "text-muted-foreground")}>{wastageReasonLabel(r.reason)}</td>
                        <td className={INSIGHTS_BODY_CELL_NUM}>{Number(r.quantity)}</td>
                        <td className={cn(INSIGHTS_BODY_CELL_NUM, "font-semibold")}>{inr(Number(r.cost_value))}</td>
                      </tr>
                    ))}
                  </tbody>
                );
              })}
            </table>
          </div>
        ) : null}
        {!isLoading && docs.length === 0 && !missingSql ? <p className="text-sm text-muted-foreground">No wastage in these dates.</p> : null}
        </div>
      </Card>
    </WorkspacePage>
  );
};

export default StockWastage;
