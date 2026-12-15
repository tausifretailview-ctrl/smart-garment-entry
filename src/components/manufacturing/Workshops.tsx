import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Barcode, PackageCheck, Plus, Send, Trash2, Undo2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { istCalendarYmd } from "@/lib/localDayBounds";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import {
  db,
  errMsg,
  fabricStockKey,
  inr,
  isMtr,
  MFG_CARD,
  MFG_CARD_TITLE,
  MFG_HEAD_ROW,
  MFG_ROW,
  MFG_TABLE,
  MFG_TH,
  MFG_THEAD,
  mtr,
  pcs,
  useFabricStock,
  useMfgDesigns,
  useMfgProducts,
} from "@/components/manufacturing/mfgData";
import {
  workshopEntriesKey,
  workshopStockKey,
  type MfgWorkshop,
  type WorkshopEntry,
} from "@/components/manufacturing/mfgWorkshops";
import { usePrintReadyBarcodes } from "@/components/manufacturing/mfgReady";
import { NewFinishedProductButton } from "@/components/manufacturing/ReadyProduct";
import {
  cleanQtyLines,
  suggestFabricUsed,
  WORKSHOP_ENTRY_LABEL,
  workshopCostPerPiece,
  workshopFabricLabel,
  type WorkshopEntryType,
  type WorkshopSummary,
} from "@/utils/mfgWorkshop";

const ymdToDmy = (ymd: string | null | undefined) => {
  const [y, m, d] = (ymd || "").slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y}` : "—";
};
const num = (v: string) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** After a workshop entry: its book, the balances and the shop's fabric stock change. */
function useWorkshopRefresh(orgId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: workshopStockKey(orgId) });
    void queryClient.invalidateQueries({ queryKey: workshopEntriesKey(orgId) });
    void queryClient.invalidateQueries({ queryKey: fabricStockKey(orgId) });
  };
}

function WorkshopPicker({ workshops, value, onChange }: { workshops: MfgWorkshop[]; value: string; onChange: (id: string) => void }) {
  const options = useMemo(() => workshops.map((w) => ({ value: w.id, label: w.name })), [workshops]);
  return (
    <div className="space-y-1">
      <Label>Workshop</Label>
      <SearchableSelect value={value} onValueChange={onChange} options={options} allValue="" allLabel="Pick workshop" triggerClassName="h-10" />
    </div>
  );
}

function EntryHeadFields({
  idPrefix, date, onDate, challan, onChallan, challanLabel,
}: {
  idPrefix: string; date: string; onDate: (v: string) => void; challan: string; onChallan: (v: string) => void; challanLabel: string;
}) {
  return (
    <>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}_date`}>Date</Label>
        <Input id={`${idPrefix}_date`} type="date" value={date} onChange={(e) => onDate(e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}_challan`}>{challanLabel}</Label>
        <Input id={`${idPrefix}_challan`} value={challan} onChange={(e) => onChallan(e.target.value)} placeholder="Optional" />
      </div>
    </>
  );
}

// ─────────────────────────────── Issue fabric ───────────────────────────────

interface IssueLine {
  key: number;
  variantId: string;
  meters: string;
}

export function IssueFabricDialog({
  orgId, workshops, open, onOpenChange, workshopId: startWorkshopId,
}: {
  orgId: string; workshops: MfgWorkshop[]; open: boolean; onOpenChange: (open: boolean) => void; workshopId?: string;
}) {
  const { toast } = useToast();
  const refresh = useWorkshopRefresh(orgId);
  const { data: fabric = [] } = useFabricStock(open ? orgId : undefined);
  const [workshopId, setWorkshopId] = useState("");
  const [date, setDate] = useState(istCalendarYmd());
  const [challan, setChallan] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<IssueLine[]>([{ key: 1, variantId: "", meters: "" }]);

  useEffect(() => {
    if (!open) return;
    setWorkshopId(startWorkshopId || "");
    setDate(istCalendarYmd());
    setChallan("");
    setNotes("");
    setLines([{ key: 1, variantId: "", meters: "" }]);
  }, [open, startWorkshopId]);

  const active = useMemo(() => workshops.filter((w) => w.active || w.id === startWorkshopId), [workshops, startWorkshopId]);
  const fabricById = useMemo(() => new Map(fabric.map((f) => [f.variant_id, f])), [fabric]);
  const fabricOptions = useMemo(
    () =>
      fabric
        .filter((f) => Number(f.meters_left) > 0.0005)
        .map((f) => ({
          value: f.variant_id,
          label: `${workshopFabricLabel({ product_name: f.product_name, color: f.color, size: f.is_roll ? String(f.roll_meters ?? "") : null })}${f.barcode ? ` · ${f.barcode}` : ""} (${mtr(f.meters_left)} left)`,
        })),
    [fabric],
  );
  const setLine = (key: number, patch: Partial<IssueLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const total = lines.reduce((s, l) => s + (l.variantId ? num(l.meters) : 0), 0);
  const over = lines.find((l) => l.variantId && num(l.meters) > Number(fabricById.get(l.variantId)?.meters_left || 0) + 0.0005);
  const workshopName = workshops.find((w) => w.id === workshopId)?.name || "the workshop";

  const save = useMutation({
    mutationFn: async () => {
      const items = cleanQtyLines(lines.map((l) => ({ variantId: l.variantId, value: l.meters })), "meters");
      if (!workshopId) throw new Error("Pick the workshop");
      if (items.length === 0) throw new Error("Pick a fabric and enter metres");
      const { error } = await db.rpc("mfg_workshop_issue", {
        p_workshop_id: workshopId, p_date: date || null, p_challan: challan, p_notes: notes, p_items: items,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast({ title: `${mtr(total)} issued to ${workshopName}` });
      refresh();
      onOpenChange(false);
    },
    onError: (e) => toast({ title: "Could not issue fabric", description: errMsg(e), variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={(next) => !save.isPending && onOpenChange(next)}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Issue fabric to workshop</DialogTitle>
          <DialogDescription>The metres leave your fabric stock and stay in the workshop's account until ready pieces come back.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          <WorkshopPicker workshops={active} value={workshopId} onChange={setWorkshopId} />
          <EntryHeadFields idPrefix="ws_issue" date={date} onDate={setDate} challan={challan} onChallan={setChallan} challanLabel="Challan no." />
        </div>
        <div className="space-y-2">
          {lines.map((l, i) => {
            const f = fabricById.get(l.variantId);
            const left = Number(f?.meters_left || 0);
            const taken = new Set(lines.filter((x) => x.key !== l.key).map((x) => x.variantId));
            return (
              <div key={l.key} className="grid grid-cols-[1fr_auto_auto] items-end gap-2 rounded-md border border-slate-200 p-2 sm:grid-cols-[1fr_9rem_auto_auto]">
                <div className="col-span-3 min-w-0 space-y-1 sm:col-span-1">
                  <Label>Fabric {lines.length > 1 ? i + 1 : ""}</Label>
                  <SearchableSelect value={l.variantId} onValueChange={(v) => setLine(l.key, { variantId: v })}
                    options={fabricOptions.filter((o) => !taken.has(o.value))} allValue="" allLabel="Pick fabric" triggerClassName="h-10" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`ws_issue_m_${l.key}`}>Metres</Label>
                  <Input id={`ws_issue_m_${l.key}`} inputMode="decimal" value={l.meters} aria-label={`Metres to issue ${i + 1}`}
                    onChange={(e) => setLine(l.key, { meters: e.target.value })}
                    className={cn(f && num(l.meters) > left + 0.0005 && "border-red-500")} />
                </div>
                <Button type="button" variant="outline" className="h-10" disabled={!f} title="Issue all the metres left on this fabric"
                  onClick={() => setLine(l.key, { meters: String(left) })}>
                  All
                </Button>
                <Button type="button" variant="ghost" size="icon" className="h-10 w-10 text-destructive" aria-label={`Remove fabric ${i + 1}`}
                  disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                  <Trash2 className="h-4 w-4" />
                </Button>
                {f && num(l.meters) > left + 0.0005 ? (
                  <p className="col-span-full text-xs text-red-600">Only {mtr(left)} left on this fabric.</p>
                ) : null}
              </div>
            );
          })}
          <Button type="button" variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, { key: Math.max(...ls.map((x) => x.key)) + 1, variantId: "", meters: "" }])}>
            <Plus className="mr-1 h-4 w-4" /> Add another fabric
          </Button>
        </div>
        <div className="space-y-1">
          <Label htmlFor="ws_issue_notes">Note</Label>
          <Input id="ws_issue_notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional, e.g. for 200 kurti order" />
        </div>
        <DialogFooter className="items-center gap-2 sm:justify-between">
          <p className="text-sm font-semibold tabular-nums text-slate-700">Total {mtr(total)}</p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>Cancel</Button>
            <Button onClick={() => save.mutate()} disabled={save.isPending || !workshopId || total <= 0 || !!over}>
              {save.isPending ? "Saving…" : "Issue fabric"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─────────────────────────────── Receive ready pieces ───────────────────────────────

interface VariantRow {
  id: string;
  size: string | null;
  color: string | null;
  barcode: string | null;
}

export function ReceiveReadyDialog({
  orgId, workshops, summaries, open, onOpenChange, workshopId: startWorkshopId,
}: {
  orgId: string; workshops: MfgWorkshop[]; summaries: Map<string, WorkshopSummary>; open: boolean;
  onOpenChange: (open: boolean) => void; workshopId?: string;
}) {
  const { toast } = useToast();
  const refresh = useWorkshopRefresh(orgId);
  const { data: products = [] } = useMfgProducts(orgId, open);
  const { data: designs = [] } = useMfgDesigns(open ? orgId : undefined);
  const [workshopId, setWorkshopId] = useState("");
  const [date, setDate] = useState(istCalendarYmd());
  const [challan, setChallan] = useState("");
  const [notes, setNotes] = useState("");
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState<Record<string, string>>({});
  const [used, setUsed] = useState<Record<string, string>>({});
  const [jobRate, setJobRate] = useState("");

  useEffect(() => {
    if (!open) return;
    setWorkshopId(startWorkshopId || "");
    setDate(istCalendarYmd());
    setChallan("");
    setNotes("");
    setProductId("");
    setQty({});
    setUsed({});
    setJobRate("");
  }, [open, startWorkshopId]);

  const productOptions = useMemo(
    () => products.filter((p) => !isMtr(p)).map((p) => ({ value: p.id, label: p.product_name })),
    [products],
  );
  const { data: variants = [], isLoading: variantsLoading } = useQuery({
    queryKey: ["mfg-workshop-product-variants", productId],
    enabled: open && !!productId,
    queryFn: async (): Promise<VariantRow[]> => {
      const { data, error } = await supabase
        .from("product_variants")
        .select("id, size, color, barcode")
        .eq("product_id", productId)
        .is("deleted_at", null)
        .order("created_at", { ascending: true })
        .limit(500);
      if (error) throw error;
      return (data || []) as VariantRow[];
    },
  });

  const fabrics = summaries.get(workshopId)?.fabrics ?? [];
  const pieces = variants.reduce((s, v) => s + num(qty[v.id] || ""), 0);
  const usedLines = fabrics.map((f) => ({ ...f, meters: num(used[f.variantId] || "") }));
  const usedTotal = usedLines.reduce((s, f) => s + f.meters, 0);
  const over = usedLines.find((f) => f.meters > f.balance + 0.0005);
  const cost = workshopCostPerPiece(usedLines, pieces, num(jobRate));
  const workshopName = workshops.find((w) => w.id === workshopId)?.name || "the workshop";

  // Design card of this product: metres of each fabric one piece should take.
  const perPieceByFabricProduct = useMemo(() => {
    const out = new Map<string, number>();
    const design = designs.find((d) => d.active && d.finished_product_id === productId);
    for (const m of design?.materials ?? []) {
      if (m.material_type !== "fabric") continue;
      const per = (Number(m.qty_per_piece) || 0) * (1 + (Number(m.wastage_percent) || 0) / 100);
      if (per > 0) out.set(m.material_product_id, (out.get(m.material_product_id) || 0) + per);
    }
    return out;
  }, [designs, productId]);

  const save = useMutation({
    mutationFn: async () => {
      if (!workshopId) throw new Error("Pick the workshop");
      const items = cleanQtyLines(variants.map((v) => ({ variantId: v.id, value: qty[v.id] || "" })), "qty");
      if (items.length === 0) throw new Error("Enter ready pieces received for at least one size");
      const fabricUsed = cleanQtyLines(fabrics.map((f) => ({ variantId: f.variantId, value: used[f.variantId] || "" })), "meters");
      const { error } = await db.rpc("mfg_workshop_receive", {
        p_workshop_id: workshopId, p_date: date || null, p_challan: challan, p_notes: notes,
        p_items: items, p_fabric: fabricUsed, p_job_rate: num(jobRate),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast({ title: `${pcs(pieces)} ready pieces from ${workshopName} added to stock` });
      refresh();
      onOpenChange(false);
    },
    onError: (e) => toast({ title: "Could not save the receipt", description: errMsg(e), variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={(next) => !save.isPending && onOpenChange(next)}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Receive ready stock from workshop</DialogTitle>
          <DialogDescription>Ready pieces go into your stock. The fabric they used comes off the fabric lying with the workshop.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          <WorkshopPicker workshops={workshops} value={workshopId} onChange={(v) => { setWorkshopId(v); setUsed({}); }} />
          <EntryHeadFields idPrefix="ws_recv" date={date} onDate={setDate} challan={challan} onChallan={setChallan} challanLabel="Workshop bill / challan no." />
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
          <div className="min-w-0 space-y-1">
            <div className="relative">
              <Label>Ready product</Label>
              <NewFinishedProductButton orgId={orgId} className="absolute inset-y-0 right-0" onCreated={(id) => { setProductId(id); setQty({}); }} />
            </div>
            <SearchableSelect value={productId} onValueChange={(v) => { setProductId(v); setQty({}); }}
              options={productOptions} allValue="" allLabel="Pick product" triggerClassName="h-10" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ws_recv_job">Job rate per piece (₹)</Label>
            <Input id="ws_recv_job" inputMode="decimal" value={jobRate} onChange={(e) => setJobRate(e.target.value)} placeholder="0" />
          </div>
        </div>

        {productId ? (
          <div className="rounded-md border border-slate-200 p-2">
            <p className="mb-2 text-sm font-semibold text-slate-700">Pieces received</p>
            {variantsLoading ? (
              <p className="py-2 text-sm text-muted-foreground">Loading sizes…</p>
            ) : variants.length === 0 ? (
              <p className="py-2 text-sm text-muted-foreground">This product has no sizes yet. Add them in Product Entry first.</p>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {variants.map((v) => {
                  const label = [v.color, v.size].filter(Boolean).join(" / ") || "Piece";
                  return (
                    <div key={v.id} className="space-y-1">
                      <Label htmlFor={`ws_recv_q_${v.id}`} className="truncate text-xs">{label}</Label>
                      <Input id={`ws_recv_q_${v.id}`} inputMode="numeric" aria-label={`Pieces received ${label}`} value={qty[v.id] || ""}
                        onChange={(e) => setQty((q) => ({ ...q, [v.id]: e.target.value }))} placeholder="0" />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {workshopId ? (
          <div className="rounded-md border border-slate-200 p-2">
            <p className="mb-2 text-sm font-semibold text-slate-700">Fabric used for these pieces</p>
            {fabrics.length === 0 ? (
              <p className="py-1 text-sm text-muted-foreground">No fabric is lying with this workshop, so only the pieces are added to stock.</p>
            ) : (
              <div className="space-y-2">
                {fabrics.map((f) => {
                  const per = f.productId ? perPieceByFabricProduct.get(f.productId) || 0 : 0;
                  const suggested = per > 0 && pieces > 0 ? suggestFabricUsed(per, pieces, f.balance) : 0;
                  const typed = num(used[f.variantId] || "");
                  return (
                    <div key={f.variantId} className="grid grid-cols-[1fr_8rem] items-end gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{f.label}</p>
                        <p className="text-xs text-muted-foreground">
                          With workshop {mtr(f.balance)}
                          {suggested > 0 ? (
                            <>
                              {" · "}
                              <button type="button" className="font-semibold text-teal-700 underline"
                                onClick={() => setUsed((u) => ({ ...u, [f.variantId]: String(suggested) }))}>
                                Design card says {mtr(suggested)}
                              </button>
                            </>
                          ) : null}
                        </p>
                        {typed > f.balance + 0.0005 ? <p className="text-xs text-red-600">Only {mtr(f.balance)} is with the workshop.</p> : null}
                      </div>
                      <Input inputMode="decimal" aria-label={`Metres used ${f.label}`} value={used[f.variantId] || ""} placeholder="0"
                        onChange={(e) => setUsed((u) => ({ ...u, [f.variantId]: e.target.value }))}
                        className={cn(typed > f.balance + 0.0005 && "border-red-500")} />
                    </div>
                  );
                })}
                {pieces > 0 && usedTotal <= 0 ? (
                  <p className="text-xs text-amber-700">No fabric used is entered, so the fabric with the workshop will stay the same.</p>
                ) : null}
              </div>
            )}
          </div>
        ) : null}

        <div className="space-y-1">
          <Label htmlFor="ws_recv_notes">Note</Label>
          <Input id="ws_recv_notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
        </div>
        <DialogFooter className="items-center gap-2 sm:justify-between">
          <p className="text-sm font-semibold tabular-nums text-slate-700" data-testid="ws-receive-summary">
            {pcs(pieces)} pieces · {mtr(usedTotal)} fabric used{usedTotal > 0 && pieces > 0 ? ` · cost ${inr(cost)} a piece` : ""}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>Cancel</Button>
            <Button onClick={() => save.mutate()} disabled={save.isPending || !workshopId || pieces <= 0 || !!over}>
              {save.isPending ? "Saving…" : "Add to stock"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─────────────────────────────── Fabric back / wasted ───────────────────────────────

export interface FabricBackTarget {
  workshopId: string;
  variantId?: string;
}

export function FabricBackDialog({
  orgId, workshops, summaries, target, onClose,
}: {
  orgId: string; workshops: MfgWorkshop[]; summaries: Map<string, WorkshopSummary>; target: FabricBackTarget | null; onClose: () => void;
}) {
  const { toast } = useToast();
  const refresh = useWorkshopRefresh(orgId);
  const open = target != null;
  const [workshopId, setWorkshopId] = useState("");
  const [variantId, setVariantId] = useState("");
  const [kind, setKind] = useState<"return" | "wastage">("return");
  const [meters, setMeters] = useState("");
  const [date, setDate] = useState(istCalendarYmd());
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!target) return;
    setWorkshopId(target.workshopId);
    setVariantId(target.variantId || "");
    setKind("return");
    setMeters("");
    setDate(istCalendarYmd());
    setNotes("");
  }, [target]);

  const holding = useMemo(() => workshops.filter((w) => (summaries.get(w.id)?.fabrics.length ?? 0) > 0), [workshops, summaries]);
  const fabrics = summaries.get(workshopId)?.fabrics ?? [];
  const fabric = fabrics.find((f) => f.variantId === variantId);
  const fabricOptions = fabrics.map((f) => ({ value: f.variantId, label: `${f.label}${f.barcode ? ` · ${f.barcode}` : ""} (${mtr(f.balance)} with workshop)` }));
  const m = num(meters);
  const over = !!fabric && m > fabric.balance + 0.0005;
  const workshopName = workshops.find((w) => w.id === workshopId)?.name || "the workshop";

  const save = useMutation({
    mutationFn: async () => {
      const { error } = await db.rpc("mfg_workshop_fabric_back", {
        p_workshop_id: workshopId, p_variant_id: variantId, p_meters: m, p_kind: kind, p_date: date || null, p_notes: notes,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast({ title: kind === "return" ? `${mtr(m)} back in your fabric stock from ${workshopName}` : `${mtr(m)} written off as wasted at ${workshopName}` });
      refresh();
      onClose();
    },
    onError: (e) => toast({ title: "Could not save", description: errMsg(e), variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !save.isPending && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Fabric back from workshop</DialogTitle>
          <DialogDescription>Fabric the workshop sends back unused, or fabric that was wasted there.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <WorkshopPicker workshops={holding} value={workshopId} onChange={(v) => { setWorkshopId(v); setVariantId(""); }} />
          <div className="min-w-0 space-y-1">
            <Label>Fabric</Label>
            <SearchableSelect value={variantId} onValueChange={setVariantId} options={fabricOptions} allValue="" allLabel="Pick fabric" triggerClassName="h-10" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="What happened to the fabric">
          {([["return", "Returned to my stock"], ["wastage", "Wasted at workshop"]] as const).map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={kind === id} onClick={() => setKind(id)}
              className={cn(
                "h-10 rounded-md border px-3 text-sm font-semibold",
                kind === id ? "border-teal-600 bg-teal-50 text-teal-800" : "border-slate-200 bg-white text-slate-600",
              )}>
              {label}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr]">
          <div className="space-y-1">
            <Label htmlFor="ws_back_m">Metres</Label>
            <Input id="ws_back_m" inputMode="decimal" value={meters} onChange={(e) => setMeters(e.target.value)} className={cn(over && "border-red-500")} />
          </div>
          <Button type="button" variant="outline" className="h-10 self-end" disabled={!fabric} onClick={() => setMeters(String(fabric?.balance ?? ""))}>
            All
          </Button>
          <div className="space-y-1">
            <Label htmlFor="ws_back_date">Date</Label>
            <Input id="ws_back_date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
        {over && fabric ? <p className="text-xs text-red-600">Only {mtr(fabric.balance)} of this fabric is with the workshop.</p> : null}
        <div className="space-y-1">
          <Label htmlFor="ws_back_notes">Note</Label>
          <Input id="ws_back_notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending || !workshopId || !variantId || m <= 0 || over}>
            {save.isPending ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─────────────────────────────── Remaining fabric ───────────────────────────────

export function WorkshopBalanceCard({
  workshops, summaries, loading, onIssue, onReceive, onFabricBack,
}: {
  workshops: MfgWorkshop[]; summaries: Map<string, WorkshopSummary>; loading: boolean;
  onIssue: (workshopId: string) => void; onReceive: (workshopId: string) => void; onFabricBack: (target: FabricBackTarget) => void;
}) {
  const [search, setSearch] = useState("");
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workshops
      .map((w) => ({ w, s: summaries.get(w.id) }))
      .filter(({ w, s }) => w.active || (s && (s.balance > 0.0005 || s.issued > 0 || s.ready > 0)))
      .filter(({ w, s }) => !q || w.name.toLowerCase().includes(q) || (s?.fabrics ?? []).some((f) => `${f.label} ${f.barcode || ""}`.toLowerCase().includes(q)))
      .sort((a, b) => (b.s?.balance || 0) - (a.s?.balance || 0) || a.w.name.localeCompare(b.w.name));
  }, [workshops, summaries, search]);

  return (
    <Card className={MFG_CARD}>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 space-y-0 border-b border-slate-100 px-4 py-3">
        <div className="space-y-1">
          <CardTitle className={MFG_CARD_TITLE}>Remaining fabric with each workshop</CardTitle>
          <CardDescription className="text-xs">Remaining = fabric issued − used in ready pieces − returned − wasted.</CardDescription>
        </div>
        <Input className="w-full sm:w-64" placeholder="Search workshop or fabric" value={search} onChange={(e) => setSearch(e.target.value)}
          aria-label="Search workshop or fabric" />
      </CardHeader>
      <CardContent className="p-0">
        {loading ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {workshops.length === 0 ? "Add your workshops in Workshop Master first, then issue fabric to them here." : "No workshop matches your search."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table className={MFG_TABLE}>
              <TableHeader className={MFG_THEAD}>
                <TableRow className={MFG_HEAD_ROW}>
                  <TableHead className={MFG_TH}>Workshop / fabric</TableHead>
                  <TableHead className={cn(MFG_TH, "text-right")}>Issued</TableHead>
                  <TableHead className={cn(MFG_TH, "text-right")}>Used</TableHead>
                  <TableHead className={cn(MFG_TH, "text-right")}>Returned</TableHead>
                  <TableHead className={cn(MFG_TH, "text-right")}>Wasted</TableHead>
                  <TableHead className={cn(MFG_TH, "text-right")}>Remaining</TableHead>
                  <TableHead className={cn(MFG_TH, "text-right")}>Value</TableHead>
                  <TableHead className={cn(MFG_TH, "text-right")}>Ready pieces</TableHead>
                  <TableHead className={cn(MFG_TH, "text-right")}>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(({ w, s }) => (
                  <WorkshopBalanceRows key={w.id} workshop={w} summary={s} onIssue={onIssue} onReceive={onReceive} onFabricBack={onFabricBack} />
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const dash = (v: number, f: (n: number) => string) => (v > 0.0005 ? f(v) : "—");

function WorkshopBalanceRows({
  workshop: w, summary: s, onIssue, onReceive, onFabricBack,
}: {
  workshop: MfgWorkshop; summary: WorkshopSummary | undefined;
  onIssue: (workshopId: string) => void; onReceive: (workshopId: string) => void; onFabricBack: (target: FabricBackTarget) => void;
}) {
  return (
    <>
      <TableRow className="h-11 border-b border-slate-200 bg-slate-100/80" data-testid={`ws-row-${w.id}`}>
        <TableCell className="font-bold text-slate-900">
          {w.name}
          {!w.active ? <Badge variant="secondary" className="ml-2">Not active</Badge> : null}
          {s?.lastDate ? <span className="ml-2 text-xs font-normal text-muted-foreground">last entry {ymdToDmy(s.lastDate)}</span> : null}
        </TableCell>
        <TableCell className="whitespace-nowrap text-right tabular-nums">{dash(s?.issued || 0, mtr)}</TableCell>
        <TableCell className="whitespace-nowrap text-right tabular-nums">{dash(s?.used || 0, mtr)}</TableCell>
        <TableCell className="whitespace-nowrap text-right tabular-nums">{dash(s?.returned || 0, mtr)}</TableCell>
        <TableCell className="whitespace-nowrap text-right tabular-nums">{dash(s?.wasted || 0, mtr)}</TableCell>
        <TableCell className={cn("whitespace-nowrap text-right font-bold tabular-nums", (s?.balance || 0) > 0.0005 ? "text-teal-700" : "text-slate-500")}>
          {mtr(s?.balance || 0)}
        </TableCell>
        <TableCell className="whitespace-nowrap text-right tabular-nums">{dash(s?.balanceValue || 0, inr)}</TableCell>
        <TableCell className="whitespace-nowrap text-right tabular-nums">{dash(s?.ready || 0, pcs)}</TableCell>
        <TableCell className="whitespace-nowrap text-right">
          {w.active ? (
            <Button size="sm" variant="outline" className="mr-1 h-8" onClick={() => onIssue(w.id)} aria-label={`Issue fabric to ${w.name}`}>
              <Send className="mr-1 h-3.5 w-3.5" /> Issue
            </Button>
          ) : null}
          <Button size="sm" variant="outline" className="h-8" onClick={() => onReceive(w.id)} aria-label={`Receive ready stock from ${w.name}`}>
            <PackageCheck className="mr-1 h-3.5 w-3.5" /> Receive
          </Button>
        </TableCell>
      </TableRow>
      {(s?.fabrics ?? []).map((f) => (
        <TableRow key={f.variantId} className={MFG_ROW}>
          <TableCell className="pl-8">
            <span className="font-medium">{f.label}</span>
            {f.barcode ? <span className="ml-2 font-mono text-xs text-muted-foreground">{f.barcode}</span> : null}
          </TableCell>
          <TableCell className="whitespace-nowrap text-right tabular-nums">{dash(f.issued, mtr)}</TableCell>
          <TableCell className="whitespace-nowrap text-right tabular-nums">{dash(f.used, mtr)}</TableCell>
          <TableCell className="whitespace-nowrap text-right tabular-nums">{dash(f.returned, mtr)}</TableCell>
          <TableCell className="whitespace-nowrap text-right tabular-nums">{dash(f.wasted, mtr)}</TableCell>
          <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums">{mtr(f.balance)}</TableCell>
          <TableCell className="whitespace-nowrap text-right tabular-nums">{dash(f.value, inr)}</TableCell>
          <TableCell />
          <TableCell className="text-right">
            <Button size="sm" variant="ghost" className="h-8 text-teal-700" aria-label={`Fabric back ${f.label} from ${w.name}`}
              onClick={() => onFabricBack({ workshopId: w.id, variantId: f.variantId })}>
              <Undo2 className="mr-1 h-3.5 w-3.5" /> Fabric back
            </Button>
          </TableCell>
        </TableRow>
      ))}
    </>
  );
}

// ─────────────────────────────── The book: every entry ───────────────────────────────

const ENTRY_TONE: Record<WorkshopEntryType, string> = {
  issue: "border-blue-200 bg-blue-50 text-blue-700",
  used: "border-slate-200 bg-slate-50 text-slate-600",
  return: "border-amber-200 bg-amber-50 text-amber-700",
  wastage: "border-red-200 bg-red-50 text-red-700",
  ready: "border-emerald-200 bg-emerald-50 text-emerald-700",
};

const TYPE_OPTIONS = (Object.keys(WORKSHOP_ENTRY_LABEL) as WorkshopEntryType[]).map((t) => ({ value: t, label: WORKSHOP_ENTRY_LABEL[t] }));

function entryItem(e: WorkshopEntry): string {
  const name = e.variant?.product?.product_name || "Item";
  if (e.entry_type === "ready") return [name, e.variant?.color, e.variant?.size].filter(Boolean).join(" · ");
  return workshopFabricLabel({ product_name: name, color: e.variant?.color, size: e.variant?.size });
}

export function WorkshopEntriesCard({
  orgId, workshops, entries, loading,
}: {
  orgId: string; workshops: MfgWorkshop[]; entries: WorkshopEntry[]; loading: boolean;
}) {
  const { toast } = useToast();
  const refresh = useWorkshopRefresh(orgId);
  const [workshopId, setWorkshopId] = useState("");
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");
  const [showCancelled, setShowCancelled] = useState(false);
  const [undo, setUndo] = useState<WorkshopEntry | null>(null);
  const barcodes = usePrintReadyBarcodes();
  const nameById = useMemo(() => new Map(workshops.map((w) => [w.id, w.name])), [workshops]);
  /** Labels for every size of the receipt this row belongs to. */
  const printReceipt = (e: WorkshopEntry) =>
    void barcodes.print(
      e.challan_no || nameById.get(e.workshop_id) || "Workshop",
      entries
        .filter((x) => x.group_id === e.group_id && x.entry_type === "ready" && !x.cancelled_at)
        .map((x) => ({ variant_id: x.variant_id, qty: Number(x.qty) || 0 })),
    );
  const workshopOptions = useMemo(() => workshops.map((w) => ({ value: w.id, label: w.name })), [workshops]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (!showCancelled && e.cancelled_at) return false;
      if (workshopId && e.workshop_id !== workshopId) return false;
      if (type && e.entry_type !== type) return false;
      if (!q) return true;
      return [entryItem(e), e.variant?.barcode, e.challan_no, e.notes, nameById.get(e.workshop_id)].some((v) => (v || "").toLowerCase().includes(q));
    });
  }, [entries, showCancelled, workshopId, type, search, nameById]);

  const cancel = useMutation({
    mutationFn: async (e: WorkshopEntry) => {
      const { error } = await db.rpc("mfg_workshop_cancel", { p_entry_id: e.id });
      if (error) throw error;
    },
    onSuccess: () => {
      toast({ title: "Entry cancelled" });
      refresh();
      setUndo(null);
    },
    onError: (e) => {
      toast({ title: "Could not cancel this entry", description: errMsg(e), variant: "destructive" });
      setUndo(null);
    },
  });

  const undoText = (e: WorkshopEntry) => {
    const who = nameById.get(e.workshop_id) || "the workshop";
    if (e.entry_type === "issue") return `${mtr(e.qty)} goes back into your fabric stock and comes off ${who}'s account.`;
    if (e.entry_type === "return") return `${mtr(e.qty)} leaves your fabric stock again and is with ${who} again.`;
    if (e.entry_type === "wastage") return `${mtr(e.qty)} is with ${who} again.`;
    return `The whole receipt is cancelled: its ready pieces leave your stock and the fabric they used is with ${who} again.`;
  };

  return (
    <Card className={MFG_CARD}>
      <CardHeader className="space-y-2 border-b border-slate-100 px-4 py-3">
        <div className="space-y-1">
          <CardTitle className={MFG_CARD_TITLE}>Issue and receive details</CardTitle>
          <CardDescription className="text-xs">Every fabric issue, ready stock receipt, fabric return and wastage. Latest 300 entries.</CardDescription>
        </div>
        <div className="grid gap-2 sm:grid-cols-[14rem_14rem_1fr_auto]">
          <SearchableSelect value={workshopId} onValueChange={setWorkshopId} options={workshopOptions} allValue="" allLabel="All workshops" triggerClassName="h-9" />
          <SearchableSelect value={type} onValueChange={setType} options={TYPE_OPTIONS} allValue="" allLabel="All entries" triggerClassName="h-9" />
          <Input className="h-9" placeholder="Search item, barcode, challan, note" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search entries" />
          <label className="flex items-center gap-2 whitespace-nowrap text-sm text-slate-600">
            <input type="checkbox" className="h-4 w-4" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} />
            Show cancelled
          </label>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {loading ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No entries yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table className={MFG_TABLE}>
              <TableHeader className={MFG_THEAD}>
                <TableRow className={MFG_HEAD_ROW}>
                  <TableHead className={MFG_TH}>Date</TableHead>
                  <TableHead className={MFG_TH}>Workshop</TableHead>
                  <TableHead className={MFG_TH}>Entry</TableHead>
                  <TableHead className={MFG_TH}>Item</TableHead>
                  <TableHead className={cn(MFG_TH, "text-right")}>Qty</TableHead>
                  <TableHead className={cn(MFG_TH, "text-right")}>Rate</TableHead>
                  <TableHead className={cn(MFG_TH, "text-right")}>Amount</TableHead>
                  <TableHead className={MFG_TH}>Challan / note</TableHead>
                  <TableHead className={cn(MFG_TH, "text-right")} />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((e) => {
                  const ready = e.entry_type === "ready";
                  return (
                    <TableRow key={e.id} className={cn(MFG_ROW, e.cancelled_at && "opacity-50")}>
                      <TableCell className="whitespace-nowrap tabular-nums">{ymdToDmy(e.entry_date)}</TableCell>
                      <TableCell className="whitespace-nowrap font-medium">{nameById.get(e.workshop_id) || "—"}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={cn("whitespace-nowrap", ENTRY_TONE[e.entry_type])}>{WORKSHOP_ENTRY_LABEL[e.entry_type]}</Badge>
                        {e.cancelled_at ? <Badge variant="secondary" className="ml-1">Cancelled</Badge> : null}
                      </TableCell>
                      <TableCell>
                        {entryItem(e)}
                        {e.variant?.barcode ? <span className="ml-2 font-mono text-xs text-muted-foreground">{e.variant.barcode}</span> : null}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums">{ready ? `${pcs(e.qty)} pcs` : mtr(e.qty)}</TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums">
                        {Number(e.rate) > 0 ? `${inr(e.rate)}${ready ? " / pc" : " / m"}` : "—"}
                        {ready && Number(e.job_rate) > 0 ? <div className="text-xs text-muted-foreground">job {inr(e.job_rate)}</div> : null}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums">{Number(e.rate) > 0 ? inr(Number(e.qty) * Number(e.rate)) : "—"}</TableCell>
                      <TableCell className="max-w-[16rem] truncate text-sm text-slate-600">{[e.challan_no, e.notes].filter(Boolean).join(" · ") || "—"}</TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        {ready && !e.cancelled_at ? (
                          <Button size="sm" variant="ghost" className="h-8" disabled={barcodes.loading} onClick={() => printReceipt(e)}
                            aria-label={`Print barcodes ${entryItem(e)}`}>
                            <Barcode className="mr-1 h-4 w-4" /> Barcodes
                          </Button>
                        ) : null}
                        {!e.cancelled_at && e.entry_type !== "used" ? (
                          <Button size="sm" variant="ghost" className="h-8 text-destructive" onClick={() => setUndo(e)}
                            aria-label={`Cancel ${WORKSHOP_ENTRY_LABEL[e.entry_type]} ${entryItem(e)}`}>
                            Cancel
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      <Dialog open={undo != null} onOpenChange={(next) => !next && !cancel.isPending && setUndo(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Cancel this entry?</DialogTitle>
            <DialogDescription>{undo ? undoText(undo) : ""}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUndo(null)} disabled={cancel.isPending}>Keep it</Button>
            <Button variant="destructive" disabled={cancel.isPending} onClick={() => undo && cancel.mutate(undo)}>
              {cancel.isPending ? "Cancelling…" : "Cancel entry"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
