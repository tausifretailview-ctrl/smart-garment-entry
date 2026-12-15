import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ProductEntryDialogGate } from "@/components/ProductEntryDialogGate";
import { useSettings } from "@/hooks/useSettings";
import { useToast } from "@/hooks/use-toast";
import { isAutoBarcodeMode, readBarcodeMode } from "@/lib/noBarcodeMode";
import { readyDetailRows, readyDetailTotals, readyToPackLots } from "@/utils/mfgReady";
import { Barcode, ClipboardList, PackageOpen, Plus } from "lucide-react";
import {
  inr,
  MFG_CARD,
  MFG_CARD_TITLE,
  MFG_HEAD_ROW,
  MFG_ROW,
  MFG_TABLE,
  MFG_TH,
  MFG_THEAD,
  pcs,
  useMfgLots,
  type MfgLot,
  type MfgPacking,
} from "./mfgData";
import { useLotsPacked, usePrintReadyBarcodes, useReadyVariants } from "./mfgReady";
import { MfgThumb } from "./MfgPhotos";

const MFG_NEW_PRODUCT_NOTE = {
  title: "Manufacturing — Add New Product",
  description:
    "Creates the ready-made product with its sizes and barcodes (0 stock). Stock is added when the ready pieces of a lot or a workshop are put into stock. No purchase bill is needed.",
  saveLabel: "Save product",
};

/**
 * "New product" beside a finished product picker: the Product Master form (name, sizes,
 * colours, prices, barcodes) without a purchase bill. The new product is picked straight away.
 */
export function NewFinishedProductButton({ orgId, onCreated, className }: { orgId: string; onCreated: (productId: string) => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const { data: settings } = useSettings();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const mode = readBarcodeMode(settings as never);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className={cn("inline-flex items-center gap-0.5 text-xs font-semibold text-blue-700 hover:underline", className)}>
        <Plus className="h-3.5 w-3.5" /> New product
      </button>
      {open && (
        <ProductEntryDialogGate
          open={open}
          onOpenChange={setOpen}
          masterOnly
          masterOnlyNote={MFG_NEW_PRODUCT_NOTE}
          isAutoBarcode={isAutoBarcodeMode(mode)}
          noBarcode={mode === "none"}
          onProductCreated={(product) => {
            setOpen(false);
            void queryClient.invalidateQueries({ queryKey: ["mfg-products", orgId] });
            toast({ title: "Product added", description: `${product.product_name} is in Product Master with its sizes and barcodes.` });
            onCreated(product.id);
          }}
        />
      )}
    </>
  );
}

/** Headers may wrap to two lines so the eleven columns fit a small laptop screen. */
const READY_TH = cn(MFG_TH, "px-2 whitespace-normal leading-tight");

const money = (v: number | null) => (v === null || v === undefined ? "—" : inr(v));

/**
 * Last step of a lot: what is ready. One row per size with its barcode, ready, packed, dispatched
 * and still-to-pack pieces, the shop's stock now and the prices, and a button that prints the
 * barcodes of the ready pieces.
 */
export function ReadyProductCard({
  lot,
  packings,
  hideMoney = false,
  canPrint = true,
}: {
  lot: MfgLot;
  packings: MfgPacking[];
  /** Production app: no prices. */
  hideMoney?: boolean;
  canPrint?: boolean;
}) {
  const ids = useMemo(() => lot.sizes.map((s) => s.variant_id), [lot.sizes]);
  const { data: variants = [] } = useReadyVariants(ids);
  const { print, loading } = usePrintReadyBarcodes();
  const rows = useMemo(() => readyDetailRows(lot.sizes, packings, variants), [lot.sizes, packings, variants]);
  const totals = useMemo(() => readyDetailTotals(rows), [rows]);
  const product = variants[0]?.products;
  const facts = [
    lot.product?.product_name || product?.product_name,
    lot.design ? `Design ${lot.design.design_no}` : null,
    product?.brand ? `Brand ${product.brand}` : null,
    product?.category,
    product?.hsn_code ? `HSN ${product.hsn_code}` : null,
    product?.gst_per !== null && product?.gst_per !== undefined ? `GST ${product.gst_per}%` : null,
  ].filter(Boolean);

  return (
    <Card className={MFG_CARD} data-testid="mfg-ready-details">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 space-y-0 border-b border-slate-100 px-4 py-3">
        <div className="space-y-1">
          <CardTitle className={MFG_CARD_TITLE}><ClipboardList className="h-5 w-5" /> Product ready details</CardTitle>
          <CardDescription className="text-xs">{facts.join(" · ")}</CardDescription>
        </div>
        {canPrint && (
          <Button variant="outline" disabled={loading || totals.ready <= 0}
            onClick={() => void print(lot.lot_no, lot.sizes.map((s) => ({ variant_id: s.variant_id, qty: Number(s.finished_qty) || 0 })))}>
            <Barcode className="h-4 w-4 mr-1" /> Print barcodes
          </Button>
        )}
      </CardHeader>
      <CardContent className="p-4 space-y-3">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-sm">
          <div><div className="text-xs text-muted-foreground">Ready pieces</div><b className="tabular-nums">{pcs(totals.ready)}</b></div>
          <div><div className="text-xs text-muted-foreground">Packed</div><b className="tabular-nums">{pcs(totals.packed)}</b></div>
          <div><div className="text-xs text-muted-foreground">Dispatched</div><b className="tabular-nums">{pcs(totals.dispatched)}</b></div>
          <div><div className="text-xs text-muted-foreground">Still to pack</div><b className="tabular-nums">{pcs(totals.toPack)}</b></div>
          {!hideMoney && <div><div className="text-xs text-muted-foreground">Ready at sale rate</div><b className="tabular-nums">{inr(totals.saleValue)}</b></div>}
        </div>
        <div className="overflow-x-auto border rounded-md">
          <Table className={cn(MFG_TABLE, "[&_td]:px-2")}>
            <TableHeader className={MFG_THEAD}>
              <TableRow className={MFG_HEAD_ROW}>
                <TableHead className={READY_TH}>Colour / Size</TableHead>
                <TableHead className={READY_TH}>Barcode</TableHead>
                <TableHead className={cn(READY_TH, "text-right")}>Cut</TableHead>
                <TableHead className={cn(READY_TH, "text-right")}>Ready</TableHead>
                <TableHead className={cn(READY_TH, "text-right")}>Packed</TableHead>
                <TableHead className={cn(READY_TH, "text-right")}>Dispatched</TableHead>
                <TableHead className={cn(READY_TH, "text-right")}>To pack</TableHead>
                <TableHead className={cn(READY_TH, "text-right")}>Stock now</TableHead>
                {!hideMoney && <TableHead className={cn(READY_TH, "text-right")}>MRP</TableHead>}
                {!hideMoney && <TableHead className={cn(READY_TH, "text-right")}>Sale rate</TableHead>}
                {!hideMoney && <TableHead className={cn(READY_TH, "text-right")}>Cost</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.variantId} className={MFG_ROW} data-testid="mfg-ready-row">
                  <TableCell className="font-medium whitespace-nowrap">{r.label}</TableCell>
                  <TableCell className="tabular-nums whitespace-nowrap">{r.barcode || "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{pcs(r.cut)}</TableCell>
                  <TableCell className="text-right tabular-nums font-semibold">{pcs(r.ready)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pcs(r.packed)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pcs(r.dispatched)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pcs(r.toPack)}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.stockNow === null ? "—" : pcs(r.stockNow)}</TableCell>
                  {!hideMoney && <TableCell className="text-right tabular-nums whitespace-nowrap">{money(r.mrp)}</TableCell>}
                  {!hideMoney && <TableCell className="text-right tabular-nums whitespace-nowrap">{money(r.salePrice)}</TableCell>}
                  {!hideMoney && <TableCell className="text-right tabular-nums whitespace-nowrap">{money(r.cost)}</TableCell>}
                </TableRow>
              ))}
              <TableRow className="border-t-2 border-slate-300 bg-slate-100 font-bold hover:bg-slate-100" data-testid="mfg-ready-total">
                <TableCell colSpan={2}>Total</TableCell>
                <TableCell className="text-right tabular-nums">{pcs(totals.cut)}</TableCell>
                <TableCell className="text-right tabular-nums">{pcs(totals.ready)}</TableCell>
                <TableCell className="text-right tabular-nums">{pcs(totals.packed)}</TableCell>
                <TableCell className="text-right tabular-nums">{pcs(totals.dispatched)}</TableCell>
                <TableCell className="text-right tabular-nums">{pcs(totals.toPack)}</TableCell>
                <TableCell colSpan={hideMoney ? 1 : 4} />
              </TableRow>
            </TableBody>
          </Table>
        </div>
        <p className="text-xs text-muted-foreground">
          Ready pieces come into stock from this lot, so no purchase bill is made for them. Stock now is this size in the whole shop, after sale bills.
        </p>
      </CardContent>
    </Card>
  );
}

const READY_TO_PACK_ROWS = 50;

/** Warehouse view: lots whose ready pieces are waiting to be packed, with the sizes left. */
export function ReadyToPackCard({ orgId, onOpenLot }: { orgId: string; onOpenLot: (lotId: string) => void }) {
  const { data: lots = [] } = useMfgLots(orgId);
  const readyLots = useMemo(
    () => lots.filter((l) => l.status !== "cancelled" && l.sizes.some((s) => Number(s.finished_qty) > 0)),
    [lots],
  );
  const readyLotIds = useMemo(() => readyLots.map((l) => l.id), [readyLots]);
  const { data: packed } = useLotsPacked(orgId, readyLotIds);
  const waiting = useMemo(() => (packed && !packed.missing ? readyToPackLots(readyLots, packed.rows) : []), [readyLots, packed]);
  if (waiting.length === 0) return null;
  const total = waiting.reduce((s, l) => s + l.toPack, 0);
  const shown = waiting.slice(0, READY_TO_PACK_ROWS);

  return (
    <Card className={MFG_CARD} data-testid="mfg-ready-to-pack">
      <CardHeader className="space-y-1 border-b border-slate-100 px-4 py-3">
        <CardTitle className={MFG_CARD_TITLE}><PackageOpen className="h-5 w-5" /> Product ready, not packed yet</CardTitle>
        <CardDescription className="text-xs">
          {pcs(total)} ready pieces in {waiting.length} {waiting.length === 1 ? "lot" : "lots"} are waiting for packing. Open the lot to pack cartons or print barcodes.
          {waiting.length > shown.length ? ` Showing the latest ${shown.length} lots.` : ""}
        </CardDescription>
      </CardHeader>
      <CardContent className="p-4">
        <div className="overflow-x-auto">
          <Table className={MFG_TABLE}>
            <TableHeader className={MFG_THEAD}>
              <TableRow className={MFG_HEAD_ROW}>
                <TableHead className={MFG_TH} />
                <TableHead className={MFG_TH}>Lot · Product</TableHead>
                <TableHead className={MFG_TH}>Sizes to pack</TableHead>
                <TableHead className={cn(MFG_TH, "text-right")}>Ready</TableHead>
                <TableHead className={cn(MFG_TH, "text-right")}>Packed</TableHead>
                <TableHead className={cn(MFG_TH, "text-right")}>To pack</TableHead>
                <TableHead className={MFG_TH} />
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((l) => (
                <TableRow key={l.lotId} className={MFG_ROW} data-testid="mfg-ready-to-pack-row">
                  <TableCell className="w-12"><MfgThumb url={l.imageUrl} size="sm" caption={l.productName} /></TableCell>
                  <TableCell>
                    <button type="button" className="text-blue-700 font-medium hover:underline" onClick={() => onOpenLot(l.lotId)}>{l.lotNo}</button>
                    <span className="text-muted-foreground"> · {l.productName || "—"}</span>
                  </TableCell>
                  <TableCell className="text-xs max-w-[320px]">{l.sizes}</TableCell>
                  <TableCell className="text-right tabular-nums">{pcs(l.ready)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pcs(l.packed)}</TableCell>
                  <TableCell className="text-right tabular-nums font-semibold">{pcs(l.toPack)}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <Button size="sm" variant="outline" onClick={() => onOpenLot(l.lotId)}><PackageOpen className="h-4 w-4 mr-1" /> Open lot</Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
