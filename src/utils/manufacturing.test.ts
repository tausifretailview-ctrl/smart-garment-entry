import { describe, expect, it } from "vitest";
import {
  allowedMfgProcesses,
  boardCellFor,
  computeDesignStandardCost,
  computeLotBoard,
  computeLotCost,
  computeLotFlow,
  computeLotJourney,
  DEFAULT_MANUFACTURER_ERP,
  DEFAULT_MFG_STAGES,
  hasAnyMfgProcess,
  jobCardRemaining,
  mfgProcessAccessToJson,
  mfgProcessOptions,
  parseMfgProcessAccess,
  piecesFromMeters,
  staffProcessBucket,
  resolveManufacturerERP,
  type LotJobCard,
} from "./manufacturing";

describe("resolveManufacturerERP", () => {
  it("stays off unless Platform Admin enabled the feature and the shop switched it on", () => {
    expect(resolveManufacturerERP(false, { enabled: true }).enabled).toBe(false);
    expect(resolveManufacturerERP(true, { enabled: false }).enabled).toBe(false);
    expect(resolveManufacturerERP(true, null)).toEqual(DEFAULT_MANUFACTURER_ERP);
    expect(resolveManufacturerERP(true, { enabled: true }).enabled).toBe(true);
  });

  it("keeps saved choices and falls back on bad values", () => {
    expect(
      resolveManufacturerERP(true, {
        enabled: true,
        allowed_wastage_percent: 8,
        over_issue_action: "block",
        end_bits_default: "stock",
      }),
    ).toEqual({ enabled: true, allowed_wastage_percent: 8, over_issue_action: "block", end_bits_default: "stock" });
    const bad = resolveManufacturerERP(true, { enabled: true, allowed_wastage_percent: 150 });
    expect(bad.allowed_wastage_percent).toBe(5);
    expect(bad.over_issue_action).toBe("warn");
    expect(bad.end_bits_default).toBe("wastage");
  });
});

describe("DEFAULT_MFG_STAGES", () => {
  it("lists the user's stages in order, without Product ready", () => {
    expect(DEFAULT_MFG_STAGES.map((s) => s.name)).toEqual([
      "Cutting",
      "Polishing",
      "Colouring",
      "Master Sheet Ready",
      "Button & Other Work",
      "Ironing",
    ]);
  });
});

describe("computeDesignStandardCost", () => {
  it("adds fabric with wastage, trims, stage rates and overhead", () => {
    const cost = computeDesignStandardCost(
      [
        { material_type: "fabric", qty_per_piece: 1.45, wastage_percent: 5, unit_price: 110 },
        { material_type: "trim", qty_per_piece: 8, wastage_percent: 0, unit_price: 1.5 },
      ],
      [12, 8, 10, 5, 6, 4],
      5,
    );
    // 1.45 x 1.05 = 1.5225 m x 110 = 167.475
    expect(cost.fabric_meters).toBe(1.523);
    expect(cost.fabric).toBe(167.48);
    expect(cost.trims).toBe(12);
    expect(cost.labour).toBe(45);
    expect(cost.overhead).toBe(5);
    expect(cost.total).toBe(229.48);
  });

  it("ignores empty, negative or bad numbers", () => {
    const cost = computeDesignStandardCost(
      [{ material_type: "fabric", qty_per_piece: Number.NaN, wastage_percent: -3, unit_price: 100 }],
      [-5, Number.NaN],
      -1,
    );
    expect(cost.total).toBe(0);
  });
});

describe("piecesFromMeters", () => {
  it("rounds down to whole pieces", () => {
    expect(piecesFromMeters(100, 1.5225)).toBe(65);
    expect(piecesFromMeters(3, 1.5)).toBe(2);
    expect(piecesFromMeters(100, 0)).toBe(0);
  });
});

describe("computeLotFlow", () => {
  const card = (stage_id: string, sent: number, receipts: [number, number, number][], extra: Partial<LotJobCard> = {}): LotJobCard => ({
    stage_id,
    sent_qty: sent,
    rate: 10,
    status: "open",
    closed_short_qty: 0,
    receipts: receipts.map(([good_qty, rejected_qty, wasted_qty]) => ({ good_qty, rejected_qty, wasted_qty })),
    ...extra,
  });

  it("passes good pieces from one stage to the next", () => {
    const flow = computeLotFlow(
      ["polish", "colour"],
      100,
      [
        card("polish", 60, [[58, 2, 0]], { status: "closed" }),
        card("polish", 40, [[30, 0, 0]]),
        card("colour", 50, [[45, 1, 1]]),
      ],
      20,
    );
    expect(flow.stages[0]).toMatchObject({ input: 100, sent: 100, good: 88, rejected: 2, pending: 10, available: 0 });
    expect(flow.stages[1]).toMatchObject({ input: 88, sent: 50, good: 45, rejected: 1, wasted: 1, pending: 3, available: 38 });
    expect(flow.output).toBe(45);
    expect(flow.readyForStock).toBe(25);
  });

  it("counts pieces on cards closed short as missing, not pending", () => {
    const flow = computeLotFlow(["iron"], 10, [card("iron", 10, [[8, 0, 0]], { status: "closed", closed_short_qty: 2 })], 0);
    expect(flow.stages[0]).toMatchObject({ good: 8, missing: 2, pending: 0 });
  });

  it("with no stages, cut pieces are ready for stock", () => {
    expect(computeLotFlow([], 30, [], 10)).toEqual({ stages: [], output: 30, readyForStock: 20 });
  });
});

describe("jobCardRemaining", () => {
  it("never goes below zero", () => {
    expect(jobCardRemaining({ sent_qty: 5, closed_short_qty: 0, receipts: [{ good_qty: 6, rejected_qty: 0, wasted_qty: 0 }] })).toBe(0);
    expect(jobCardRemaining({ sent_qty: 5, closed_short_qty: 1, receipts: [{ good_qty: 2, rejected_qty: 1, wasted_qty: 0 }] })).toBe(1);
  });
});

describe("computeLotCost", () => {
  it("adds fabric (minus leftover put back), trims, cutting, labour and overhead, shared by good pieces", () => {
    const cost = computeLotCost({
      rolls: [
        { issued_meters: 100, leftover_meters: 4, leftover_action: "stock", pur_price: 110 },
        { issued_meters: 52, leftover_meters: 2, leftover_action: "wastage", pur_price: 110 },
      ],
      trimsPerPiece: 12,
      cutTotal: 100,
      cuttingRate: 5,
      cards: [
        { stage_id: "a", sent_qty: 100, rate: 8, status: "closed", closed_short_qty: 0, receipts: [{ good_qty: 98, rejected_qty: 2, wasted_qty: 0 }] },
        { stage_id: "b", sent_qty: 98, rate: 10, status: "closed", closed_short_qty: 0, receipts: [{ good_qty: 96, rejected_qty: 2, wasted_qty: 0 }] },
      ],
      overheadPerPiece: 5,
      goodPieces: 96,
    });
    // fabric: (96 + 52) m × 110
    expect(cost.fabric_meters).toBe(148);
    expect(cost.fabric).toBe(16280);
    expect(cost.trims).toBe(1200);
    expect(cost.cutting).toBe(500);
    expect(cost.labour).toBe(98 * 8 + 96 * 10);
    expect(cost.overhead).toBe(480);
    expect(cost.total).toBe(16280 + 1200 + 500 + 1744 + 480);
    expect(cost.per_piece).toBe(Math.round(((16280 + 1200 + 500 + 1744 + 480) / 96) * 100) / 100);
  });

  it("returns 0 per piece when nothing is good yet", () => {
    expect(computeLotCost({ rolls: [], trimsPerPiece: 0, cutTotal: 0, cuttingRate: 0, cards: [], overheadPerPiece: 0, goodPieces: 0 }).per_piece).toBe(0);
  });
});

describe("computeLotJourney", () => {
  const card = (stage_id: string, sent: number, good: number, status: "open" | "closed") => ({
    stage_id,
    sent_qty: sent,
    rate: 0,
    status,
    closed_short_qty: 0,
    receipts: good ? [{ good_qty: good, rejected_qty: 0, wasted_qty: 0 }] : [],
  });

  it("shows a lot with fabric issued but cutting not saved", () => {
    const flow = computeLotFlow(["st"], 0, [], 0);
    const steps = computeLotJourney({ status: "open", issuedMeters: 84, cutTotal: 0, flow, finishedTotal: 0, packedTotal: 0 });
    expect(steps.map((s) => [s.key, s.state])).toEqual([
      ["fabric", "active"],
      ["cutting", "active"],
      ["stage:st", "todo"],
      ["finished", "todo"],
      ["packing", "todo"],
    ]);
  });

  it("marks every step done for a finished, fully packed lot", () => {
    const cards = [card("a", 40, 39, "closed"), card("b", 39, 39, "closed")];
    const flow = computeLotFlow(["a", "b"], 40, cards, 39);
    const steps = computeLotJourney({ status: "finished", issuedMeters: 95, cutTotal: 40, flow, finishedTotal: 39, packedTotal: 39 });
    expect(steps.every((s) => s.state === "done")).toBe(true);
    expect(steps.find((s) => s.key === "stage:a")).toMatchObject({ value: 39, of: 40 });
  });

  it("keeps a stage active while pieces are still with the worker", () => {
    const cards = [card("a", 30, 30, "closed"), card("b", 30, 18, "open")];
    const flow = computeLotFlow(["a", "b"], 30, cards, 18);
    const steps = computeLotJourney({ status: "cut", issuedMeters: 96, cutTotal: 30, flow, finishedTotal: 18, packedTotal: 18 });
    expect(steps.find((s) => s.key === "stage:a")?.state).toBe("done");
    expect(steps.find((s) => s.key === "stage:b")?.state).toBe("active");
    expect(steps.find((s) => s.key === "finished")?.state).toBe("active");
    expect(steps.find((s) => s.key === "packing")?.state).toBe("active");
  });
});

describe("process logins", () => {
  const stages = [
    { id: "cut", name: "Cutting", sequence: 0, is_cutting: true, active: true },
    { id: "pol", name: "Polishing", sequence: 2, is_cutting: false, active: true },
    { id: "sti", name: "Stitching", sequence: 1, is_cutting: false, active: true },
    { id: "old", name: "Old stage", sequence: 3, is_cutting: false, active: false },
  ];

  it("reads the saved processes and treats anything odd as no access", () => {
    expect(parseMfgProcessAccess({ cutting: true, stages: ["sti", "sti", 5, ""], packing: "yes" })).toEqual({
      cutting: true, stages: ["sti"], finish: false, packing: false, appOnly: true,
    });
    expect(parseMfgProcessAccess({ packing: true, only: false }).appOnly).toBe(false);
    const saved = mfgProcessAccessToJson({ cutting: true, stages: ["a", "a"], finish: false, packing: true, appOnly: false });
    expect(saved).toEqual({ cutting: true, stages: ["a"], finish: false, packing: true, only: false });
    expect(parseMfgProcessAccess(saved)).toEqual({ cutting: true, stages: ["a"], finish: false, packing: true, appOnly: false });
    expect(hasAnyMfgProcess(parseMfgProcessAccess(null))).toBe(false);
    expect(hasAnyMfgProcess(parseMfgProcessAccess(["cutting"]))).toBe(false);
    expect(hasAnyMfgProcess(parseMfgProcessAccess({ stages: ["pol"] }))).toBe(true);
  });

  it("lists a shop's processes in working order, without the cutting row or switched-off stages", () => {
    const options = mfgProcessOptions(stages);
    expect(options.map((o) => o.key)).toEqual(["cutting", "stage:sti", "stage:pol", "finish", "packing"]);
    const mine = allowedMfgProcesses(options, { cutting: false, stages: ["pol"], finish: false, packing: true, appOnly: true });
    expect(mine.map((o) => o.label)).toEqual(["Polishing", "Packing & dispatch"]);
  });
});

describe("computeLotBoard", () => {
  const card = (stage_id: string, sent: number, good: number, status: "open" | "closed", due?: string) => ({
    stage_id, sent_qty: sent, rate: 0, status, closed_short_qty: 0, due_date: due ?? null,
    receipts: good ? [{ good_qty: good, rejected_qty: 0, wasted_qty: 0 }] : [],
  });
  const base = { stageIds: ["sti", "pol"], plannedTotal: 30, cutTotal: 30, finishedTotal: 0, packedTotal: 0, dispatchedTotal: 0, today: "2026-12-13" };

  it("a new lot waits at cutting and nothing else has started", () => {
    const b = computeLotBoard({ ...base, status: "open", cutTotal: 0, cards: [] });
    expect(b.cutting).toMatchObject({ state: "waiting", waiting: 30 });
    expect(b.stages.sti.state).toBe("todo");
    expect(b.finish.state).toBe("todo");
    expect(b.packing.state).toBe("todo");
  });

  it("cut pieces wait at the first stage; the next stage has nothing yet", () => {
    const b = computeLotBoard({ ...base, status: "cut", cards: [] });
    expect(b.cutting).toMatchObject({ state: "done", done: 30 });
    expect(b.stages.sti).toMatchObject({ state: "waiting", waiting: 30 });
    expect(b.stages.pol.state).toBe("todo");
  });

  it("pieces with a worker are in work, late when past the due date, and the good ones wait at the next stage", () => {
    const b = computeLotBoard({ ...base, status: "cut", cards: [card("sti", 30, 18, "open", "2026-12-10")] });
    expect(b.stages.sti).toMatchObject({ state: "working", working: 12, done: 18, late: true });
    expect(b.stages.pol).toMatchObject({ state: "waiting", waiting: 18, late: false });
    expect(boardCellFor(b, "stage:pol").waiting).toBe(18);
    expect(boardCellFor(b, "stage:other").state).toBe("na");
  });

  it("a stage that finished what it got is still in work while more can arrive", () => {
    const b = computeLotBoard({
      ...base, status: "cut",
      cards: [card("sti", 30, 18, "open"), card("pol", 18, 18, "closed")],
    });
    expect(b.stages.pol).toMatchObject({ state: "working", waiting: 0, working: 0, done: 18 });
    expect(b.finish).toMatchObject({ state: "waiting", waiting: 18 });
  });

  it("ready stock, packing and dispatch follow the pieces", () => {
    const cards = [card("sti", 30, 30, "closed"), card("pol", 30, 30, "closed")];
    const b = computeLotBoard({ ...base, status: "cut", cards, finishedTotal: 30, packedTotal: 20, dispatchedTotal: 10 });
    expect(b.stages.pol.state).toBe("done");
    expect(b.finish).toMatchObject({ state: "working", done: 30 });
    expect(b.packing).toMatchObject({ state: "waiting", waiting: 10, done: 20 });
    expect(b.dispatch).toMatchObject({ state: "waiting", waiting: 10, done: 10 });
    const done = computeLotBoard({ ...base, status: "finished", cards: [], finishedTotal: 30, packedTotal: 30, dispatchedTotal: 30 });
    expect([done.cutting.state, done.stages.sti.state, done.finish.state, done.packing.state, done.dispatch.state])
      .toEqual(["done", "done", "done", "done", "done"]);
  });

  it("a cancelled lot uses no process", () => {
    const b = computeLotBoard({ ...base, status: "cancelled", cards: [] });
    expect([b.cutting.state, b.stages.sti.state, b.finish.state, b.packing.state, b.dispatch.state]).toEqual(["na", "na", "na", "na", "na"]);
  });
});

describe("staffProcessBucket", () => {
  const card = (stage_id: string, sent: number, good: number, status: "open" | "closed") => ({
    stage_id, sent_qty: sent, rate: 0, status, closed_short_qty: 0, due_date: "2026-12-01",
    receipts: good ? [{ good_qty: good, rejected_qty: 0, wasted_qty: 0 }] : [],
  });
  const base = { stageIds: ["sti", "pol"], plannedTotal: 30, cutTotal: 30, finishedTotal: 0, packedTotal: 0, dispatchedTotal: 0, today: "2026-12-13" };

  it("a stage login sees pieces waiting and pieces with workers, late cards marked", () => {
    const b = computeLotBoard({ ...base, status: "cut", cards: [card("sti", 20, 8, "open")] });
    expect(staffProcessBucket(b, "stage:sti")).toMatchObject({ waiting: 10, working: 12, done: false, late: true, donePieces: 8 });
    expect(staffProcessBucket(b, "stage:pol")).toMatchObject({ waiting: 8, working: 0, done: false });
    expect(staffProcessBucket(b, "cutting")).toMatchObject({ waiting: 0, done: true });
    expect(staffProcessBucket(b, "stage:not-in-lot")).toMatchObject({ waiting: 0, working: 0, done: false });
  });

  it("cutting waits on a new lot; nothing waits before cutting is saved", () => {
    const b = computeLotBoard({ ...base, status: "open", cutTotal: 0, cards: [] });
    expect(staffProcessBucket(b, "cutting")).toMatchObject({ waiting: 30, done: false });
    expect(staffProcessBucket(b, "stage:sti").waiting).toBe(0);
    expect(staffProcessBucket(b, "finish").waiting).toBe(0);
  });

  it("the warehouse login gets pieces to pack and packed pieces to dispatch", () => {
    const cards = [card("sti", 30, 30, "closed"), card("pol", 30, 30, "closed")];
    const b = computeLotBoard({ ...base, status: "finished", cards, finishedTotal: 30, packedTotal: 20, dispatchedTotal: 5 });
    expect(staffProcessBucket(b, "packing")).toMatchObject({ waiting: 25, toPack: 10, toDispatch: 15, done: false });
    const done = computeLotBoard({ ...base, status: "finished", cards, finishedTotal: 30, packedTotal: 30, dispatchedTotal: 30 });
    expect(staffProcessBucket(done, "packing")).toMatchObject({ waiting: 0, done: true, donePieces: 30 });
    expect(staffProcessBucket(done, "finish")).toMatchObject({ waiting: 0, done: true });
  });
});
