import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { istCalendarYmd } from "@/lib/localDayBounds";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { PackageOpen, Truck, Warehouse } from "lucide-react";
import {
  db,
  errMsg,
  lotPackingsKey,
  MFG_CARD,
  MFG_CARD_TITLE,
  MFG_HEAD_ROW,
  MFG_ROW,
  MFG_TABLE,
  MFG_TH,
  MFG_THEAD,
  packingPieces,
  packingsKey,
  pcs,
  SQL177_HINT,
  useMfgPackings,
  type MfgLot,
  type MfgPacking,
  type MfgPhoto,
} from "./mfgData";
import { MfgPhotoStrip, MfgPhotoViewer, MfgThumb } from "./MfgPhotos";
import { ReadyToPackCard } from "./ReadyProduct";

const num = (v: string | number | null | undefined) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const sizeLabel = (v: { size: string | null; color: string | null } | null | undefined) =>
  [v?.color, v?.size].filter(Boolean).join(" / ") || "—";
const itemsLabel = (p: Pick<MfgPacking, "items">) =>
  p.items.map((i) => `${sizeLabel(i.variant)} × ${pcs(i.qty)}`).join(", ");

export function PackingStatusBadge({ status }: { status: MfgPacking["status"] }) {
  return status === "dispatched"
    ? <Badge className="bg-emerald-600 hover:bg-emerald-600">Dispatched</Badge>
    : <Badge variant="outline" className="border-sky-300 text-sky-800 bg-sky-50 whitespace-nowrap">In warehouse</Badge>;
}

function useSetPackingStatus(orgId: string, lotId?: string) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status, note }: { id: string; status: "packed" | "dispatched"; note?: string }) => {
      const { error } = await db.rpc("mfg_set_packing_status", { p_packing_id: id, p_status: status, p_note: note || null });
      if (error) throw error;
      return status;
    },
    onSuccess: (status) => {
      toast({ title: status === "dispatched" ? "Marked dispatched" : "Back in warehouse" });
      void queryClient.invalidateQueries({ queryKey: packingsKey(orgId) });
      if (lotId) void queryClient.invalidateQueries({ queryKey: lotPackingsKey(lotId) });
    },
    onError: (e) => toast({ title: "Could not change status", description: errMsg(e), variant: "destructive" }),
  });
}

function DispatchDialog({
  packing,
  onClose,
  onConfirm,
  pending,
}: {
  packing: { id: string; packing_no: string } | null;
  onClose: () => void;
  onConfirm: (note: string) => void;
  pending: boolean;
}) {
  const [note, setNote] = useState("");
  useEffect(() => setNote(""), [packing?.id]);
  return (
    <Dialog open={!!packing} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Dispatch {packing?.packing_no}</DialogTitle>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="mfg_dispatch_note">Dispatch note (customer, transport, LR no.)</Label>
          <Input id="mfg_dispatch_note" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => onConfirm(note)} disabled={pending}><Truck className="h-4 w-4 mr-1" /> Mark dispatched</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PackDialog({
  open,
  onOpenChange,
  lot,
  leftBySize,
  workers,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  lot: MfgLot;
  leftBySize: Map<string, number>;
  workers: string[];
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [qty, setQty] = useState<Record<string, string>>({});
  const [date, setDate] = useState(istCalendarYmd());
  const [location, setLocation] = useState("");
  const [cartons, setCartons] = useState("1");
  const [packedBy, setPackedBy] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!open) return;
    const all: Record<string, string> = {};
    for (const s of lot.sizes) {
      const left = leftBySize.get(s.variant_id) || 0;
      if (left > 0) all[s.variant_id] = String(left);
    }
    setQty(all);
    setDate(istCalendarYmd());
    setCartons("1");
    setNotes("");
  }, [open, lot.sizes, leftBySize]);

  const total = Object.values(qty).reduce((s, v) => s + Math.max(num(v), 0), 0);

  const save = useMutation({
    mutationFn: async () => {
      for (const s of lot.sizes) {
        const left = leftBySize.get(s.variant_id) || 0;
        if (num(qty[s.variant_id]) > left + 0.0005) throw new Error(`${sizeLabel(s.variant)}: only ${pcs(left)} ready pieces left to pack`);
      }
      if (total <= 0) throw new Error("Enter pieces packed for at least one size");
      const { error } = await db.rpc("mfg_save_packing", {
        p_lot_id: lot.id,
        p_packed_date: date || istCalendarYmd(),
        p_warehouse_location: location,
        p_cartons: Math.max(Math.round(num(cartons)), 0),
        p_packed_by: packedBy,
        p_notes: notes,
        p_items: lot.sizes
          .map((s) => ({ variant_id: s.variant_id, qty: Math.max(num(qty[s.variant_id]), 0) }))
          .filter((x) => x.qty > 0),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast({ title: "Packing saved", description: "Add a photo of the cartons below." });
      onOpenChange(false);
      onSaved();
    },
    onError: (e) => toast({ title: "Could not save packing", description: errMsg(e), variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Pack cartons · {lot.lot_no}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="border rounded-md overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-800 text-white text-xs font-bold uppercase tracking-wide">
                  <th className="px-2 py-2 text-left">Size</th>
                  <th className="px-2 py-2 text-right">Left to pack</th>
                  <th className="px-2 py-2 text-right">Pack now</th>
                </tr>
              </thead>
              <tbody>
                {lot.sizes.map((s) => {
                  const left = leftBySize.get(s.variant_id) || 0;
                  return (
                    <tr key={s.id} className="border-t border-slate-100 even:bg-slate-50/80">
                      <td className="px-2 py-1">{sizeLabel(s.variant)}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{pcs(left)}</td>
                      <td className="px-2 py-1 text-right">
                        <Input type="number" min={0} step="1" className="h-8 w-20 ml-auto text-right tabular-nums" disabled={left <= 0}
                          aria-label={`${sizeLabel(s.variant)} pieces packed`} value={qty[s.variant_id] ?? ""}
                          onChange={(e) => setQty({ ...qty, [s.variant_id]: e.target.value })} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-sm font-medium tabular-nums">Total: {pcs(total)} pcs</p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="mfg_pack_date">Packed on</Label>
              <Input id="mfg_pack_date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="mfg_pack_cartons">Cartons</Label>
              <Input id="mfg_pack_cartons" type="number" min={0} step="1" value={cartons} onChange={(e) => setCartons(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="mfg_pack_location">Warehouse / rack</Label>
              <Input id="mfg_pack_location" placeholder="Warehouse A · Rack 2" value={location} onChange={(e) => setLocation(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="mfg_pack_by">Packed by</Label>
              <Input id="mfg_pack_by" list="mfg_pack_workers" value={packedBy} onChange={(e) => setPackedBy(e.target.value)} />
              <datalist id="mfg_pack_workers">
                {workers.map((w) => <option key={w} value={w} />)}
              </datalist>
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="mfg_pack_notes">Notes</Label>
            <Input id="mfg_pack_notes" placeholder="10 pcs per carton" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending || total <= 0}>Save packing</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Lot page: cartons packed from this lot's ready pieces, with photos and dispatch. */
export function LotPackingSection({
  orgId,
  lot,
  packings,
  photos,
  missing,
  workers,
  refresh,
}: {
  orgId: string;
  lot: MfgLot;
  packings: MfgPacking[];
  photos: MfgPhoto[];
  missing: boolean;
  workers: string[];
  refresh: () => void;
}) {
  const [packOpen, setPackOpen] = useState(false);
  const [dispatch, setDispatch] = useState<MfgPacking | null>(null);
  const setStatus = useSetPackingStatus(orgId, lot.id);

  const leftBySize = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of lot.sizes) m.set(s.variant_id, num(s.finished_qty));
    for (const p of packings) for (const i of p.items) m.set(i.variant_id, (m.get(i.variant_id) || 0) - num(i.qty));
    for (const [k, v] of m) m.set(k, Math.max(Math.round(v * 1000) / 1000, 0));
    return m;
  }, [lot.sizes, packings]);
  const leftTotal = [...leftBySize.values()].reduce((s, v) => s + v, 0);
  const packedTotal = packings.reduce((s, p) => s + packingPieces(p), 0);

  return (
    <Card className={MFG_CARD}>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 space-y-0 border-b border-slate-100 px-4 py-3">
        <div className="space-y-1">
          <CardTitle className={MFG_CARD_TITLE}><PackageOpen className="h-5 w-5" /> Packing in warehouse</CardTitle>
          <CardDescription className="text-xs">
            {pcs(packedTotal)} pcs packed · {pcs(leftTotal)} ready pieces not packed yet. Packing does not change stock.
          </CardDescription>
        </div>
        {!missing && leftTotal > 0 && (
          <Button onClick={() => setPackOpen(true)}><PackageOpen className="h-4 w-4 mr-1" /> Pack cartons</Button>
        )}
      </CardHeader>
      <CardContent className="p-4 space-y-3">
        {missing ? (
          <p className="text-sm text-amber-700">{SQL177_HINT}</p>
        ) : packings.length === 0 ? (
          <p className="text-sm text-muted-foreground">No cartons packed from this lot yet.</p>
        ) : (
          packings.map((p) => (
            <div key={p.id} className="border rounded-md">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-muted/40">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{p.packing_no}</span>
                  <PackingStatusBadge status={p.status} />
                  <span className="text-xs text-muted-foreground">
                    {new Date(p.packed_date).toLocaleDateString("en-IN")} · {pcs(p.cartons)} cartons · {pcs(packingPieces(p))} pcs
                    {p.warehouse_location ? ` · ${p.warehouse_location}` : ""}{p.packed_by ? ` · by ${p.packed_by}` : ""}
                  </span>
                </div>
                {p.status === "packed" ? (
                  <Button size="sm" variant="outline" onClick={() => setDispatch(p)}><Truck className="h-4 w-4 mr-1" /> Dispatch</Button>
                ) : (
                  <span className="text-xs text-emerald-700">
                    Dispatched{p.dispatched_at ? ` ${new Date(p.dispatched_at).toLocaleDateString("en-IN")}` : ""}{p.dispatch_note ? ` · ${p.dispatch_note}` : ""}
                  </span>
                )}
              </div>
              <div className="px-3 py-2 space-y-2">
                <p className="text-xs text-slate-700">{itemsLabel(p)}{p.notes ? ` · ${p.notes}` : ""}</p>
                <MfgPhotoStrip orgId={orgId} lotId={lot.id} step="packing" packingId={p.id}
                  photos={photos.filter((x) => x.packing_id === p.id)} defaultCaption={`${p.packing_no} cartons`} />
              </div>
            </div>
          ))
        )}
      </CardContent>
      <PackDialog open={packOpen} onOpenChange={setPackOpen} lot={lot} leftBySize={leftBySize} workers={workers} onSaved={refresh} />
      <DispatchDialog packing={dispatch} onClose={() => setDispatch(null)} pending={setStatus.isPending}
        onConfirm={(note) => {
          if (!dispatch) return;
          setStatus.mutate({ id: dispatch.id, status: "dispatched", note }, { onSuccess: () => { setDispatch(null); refresh(); } });
        }} />
    </Card>
  );
}

/** Warehouse view: every packed carton lot of the shop, what is still on the racks and what left. */
export function PackingTab({ orgId, onOpenLot }: { orgId: string; onOpenLot: (lotId: string) => void }) {
  const { data, isLoading } = useMfgPackings(orgId);
  const setStatus = useSetPackingStatus(orgId);
  const [filter, setFilter] = useState<"packed" | "dispatched" | "all">("packed");
  const [dispatch, setDispatch] = useState<MfgPacking | null>(null);
  const [view, setView] = useState<{ url: string; caption: string } | null>(null);
  const packings = data?.packings || [];
  const shown = packings.filter((p) => filter === "all" || p.status === filter);
  const inWarehouse = packings.filter((p) => p.status === "packed");
  const pcsIn = inWarehouse.reduce((s, p) => s + packingPieces(p), 0);
  const cartonsIn = inWarehouse.reduce((s, p) => s + num(p.cartons), 0);

  return (
    <div className="space-y-3">
    {!data?.missing && <ReadyToPackCard orgId={orgId} onOpenLot={onOpenLot} />}
    <Card className={MFG_CARD}>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 space-y-0 border-b border-slate-100 px-4 py-3">
        <div className="space-y-1">
          <CardTitle className={MFG_CARD_TITLE}><Warehouse className="h-5 w-5" /> Packing & warehouse</CardTitle>
          <CardDescription className="text-xs">
            In warehouse now: {pcs(cartonsIn)} cartons · {pcs(pcsIn)} pcs. Pack cartons from a finished lot's page.
          </CardDescription>
        </div>
        <Select value={filter} onValueChange={(v) => setFilter(v as typeof filter)}>
          <SelectTrigger className="w-[170px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="packed">In warehouse</SelectItem>
            <SelectItem value="dispatched">Dispatched</SelectItem>
            <SelectItem value="all">All packings</SelectItem>
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="p-4">
        {data?.missing ? (
          <p className="text-sm text-amber-700 py-6 text-center">{SQL177_HINT}</p>
        ) : isLoading ? (
          <p className="text-sm text-muted-foreground py-6 text-center">Loading packings…</p>
        ) : shown.length === 0 ? (
          <p className="text-sm text-muted-foreground py-8 text-center">
            {packings.length === 0 ? "Nothing packed yet. Open a lot with ready pieces and click Pack cartons." : "No packings in this view."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table className={MFG_TABLE}>
              <TableHeader className={MFG_THEAD}>
                <TableRow className={MFG_HEAD_ROW}>
                  <TableHead className={MFG_TH} />
                  <TableHead className={MFG_TH}>Packing</TableHead>
                  <TableHead className={MFG_TH}>Date</TableHead>
                  <TableHead className={MFG_TH}>Lot · Product</TableHead>
                  <TableHead className={MFG_TH}>Sizes</TableHead>
                  <TableHead className={cn(MFG_TH, "text-right")}>Pcs</TableHead>
                  <TableHead className={cn(MFG_TH, "text-right")}>Cartons</TableHead>
                  <TableHead className={MFG_TH}>Location</TableHead>
                  <TableHead className={MFG_TH}>Status</TableHead>
                  <TableHead className={MFG_TH} />
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((p) => {
                  const img = p.lot?.product?.image_url || null;
                  return (
                    <TableRow key={p.id} className={MFG_ROW}>
                      <TableCell>
                        <MfgThumb url={img} size="sm" caption={p.lot?.product?.product_name}
                          onClick={img ? () => setView({ url: img, caption: p.lot?.product?.product_name || "" }) : undefined} />
                      </TableCell>
                      <TableCell className="font-medium">{p.packing_no}</TableCell>
                      <TableCell className="whitespace-nowrap">{new Date(p.packed_date).toLocaleDateString("en-IN")}</TableCell>
                      <TableCell>
                        <button type="button" className="text-blue-700 font-medium hover:underline" onClick={() => onOpenLot(p.lot_id)}>
                          {p.lot?.lot_no || "Lot"}
                        </button>
                        <span className="text-muted-foreground"> · {p.lot?.product?.product_name || "—"}</span>
                      </TableCell>
                      <TableCell className="text-xs max-w-[260px]">{itemsLabel(p)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pcs(packingPieces(p))}</TableCell>
                      <TableCell className="text-right tabular-nums">{pcs(p.cartons)}</TableCell>
                      <TableCell>{p.warehouse_location || "—"}</TableCell>
                      <TableCell>
                        <PackingStatusBadge status={p.status} />
                        {p.status === "dispatched" && p.dispatch_note && (
                          <div className="text-[11px] text-muted-foreground mt-0.5">{p.dispatch_note}</div>
                        )}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {p.status === "packed" ? (
                          <Button size="sm" variant="outline" onClick={() => setDispatch(p)}><Truck className="h-4 w-4 mr-1" /> Dispatch</Button>
                        ) : (
                          <Button size="sm" variant="ghost" onClick={() => setStatus.mutate({ id: p.id, status: "packed" })}>Undo</Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
      <DispatchDialog packing={dispatch} onClose={() => setDispatch(null)} pending={setStatus.isPending}
        onConfirm={(note) => {
          if (!dispatch) return;
          setStatus.mutate({ id: dispatch.id, status: "dispatched", note }, { onSuccess: () => setDispatch(null) });
        }} />
      <MfgPhotoViewer photo={view} onClose={() => setView(null)} />
    </Card>
    </div>
  );
}
