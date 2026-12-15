import { format } from "date-fns";
import { istCalendarYmd } from "@/lib/localDayBounds";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { useManufacturerERP } from "@/hooks/useManufacturerERP";
import { computeFabricYield, needsShortReason, shortReasonComplete } from "@/utils/mfgFabricYield";
import { FabricAnalysis, FabricForecast, ShortReasonFields } from "./FabricYield";
import { designFabricPerPiece, likelyPerPiece, lotYieldsKey, saveLotYield, useFabricYieldLots, useMfgLotYields, yieldRollsKey } from "./mfgYield";
import { ArrowLeft, PackageCheck, Scissors, Send, Trash2, Undo2 } from "lucide-react";
import {
  computeDesignStandardCost,
  computeLotCost,
  computeLotFlow,
  computeLotJourney,
  jobCardRemaining,
  type LotJourneyStep,
  MFG_LOT_STATUS_LABEL,
  type MfgEndBitsDefault,
  type MfgLotStatus,
  type MfgOverIssueAction,
  type MfgWorkType,
} from "@/utils/manufacturing";
import {
  db,
  errMsg,
  fabricStockKey,
  inr,
  isMtr,
  lotDetailKey,
  lotPackingsKey,
  lotPhotosKey,
  lotsKey,
  MFG_CARD,
  MFG_CARD_TITLE,
  MFG_HEAD_ROW,
  MFG_ROW,
  MFG_TABLE,
  MFG_TH,
  MFG_THEAD,
  mtr,
  openJobCardsKey,
  packingPieces,
  packingsKey,
  pcs,
  useFabricStock,
  useMfgDesigns,
  useMfgLotDetail,
  useMfgLotPackings,
  useMfgLotPhotos,
  useMfgProducts,
  useMfgStages,
  useMfgWorkers,
  type MfgDesign,
  type MfgJobCard,
  type MfgLot,
  type MfgLotRoll,
  type MfgProduct,
  type MfgStage,
  type MfgWorker,
} from "./mfgData";
import { MfgPhotoStrip, MfgThumb, MfgPhotoViewer, type MfgExtraPhoto } from "./MfgPhotos";
import { LotJourney } from "./LotJourney";
import { LotPackingSection } from "./Packing";
import { ReadyProductCard } from "./ReadyProduct";

const STATUS_VARIANT: Record<MfgLotStatus, "default" | "secondary" | "outline" | "destructive"> = {
  open: "outline",
  cut: "default",
  finished: "secondary",
  cancelled: "destructive",
};

export function LotStatusBadge({ status }: { status: MfgLotStatus }) {
  return <Badge variant={STATUS_VARIANT[status] || "outline"}>{MFG_LOT_STATUS_LABEL[status] || status}</Badge>;
}

const todayIso = () => istCalendarYmd();
const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  return format(d, "yyyy-MM-dd");
};
const num = (v: string | number | null | undefined) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const sizeLabel = (v: { size: string | null; color: string | null } | null | undefined) =>
  [v?.color, v?.size].filter(Boolean).join(" / ") || "—";
const rollLabel = (r: MfgLotRoll) =>
  [r.variant?.product?.product_name, r.variant?.color, r.variant?.size ? `${r.variant.size} m roll` : null]
    .filter(Boolean)
    .join(" · ");

/**
 * Production app (a staff login): the lot screen shows only these processes, without rates or
 * cost, and without the owner's actions (cancel lot, close a card short).
 */
export interface LotDetailScope {
  cutting: boolean;
  stageIds: string[];
  finish: boolean;
  packing: boolean;
  /** The staff member's own Employee Master row: picked as the worker to start with. */
  employeeId?: string | null;
}

export function workersFor(workers: MfgWorker[], workType: MfgWorkType | undefined) {
  if (workType === "in_house") return workers.filter((w) => w.type === "employee");
  if (workType === "job_work") return workers.filter((w) => w.type === "supplier");
  return workers;
}

export function WorkerPicker({
  workers,
  workType,
  value,
  onChange,
}: {
  workers: MfgWorker[];
  workType?: MfgWorkType;
  value: string;
  onChange: (key: string) => void;
}) {
  const options = useMemo(
    () =>
      workersFor(workers, workType).map((w) => ({
        value: w.key,
        label: `${w.name} (${w.type === "employee" ? "Staff" : "Job worker"})`,
      })),
    [workers, workType],
  );
  return (
    <SearchableSelect value={value} onValueChange={onChange} options={options} allValue="" allLabel="Pick worker" triggerClassName="h-10" />
  );
}

function designTrimsPerPiece(design: MfgDesign | undefined, productById: Map<string, MfgProduct>) {
  if (!design) return 0;
  return computeDesignStandardCost(
    design.materials
      .filter((m) => !isMtr(productById.get(m.material_product_id)))
      .map((m) => ({
        material_type: "trim" as const,
        qty_per_piece: num(m.qty_per_piece),
        wastage_percent: num(m.wastage_percent),
        unit_price: num(productById.get(m.material_product_id)?.default_pur_price),
      })),
    [],
    0,
  ).trims;
}

function stageRate(design: MfgDesign | undefined, stage: MfgStage | undefined) {
  if (!stage) return 0;
  const r = design?.stage_rates.find((x) => x.stage_id === stage.id);
  return r ? num(r.rate) : num(stage.default_rate);
}

// ───────────────────────────── Cutting ─────────────────────────────

function CuttingSection({
  orgId,
  lot,
  rolls,
  design,
  productById,
  cuttingStage,
  workers,
  allowedWastage,
  overIssueAction,
  refresh,
  photoSlot,
  hideMoney = false,
  defaultWorkerKey = "",
  reasonByName = null,
}: {
  photoSlot?: ReactNode;
  /** Production app: no rate box (the design card / stage rate is saved). */
  hideMoney?: boolean;
  defaultWorkerKey?: string;
  /** Production app: the staff name saved with the reason for short pieces. */
  reasonByName?: string | null;
  orgId: string;
  lot: MfgLot;
  rolls: MfgLotRoll[];
  design: MfgDesign | undefined;
  productById: Map<string, MfgProduct>;
  cuttingStage: MfgStage | undefined;
  workers: MfgWorker[];
  allowedWastage: number;
  overIssueAction: MfgOverIssueAction;
  refresh: () => void;
}) {
  const { toast } = useToast();
  const isOpen = lot.status === "open";
  const activeRolls = rolls.filter((r) => !r.cancelled_at);
  const { data: fabric = [] } = useFabricStock(isOpen ? orgId : undefined);

  const [pick, setPick] = useState("");
  const [meters, setMeters] = useState("");
  const [scan, setScan] = useState("");
  // Only typed values are kept; untouched boxes show the plan / design-card rate, so a refetch
  // after issuing a roll never wipes what the user typed.
  const [cut, setCut] = useState<Record<string, string>>({});
  const [leftover, setLeftover] = useState<Record<string, string>>({});
  const [endBits, setEndBits] = useState<MfgEndBitsDefault>(lot.end_bits_action);
  const [workerPick, setWorkerPick] = useState<string | null>(null);
  const workerKey = workerPick ?? (workersFor(workers, cuttingStage?.work_type).some((w) => w.key === defaultWorkerKey) ? defaultWorkerKey : "");
  const setWorkerKey = (key: string) => setWorkerPick(key);
  const [rateInput, setRateInput] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [shortReason, setShortReason] = useState("");
  const [shortNote, setShortNote] = useState("");
  // Fabric forecast: the reason saved with the lot (SQL 180) and what the last lots really took.
  const yields = useMfgLotYields(orgId);
  const savedYield = yields.byLot.get(lot.id);
  const history = useFabricYieldLots(isOpen ? orgId : undefined, allowedWastage);
  const likely = useMemo(() => likelyPerPiece(history.rows, lot), [history.rows, lot]);
  const defaultRate = stageRate(design, cuttingStage);
  const rate = rateInput ?? (defaultRate ? String(defaultRate) : "");
  const cutValue = (s: MfgLot["sizes"][number]) => cut[s.id] ?? String(num(s.planned_qty));

  const plannedTotal = lot.sizes.reduce((s, x) => s + num(x.planned_qty), 0);
  const perPiece = designFabricPerPiece(design, productById);
  const issuedTotal = activeRolls.reduce((s, r) => s + num(r.issued_meters), 0);

  // Fabric issued above the design card + allowed % is flagged (or blocked, per Settings).
  const standardNeed = perPiece * plannedTotal;
  const issueLimit = standardNeed * (1 + Math.max(allowedWastage, 0) / 100);
  const afterIssue = issuedTotal + Math.max(num(meters), 0);
  const overIssue = isOpen && standardNeed > 0 && num(meters) > 0 && afterIssue > issueLimit + 0.0005;
  const overPctAfter = standardNeed > 0 ? ((afterIssue - standardNeed) / standardNeed) * 100 : 0;
  const blockOverIssue = overIssue && overIssueAction === "block";

  const fabricOptions = useMemo(
    () =>
      fabric
        .filter((f) => num(f.meters_left) > 0)
        .map((f) => ({
          value: f.variant_id,
          label: `${f.product_name}${f.color ? ` · ${f.color}` : ""}${f.barcode ? ` · ${f.barcode}` : ""} — ${mtr(f.meters_left)} left`,
        })),
    [fabric],
  );

  const choose = (variantId: string) => {
    setPick(variantId);
    const row = fabric.find((f) => f.variant_id === variantId);
    if (row) setMeters(String(Math.round(num(row.meters_left) * 100) / 100));
  };

  const onScan = () => {
    const code = scan.trim();
    if (!code) return;
    const row = fabric.find((f) => (f.barcode || "").toLowerCase() === code.toLowerCase());
    if (!row) {
      toast({ title: "Roll not found", description: `No MTR fabric with barcode ${code} in stock.`, variant: "destructive" });
      return;
    }
    choose(row.variant_id);
    setScan("");
  };

  const issue = useMutation({
    mutationFn: async () => {
      if (!pick) throw new Error("Pick a fabric roll");
      const m = num(meters);
      if (m <= 0) throw new Error("Enter metres to issue");
      if (blockOverIssue) throw new Error(`This is more than the design card needs plus ${allowedWastage}% allowed`);
      const { error } = await db.rpc("mfg_issue_fabric", { p_lot_id: lot.id, p_variant_id: pick, p_meters: m });
      if (error) throw error;
    },
    onSuccess: () => {
      setPick("");
      setMeters("");
      refresh();
    },
    onError: (e) => toast({ title: "Could not issue fabric", description: errMsg(e), variant: "destructive" }),
  });

  const cancelIssue = useMutation({
    mutationFn: async (rollId: string) => {
      const { error } = await db.rpc("mfg_cancel_fabric_issue", { p_lot_roll_id: rollId });
      if (error) throw error;
    },
    onSuccess: refresh,
    onError: (e) => toast({ title: "Could not undo", description: errMsg(e), variant: "destructive" }),
  });

  const save = useMutation({
    mutationFn: async () => {
      const worker = workers.find((w) => w.key === workerKey);
      // The design card rate the lot is judged by, and the reason when pieces are short.
      if (perPiece > 0 && yields.ready) {
        await saveLotYield({
          lot_id: lot.id,
          organization_id: orgId,
          std_per_piece: perPiece,
          short_reason: askReason ? shortReason : null,
          short_note: askReason ? shortNote.trim() || null : null,
          reason_by_name: askReason ? reasonByName : null,
        });
      }
      const { error } = await db.rpc("mfg_save_cutting", {
        p_lot_id: lot.id,
        p_cut: lot.sizes.map((s) => ({ lot_size_id: s.id, cut_qty: Math.max(num(cutValue(s)), 0) })),
        p_leftovers: activeRolls.map((r) => ({ lot_roll_id: r.id, leftover_meters: Math.max(num(leftover[r.id]), 0) })),
        p_end_bits_action: endBits,
        p_worker_type: worker?.type ?? null,
        p_employee_id: worker?.type === "employee" ? worker.id : null,
        p_supplier_id: worker?.type === "supplier" ? worker.id : null,
        p_worker_name: worker?.name ?? null,
        p_rate: Math.max(num(rate), 0),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setConfirmOpen(false);
      toast({ title: "Cutting saved", description: "Now send the pieces to the next stage." });
      refresh();
    },
    onError: (e) => {
      setConfirmOpen(false);
      toast({ title: "Could not save cutting", description: errMsg(e), variant: "destructive" });
    },
  });

  const cutTotal = isOpen
    ? lot.sizes.reduce((s, x) => s + Math.max(num(cutValue(x)), 0), 0)
    : lot.sizes.reduce((s, x) => s + num(x.cut_qty), 0);

  // Expected pieces against pieces cut. Before saving: from the leftover metres typed so far.
  // After saving: by the design card rate saved with the lot (else today's design card).
  const fabricYield = isOpen
    ? computeFabricYield(
        activeRolls.map((r) => {
          const left = Math.max(num(leftover[r.id]), 0);
          return { issued_meters: num(r.issued_meters), leftover_meters: left, leftover_action: left > 0 ? endBits : null, pur_price: num(r.pur_price) };
        }),
        perPiece,
        cutTotal,
      )
    : computeFabricYield(activeRolls, num(savedYield?.std_per_piece) > 0 ? num(savedYield?.std_per_piece) : perPiece, cutTotal);
  const shortAboveLimit = needsShortReason(fabricYield, allowedWastage);
  const askReason = isOpen && yields.ready && shortAboveLimit;

  return (
    <Card className={MFG_CARD}>
      <CardHeader className="space-y-1 border-b border-slate-100 px-4 py-3">
        <CardTitle className={MFG_CARD_TITLE}><Scissors className="h-5 w-5" /> Cutting</CardTitle>
        <CardDescription className="text-xs">
          {isOpen
            ? "Issue fabric rolls, then enter pieces cut per size and leftover metres, and save."
            : `Saved${lot.cut_at ? ` on ${new Date(lot.cut_at).toLocaleDateString("en-IN")}` : ""}${lot.cutting_worker_name ? ` · cut by ${lot.cutting_worker_name}` : ""}${num(lot.cutting_rate) && !hideMoney ? ` · ${inr(lot.cutting_rate)} / pc` : ""}`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 p-4">
        {isOpen && <FabricForecast issued={issuedTotal} perPiece={perPiece} planned={plannedTotal} likely={likely} />}

        {isOpen && (
          <div className="grid grid-cols-12 gap-2 items-end">
            <div className="col-span-12 sm:col-span-3 space-y-1">
              <Label htmlFor="mfg_scan_roll">Scan roll barcode</Label>
              <Input id="mfg_scan_roll" value={scan} onChange={(e) => setScan(e.target.value)} placeholder="Scan or type"
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onScan(); } }} />
            </div>
            <div className="col-span-12 sm:col-span-5 space-y-1">
              <Label>Fabric roll</Label>
              <SearchableSelect value={pick} onValueChange={choose} options={fabricOptions} allValue="" allLabel="Pick roll" triggerClassName="h-10" />
            </div>
            <div className="col-span-6 sm:col-span-2 space-y-1">
              <Label htmlFor="mfg_issue_m">Metres</Label>
              <Input id="mfg_issue_m" type="number" min={0} step="0.01" value={meters} onChange={(e) => setMeters(e.target.value)} />
            </div>
            <div className="col-span-6 sm:col-span-2">
              <Button className="w-full" onClick={() => issue.mutate()} disabled={issue.isPending || !pick || blockOverIssue}>Issue</Button>
            </div>
            {overIssue && (
              <p className={`col-span-12 text-sm rounded-md border px-3 py-2 ${blockOverIssue ? "border-red-300 bg-red-50 text-red-800" : "border-amber-300 bg-amber-50 text-amber-900"}`}>
                This takes the lot to {mtr(afterIssue)}, {overPctAfter.toFixed(1)}% above the design card's {mtr(standardNeed)}
                {" "}(allowed {allowedWastage}%).{" "}
                {blockOverIssue ? "Settings block issuing more. Lower the metres or change the plan." : "Check before issuing."}
              </p>
            )}
          </div>
        )}

        {activeRolls.length > 0 && (
          <div className="overflow-x-auto border rounded-md">
            <Table className={MFG_TABLE}>
              <TableHeader className={MFG_THEAD}>
                <TableRow className={MFG_HEAD_ROW}>
                  <TableHead className={MFG_TH}>Roll</TableHead>
                  <TableHead className={MFG_TH}>Barcode</TableHead>
                  <TableHead className={cn(MFG_TH, "text-right")}>Issued</TableHead>
                  <TableHead className={cn(MFG_TH, "text-right")}>Leftover</TableHead>
                  {!isOpen && <TableHead className={MFG_TH}>Leftover went to</TableHead>}
                  {isOpen && <TableHead className={MFG_TH} />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {activeRolls.map((r) => (
                  <TableRow key={r.id} className={MFG_ROW}>
                    <TableCell>{rollLabel(r)}</TableCell>
                    <TableCell className="font-mono text-xs">{r.variant?.barcode || "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{mtr(r.issued_meters)}</TableCell>
                    <TableCell className="text-right">
                      {isOpen ? (
                        <Input type="number" min={0} step="0.01" className="h-8 w-24 ml-auto text-right" aria-label="Leftover metres"
                          value={leftover[r.id] ?? ""} placeholder="0"
                          onChange={(e) => setLeftover({ ...leftover, [r.id]: e.target.value })} />
                      ) : (
                        <span className="tabular-nums">{num(r.leftover_meters) ? mtr(r.leftover_meters) : "—"}</span>
                      )}
                    </TableCell>
                    {!isOpen && (
                      <TableCell>{num(r.leftover_meters) ? (r.leftover_action === "stock" ? "Back to stock" : "Wastage") : "—"}</TableCell>
                    )}
                    {isOpen && (
                      <TableCell className="text-right">
                        <Button size="icon" variant="ghost" aria-label="Undo issue" disabled={cancelIssue.isPending}
                          onClick={() => cancelIssue.mutate(r.id)}>
                          <Undo2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        <div className="space-y-2">
          <Label className="text-base">Pieces {isOpen ? "cut" : "cut per size"}</Label>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
            {lot.sizes.map((s) => (
              <div key={s.id} className="border rounded-md p-2 space-y-1">
                <div className="text-xs text-muted-foreground">{sizeLabel(s.variant)} · plan {pcs(s.planned_qty)}</div>
                {isOpen ? (
                  <Input type="number" min={0} step="1" className="h-8 tabular-nums" aria-label={`Pieces cut ${sizeLabel(s.variant)}`}
                    value={cutValue(s)} onChange={(e) => setCut({ ...cut, [s.id]: e.target.value })} />
                ) : (
                  <div className="font-semibold tabular-nums">{pcs(s.cut_qty)}</div>
                )}
              </div>
            ))}
          </div>
          <p className="text-sm tabular-nums">Total cut: <b>{pcs(cutTotal)}</b> of {pcs(plannedTotal)} planned</p>
          {isOpen && fabricYield.stdPerPiece > 0 && issuedTotal > 0 && cutTotal > 0 && (
            <p className={cn("text-sm tabular-nums", shortAboveLimit ? "font-semibold text-red-700" : "text-muted-foreground")} data-testid="mfg-cut-forecast-line">
              The fabric should give {pcs(fabricYield.expected)} pcs.{" "}
              {fabricYield.short > 0
                ? `${pcs(fabricYield.short)} short (${fabricYield.shortPct.toFixed(1)}%)${shortAboveLimit ? (yields.ready ? ". The reason is asked on save." : ".") : `, within the allowed ${allowedWastage}%.`}`
                : fabricYield.extra > 0
                  ? `${pcs(fabricYield.extra)} more than the forecast.`
                  : "Cut matches the forecast."}
            </p>
          )}
        </div>

        {!isOpen && cutTotal > 0 && issuedTotal > 0 && (
          <FabricAnalysis orgId={orgId} lotId={lot.id} lotNo={lot.lot_no} y={fabricYield} saved={savedYield} ready={yields.ready}
            allowedPct={allowedWastage} hideMoney={hideMoney} reasonByName={reasonByName} />
        )}

        {isOpen && (
          <>
            <div className={cn("grid grid-cols-1 gap-3", hideMoney ? "sm:grid-cols-2" : "sm:grid-cols-3")}>
              <div className="space-y-1">
                <Label>Cutting done by</Label>
                <WorkerPicker workers={workers} workType={cuttingStage?.work_type} value={workerKey} onChange={setWorkerKey} />
              </div>
              {!hideMoney && (
                <div className="space-y-1">
                  <Label htmlFor="mfg_cut_rate">Cutting rate per piece ₹</Label>
                  <Input id="mfg_cut_rate" type="number" min={0} step="0.5" value={rate} onChange={(e) => setRateInput(e.target.value)} />
                </div>
              )}
              <div className="space-y-1">
                <Label>Leftover fabric</Label>
                <Select value={endBits} onValueChange={(v) => setEndBits(v as MfgEndBitsDefault)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="wastage">Count as wastage</SelectItem>
                    <SelectItem value="stock">Put back in stock</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex justify-end">
              <Button onClick={() => setConfirmOpen(true)} disabled={cutTotal <= 0 || save.isPending}>
                <Scissors className="h-4 w-4 mr-1" /> Save cutting
              </Button>
            </div>
          </>
        )}
        {photoSlot}
      </CardContent>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {askReason ? `${pcs(fabricYield.short)} pieces short. Why?` : `Save cutting for ${lot.lot_no}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pcs(cutTotal)} pieces cut from {mtr(issuedTotal)} of fabric.
              {fabricYield.stdPerPiece > 0
                ? ` This fabric should give ${pcs(fabricYield.expected)} pieces${fabricYield.short > 0 ? ` (${fabricYield.shortPct.toFixed(1)}% short)` : ""}.`
                : ""}{" "}
              After saving, fabric and piece counts cannot be changed
              {endBits === "stock" ? ", and leftover metres go back to stock." : ", and leftover metres are counted as wastage."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {askReason && <ShortReasonFields reason={shortReason} note={shortNote} onReason={setShortReason} onNote={setShortNote} />}
          <AlertDialogFooter>
            <AlertDialogCancel>Go back</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); save.mutate(); }}
              disabled={save.isPending || (askReason && !shortReasonComplete(shortReason, shortNote))}>
              Save cutting
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

// ───────────────────────────── Stages ─────────────────────────────

function SendDialog({
  orgId,
  lot,
  stage,
  available,
  defaultRate,
  workers,
  onClose,
  refresh,
  hideMoney = false,
  defaultWorkerKey = "",
}: {
  orgId: string;
  lot: MfgLot;
  stage: MfgStage | null;
  available: number;
  defaultRate: number;
  workers: MfgWorker[];
  onClose: () => void;
  refresh: () => void;
  /** Production app: no rate box (the design card / stage rate is saved). */
  hideMoney?: boolean;
  defaultWorkerKey?: string;
}) {
  const { toast } = useToast();
  const [workerKey, setWorkerKey] = useState("");
  const [qty, setQty] = useState("");
  const [rate, setRate] = useState("");
  const [sentDate, setSentDate] = useState(todayIso());
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!stage) return;
    setWorkerKey(workersFor(workers, stage.work_type).some((w) => w.key === defaultWorkerKey) ? defaultWorkerKey : "");
    setQty(String(available));
    setRate(defaultRate ? String(defaultRate) : "");
    const today = todayIso();
    setSentDate(today);
    setDueDate(stage.allowed_days != null ? addDays(today, stage.allowed_days) : "");
    setNotes("");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when a stage is opened
  }, [stage?.id]);

  const send = useMutation({
    mutationFn: async () => {
      if (!stage) return;
      const worker = workers.find((w) => w.key === workerKey);
      if (!worker) throw new Error("Pick the worker");
      const q = num(qty);
      if (q <= 0) throw new Error("Enter pieces to send");
      if (q > available + 0.0005) throw new Error(`Only ${pcs(available)} pieces are ready for ${stage.name}`);
      const { error } = await db.from("mfg_job_cards").insert({
        organization_id: orgId,
        lot_id: lot.id,
        stage_id: stage.id,
        worker_type: worker.type,
        employee_id: worker.type === "employee" ? worker.id : null,
        supplier_id: worker.type === "supplier" ? worker.id : null,
        worker_name: worker.name,
        sent_qty: q,
        rate: Math.max(num(rate), 0),
        sent_date: sentDate || todayIso(),
        due_date: dueDate || null,
        notes: notes.trim() || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast({ title: "Pieces sent" });
      onClose();
      refresh();
    },
    onError: (e) => toast({ title: "Could not send", description: errMsg(e), variant: "destructive" }),
  });

  return (
    <Dialog open={!!stage} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Send to {stage?.name}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="space-y-1">
            <Label>Worker</Label>
            <WorkerPicker workers={workers} workType={stage?.work_type} value={workerKey} onChange={setWorkerKey} />
            <p className="text-xs text-muted-foreground">Staff come from Employee Master, job workers from Supplier Master.</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="mfg_send_qty">Pieces (max {pcs(available)})</Label>
              <Input id="mfg_send_qty" type="number" min={0} step="1" value={qty} onChange={(e) => setQty(e.target.value)} />
            </div>
            {!hideMoney && (
              <div className="space-y-1">
                <Label htmlFor="mfg_send_rate">Rate per piece ₹</Label>
                <Input id="mfg_send_rate" type="number" min={0} step="0.5" value={rate} onChange={(e) => setRate(e.target.value)} />
              </div>
            )}
            <div className="space-y-1">
              <Label htmlFor="mfg_send_date">Sent on</Label>
              <Input id="mfg_send_date" type="date" value={sentDate} onChange={(e) => setSentDate(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="mfg_due_date">Due back</Label>
              <Input id="mfg_due_date" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="mfg_send_notes">Notes</Label>
            <Input id="mfg_send_notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Challan no., instructions…" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => send.mutate()} disabled={send.isPending}>Send pieces</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ReceiveDialog({
  orgId,
  card,
  stageName,
  onClose,
  refresh,
}: {
  orgId: string;
  card: MfgJobCard | null;
  stageName: string;
  onClose: () => void;
  refresh: () => void;
}) {
  const { toast } = useToast();
  const remaining = card ? jobCardRemaining(card) : 0;
  const [good, setGood] = useState("");
  const [rejected, setRejected] = useState("");
  const [wasted, setWasted] = useState("");
  const [reason, setReason] = useState("");
  const [date, setDate] = useState(todayIso());

  useEffect(() => {
    if (!card) return;
    setGood(String(jobCardRemaining(card)));
    setRejected("");
    setWasted("");
    setReason("");
    setDate(todayIso());
  }, [card]);

  const total = num(good) + num(rejected) + num(wasted);

  const receive = useMutation({
    mutationFn: async () => {
      if (!card) return;
      if (total <= 0) throw new Error("Enter pieces received");
      if (total > remaining + 0.0005) throw new Error(`Only ${pcs(remaining)} pieces are pending with ${card.worker_name}`);
      if ((num(rejected) > 0 || num(wasted) > 0) && !reason.trim()) throw new Error("Write why pieces were rejected or wasted");
      const { error } = await db.from("mfg_job_receipts").insert({
        organization_id: orgId,
        job_card_id: card.id,
        lot_id: card.lot_id,
        good_qty: Math.max(num(good), 0),
        rejected_qty: Math.max(num(rejected), 0),
        wasted_qty: Math.max(num(wasted), 0),
        reason: reason.trim() || null,
        received_date: date || todayIso(),
      });
      // The card closes itself in the database once every piece is back.
      if (error) throw error;
    },
    onSuccess: () => {
      toast({ title: "Pieces received" });
      onClose();
      refresh();
    },
    onError: (e) => toast({ title: "Could not save", description: errMsg(e), variant: "destructive" }),
  });

  return (
    <Dialog open={!!card} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Receive from {card?.worker_name} · {stageName}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">Pending with worker: <b className="tabular-nums">{pcs(remaining)}</b> pcs</p>
        <div className="grid grid-cols-3 gap-3">
          <div className="space-y-1">
            <Label htmlFor="mfg_rcv_good">Good</Label>
            <Input id="mfg_rcv_good" type="number" min={0} step="1" value={good} onChange={(e) => setGood(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="mfg_rcv_rej">Rejected</Label>
            <Input id="mfg_rcv_rej" type="number" min={0} step="1" value={rejected} onChange={(e) => setRejected(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="mfg_rcv_waste">Wasted</Label>
            <Input id="mfg_rcv_waste" type="number" min={0} step="1" value={wasted} onChange={(e) => setWasted(e.target.value)} />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label htmlFor="mfg_rcv_reason">Reason (for rejected / wasted)</Label>
            <Input id="mfg_rcv_reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Colour patch, torn, stain…" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="mfg_rcv_date">Received on</Label>
            <Input id="mfg_rcv_date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
        {card && total > 0 && total < remaining && (
          <p className="text-xs text-muted-foreground">{pcs(remaining - total)} pcs will stay pending with {card.worker_name}.</p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => receive.mutate()} disabled={receive.isPending}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CloseShortDialog({ card, onClose, refresh }: { card: MfgJobCard | null; onClose: () => void; refresh: () => void }) {
  const { toast } = useToast();
  const remaining = card ? jobCardRemaining(card) : 0;
  const [note, setNote] = useState("");
  useEffect(() => setNote(""), [card]);

  const close = useMutation({
    mutationFn: async () => {
      if (!card) return;
      if (!note.trim()) throw new Error("Write what happened to the missing pieces");
      const { error } = await db
        .from("mfg_job_cards")
        .update({
          status: "closed",
          closed_short_qty: remaining,
          notes: [card.notes, `Closed short ${pcs(remaining)} pcs: ${note.trim()}`].filter(Boolean).join(" | "),
        })
        .eq("id", card.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast({ title: "Card closed", description: `${pcs(remaining)} pieces marked missing.` });
      onClose();
      refresh();
    },
    onError: (e) => toast({ title: "Could not close", description: errMsg(e), variant: "destructive" }),
  });

  return (
    <Dialog open={!!card} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Close short · {card?.worker_name}</DialogTitle>
        </DialogHeader>
        <p className="text-sm">
          <b className="tabular-nums">{pcs(remaining)}</b> pieces were not returned. They will be counted as missing on this lot.
        </p>
        <div className="space-y-1">
          <Label htmlFor="mfg_short_note">What happened?</Label>
          <Input id="mfg_short_note" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" onClick={() => close.mutate()} disabled={close.isPending}>Mark missing &amp; close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const overdue = (c: MfgJobCard) => c.status === "open" && !!c.due_date && c.due_date < todayIso();

// ───────────────────────────── Finish ─────────────────────────────

function FinishSection({
  lot,
  readyForStock,
  pendingWithWorkers,
  cost,
  refresh,
  photoSlot,
  hideMoney = false,
}: {
  photoSlot?: ReactNode;
  /** Production app: the cost is still saved as purchase price, only not shown. */
  hideMoney?: boolean;
  lot: MfgLot;
  readyForStock: number;
  pendingWithWorkers: number;
  cost: ReturnType<typeof computeLotCost>;
  refresh: () => void;
}) {
  const { toast } = useToast();
  const [qty, setQty] = useState<Record<string, string>>({});
  const [closeLot, setCloseLot] = useState(false);
  const total = lot.sizes.reduce((s, x) => s + Math.max(num(qty[x.id]), 0), 0);

  useEffect(() => {
    setQty({});
  }, [lot.id, readyForStock]);

  useEffect(() => {
    setCloseLot(pendingWithWorkers <= 0 && total > 0 && Math.abs(total - readyForStock) < 0.0005);
  }, [pendingWithWorkers, total, readyForStock]);

  const finish = useMutation({
    mutationFn: async () => {
      if (total <= 0 && !closeLot) throw new Error("Enter ready pieces for at least one size");
      if (total > readyForStock + 0.0005) throw new Error(`Only ${pcs(readyForStock)} good pieces are ready`);
      for (const s of lot.sizes) {
        const left = num(s.cut_qty) - num(s.finished_qty);
        if (num(qty[s.id]) > left + 0.0005) throw new Error(`${sizeLabel(s.variant)}: only ${pcs(left)} cut pieces left`);
      }
      const { error } = await db.rpc("mfg_finish_lot", {
        p_lot_id: lot.id,
        p_items: lot.sizes.map((s) => ({ lot_size_id: s.id, qty: Math.max(num(qty[s.id]), 0) })).filter((x) => x.qty > 0),
        p_cost_per_piece: cost.per_piece,
        p_close: closeLot,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast({
        title: closeLot ? "Lot finished" : "Pieces added to stock",
        description: hideMoney ? undefined : `Cost ${inr(cost.per_piece)} per piece saved as purchase price.`,
      });
      refresh();
    },
    onError: (e) => toast({ title: "Could not put into stock", description: errMsg(e), variant: "destructive" }),
  });

  return (
    <Card className={MFG_CARD}>
      <CardHeader className="space-y-1 border-b border-slate-100 px-4 py-3">
        <CardTitle className={MFG_CARD_TITLE}><PackageCheck className="h-5 w-5" /> Product ready</CardTitle>
        <CardDescription className="text-xs">
          {hideMoney
            ? "Good pieces from the last stage go into stock."
            : "Good pieces from the last stage go into stock with the lot's cost as purchase price. No purchase bill is needed for them. Print their barcodes from Product ready details below."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 p-4">
        {!hideMoney && <div className="rounded-md border bg-muted/40 p-3 grid grid-cols-2 sm:grid-cols-7 gap-2 text-sm">
          <div><div className="text-xs text-muted-foreground">Fabric ({mtr(cost.fabric_meters)})</div><div className="tabular-nums">{inr(cost.fabric)}</div></div>
          <div><div className="text-xs text-muted-foreground">Trims</div><div className="tabular-nums">{inr(cost.trims)}</div></div>
          <div><div className="text-xs text-muted-foreground">Cutting</div><div className="tabular-nums">{inr(cost.cutting)}</div></div>
          <div><div className="text-xs text-muted-foreground">Stage labour</div><div className="tabular-nums">{inr(cost.labour)}</div></div>
          <div><div className="text-xs text-muted-foreground">Other</div><div className="tabular-nums">{inr(cost.overhead)}</div></div>
          <div><div className="text-xs text-muted-foreground">Total</div><div className="tabular-nums">{inr(cost.total)}</div></div>
          <div><div className="text-xs text-muted-foreground">Cost per piece</div><div className="tabular-nums font-bold">{inr(cost.per_piece)}</div></div>
        </div>}
        <p className="text-sm">
          Ready for stock: <b className="tabular-nums">{pcs(readyForStock)}</b> pcs
          {pendingWithWorkers > 0 && <span className="text-muted-foreground"> · {pcs(pendingWithWorkers)} still with workers</span>}
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
          {lot.sizes.map((s) => (
            <div key={s.id} className="border rounded-md p-2 space-y-1">
              <div className="text-xs text-muted-foreground">
                {sizeLabel(s.variant)} · cut {pcs(s.cut_qty)} · in stock {pcs(s.finished_qty)}
              </div>
              <Input type="number" min={0} step="1" className="h-8 tabular-nums" aria-label={`Ready pieces ${sizeLabel(s.variant)}`}
                value={qty[s.id] ?? ""} placeholder="0" disabled={readyForStock <= 0}
                onChange={(e) => setQty({ ...qty, [s.id]: e.target.value })} />
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className={`flex items-center gap-2 text-sm ${pendingWithWorkers > 0 ? "opacity-60" : "cursor-pointer"}`}>
            <Checkbox checked={closeLot} disabled={pendingWithWorkers > 0} onCheckedChange={(v) => setCloseLot(!!v)} />
            Lot is complete (close it){pendingWithWorkers > 0 ? " · receive or close short the pieces with workers first" : ""}
          </label>
          <Button onClick={() => finish.mutate()} disabled={finish.isPending || (total <= 0 && !closeLot)}>
            <PackageCheck className="h-4 w-4 mr-1" /> {total > 0 ? `Put ${pcs(total)} pcs into stock` : "Close lot"}
          </Button>
        </div>
        {photoSlot}
      </CardContent>
    </Card>
  );
}

// ───────────────────────────── Lot screen ─────────────────────────────

export function LotDetail({
  orgId,
  lotId,
  allowedWastage,
  onBack,
  scope,
  backLabel = "All lots",
}: {
  orgId: string;
  lotId: string;
  allowedWastage: number;
  onBack: () => void;
  /** Production app: show only these processes, no rates or cost, no owner actions. */
  scope?: LotDetailScope;
  backLabel?: string;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const mfg = useManufacturerERP();
  const staff = !!scope;
  const ownWorkerKey = scope?.employeeId ? `employee:${scope.employeeId}` : "";
  const { data, isLoading, error } = useMfgLotDetail(lotId);
  const { data: stages = [] } = useMfgStages(orgId);
  const { data: designs = [] } = useMfgDesigns(orgId);
  const { data: products = [] } = useMfgProducts(orgId);
  const { data: workers = [] } = useMfgWorkers(orgId);
  const { data: photoData } = useMfgLotPhotos(lotId);
  const { data: packingData } = useMfgLotPackings(lotId);
  const [viewPhoto, setViewPhoto] = useState<{ url: string; caption: string } | null>(null);
  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const stageById = useMemo(() => new Map(stages.map((s) => [s.id, s])), [stages]);

  const [sendStageId, setSendStageId] = useState<string | null>(null);
  const [receiveCard, setReceiveCard] = useState<MfgJobCard | null>(null);
  const [shortCard, setShortCard] = useState<MfgJobCard | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: lotDetailKey(lotId) });
    void queryClient.invalidateQueries({ queryKey: lotsKey(orgId) });
    void queryClient.invalidateQueries({ queryKey: fabricStockKey(orgId) });
    void queryClient.invalidateQueries({ queryKey: openJobCardsKey(orgId) });
    void queryClient.invalidateQueries({ queryKey: lotPhotosKey(lotId) });
    void queryClient.invalidateQueries({ queryKey: lotPackingsKey(lotId) });
    void queryClient.invalidateQueries({ queryKey: packingsKey(orgId) });
    void queryClient.invalidateQueries({ queryKey: ["mfg-board-cards", orgId] });
    void queryClient.invalidateQueries({ queryKey: lotYieldsKey(orgId) });
    void queryClient.invalidateQueries({ queryKey: yieldRollsKey(orgId) });
  };

  const cancelLot = useMutation({
    mutationFn: async () => {
      const { error: e } = await db.rpc("mfg_cancel_lot", { p_lot_id: lotId });
      if (e) throw e;
    },
    onSuccess: () => {
      setCancelOpen(false);
      toast({ title: "Lot cancelled", description: "Issued fabric went back to stock." });
      refresh();
    },
    onError: (e) => {
      setCancelOpen(false);
      toast({ title: "Could not cancel", description: errMsg(e), variant: "destructive" });
    },
  });

  if (isLoading) return <p className="text-sm text-muted-foreground py-8 text-center">Loading lot…</p>;
  if (error || !data) {
    return (
      <div className="space-y-3">
        <Button variant="outline" onClick={onBack}><ArrowLeft className="h-4 w-4 mr-1" /> {backLabel}</Button>
        <p className="text-sm text-destructive">Could not load this lot. {errMsg(error)}</p>
      </div>
    );
  }

  const { lot, rolls, cards } = data;
  const design = designs.find((d) => d.id === lot.design_id);
  const cuttingStage = stages.find((s) => s.is_cutting && s.active) || stages.find((s) => s.is_cutting);
  const cutTotal = lot.sizes.reduce((s, x) => s + num(x.cut_qty), 0);
  const finishedTotal = lot.sizes.reduce((s, x) => s + num(x.finished_qty), 0);
  const plannedTotal = lot.sizes.reduce((s, x) => s + num(x.planned_qty), 0);
  const flow = computeLotFlow(lot.stage_ids, cutTotal, cards, finishedTotal);
  const pendingWithWorkers = flow.stages.reduce((s, x) => s + x.pending, 0);
  const cost = computeLotCost({
    rolls: rolls.filter((r) => !r.cancelled_at),
    trimsPerPiece: designTrimsPerPiece(design, productById),
    cutTotal,
    cuttingRate: num(lot.cutting_rate),
    cards,
    overheadPerPiece: num(design?.overhead_per_piece),
    goodPieces: flow.output,
  });
  const sendStage = sendStageId ? stageById.get(sendStageId) || null : null;
  const sendFlow = flow.stages.find((x) => x.stage_id === sendStageId);
  const canWork = lot.status === "cut";
  const photos = photoData?.photos || [];
  const photosMissing = !!photoData?.missing;
  const packings = packingData?.packings || [];
  const packedTotal = packings.reduce((s, p) => s + packingPieces(p), 0);
  const dispatchedTotal = packings.filter((p) => p.status === "dispatched").reduce((s, p) => s + packingPieces(p), 0);
  const cartonsTotal = packings.reduce((s, p) => s + num(p.cartons), 0);
  const activeRolls = rolls.filter((r) => !r.cancelled_at);
  const productPhoto = lot.product?.image_url || null;
  // Fabric photos from Product Master, one per fabric issued to this lot.
  const fabricExtras: MfgExtraPhoto[] = [];
  for (const r of activeRolls) {
    const url = r.variant?.product?.image_url;
    if (url && !fabricExtras.some((x) => x.url === url)) {
      fabricExtras.push({ key: `fabric:${r.id}`, url, caption: rollLabel(r) });
    }
  }
  const productExtras: MfgExtraPhoto[] = productPhoto
    ? [{ key: "product", url: productPhoto, caption: lot.product?.product_name || "Product" }]
    : [];
  const journey = computeLotJourney({
    status: lot.status,
    issuedMeters: activeRolls.reduce((s, r) => s + num(r.issued_meters), 0),
    cutTotal,
    flow,
    finishedTotal,
    packedTotal,
  });
  const journeyPhotos = (st: LotJourneyStep) =>
    photos.filter((p) => (st.kind === "stage" ? p.step === "stage" && p.stage_id === st.stage_id : p.step === st.kind));
  const journeyExtras = (st: LotJourneyStep) =>
    st.kind === "fabric" ? fabricExtras : st.kind === "finished" ? productExtras : [];
  const workerNames = workers.map((w) => w.name);
  // The owner reads the journey first; a staff login gets its own process first, journey last.
  const journeyStrip = lot.status !== "cancelled" && (
    <LotJourney steps={journey} stageName={(id) => stageById.get(id)?.name || "Stage"}
      photosFor={journeyPhotos} extrasFor={journeyExtras}
      dispatched={dispatchedTotal} cartons={cartonsTotal} />
  );
  // The owner sees every stage of the lot; a staff login only its own.
  const shownStages = flow.stages
    .map((f, i) => ({ f, i }))
    .filter(({ f }) => !scope || scope.stageIds.includes(f.stage_id));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" onClick={onBack}><ArrowLeft className="h-4 w-4 mr-1" /> {backLabel}</Button>
          <MfgThumb url={productPhoto} caption={lot.product?.product_name}
            onClick={productPhoto ? () => setViewPhoto({ url: productPhoto, caption: lot.product?.product_name || "" }) : undefined} />
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold">{lot.lot_no}</h2>
              <LotStatusBadge status={lot.status} />
            </div>
            <p className="text-sm text-muted-foreground">
              {lot.product?.product_name || "—"}
              {lot.design ? ` · Design ${lot.design.design_no}` : ""} · {new Date(lot.lot_date).toLocaleDateString("en-IN")}
              {lot.notes ? ` · ${lot.notes}` : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge variant="outline" className="tabular-nums">Planned {pcs(plannedTotal)}</Badge>
          <Badge variant="outline" className="tabular-nums">Cut {pcs(cutTotal)}</Badge>
          <Badge variant="outline" className="tabular-nums">In stock {pcs(finishedTotal)}</Badge>
          {packedTotal > 0 && <Badge variant="outline" className="tabular-nums">Packed {pcs(packedTotal)}</Badge>}
          {lot.status === "open" && !staff && (
            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setCancelOpen(true)}>
              <Trash2 className="h-4 w-4 mr-1" /> Cancel lot
            </Button>
          )}
        </div>
      </div>

      {!staff && journeyStrip}

      {lot.status !== "cancelled" && (!scope || scope.cutting) && (
        <CuttingSection orgId={orgId} lot={lot} rolls={rolls} design={design} productById={productById}
          cuttingStage={cuttingStage} workers={workers} allowedWastage={allowedWastage}
          overIssueAction={mfg.over_issue_action} refresh={refresh}
          hideMoney={staff} defaultWorkerKey={ownWorkerKey}
          reasonByName={staff ? workers.find((w) => w.key === ownWorkerKey)?.name ?? null : null}
          photoSlot={
            <div className="grid gap-3 sm:grid-cols-2 border-t pt-3">
              <div className="space-y-1.5">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">Fabric photos</div>
                <MfgPhotoStrip orgId={orgId} lotId={lot.id} step="fabric" photos={photos.filter((p) => p.step === "fabric")}
                  extras={fabricExtras} missing={photosMissing} defaultCaption="Fabric for this lot" />
              </div>
              <div className="space-y-1.5">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">Cutting photos</div>
                <MfgPhotoStrip orgId={orgId} lotId={lot.id} step="cutting" photos={photos.filter((p) => p.step === "cutting")}
                  missing={photosMissing} defaultCaption="Cut pieces" />
              </div>
            </div>
          } />
      )}

      {lot.status !== "open" && lot.status !== "cancelled" && shownStages.length > 0 && (
        <Card className={MFG_CARD}>
          <CardHeader className="space-y-1 border-b border-slate-100 px-4 py-3">
            <CardTitle className={MFG_CARD_TITLE}><Send className="h-5 w-5" /> Stages</CardTitle>
            <CardDescription className="text-xs">Send pieces to a worker, then receive good, rejected and wasted pieces back.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 p-4">
            {shownStages.map(({ f, i }) => {
              const stage = stageById.get(f.stage_id);
              const own = cards.filter((c) => c.stage_id === f.stage_id);
              const unexplained = f.input - f.available - f.good - f.rejected - f.wasted - f.missing - f.pending;
              return (
                <div key={f.stage_id} className="border rounded-md">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-muted/40">
                    <div className="font-semibold">{i + 1}. {stage?.name || "Stage removed"}</div>
                    <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                      <span>In {pcs(f.input)}</span>
                      <span>· Not sent {pcs(f.available)}</span>
                      <span>· With workers {pcs(f.pending)}</span>
                      <span className="text-green-700">· Good {pcs(f.good)}</span>
                      {f.rejected > 0 && <span className="text-amber-700">· Rejected {pcs(f.rejected)}</span>}
                      {f.wasted > 0 && <span className="text-amber-700">· Wasted {pcs(f.wasted)}</span>}
                      {f.missing > 0 && <span className="text-red-700 font-semibold">· Missing {pcs(f.missing)}</span>}
                      {Math.abs(unexplained) > 0.0005 && <span className="text-red-700 font-semibold">· Not explained {pcs(unexplained)}</span>}
                      {canWork && stage && f.available > 0 && (
                        <Button size="sm" onClick={() => setSendStageId(f.stage_id)}>Send</Button>
                      )}
                    </div>
                  </div>
                  {own.length > 0 && staff && (
                    <div className="grid gap-2 p-3 sm:grid-cols-2" data-testid="mfg-staff-cards">
                      {own.map((c) => {
                        const good = c.receipts.reduce((s, r) => s + num(r.good_qty), 0);
                        const bad = c.receipts.reduce((s, r) => s + num(r.rejected_qty) + num(r.wasted_qty), 0);
                        const rem = jobCardRemaining(c);
                        return (
                          <div key={c.id} className="rounded-md border border-slate-200 bg-white p-3 text-sm">
                            <div className="flex items-center justify-between gap-2">
                              <div className="font-semibold">
                                {c.worker_name}
                                <span className="text-xs font-normal text-muted-foreground"> · {c.worker_type === "employee" ? "Staff" : "Job worker"}</span>
                              </div>
                              {overdue(c) && <Badge variant="destructive">Late</Badge>}
                            </div>
                            <div className="mt-0.5 text-xs text-muted-foreground">
                              Sent {pcs(c.sent_qty)} pcs on {new Date(c.sent_date).toLocaleDateString("en-IN")}
                            </div>
                            <div className="mt-1 flex flex-wrap gap-x-3 font-medium tabular-nums">
                              <span className="text-green-700">Good {pcs(good)}</span>
                              {bad > 0 && <span className="text-amber-700">Rejected / wasted {pcs(bad)}</span>}
                              {c.status === "closed"
                                ? (num(c.closed_short_qty) > 0
                                  ? <span className="text-red-700">{pcs(c.closed_short_qty)} missing</span>
                                  : <span className="text-slate-600">Done</span>)
                                : <span className="text-sky-700">Pending {pcs(rem)}</span>}
                            </div>
                            {c.status === "open" && canWork && (
                              <Button className="mt-2 h-10 w-full" onClick={() => setReceiveCard(c)}>Receive pieces</Button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {own.length > 0 && !staff && (
                    <div className="overflow-x-auto">
                      <Table className={MFG_TABLE}>
                        <TableHeader className={MFG_THEAD}>
                          <TableRow className={MFG_HEAD_ROW}>
                            <TableHead className={MFG_TH}>Worker</TableHead>
                            <TableHead className={MFG_TH}>Sent on</TableHead>
                            <TableHead className={cn(MFG_TH, "text-right")}>Sent</TableHead>
                            <TableHead className={cn(MFG_TH, "text-right")}>Good</TableHead>
                            <TableHead className={cn(MFG_TH, "text-right")}>Rej / Waste</TableHead>
                            <TableHead className={cn(MFG_TH, "text-right")}>Pending</TableHead>
                            {!staff && <TableHead className={cn(MFG_TH, "text-right")}>Rate</TableHead>}
                            <TableHead className={MFG_TH} />
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {own.map((c) => {
                            const good = c.receipts.reduce((s, r) => s + num(r.good_qty), 0);
                            const bad = c.receipts.reduce((s, r) => s + num(r.rejected_qty) + num(r.wasted_qty), 0);
                            const rem = jobCardRemaining(c);
                            return (
                              <TableRow key={c.id} className={MFG_ROW}>
                                <TableCell>
                                  {c.worker_name}
                                  <span className="text-xs text-muted-foreground"> · {c.worker_type === "employee" ? "Staff" : "Job worker"}</span>
                                  {overdue(c) && <Badge variant="destructive" className="ml-2">Late</Badge>}
                                </TableCell>
                                <TableCell className="whitespace-nowrap">{new Date(c.sent_date).toLocaleDateString("en-IN")}</TableCell>
                                <TableCell className="text-right tabular-nums">{pcs(c.sent_qty)}</TableCell>
                                <TableCell className="text-right tabular-nums">{pcs(good)}</TableCell>
                                <TableCell className="text-right tabular-nums">{bad ? pcs(bad) : "—"}</TableCell>
                                <TableCell className="text-right tabular-nums">
                                  {c.status === "closed" ? (num(c.closed_short_qty) > 0 ? <span className="text-red-700">{pcs(c.closed_short_qty)} missing</span> : "Done") : pcs(rem)}
                                </TableCell>
                                {!staff && <TableCell className="text-right tabular-nums">{inr(c.rate)}</TableCell>}
                                <TableCell className="text-right whitespace-nowrap">
                                  {c.status === "open" && canWork && (
                                    <>
                                      <Button size="sm" variant="outline" onClick={() => setReceiveCard(c)}>Receive</Button>
                                      {!staff && (
                                        <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setShortCard(c)}>Close short</Button>
                                      )}
                                    </>
                                  )}
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                  <div className="px-3 py-2 border-t">
                    <MfgPhotoStrip orgId={orgId} lotId={lot.id} step="stage" stageId={f.stage_id}
                      photos={photos.filter((p) => p.step === "stage" && p.stage_id === f.stage_id)}
                      missing={photosMissing} canAdd={lot.status !== "cancelled"}
                      defaultCaption={stage?.name || "Stage"} emptyText="No photos of this stage yet." />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {lot.status === "cut" && (!scope || scope.finish) && (
        <FinishSection lot={lot} readyForStock={flow.readyForStock} pendingWithWorkers={pendingWithWorkers} cost={cost} refresh={refresh}
          hideMoney={staff}
          photoSlot={<>
            <div className="space-y-1.5 border-t pt-3">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">Ready product photos</div>
              <MfgPhotoStrip orgId={orgId} lotId={lot.id} step="finished" photos={photos.filter((p) => p.step === "finished")}
                extras={productExtras} missing={photosMissing} defaultCaption="Ready pieces" />
            </div>
          </>} />
      )}

      {lot.status === "finished" && (!scope || scope.finish) && (
        <Card className={MFG_CARD}>
          <CardContent className="py-4 text-sm grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div><div className="text-xs text-muted-foreground">Ready pieces in stock</div><b className="tabular-nums">{pcs(finishedTotal)}</b></div>
            <div><div className="text-xs text-muted-foreground">Lost on the way</div><b className="tabular-nums">{pcs(Math.max(cutTotal - finishedTotal, 0))}</b></div>
            {!staff && <div><div className="text-xs text-muted-foreground">Total cost</div><b className="tabular-nums">{inr(cost.total)}</b></div>}
            {!staff && <div><div className="text-xs text-muted-foreground">Cost per piece</div><b className="tabular-nums">{inr(cost.per_piece)}</b></div>}
            <div className="col-span-2 sm:col-span-4">
            <div className="space-y-1.5 border-t pt-3">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">Ready product photos</div>
              <MfgPhotoStrip orgId={orgId} lotId={lot.id} step="finished" photos={photos.filter((p) => p.step === "finished")}
                extras={productExtras} missing={photosMissing} defaultCaption="Ready pieces" />
            </div>
            </div>
          </CardContent>
        </Card>
      )}

      {(lot.status === "cut" || lot.status === "finished") && finishedTotal > 0 && (!scope || scope.finish || scope.packing) && (
        <ReadyProductCard lot={lot} packings={packings} hideMoney={staff} canPrint={!staff} />
      )}

      {(lot.status === "cut" || lot.status === "finished") && finishedTotal > 0 && (!scope || scope.packing) && (
        <LotPackingSection orgId={orgId} lot={lot} packings={packings} photos={photos}
          missing={!!packingData?.missing} workers={workerNames} refresh={refresh} />
      )}

      {staff && journeyStrip}

      <MfgPhotoViewer photo={viewPhoto} onClose={() => setViewPhoto(null)} />

      <SendDialog orgId={orgId} lot={lot} stage={sendStage} available={sendFlow?.available ?? 0}
        defaultRate={stageRate(design, sendStage || undefined)} workers={workers}
        hideMoney={staff} defaultWorkerKey={ownWorkerKey}
        onClose={() => setSendStageId(null)} refresh={refresh} />
      <ReceiveDialog orgId={orgId} card={receiveCard} stageName={receiveCard ? stageById.get(receiveCard.stage_id)?.name || "" : ""}
        onClose={() => setReceiveCard(null)} refresh={refresh} />
      <CloseShortDialog card={shortCard} onClose={() => setShortCard(null)} refresh={refresh} />

      <AlertDialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel {lot.lot_no}?</AlertDialogTitle>
            <AlertDialogDescription>Fabric issued to this lot goes back to stock. The lot stays in the list as cancelled.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep lot</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); cancelLot.mutate(); }} disabled={cancelLot.isPending}>
              Cancel lot
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
