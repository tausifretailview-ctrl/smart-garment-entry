/**
 * Manufacturer ERP helpers (pure, no DB): settings, default stages and the design-card
 * standard cost. Screens live in src/pages/Manufacturing.tsx.
 */

export const MANUFACTURER_ERP_FEATURE = "manufacturer_erp";

export type MfgOverIssueAction = "warn" | "block";
export type MfgEndBitsDefault = "wastage" | "stock";
export type MfgWorkType = "in_house" | "job_work" | "both";

export interface ManufacturerERPConfig {
  enabled?: boolean;
  /** Fabric used above the design card by more than this % is flagged. */
  allowed_wastage_percent?: number;
  /** What happens when fabric issued to a lot is above standard + allowed %. */
  over_issue_action?: MfgOverIssueAction;
  /** Leftover fabric after cutting: count as wastage, or put back in stock. User can change per lot. */
  end_bits_default?: MfgEndBitsDefault;
}

export interface ManufacturerERPSettings {
  enabled: boolean;
  allowed_wastage_percent: number;
  over_issue_action: MfgOverIssueAction;
  end_bits_default: MfgEndBitsDefault;
}

export const DEFAULT_MANUFACTURER_ERP: ManufacturerERPSettings = {
  enabled: false,
  allowed_wastage_percent: 5,
  over_issue_action: "warn",
  end_bits_default: "wastage",
};

/** On only when Platform Admin enabled the feature for the shop AND the shop switched it on. */
export function resolveManufacturerERP(
  featureEnabled: boolean,
  config: ManufacturerERPConfig | null | undefined,
): ManufacturerERPSettings {
  if (!featureEnabled || !config?.enabled) return { ...DEFAULT_MANUFACTURER_ERP };
  const pct = Number(config.allowed_wastage_percent);
  return {
    enabled: true,
    allowed_wastage_percent: Number.isFinite(pct) && pct >= 0 && pct <= 100 ? pct : DEFAULT_MANUFACTURER_ERP.allowed_wastage_percent,
    over_issue_action: config.over_issue_action === "block" ? "block" : "warn",
    end_bits_default: config.end_bits_default === "stock" ? "stock" : "wastage",
  };
}

/** Stages the user listed. Product ready is the finish step, not a stage. Polishing / Master Sheet details are set per shop. */
export const DEFAULT_MFG_STAGES: ReadonlyArray<{ name: string; work_type: MfgWorkType }> = [
  { name: "Cutting", work_type: "in_house" },
  { name: "Polishing", work_type: "both" },
  { name: "Colouring", work_type: "both" },
  { name: "Master Sheet Ready", work_type: "both" },
  { name: "Button & Other Work", work_type: "both" },
  { name: "Ironing", work_type: "both" },
];

export const MFG_WORK_TYPE_LABEL: Record<MfgWorkType, string> = {
  in_house: "Shop staff",
  job_work: "Outside job worker",
  both: "Staff or job worker",
};

export interface DesignMaterialLine {
  material_type: "fabric" | "trim";
  qty_per_piece: number;
  wastage_percent: number;
  /** Purchase price per metre (fabric) or per unit (trim). */
  unit_price: number;
}

export interface DesignCostBreakdown {
  fabric: number;
  trims: number;
  labour: number;
  overhead: number;
  total: number;
  /** Fabric metres one piece needs, wastage included. */
  fabric_meters: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (n: unknown) => {
  const v = Number(n);
  return Number.isFinite(v) && v > 0 ? v : 0;
};

/** Standard (planned) cost of one piece from its design card. */
export function computeDesignStandardCost(
  materials: DesignMaterialLine[],
  stageRates: number[],
  overheadPerPiece: number,
): DesignCostBreakdown {
  let fabric = 0;
  let trims = 0;
  let fabricMeters = 0;
  for (const m of materials) {
    const qty = num(m.qty_per_piece) * (1 + Math.min(num(m.wastage_percent), 100) / 100);
    const amount = qty * num(m.unit_price);
    if (m.material_type === "fabric") {
      fabric += amount;
      fabricMeters += qty;
    } else {
      trims += amount;
    }
  }
  const labour = stageRates.reduce((s, r) => s + num(r), 0);
  const overhead = num(overheadPerPiece);
  return {
    fabric: round2(fabric),
    trims: round2(trims),
    labour: round2(labour),
    overhead: round2(overhead),
    total: round2(fabric + trims + labour + overhead),
    fabric_meters: Math.round(fabricMeters * 1000) / 1000,
  };
}

/** How many pieces the metres in stock can still make for a design (0 when the card has no fabric). */
export function piecesFromMeters(metersInStock: number, fabricMetersPerPiece: number): number {
  const per = num(fabricMetersPerPiece);
  if (per === 0) return 0;
  return Math.floor((num(metersInStock) + 1e-9) / per);
}

// ───────────────────────────── Phase 2: lots ─────────────────────────────

export type MfgLotStatus = "open" | "cut" | "finished" | "cancelled";

export const MFG_LOT_STATUS_LABEL: Record<MfgLotStatus, string> = {
  open: "Cutting pending",
  cut: "In process",
  finished: "Finished",
  cancelled: "Cancelled",
};

export interface LotJobReceipt {
  good_qty: number;
  rejected_qty: number;
  wasted_qty: number;
}

export interface LotJobCard {
  stage_id: string;
  sent_qty: number;
  rate: number;
  status: "open" | "closed";
  closed_short_qty: number;
  receipts: LotJobReceipt[];
}

export interface LotStageFlow {
  stage_id: string;
  /** Pieces that reached this stage (cut pieces for the first stage, good from the stage before otherwise). */
  input: number;
  sent: number;
  good: number;
  rejected: number;
  wasted: number;
  /** Pieces never returned on cards closed short. */
  missing: number;
  /** Still with workers on open cards. */
  pending: number;
  /** Not yet sent to any worker. */
  available: number;
}

export interface LotFlow {
  stages: LotStageFlow[];
  /** Good pieces coming out of the last stage (or cut pieces when the lot has no stages). */
  output: number;
  /** Output not yet put into stock. */
  readyForStock: number;
}

const n0 = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** Pieces a job card still owes (sent − received − closed short). */
export function jobCardRemaining(card: Pick<LotJobCard, "sent_qty" | "closed_short_qty" | "receipts">): number {
  const back = card.receipts.reduce((s, r) => s + n0(r.good_qty) + n0(r.rejected_qty) + n0(r.wasted_qty), 0);
  return round3(Math.max(n0(card.sent_qty) - back - n0(card.closed_short_qty), 0));
}

/** Where every piece of a lot is: per stage in the lot's order, then what is ready for stock. */
export function computeLotFlow(stageIds: string[], cutTotal: number, cards: LotJobCard[], finishedTotal: number): LotFlow {
  let input = Math.max(n0(cutTotal), 0);
  const stages: LotStageFlow[] = stageIds.map((stageId) => {
    const own = cards.filter((c) => c.stage_id === stageId);
    let sent = 0, good = 0, rejected = 0, wasted = 0, missing = 0, pending = 0;
    for (const c of own) {
      sent += n0(c.sent_qty);
      missing += n0(c.closed_short_qty);
      for (const r of c.receipts) {
        good += n0(r.good_qty);
        rejected += n0(r.rejected_qty);
        wasted += n0(r.wasted_qty);
      }
      if (c.status === "open") pending += jobCardRemaining(c);
    }
    const row: LotStageFlow = {
      stage_id: stageId,
      input: round3(input),
      sent: round3(sent),
      good: round3(good),
      rejected: round3(rejected),
      wasted: round3(wasted),
      missing: round3(missing),
      pending: round3(pending),
      available: round3(Math.max(input - sent, 0)),
    };
    input = good;
    return row;
  });
  const output = round3(input);
  return { stages, output, readyForStock: round3(Math.max(output - n0(finishedTotal), 0)) };
}

export interface LotRollCost {
  issued_meters: number;
  leftover_meters: number;
  leftover_action: "wastage" | "stock" | null;
  pur_price: number;
}

export interface LotCostInput {
  rolls: LotRollCost[];
  /** Standard trims cost of one piece, from the design card. */
  trimsPerPiece: number;
  cutTotal: number;
  cuttingRate: number;
  cards: LotJobCard[];
  overheadPerPiece: number;
  /** Good pieces the cost is shared over. */
  goodPieces: number;
}

export interface LotCost {
  fabric_meters: number;
  fabric: number;
  trims: number;
  cutting: number;
  labour: number;
  overhead: number;
  total: number;
  per_piece: number;
}

/**
 * Real cost of a lot. Fabric counts every metre issued except leftover put back in stock
 * (wasted end bits are part of the cost). Stage labour is paid on good pieces. Rejected and
 * wasted pieces are not dropped: their cost is shared by the good pieces.
 */
export function computeLotCost(input: LotCostInput): LotCost {
  let meters = 0;
  let fabric = 0;
  for (const r of input.rolls) {
    const back = r.leftover_action === "stock" ? n0(r.leftover_meters) : 0;
    const used = Math.max(n0(r.issued_meters) - back, 0);
    meters += used;
    fabric += used * Math.max(n0(r.pur_price), 0);
  }
  const cut = Math.max(n0(input.cutTotal), 0);
  const trims = Math.max(n0(input.trimsPerPiece), 0) * cut;
  const cutting = Math.max(n0(input.cuttingRate), 0) * cut;
  let labour = 0;
  for (const c of input.cards) {
    const good = c.receipts.reduce((s, r) => s + n0(r.good_qty), 0);
    labour += good * Math.max(n0(c.rate), 0);
  }
  const goodPieces = Math.max(n0(input.goodPieces), 0);
  const overhead = Math.max(n0(input.overheadPerPiece), 0) * goodPieces;
  const total = fabric + trims + cutting + labour + overhead;
  return {
    fabric_meters: round3(meters),
    fabric: round2(fabric),
    trims: round2(trims),
    cutting: round2(cutting),
    labour: round2(labour),
    overhead: round2(overhead),
    total: round2(total),
    per_piece: goodPieces > 0 ? round2(total / goodPieces) : 0,
  };
}

// ─────────────── Lot journey (fabric → cutting → stages → stock → packing) ───────────────

export type LotJourneyState = "done" | "active" | "todo";

export interface LotJourneyStep {
  key: string;
  kind: "fabric" | "cutting" | "stage" | "finished" | "packing";
  stage_id?: string;
  state: LotJourneyState;
  /** Main number of the step (metres for fabric, pieces otherwise). */
  value: number;
  /** What the value is out of (pieces that reached the step), when it helps. */
  of?: number;
}

/**
 * One line per step of a lot for the journey strip. A step is done when nothing more is waiting
 * at it, active when work has started (or is waiting there), to do when nothing reached it yet.
 */
export function computeLotJourney(input: {
  status: MfgLotStatus;
  issuedMeters: number;
  cutTotal: number;
  flow: LotFlow;
  finishedTotal: number;
  packedTotal: number;
}): LotJourneyStep[] {
  const { status, flow } = input;
  const issued = Math.max(n0(input.issuedMeters), 0);
  const cut = Math.max(n0(input.cutTotal), 0);
  const finished = Math.max(n0(input.finishedTotal), 0);
  const packed = Math.max(n0(input.packedTotal), 0);
  const cutSaved = status === "cut" || status === "finished";
  const steps: LotJourneyStep[] = [
    { key: "fabric", kind: "fabric", value: round3(issued), state: issued > 0 ? (cutSaved ? "done" : "active") : "todo" },
    { key: "cutting", kind: "cutting", value: round3(cut), state: cutSaved ? "done" : issued > 0 ? "active" : "todo" },
  ];
  for (const s of flow.stages) {
    const touched = s.sent > 0 || s.good > 0;
    const waiting = s.available > 0.0005 || s.pending > 0.0005;
    const state: LotJourneyState =
      !cutSaved || s.input <= 0 ? "todo" : !touched ? "active" : waiting ? "active" : "done";
    steps.push({ key: `stage:${s.stage_id}`, kind: "stage", stage_id: s.stage_id, value: s.good, of: s.input, state });
  }
  steps.push({
    key: "finished",
    kind: "finished",
    value: round3(finished),
    of: flow.output,
    state: status === "finished" ? "done" : finished > 0 || (cutSaved && flow.readyForStock > 0) ? "active" : "todo",
  });
  steps.push({
    key: "packing",
    kind: "packing",
    value: round3(packed),
    of: round3(finished),
    state: finished <= 0 ? "todo" : packed + 0.0005 >= finished && status === "finished" ? "done" : packed > 0 || finished > 0 ? "active" : "todo",
  });
  return steps;
}

// ───────────────── Process logins (Production app) and the all-lots board ─────────────────

/** The processes one staff login may work on (Employee Master → Production app, SQL 179). */
export interface MfgProcessAccess {
  cutting: boolean;
  /** Stage ids (mfg_stages) this login handles. */
  stages: string[];
  /** Product ready: good pieces into stock. */
  finish: boolean;
  /** Packing in the warehouse and dispatch. */
  packing: boolean;
  /**
   * The login opens only the Production app: the rest of the software sends it back there.
   * On unless Employee Master saved `"only": false` (a login that also does office work).
   */
  appOnly: boolean;
}

export const NO_MFG_PROCESS_ACCESS: MfgProcessAccess = { cutting: false, stages: [], finish: false, packing: false, appOnly: true };

/** Reads `employees.mfg_processes` (jsonb); anything unexpected counts as no access. */
export function parseMfgProcessAccess(raw: unknown): MfgProcessAccess {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const stages = Array.isArray(o.stages) ? o.stages.filter((x): x is string => typeof x === "string" && x.length > 0) : [];
  return {
    cutting: o.cutting === true,
    stages: [...new Set(stages)],
    finish: o.finish === true,
    packing: o.packing === true,
    appOnly: o.only !== false,
  };
}

/** What Employee Master saves in `employees.mfg_processes`. */
export function mfgProcessAccessToJson(a: MfgProcessAccess): Record<string, unknown> {
  return { cutting: a.cutting, stages: [...new Set(a.stages)], finish: a.finish, packing: a.packing, only: a.appOnly };
}

export const hasAnyMfgProcess = (a: MfgProcessAccess): boolean =>
  a.cutting || a.finish || a.packing || a.stages.length > 0;

export type MfgProcessKey = "cutting" | "finish" | "packing" | `stage:${string}`;

export interface MfgProcessOption {
  key: MfgProcessKey;
  label: string;
  stage_id?: string;
}

/** A shop's processes in working order: cutting, its stages by sequence, product ready, packing. */
export function mfgProcessOptions(
  stages: ReadonlyArray<{ id: string; name: string; sequence: number; is_cutting: boolean; active: boolean }>,
): MfgProcessOption[] {
  const own = stages.filter((s) => !s.is_cutting && s.active).slice().sort((a, b) => a.sequence - b.sequence);
  return [
    { key: "cutting", label: "Cutting" },
    ...own.map((s) => ({ key: `stage:${s.id}` as MfgProcessKey, label: s.name, stage_id: s.id })),
    { key: "finish", label: "Product ready" },
    { key: "packing", label: "Packing & dispatch" },
  ];
}

/** The processes of `options` this login has, in the same order. */
export function allowedMfgProcesses(options: MfgProcessOption[], access: MfgProcessAccess): MfgProcessOption[] {
  return options.filter((o) =>
    o.key === "cutting" ? access.cutting
      : o.key === "finish" ? access.finish
        : o.key === "packing" ? access.packing
          : !!o.stage_id && access.stages.includes(o.stage_id));
}

/**
 * na = the lot does not use this process; todo = nothing has reached it yet;
 * waiting = pieces are there and not started; working = pieces are with workers (or part done);
 * done = nothing left to do here.
 */
export type MfgBoardState = "na" | "todo" | "waiting" | "working" | "done";

export interface MfgBoardCell {
  state: MfgBoardState;
  /** Pieces that reached the process and are not started. */
  waiting: number;
  /** Pieces being worked on (with workers; packed and not dispatched for dispatch). */
  working: number;
  /** Pieces finished at this process. */
  done: number;
  /** A job card here is past its due date. */
  late: boolean;
}

export interface MfgBoardCard extends LotJobCard {
  due_date?: string | null;
}

export interface MfgLotBoard {
  cutting: MfgBoardCell;
  /** One cell per stage of the lot, keyed by stage id. */
  stages: Record<string, MfgBoardCell>;
  finish: MfgBoardCell;
  packing: MfgBoardCell;
  dispatch: MfgBoardCell;
  flow: LotFlow;
}

const boardCell = (state: MfgBoardState, waiting = 0, working = 0, done = 0, late = false): MfgBoardCell => ({
  state,
  waiting: round3(Math.max(waiting, 0)),
  working: round3(Math.max(working, 0)),
  done: round3(Math.max(done, 0)),
  late,
});

/**
 * Where one lot stands at every process, for the admin's all-lots board and the staff app's
 * Waiting / In work / Done lists. `cards` may be empty for a finished lot (its stages are done).
 */
export function computeLotBoard(input: {
  status: MfgLotStatus;
  stageIds: string[];
  plannedTotal: number;
  cutTotal: number;
  finishedTotal: number;
  packedTotal: number;
  dispatchedTotal: number;
  cards: MfgBoardCard[];
  /** Today as YYYY-MM-DD (shop's day), to mark late cards. */
  today: string;
}): MfgLotBoard {
  const { status, today } = input;
  const cut = Math.max(n0(input.cutTotal), 0);
  const finished = Math.max(n0(input.finishedTotal), 0);
  const packed = Math.max(n0(input.packedTotal), 0);
  const dispatched = Math.min(Math.max(n0(input.dispatchedTotal), 0), packed);
  const flow = computeLotFlow(input.stageIds, cut, input.cards, finished);
  const cutSaved = status === "cut" || status === "finished";
  const cancelled = status === "cancelled";
  const eps = 0.0005;

  const cutting = cancelled
    ? boardCell("na")
    : cutSaved ? boardCell("done", 0, 0, cut) : boardCell("waiting", Math.max(n0(input.plannedTotal), 0));

  const stages: Record<string, MfgBoardCell> = {};
  // More pieces can still arrive from a stage before this one (not sent or still with workers).
  let moreComing = false;
  for (const s of flow.stages) {
    if (cancelled) { stages[s.stage_id] = boardCell("na"); continue; }
    if (status === "finished") { stages[s.stage_id] = boardCell("done", 0, 0, s.good); continue; }
    const late = input.cards.some((c) => c.stage_id === s.stage_id && c.status === "open" && !!c.due_date && c.due_date < today);
    const touched = s.sent > eps || s.good > eps;
    const state: MfgBoardState = !cutSaved
      ? "todo"
      : s.pending > eps ? "working"
        : s.available > eps ? "waiting"
          : moreComing ? (touched ? "working" : "todo")
            : touched ? "done" : "todo";
    stages[s.stage_id] = boardCell(state, cutSaved ? s.available : 0, s.pending, s.good, late);
    if (s.pending > eps || s.available > eps) moreComing = true;
  }

  const ready = flow.readyForStock;
  const finish = cancelled
    ? boardCell("na")
    : status === "finished"
      ? boardCell("done", 0, 0, finished)
      : !cutSaved ? boardCell("todo")
        : ready > eps ? boardCell("waiting", ready, 0, finished)
          : finished > eps ? boardCell("working", 0, 0, finished) : boardCell("todo");

  const toPack = Math.max(finished - packed, 0);
  const packing = cancelled
    ? boardCell("na")
    : finished <= eps ? boardCell("todo")
      : toPack > eps ? boardCell("waiting", toPack, 0, packed)
        : status === "finished" ? boardCell("done", 0, 0, packed) : boardCell("working", 0, 0, packed);

  const inWarehouse = Math.max(packed - dispatched, 0);
  const dispatch = cancelled
    ? boardCell("na")
    : packed <= eps ? boardCell("todo")
      : inWarehouse > eps ? boardCell("waiting", inWarehouse, 0, dispatched)
        : status === "finished" && toPack <= eps ? boardCell("done", 0, 0, dispatched) : boardCell("working", 0, 0, dispatched);

  return { cutting, stages, finish, packing, dispatch, flow };
}

/** The board cell of one process of a lot (a stage the lot does not use is "na"). */
export function boardCellFor(board: MfgLotBoard, key: MfgProcessKey): MfgBoardCell {
  if (key === "cutting") return board.cutting;
  if (key === "finish") return board.finish;
  if (key === "packing") return board.packing;
  return board.stages[key.slice("stage:".length)] ?? boardCell("na");
}

/** What one staff process has to do on a lot (Production app lists). */
export interface StaffProcessBucket {
  /** Pieces that reached this process and nobody has started (to pack + to dispatch for packing). */
  waiting: number;
  /** Pieces with workers at this stage. */
  working: number;
  /** Nothing left for this process on the lot. */
  done: boolean;
  late: boolean;
  /** Packing only: pieces to pack and pieces packed but not dispatched. */
  toPack: number;
  toDispatch: number;
  /** Pieces finished at this process so far. */
  donePieces: number;
}

/**
 * A lot seen from one process: Waiting / In work / Done of the Production app. Packing also
 * covers dispatch, because the warehouse login does both.
 */
export function staffProcessBucket(board: MfgLotBoard, key: MfgProcessKey): StaffProcessBucket {
  if (key === "packing") {
    const toPack = board.packing.state === "na" ? 0 : board.packing.waiting;
    const toDispatch = board.dispatch.state === "na" ? 0 : board.dispatch.waiting;
    return {
      waiting: round3(toPack + toDispatch),
      working: 0,
      done: board.packing.state === "done" && board.dispatch.state === "done",
      late: false,
      toPack,
      toDispatch,
      donePieces: board.dispatch.done,
    };
  }
  const cell = boardCellFor(board, key);
  const live = cell.state === "waiting" || cell.state === "working";
  return {
    waiting: live ? cell.waiting : 0,
    working: live ? cell.working : 0,
    done: cell.state === "done",
    late: cell.late,
    toPack: 0,
    toDispatch: 0,
    donePieces: cell.done,
  };
}
