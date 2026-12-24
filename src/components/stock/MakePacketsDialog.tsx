import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { VariantPicker } from "@/components/stock/VariantPicker";
import type { PickedVariant } from "@/lib/variantPickerLabel";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { makePackets, isMissingPacketSql, PACKET_SQL_HINT, type MakePacketsDb } from "@/lib/data/makePackets";
import { buildPacketLines, guessLooseLine, packetsText, packPcsOf } from "@/utils/packetBarcodes";
import { readyBarcodeItems, readySizeLabel, type ReadyVariantInfo } from "@/utils/mfgReady";

type SizeLine = ReadyVariantInfo & { pack_pcs: number | null };

const SELECT =
  "id, barcode, size, color, mrp, sale_price, pur_price, stock_qty, pack_pcs, products(product_name, brand, category, style, color, hsn_code, gst_per)";

async function loadArticleLines(organizationId: string, variantId: string): Promise<SizeLine[]> {
  const one = await supabase.from("product_variants").select("product_id").eq("id", variantId).maybeSingle();
  if (one.error) throw one.error;
  const productId = (one.data as { product_id?: string } | null)?.product_id;
  if (!productId) return [];
  const { data, error } = await supabase
    .from("product_variants")
    .select(SELECT)
    .eq("organization_id", organizationId)
    .eq("product_id", productId)
    .is("deleted_at", null)
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) throw error;
  return (data ?? []) as unknown as SizeLine[];
}

const digits = (v: string) => v.replace(/[^0-9]/g, "").slice(0, 6);

/**
 * Stock Adjustment → Make Packets (packet barcodes, Settings → Purchase). Pick an article: its
 * LOOSE line gives the pieces, every other size line is a packet type (32-38 = 4 pcs). Type the
 * packets made of each type; Save moves the pieces in one step and can open Barcode Printing
 * with one label per packet.
 */
export function MakePacketsDialog({
  open,
  onOpenChange,
  organizationId,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  onDone?: () => void;
}) {
  const { orgNavigate } = useOrgNavigation();
  const [picked, setPicked] = useState<PickedVariant | null>(null);
  const [lines, setLines] = useState<SizeLine[]>([]);
  const [looseId, setLooseId] = useState<string>("");
  const [packPcs, setPackPcs] = useState<Record<string, string>>({});
  const [packets, setPackets] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const reset = () => {
    setPicked(null);
    setLines([]);
    setLooseId("");
    setPackPcs({});
    setPackets({});
    setNotes("");
    setLoadError(null);
  };

  useEffect(() => {
    if (!picked) return;
    let live = true;
    setLoading(true);
    setLoadError(null);
    loadArticleLines(organizationId, picked.id)
      .then((rows) => {
        if (!live) return;
        setLines(rows);
        const pickedRow = rows.find((r) => r.id === picked.id);
        const loose = pickedRow && packPcsOf(pickedRow) === null ? pickedRow : guessLooseLine(rows);
        setLooseId(loose?.id ?? "");
        setPackPcs(Object.fromEntries(rows.map((r) => [r.id, packPcsOf(r) ? String(packPcsOf(r)) : ""])));
        setPackets({});
      })
      .catch((e: { code?: string; message?: string }) => {
        if (live) setLoadError(isMissingPacketSql(e) ? PACKET_SQL_HINT : e?.message || "Could not load sizes");
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [picked, organizationId]);

  const loose = lines.find((l) => l.id === looseId) ?? null;
  const packetRows = lines.filter((l) => l.id !== looseId);
  const looseStock = Number(loose?.stock_qty) || 0;

  const summary = useMemo(() => {
    try {
      return { ...buildPacketLines(packetRows.map((r) => ({ variantId: r.id, packPcs: packPcs[r.id] ?? "", packets: packets[r.id] ?? "" }))), error: null as string | null };
    } catch (e) {
      return { lines: [], pieces: 0, packets: 0, error: e instanceof Error ? e.message : "Check the numbers" };
    }
  }, [packetRows, packPcs, packets]);

  const short = summary.pieces > looseStock;
  const canSave = !!loose && !saving && !summary.error && summary.lines.length > 0 && !short;

  const save = async (print: boolean) => {
    if (!loose) return;
    setSaving(true);
    try {
      const res = await makePackets(supabase as unknown as MakePacketsDb, {
        organizationId,
        fromVariantId: loose.id,
        lines: summary.lines,
        notes,
      });
      toast.success(res.packets > 0 ? `${res.packets} packets made (${res.billNumber})` : "Pieces per packet saved", {
        description: res.packets > 0 ? `${res.pieces} pcs taken from loose stock. Loose left: ${res.looseAfter} pcs.` : undefined,
      });
      onDone?.();
      const printLines = res.made.filter((m) => m.packets > 0).map((m) => ({ variant_id: m.variantId, qty: m.packets }));
      reset();
      onOpenChange(false);
      if (print && printLines.length > 0) {
        const purchaseItems = readyBarcodeItems(res.billNumber ?? "PACKETS", printLines, lines);
        if (purchaseItems.length > 0) orgNavigate("/barcode-printing", { state: { purchaseItems } });
      }
    } catch (e) {
      toast.error("Packets not saved", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Make Packets</DialogTitle>
          <DialogDescription>
            Split loose stock into size group packets (e.g. 32-38 = 4 pcs) and print one barcode per packet. Scanning a packet on the Sale Bill adds its pieces.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <VariantPicker label="Article (scan or type name)" organizationId={organizationId} value={picked} onChange={(v) => (v ? setPicked(v) : reset())} testId="packets-article" />
          {loading ? <p className="text-sm text-muted-foreground">Loading sizes…</p> : null}
          {loadError ? <p className="text-sm text-destructive" data-testid="packets-load-error">{loadError}</p> : null}
          {picked && !loading && !loadError && lines.length > 0 ? (
            <>
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="packets-loose">Take pieces from (loose line)</Label>
                  <select
                    id="packets-loose"
                    className="h-9 rounded-md border bg-background px-2 text-sm"
                    value={looseId}
                    onChange={(e) => setLooseId(e.target.value)}
                  >
                    <option value="">Pick…</option>
                    {lines.map((l) => (
                      <option key={l.id} value={l.id}>
                        {readySizeLabel(l)} · stock {Number(l.stock_qty) || 0}
                      </option>
                    ))}
                  </select>
                </div>
                {loose ? (
                  <p className="pb-2 text-sm">
                    Loose stock: <span className="font-semibold">{looseStock} pcs</span> · cost ₹{Number(loose.pur_price) || 0}/pc
                  </p>
                ) : null}
              </div>
              {packetRows.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  This article has no other size lines. Add sizes such as 32-38 and 40-44 to it in Product Master, then make packets here.
                </p>
              ) : (
                <div className="max-h-[50vh] overflow-auto rounded-md border">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-slate-100 text-left text-xs uppercase text-slate-600">
                      <tr>
                        <th className="px-2 py-1.5">Packet (size)</th>
                        <th className="px-2 py-1.5">Barcode</th>
                        <th className="px-2 py-1.5 w-24">Pcs / packet</th>
                        <th className="px-2 py-1.5 w-24">Packets made</th>
                        <th className="px-2 py-1.5 text-right">Pieces</th>
                        <th className="px-2 py-1.5 text-right">Stock now</th>
                      </tr>
                    </thead>
                    <tbody>
                      {packetRows.map((r) => {
                        const pack = Number(packPcs[r.id]) || 0;
                        const made = Number(packets[r.id]) || 0;
                        return (
                          <tr key={r.id} className="border-t" data-testid="packets-row">
                            <td className="px-2 py-1 font-semibold">{readySizeLabel(r)}</td>
                            <td className="px-2 py-1 font-mono text-xs">{r.barcode || "—"}</td>
                            <td className="px-2 py-1">
                              <Input
                                aria-label={`Pieces per packet ${readySizeLabel(r)}`}
                                className="h-8"
                                inputMode="numeric"
                                value={packPcs[r.id] ?? ""}
                                onChange={(e) => setPackPcs((p) => ({ ...p, [r.id]: digits(e.target.value) }))}
                              />
                            </td>
                            <td className="px-2 py-1">
                              <Input
                                aria-label={`Packets made ${readySizeLabel(r)}`}
                                className="h-8"
                                inputMode="numeric"
                                value={packets[r.id] ?? ""}
                                onChange={(e) => setPackets((p) => ({ ...p, [r.id]: digits(e.target.value) }))}
                              />
                            </td>
                            <td className="px-2 py-1 text-right tabular-nums">{pack && made ? pack * made : ""}</td>
                            <td className="px-2 py-1 text-right tabular-nums text-muted-foreground">
                              {packetsText(Number(r.stock_qty) || 0, packPcsOf({ pack_pcs: pack || r.pack_pcs }))}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="packets-notes">Note</Label>
                <Input id="packets-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
              </div>
              {summary.error ? <p className="text-sm text-destructive">{summary.error}</p> : null}
              {!summary.error && summary.packets > 0 ? (
                <p className={short ? "rounded-md bg-red-50 p-2 text-sm text-red-800" : "rounded-md bg-emerald-50 p-2 text-sm text-emerald-900"} data-testid="packets-preview">
                  {summary.packets} packets = {summary.pieces} pcs from loose stock
                  {short ? ` — only ${looseStock} pcs loose` : ` · loose left ${looseStock - summary.pieces} pcs`}
                </p>
              ) : null}
            </>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" variant="outline" disabled={!canSave} onClick={() => void save(false)}>
            {saving ? "Saving…" : "Save"}
          </Button>
          <Button type="button" disabled={!canSave || summary.packets === 0} onClick={() => void save(true)} data-testid="packets-save-print">
            {saving ? "Saving…" : "Save & print labels"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
