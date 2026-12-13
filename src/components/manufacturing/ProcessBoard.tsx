import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Check, LayoutGrid, RefreshCw } from "lucide-react";
import { type MfgBoardCell, type MfgBoardState } from "@/utils/manufacturing";
import { errMsg, MFG_CARD, MFG_CARD_TITLE, MFG_HEAD_ROW, MFG_TABLE, MFG_TH, MFG_THEAD, pcs, useMfgStages } from "./mfgData";
import { useMfgBoard, type MfgBoardRow } from "./mfgBoard";
import { LotStatusBadge } from "./LotDetail";
import { MfgThumb } from "./MfgPhotos";

const STATE_LABEL: Record<MfgBoardState, string> = {
  na: "",
  todo: "Not yet",
  waiting: "Waiting",
  working: "In work",
  done: "Done",
};

const STATE_CHIP: Record<MfgBoardState, string> = {
  na: "text-slate-300",
  todo: "bg-slate-100 text-slate-500 border-slate-200",
  waiting: "bg-amber-100 text-amber-900 border-amber-300",
  working: "bg-sky-100 text-sky-900 border-sky-300",
  done: "bg-emerald-100 text-emerald-900 border-emerald-300",
};

/** Pieces to show on the chip: what is waiting, else what is in work, else what is done. */
function boardCellPieces(cell: MfgBoardCell): number {
  if (cell.state === "waiting") return cell.waiting;
  if (cell.state === "working") return cell.working || cell.waiting || cell.done;
  if (cell.state === "done") return cell.done;
  return 0;
}

/** One process of one lot: a coloured chip (waiting / in work / done) with its pieces. */
export function BoardCellChip({ cell, className }: { cell: MfgBoardCell; className?: string }) {
  if (cell.state === "na") return <span className="text-slate-300">—</span>;
  const n = boardCellPieces(cell);
  return (
    <span className={cn("inline-flex flex-col items-center gap-0.5", className)}>
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold whitespace-nowrap tabular-nums",
          STATE_CHIP[cell.state],
        )}
      >
        {cell.state === "done" && <Check className="h-3 w-3" />}
        {STATE_LABEL[cell.state]}
        {n > 0 ? ` ${pcs(n)}` : ""}
      </span>
      {cell.state === "working" && cell.waiting > 0 && cell.working > 0 && (
        <span className="text-[11px] leading-none text-amber-700 tabular-nums">+ {pcs(cell.waiting)} waiting</span>
      )}
      {cell.late && <span className="text-[11px] font-bold leading-none text-red-600">Late</span>}
    </span>
  );
}

const isRunning = (r: MfgBoardRow) =>
  r.lot.status === "open" || r.lot.status === "cut"
  || (r.lot.status === "finished" && (r.board.packing.state !== "done" || r.board.dispatch.state !== "done"));

/**
 * Admin: every lot against every process on one screen (cutting, each stage, product ready,
 * packing, dispatch). A click opens the lot.
 */
export function ProcessBoardTab({ orgId, onOpenLot }: { orgId: string; onOpenLot: (lotId: string) => void }) {
  const { rows, isLoading, error, refetch, isFetching } = useMfgBoard(orgId);
  const { data: stages = [] } = useMfgStages(orgId);
  const [search, setSearch] = useState("");
  const [showAll, setShowAll] = useState(false);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .filter((r) => r.lot.status !== "cancelled")
      .filter((r) => showAll || isRunning(r))
      .filter((r) => !q || r.lot.lot_no.toLowerCase().includes(q) || (r.lot.product?.product_name || "").toLowerCase().includes(q)
        || (r.lot.design?.design_no || "").toLowerCase().includes(q));
  }, [rows, search, showAll]);

  // Stage columns: the stages the shown lots use, in the shop's stage order.
  const stageCols = useMemo(() => {
    const used = new Set<string>();
    for (const r of shown) for (const id of r.lot.stage_ids) used.add(id);
    return stages.filter((s) => !s.is_cutting && used.has(s.id)).sort((a, b) => a.sequence - b.sequence);
  }, [shown, stages]);

  // Load at each process over the shown lots: pieces waiting and pieces in work.
  const totals = useMemo(() => {
    const add = (t: { waiting: number; working: number }, c: MfgBoardCell | undefined) => {
      if (!c) return;
      t.waiting += c.waiting;
      t.working += c.working;
    };
    const out = {
      cutting: { waiting: 0, working: 0 },
      stages: new Map<string, { waiting: number; working: number }>(),
      finish: { waiting: 0, working: 0 },
      packing: { waiting: 0, working: 0 },
      dispatch: { waiting: 0, working: 0 },
    };
    for (const s of stageCols) out.stages.set(s.id, { waiting: 0, working: 0 });
    for (const r of shown) {
      add(out.cutting, r.board.cutting);
      for (const s of stageCols) add(out.stages.get(s.id)!, r.board.stages[s.id]);
      add(out.finish, r.board.finish);
      add(out.packing, r.board.packing);
      add(out.dispatch, r.board.dispatch);
    }
    return out;
  }, [shown, stageCols]);

  const totalCell = (t: { waiting: number; working: number } | undefined) => (
    <TableCell className="text-center align-middle bg-slate-100 border-b border-slate-200">
      {t && (t.waiting > 0 || t.working > 0) ? (
        <span className="inline-flex flex-col items-center text-[11px] leading-tight tabular-nums font-semibold">
          {t.waiting > 0 && <span className="text-amber-800">{pcs(t.waiting)} waiting</span>}
          {t.working > 0 && <span className="text-sky-800">{pcs(t.working)} in work</span>}
        </span>
      ) : <span className="text-slate-300">—</span>}
    </TableCell>
  );

  return (
    <Card className={MFG_CARD} data-testid="mfg-process-board">
      <CardHeader className="space-y-2 border-b border-slate-100 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className={MFG_CARD_TITLE}><LayoutGrid className="h-5 w-5" /> All lots, process by process</CardTitle>
            <CardDescription className="text-xs mt-1">
              Where every lot stands at each process. Amber = pieces waiting there, blue = in work, green = done. Click a lot to open it.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search lot or product" className="h-9 w-56" />
            <div className="flex items-center gap-2">
              <Switch id="mfg_board_all" checked={showAll} onCheckedChange={setShowAll} />
              <Label htmlFor="mfg_board_all" className="text-sm">Show completed lots</Label>
            </div>
            <Button variant="outline" size="sm" className="h-9" onClick={refetch} disabled={isFetching}>
              <RefreshCw className={cn("h-4 w-4 mr-1", isFetching && "animate-spin")} /> Refresh
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {isLoading ? (
          <p className="text-sm text-muted-foreground py-8 text-center">Loading lots…</p>
        ) : error ? (
          <p className="text-sm text-destructive py-8 text-center">Could not load the lots. {errMsg(error)}</p>
        ) : shown.length === 0 ? (
          <p className="text-sm text-muted-foreground py-8 text-center">
            {rows.length === 0 ? "No lots yet. Make the first lot in the Lots tab." : "No lots in work. Turn on \"Show completed lots\" to see finished ones."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table className={MFG_TABLE}>
              <TableHeader className={MFG_THEAD}>
                <TableRow className={MFG_HEAD_ROW}>
                  <TableHead className={cn(MFG_TH, "sticky left-0 z-20 min-w-[300px]")}>Lot</TableHead>
                  <TableHead className={cn(MFG_TH, "text-right")}>Pieces</TableHead>
                  <TableHead className={cn(MFG_TH, "text-center")}>Cutting</TableHead>
                  {stageCols.map((s) => (
                    <TableHead key={s.id} className={cn(MFG_TH, "text-center")}>{s.name}</TableHead>
                  ))}
                  <TableHead className={cn(MFG_TH, "text-center")}>Product ready</TableHead>
                  <TableHead className={cn(MFG_TH, "text-center")}>Packing</TableHead>
                  <TableHead className={cn(MFG_TH, "text-center")}>Dispatch</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow className="border-none hover:bg-transparent">
                  <TableCell className="sticky left-0 z-10 bg-slate-100 border-b border-slate-200 text-xs font-bold uppercase tracking-wide text-slate-600">
                    {shown.length} {shown.length === 1 ? "lot" : "lots"} · load now
                  </TableCell>
                  <TableCell className="bg-slate-100 border-b border-slate-200" />
                  {totalCell(totals.cutting)}
                  {stageCols.map((s) => <TotalCell key={s.id}>{totalCell(totals.stages.get(s.id))}</TotalCell>)}
                  {totalCell(totals.finish)}
                  {totalCell(totals.packing)}
                  {totalCell(totals.dispatch)}
                </TableRow>
                {shown.map((r) => (
                  <TableRow
                    key={r.lot.id}
                    className="h-14 cursor-pointer border-b border-slate-100 hover:bg-sky-50/70 even:bg-slate-50/80"
                    onClick={() => onOpenLot(r.lot.id)}
                    data-testid="mfg-board-row"
                  >
                    <TableCell className="sticky left-0 z-10 bg-inherit">
                      <div className="flex items-center gap-2 min-w-0">
                        <MfgThumb url={r.lot.product?.image_url} caption={r.lot.product?.product_name} size="sm" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 [&>*]:whitespace-nowrap">
                            <span className="font-bold text-slate-800">{r.lot.lot_no}</span>
                            <LotStatusBadge status={r.lot.status} />
                          </div>
                          <div className="text-xs text-muted-foreground truncate max-w-[220px]">
                            {r.lot.product?.product_name || "—"}{r.lot.design ? ` · ${r.lot.design.design_no}` : ""}
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums whitespace-nowrap">
                      <div className="font-semibold">{pcs(r.cut > 0 ? r.cut : r.planned)}</div>
                      <div className="text-[11px] text-muted-foreground">{r.cut > 0 ? "cut" : "planned"}</div>
                    </TableCell>
                    <TableCell className="text-center"><BoardCellChip cell={r.board.cutting} /></TableCell>
                    {stageCols.map((s) => (
                      <TableCell key={s.id} className="text-center">
                        {r.board.stages[s.id] ? <BoardCellChip cell={r.board.stages[s.id]} /> : <span className="text-slate-300">—</span>}
                      </TableCell>
                    ))}
                    <TableCell className="text-center"><BoardCellChip cell={r.board.finish} /></TableCell>
                    <TableCell className="text-center"><BoardCellChip cell={r.board.packing} /></TableCell>
                    <TableCell className="text-center"><BoardCellChip cell={r.board.dispatch} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Keyed wrapper so a list of total cells can be mapped (the cell itself is built by a helper). */
function TotalCell({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
