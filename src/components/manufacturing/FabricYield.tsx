import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { Pencil, RefreshCw, Ruler } from "lucide-react";
import {
  forecastPieces,
  MFG_SHORT_REASONS,
  needsShortReason,
  shortReasonComplete,
  shortReasonLabel,
  summariseYield,
  yieldReasonKey,
  yieldReasonLabel,
  YIELD_NO_REASON,
  YIELD_WITHIN_LIMIT,
  type FabricYield,
  type YieldGroup,
} from "@/utils/mfgFabricYield";
import { errMsg, inr, MFG_CARD, MFG_CARD_TITLE, MFG_HEAD_ROW, MFG_TABLE, MFG_TH, MFG_THEAD, mtr, pcs } from "./mfgData";
import { lotYieldsKey, saveLotYield, SQL180_HINT, useFabricYieldLots, type FabricYieldLot, type MfgLotYieldRow } from "./mfgYield";

/** Metres per piece, up to 3 decimals (0.375). */
const per = (n: number) => (Number(n) || 0).toLocaleString("en-IN", { maximumFractionDigits: 3 });
const pct = (n: number) => `${(Number(n) || 0).toLocaleString("en-IN", { maximumFractionDigits: 1 })}%`;
/** Calendar day in India of a saved time, as YYYY-MM-DD. */
const istYmd = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) : "");
const dmy = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" }) : "";

type Tone = "plain" | "green" | "amber" | "red";
const TONE: Record<Tone, string> = {
  plain: "border-slate-200",
  green: "border-emerald-200 bg-emerald-50 text-emerald-900",
  amber: "border-amber-200 bg-amber-50 text-amber-900",
  red: "border-red-200 bg-red-50 text-red-800",
};

function Stat({ label, value, sub, tone = "plain", testId }: { label: string; value: ReactNode; sub?: ReactNode; tone?: Tone; testId?: string }) {
  return (
    <div className={cn("rounded-md border p-2", TONE[tone])} data-testid={testId}>
      <div className="text-xs opacity-80">{label}</div>
      <div className="text-base font-bold tabular-nums leading-tight">{value}</div>
      {sub ? <div className="text-xs opacity-80">{sub}</div> : null}
    </div>
  );
}

// ───────────────────────── Before cutting: the forecast ─────────────────────────

/** How many pieces the fabric issued to the lot should give (design card, and the last lots). */
export function FabricForecast({
  issued,
  perPiece,
  planned,
  likely,
}: {
  issued: number;
  perPiece: number;
  planned: number;
  likely: { perPiece: number; lots: number };
}) {
  if (perPiece <= 0) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="mfg-forecast-none">
        This lot has no design card with fabric per piece, so the pieces its fabric should give cannot be worked out.
        Add the fabric in Design cards to see the forecast.
      </p>
    );
  }
  if (issued <= 0) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="mfg-forecast-none">
        Design card: {per(perPiece)} m per piece → about <b>{mtr(perPiece * planned)}</b> for {pcs(planned)} pcs.
        Issue the fabric to see how many pieces it should give.
      </p>
    );
  }
  const expected = forecastPieces(issued, perPiece);
  const likelyPieces = likely.lots > 0 ? forecastPieces(issued, likely.perPiece) : 0;
  return (
    <div className="space-y-1.5" data-testid="mfg-forecast">
      <div className={cn("grid grid-cols-2 gap-2 text-sm", likely.lots > 0 ? "sm:grid-cols-4" : "sm:grid-cols-3")}>
        <Stat label="Fabric issued" value={mtr(issued)} sub={`plan of ${pcs(planned)} pcs needs ${mtr(perPiece * planned)}`} />
        <Stat label="Design card" value={`${per(perPiece)} m`} sub="per piece" />
        <Stat tone="green" label="Should give" value={`${pcs(expected)} pcs`} sub="as per design card" testId="mfg-forecast-expected" />
        {likely.lots > 0 && (
          <Stat tone="amber" label={`Likely, from last ${likely.lots === 1 ? "lot" : `${likely.lots} lots`}`}
            value={`${pcs(likelyPieces)} pcs`} sub={`${likely.lots === 1 ? "it" : "those"} used ${per(likely.perPiece)} m per piece`}
            testId="mfg-forecast-likely" />
        )}
      </div>
      {expected < planned && (
        <p className="text-xs text-amber-700">
          This fabric gives {pcs(planned - expected)} pieces fewer than the {pcs(planned)} planned. Issue more fabric or cut fewer.
        </p>
      )}
    </div>
  );
}

// ───────────────────────── The reason for short pieces ─────────────────────────

/** Reason picker (one must be picked; "Other" needs the note). */
export function ShortReasonFields({
  reason,
  note,
  onReason,
  onNote,
}: {
  reason: string;
  note: string;
  onReason: (key: string) => void;
  onNote: (text: string) => void;
}) {
  return (
    <div className="space-y-2" data-testid="mfg-short-reason">
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Reason for short pieces">
        {MFG_SHORT_REASONS.map((r) => (
          <button
            key={r.key}
            type="button"
            role="radio"
            aria-checked={reason === r.key}
            onClick={() => onReason(r.key)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-sm",
              reason === r.key ? "border-teal-700 bg-teal-700 font-semibold text-white" : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50",
            )}
          >
            {r.label}
          </button>
        ))}
      </div>
      <Input value={note} onChange={(e) => onNote(e.target.value)} maxLength={300} aria-label="Reason details"
        placeholder={reason === "other" ? "Write the reason" : "Details (optional), e.g. stain in 2 metres"} />
    </div>
  );
}

// ───────────────────────── After cutting: where every metre went ─────────────────────────

function YieldBar({ y }: { y: FabricYield }) {
  if (y.used <= 0) return null;
  const extra = Math.max(y.extraUsed, 0);
  const inPieces = Math.max(y.used - y.endBits - extra, 0);
  const w = (m: number) => `${Math.max((m / y.used) * 100, 0)}%`;
  return (
    <div className="flex h-7 overflow-hidden rounded-md text-xs font-semibold text-white" aria-hidden>
      <div className="flex items-center justify-center whitespace-nowrap bg-emerald-600" style={{ width: w(inPieces) }}>
        {inPieces / y.used > 0.3 ? `In ${pcs(y.cut)} pieces · ${mtr(inPieces)}` : ""}
      </div>
      {y.endBits > 0 && <div className="bg-amber-500" style={{ width: w(y.endBits) }} />}
      {extra > 0 && <div className="bg-red-600" style={{ width: w(extra) }} />}
    </div>
  );
}

const Dot = ({ className }: { className: string }) => <span className={cn("mr-1.5 inline-block h-2.5 w-2.5 rounded-sm", className)} />;

/**
 * Fabric analysis of a lot whose cutting is saved: expected against cut, where the metres went,
 * and the reason the cutter gave (owner and cutting login can add or change it).
 */
export function FabricAnalysis({
  orgId,
  lotId,
  lotNo,
  y,
  saved,
  ready,
  allowedPct,
  hideMoney = false,
  reasonByName = null,
}: {
  orgId: string;
  lotId: string;
  lotNo: string;
  y: FabricYield;
  saved: MfgLotYieldRow | undefined;
  /** SQL 180 is run (reasons can be saved). */
  ready: boolean;
  allowedPct: number;
  /** Production app: no rupee values. */
  hideMoney?: boolean;
  /** Staff name saved with a reason given from the Production app. */
  reasonByName?: string | null;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");

  const save = useMutation({
    mutationFn: async () =>
      saveLotYield({
        lot_id: lotId,
        organization_id: orgId,
        std_per_piece: y.stdPerPiece,
        short_reason: reason,
        short_note: note.trim() || null,
        reason_by_name: reasonByName,
      }),
    onSuccess: (res) => {
      setOpen(false);
      if (res === "not_ready") toast({ title: "Reason not saved", description: SQL180_HINT, variant: "destructive" });
      else toast({ title: "Reason saved" });
      void queryClient.invalidateQueries({ queryKey: lotYieldsKey(orgId) });
    },
    onError: (e) => toast({ title: "Could not save the reason", description: errMsg(e), variant: "destructive" }),
  });

  const edit = () => {
    setReason(saved?.short_reason || "");
    setNote(saved?.short_note || "");
    setOpen(true);
  };

  if (y.stdPerPiece <= 0) {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm" data-testid="mfg-fabric-analysis">
        <Stat label="Fabric in pieces" value={mtr(y.atStandard)} />
        <Stat label="End bits wasted" value={mtr(y.endBits)} />
        <Stat label="Used per piece" value={`${per(y.actualPerPiece)} m`} />
        <Stat label="Expected pieces" value="No design card" sub="add fabric per piece in Design cards" />
      </div>
    );
  }

  const over = y.stdPerPiece > 0 && y.actualPerPiece > 0 ? ((y.actualPerPiece - y.stdPerPiece) / y.stdPerPiece) * 100 : 0;
  const missing = !saved?.short_reason && needsShortReason(y, allowedPct);
  const bad = needsShortReason(y, allowedPct);

  return (
    <div className="space-y-2 rounded-md border border-slate-200 p-3" data-testid="mfg-fabric-analysis">
      <div className="flex items-center gap-2 text-sm font-bold text-slate-800"><Ruler className="h-4 w-4" /> Fabric analysis</div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
        <Stat tone="green" label="Expected" value={`${pcs(y.expected)} pcs`} sub={`${per(y.stdPerPiece)} m per piece`} testId="mfg-yield-expected" />
        <Stat label="Cut" value={`${pcs(y.cut)} pcs`} sub={`${per(y.actualPerPiece)} m per piece (${over >= 0 ? "+" : ""}${pct(over)})`} />
        {y.extra > 0 ? (
          <Stat tone="green" label="More than forecast" value={`${pcs(y.extra)} pcs`} testId="mfg-yield-short" />
        ) : (
          <Stat tone={bad ? "red" : y.short > 0 ? "amber" : "plain"} label="Short" value={`${pcs(y.short)} pcs`}
            sub={y.short > 0 ? `${pct(y.shortPct)}${bad ? "" : " · within limit"}` : undefined} testId="mfg-yield-short" />
        )}
        {y.lost > 0 ? (
          <Stat tone={bad ? "red" : "amber"} label="Fabric lost" value={mtr(y.lost)} sub={hideMoney ? undefined : `worth ${inr(y.lossValue)}`} testId="mfg-yield-lost" />
        ) : (
          <Stat tone="green" label="Fabric saved" value={mtr(-y.lost)} testId="mfg-yield-lost" />
        )}
      </div>
      <YieldBar y={y} />
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
        <span><Dot className="bg-emerald-600" />In pieces at design card rate {mtr(y.atStandard)}</span>
        <span><Dot className="bg-amber-500" />End bits wasted {mtr(y.endBits)}</span>
        {y.extraUsed >= 0 ? (
          <span><Dot className="bg-red-600" />Extra used in cutting {mtr(y.extraUsed)}</span>
        ) : (
          <span><Dot className="bg-emerald-300" />Saved in cutting {mtr(-y.extraUsed)}</span>
        )}
        {y.backToStock > 0 && <span><Dot className="bg-slate-400" />Back to stock {mtr(y.backToStock)}</span>}
      </div>

      {saved?.short_reason ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md border-l-4 border-amber-500 bg-amber-50 px-3 py-2 text-sm" data-testid="mfg-yield-reason">
          <span className="min-w-0 flex-1">
            <b>Reason: {shortReasonLabel(saved.short_reason)}.</b>
            {saved.short_note ? ` “${saved.short_note}”` : ""}
            <span className="text-slate-600">
              {saved.reason_by_name ? ` · ${saved.reason_by_name}` : ""}{saved.reason_at ? ` · ${dmy(saved.reason_at)}` : ""}
            </span>
          </span>
          {ready && <Button size="sm" variant="ghost" onClick={edit}><Pencil className="mr-1 h-3.5 w-3.5" /> Change</Button>}
        </div>
      ) : missing ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md border-l-4 border-red-500 bg-red-50 px-3 py-2 text-sm text-red-800" data-testid="mfg-yield-reason">
          <span className="min-w-0 flex-1"><b>{pcs(y.short)} pieces short and no reason given.</b>{!ready && !hideMoney ? ` ${SQL180_HINT}` : ""}</span>
          {ready && <Button size="sm" variant="outline" onClick={edit}>Add reason</Button>}
        </div>
      ) : null}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Why is {lotNo} short by {pcs(y.short)} pieces?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            The fabric should give {pcs(y.expected)} pieces. {pcs(y.cut)} were cut ({pct(y.shortPct)} short).
          </p>
          <ShortReasonFields reason={reason} note={note} onReason={setReason} onNote={setNote} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => save.mutate()} disabled={!shortReasonComplete(reason, note) || save.isPending}>Save reason</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ───────────────────────── Owner's report: all lots ─────────────────────────

function ShortChip({ row, allowedPct }: { row: FabricYieldLot; allowedPct: number }) {
  const { y } = row;
  if (y.stdPerPiece <= 0) return <span className="text-slate-400">—</span>;
  if (y.extra > 0) {
    return <span className="inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 whitespace-nowrap">+{pcs(y.extra)} more</span>;
  }
  const bad = needsShortReason(y, allowedPct);
  return (
    <span
      className={cn(
        "inline-block rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums whitespace-nowrap",
        bad ? "bg-red-100 text-red-800" : y.short > 0 ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800",
      )}
    >
      {pcs(y.short)} · {pct(y.shortPct)}
    </span>
  );
}

function GroupCard({ title, groups, empty, withPct }: { title: string; groups: YieldGroup[]; empty: string; withPct: boolean }) {
  return (
    <div className="flex-1 rounded-md border border-slate-200 p-3">
      <div className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-600">{title}</div>
      {groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        groups.map((g) => (
          <div key={g.key} className="flex items-baseline justify-between gap-3 py-0.5 text-sm">
            <span className="min-w-0 truncate">{g.label} <span className="text-xs text-muted-foreground">({g.lots} {g.lots === 1 ? "lot" : "lots"})</span></span>
            <b className="whitespace-nowrap tabular-nums">{pcs(g.short)} pcs{withPct ? ` · ${pct(g.shortPct)}` : ""}</b>
          </div>
        ))
      )}
    </div>
  );
}

/** Manufacturing → Fabric yield: every cut lot, expected against cut, loss and reason. */
export function FabricYieldTab({ orgId, allowedPct, onOpenLot }: { orgId: string; allowedPct: number; onOpenLot: (lotId: string) => void }) {
  const { rows, ready, isLoading, isFetching, error, refetch } = useFabricYieldLots(orgId, allowedPct);
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [onlyShort, setOnlyShort] = useState(false);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      const day = istYmd(r.lot.cut_at || r.lot.created_at);
      if (from && day < from) return false;
      if (to && day > to) return false;
      if (onlyShort && !needsShortReason(r.y, allowedPct)) return false;
      if (!q) return true;
      return [r.lot.lot_no, r.lot.product?.product_name, r.lot.design?.design_no, r.cutter, r.fabric]
        .some((v) => (v || "").toLowerCase().includes(q));
    });
  }, [rows, search, from, to, onlyShort, allowedPct]);

  const summary = useMemo(
    () => summariseYield(shown.map((r) => ({ cutter: r.cutter, reason: r.reason, y: r.y })), allowedPct),
    [shown, allowedPct],
  );
  const t = summary.totals;

  return (
    <Card className={MFG_CARD} data-testid="mfg-fabric-yield">
      <CardHeader className="space-y-2 border-b border-slate-100 px-4 py-3">
        <CardTitle className={MFG_CARD_TITLE}><Ruler className="h-5 w-5" /> Fabric yield: expected pieces against pieces cut</CardTitle>
        <CardDescription className="text-xs">
          Expected = fabric used ÷ the design card's metres per piece. Red = short by more than the allowed {pct(allowedPct)} (Settings).
          Click a lot to open it.
        </CardDescription>
        <div className="flex flex-wrap items-end gap-3">
          <Input className="h-9 w-64" placeholder="Search lot or cutter" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="space-y-0.5">
            <Label htmlFor="mfg_yield_from" className="text-xs">Cut from</Label>
            <Input id="mfg_yield_from" type="date" className="h-9 w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="space-y-0.5">
            <Label htmlFor="mfg_yield_to" className="text-xs">to</Label>
            <Input id="mfg_yield_to" type="date" className="h-9 w-40" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <div className="flex h-9 items-center gap-2">
            <Switch id="mfg_yield_short" checked={onlyShort} onCheckedChange={setOnlyShort} />
            <Label htmlFor="mfg_yield_short" className="text-sm">Only lots above the limit</Label>
          </div>
          <Button variant="outline" size="sm" className="h-9" onClick={refetch} disabled={isFetching}>
            <RefreshCw className={cn("mr-1 h-4 w-4", isFetching && "animate-spin")} /> Refresh
          </Button>
        </div>
        {!ready && <p className="text-xs text-amber-700">{SQL180_HINT}</p>}
      </CardHeader>
      <CardContent className="space-y-4 p-0 pb-4">
        {isLoading ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Loading lots…</p>
        ) : error ? (
          <p className="py-8 text-center text-sm text-destructive">Could not load the report. {errMsg(error)}</p>
        ) : shown.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {rows.length === 0 ? "No lot is cut yet. The report fills as cutting is saved." : "No lots match. Change the dates or the search."}
          </p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table className={MFG_TABLE}>
                <TableHeader className={MFG_THEAD}>
                  <TableRow className={MFG_HEAD_ROW}>
                    <TableHead className={cn(MFG_TH, "min-w-[200px]")}>Lot</TableHead>
                    <TableHead className={MFG_TH}>Cut by</TableHead>
                    <TableHead className={cn(MFG_TH, "text-right")}>Fabric used</TableHead>
                    <TableHead className={cn(MFG_TH, "text-right")}>Expected</TableHead>
                    <TableHead className={cn(MFG_TH, "text-right")}>Cut</TableHead>
                    <TableHead className={cn(MFG_TH, "text-right")}>Short</TableHead>
                    <TableHead className={cn(MFG_TH, "text-right")}>Loss ₹</TableHead>
                    <TableHead className={cn(MFG_TH, "min-w-[180px]")}>Reason</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map((r) => {
                    const key = r.y.short > 0 && r.y.stdPerPiece > 0 ? yieldReasonKey({ cutter: r.cutter, reason: r.reason, y: r.y }, allowedPct) : "";
                    return (
                      <TableRow key={r.lot.id} className="cursor-pointer border-b border-slate-100 hover:bg-sky-50/70 even:bg-slate-50/80"
                        onClick={() => onOpenLot(r.lot.id)} data-testid="mfg-yield-row">
                        <TableCell>
                          <div className="font-bold text-slate-800">{r.lot.lot_no}</div>
                          <div className="max-w-[240px] truncate text-xs text-muted-foreground">
                            {r.lot.product?.product_name || "—"}{r.lot.cut_at ? ` · ${dmy(r.lot.cut_at)}` : ""}
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">{r.cutter || "—"}</TableCell>
                        <TableCell className="text-right tabular-nums whitespace-nowrap">
                          <div>{mtr(r.y.used)}</div>
                          {r.fabric ? <div className="max-w-[160px] truncate text-[11px] text-muted-foreground">{r.fabric}</div> : null}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{r.y.stdPerPiece > 0 ? pcs(r.y.expected) : <span className="whitespace-nowrap text-xs text-muted-foreground">No design card</span>}</TableCell>
                        <TableCell className="text-right tabular-nums">{pcs(r.y.cut)}</TableCell>
                        <TableCell className="text-right"><ShortChip row={r} allowedPct={allowedPct} /></TableCell>
                        <TableCell className="text-right tabular-nums">{r.y.stdPerPiece > 0 && r.y.lossValue > 0 ? inr(r.y.lossValue) : "—"}</TableCell>
                        <TableCell className={cn("text-sm", key === YIELD_NO_REASON && "font-semibold text-red-700", key === YIELD_WITHIN_LIMIT && "text-muted-foreground")}>
                          <span className="whitespace-nowrap">{key ? yieldReasonLabel(key) : "—"}</span>
                          {r.note ? <div className="max-w-[220px] truncate text-xs font-normal text-muted-foreground">{r.note}</div> : null}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  <TableRow className="border-none bg-slate-100 font-bold hover:bg-slate-100" data-testid="mfg-yield-total">
                    <TableCell colSpan={2}>
                      {t.lots} {t.lots === 1 ? "lot" : "lots"}
                      {summary.noForecast > 0 ? <span className="ml-1 text-xs font-normal text-muted-foreground">(+{summary.noForecast} without design card)</span> : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{mtr(t.used)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pcs(t.expected)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pcs(t.cut)}</TableCell>
                    <TableCell className="text-right tabular-nums whitespace-nowrap">{pcs(t.short)} · {pct(t.shortPct)}</TableCell>
                    <TableCell className="text-right tabular-nums">{inr(t.lossValue)}</TableCell>
                    <TableCell />
                  </TableRow>
                </TableBody>
              </Table>
            </div>
            <div className="flex flex-col gap-3 px-4 sm:flex-row">
              <GroupCard title="Short pieces by cutter" groups={summary.byCutter} empty="No lots with a design card." withPct />
              <GroupCard title="Short pieces by reason" groups={summary.byReason} empty="No lot is short." withPct={false} />
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
