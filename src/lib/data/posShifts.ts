/**
 * Counter shifts (supermarket phase 2, step 4 — SQL 82 `20270619120000_pos_shifts.sql`).
 *
 * Settings → POS → Counter shifts: a cashier opens a shift on this computer's counter with the
 * cash in the drawer, bills on it, and closes it with a cash count. Each POS bill made during
 * the shift carries the shift and the counter (sales.pos_shift_id / pos_counter). The cash
 * expected at the close is worked out the same way as the Cash Tally / Cashier Report.
 *
 * User Rights → a cashier's "Max discount on a POS bill (%)" (stored with their rights) limits
 * the discount they can give at POS.
 */
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows, fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { aggregateCashTallyDrawerFlows, computeExpectedDrawerCash } from "@/utils/cashTallyExpectedDrawer";

// ── Settings (sale_settings.pos_shifts) ─────────────────────────────────────────────────────

export type PosShiftSettings = {
  enabled: boolean;
  /** Counter names, e.g. ["Counter 1", "Counter 2"]. */
  counters: string[];
  /** No bill without an open shift (on by default once shifts are on). */
  requireShift: boolean;
};

export const DEFAULT_COUNTERS = ["Counter 1"];

/** Clean a typed list of counter names: trimmed, no blanks, no repeats (ignoring capitals). */
export function cleanCounterNames(names: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    const name = String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

export function readPosShiftSettings(saleSettings: unknown): PosShiftSettings {
  const raw = ((saleSettings as { pos_shifts?: unknown } | null)?.pos_shifts ?? {}) as Record<string, unknown>;
  const counters = cleanCounterNames(Array.isArray(raw.counters) ? (raw.counters as string[]) : []);
  return {
    enabled: raw.enabled === true,
    counters: counters.length ? counters : DEFAULT_COUNTERS,
    requireShift: raw.require_shift !== false,
  };
}

/** What Settings saves under sale_settings.pos_shifts. */
export function toPosShiftSettingsRow(s: PosShiftSettings) {
  return { enabled: s.enabled, counters: cleanCounterNames(s.counters), require_shift: s.requireShift };
}

// ── This computer's counter (picked once per computer) ─────────────────────────────────────

const counterKey = (orgId: string) => `ezzy-pos-counter:${orgId}`;

export function readDeviceCounter(orgId: string, counters: readonly string[]): string | null {
  try {
    const saved = localStorage.getItem(counterKey(orgId));
    if (!saved) return null;
    // Only a counter still in the shop's list.
    return counters.find((c) => c.toLowerCase() === saved.toLowerCase()) ?? null;
  } catch {
    return null;
  }
}

export function saveDeviceCounter(orgId: string, counter: string): void {
  try {
    localStorage.setItem(counterKey(orgId), counter);
  } catch {
    /* private mode: asked again next time */
  }
}

// ── Cash count ──────────────────────────────────────────────────────────────────────────────

export const DENOMINATIONS = [500, 200, 100, 50, 20, 10] as const;
/** Note count by value, plus "coins" as a rupee amount. */
export type DenominationCount = Partial<Record<(typeof DENOMINATIONS)[number] | "coins", number>>;

export function denominationTotal(d: DenominationCount): number {
  let total = 0;
  for (const v of DENOMINATIONS) total += v * Math.max(0, Math.floor(Number(d[v]) || 0));
  total += Math.max(0, Number(d.coins) || 0);
  return Math.round(total * 100) / 100;
}

// ── Shifts ──────────────────────────────────────────────────────────────────────────────────

export type PosShift = {
  id: string;
  organization_id: string;
  counter_name: string;
  user_id: string;
  cashier_name: string | null;
  status: "open" | "closed";
  opened_at: string;
  opening_cash: number;
  closed_at: string | null;
  closing_cash: number | null;
  expected_cash: number | null;
  difference: number | null;
  totals: ShiftSummary | null;
  denominations: DenominationCount | null;
  notes: string | null;
};

const COLUMNS =
  "id, organization_id, counter_name, user_id, cashier_name, status, opened_at, opening_cash, closed_at, closing_cash, expected_cash, difference, totals, denominations, notes";

const shiftsTable = () => supabase.from("pos_shifts" as never);

type DbError = { code?: string; message?: string; details?: string | null } | null;

export const MISSING_SHIFT_SQL = "Run SQL 82 (Counter shifts) in the database first.";

export function isMissingShiftTable(err: DbError): boolean {
  if (!err) return false;
  if (["42P01", "PGRST205"].includes(String(err.code))) return true;
  const msg = String(err.message || "");
  return /pos_shifts/i.test(msg) && /does not exist|schema cache|not find/i.test(msg);
}

const num = (v: unknown): number | null => (v == null || v === "" ? null : Number(v));

export function toShift(r: Record<string, unknown>): PosShift {
  return {
    id: String(r.id),
    organization_id: String(r.organization_id),
    counter_name: String(r.counter_name ?? ""),
    user_id: String(r.user_id ?? ""),
    cashier_name: (r.cashier_name as string | null) ?? null,
    status: r.status === "closed" ? "closed" : "open",
    opened_at: String(r.opened_at ?? ""),
    opening_cash: Number(r.opening_cash) || 0,
    closed_at: (r.closed_at as string | null) ?? null,
    closing_cash: num(r.closing_cash),
    expected_cash: num(r.expected_cash),
    difference: num(r.difference),
    totals: (r.totals as ShiftSummary | null) ?? null,
    denominations: (r.denominations as DenominationCount | null) ?? null,
    notes: (r.notes as string | null) ?? null,
  };
}

/** The user's open shift; "missing" before SQL 82 is run. */
export async function fetchMyOpenShift(orgId: string, userId: string): Promise<PosShift | null | "missing"> {
  const { data, error } = await shiftsTable()
    .select(COLUMNS)
    .eq("organization_id", orgId)
    .eq("user_id", userId)
    .eq("status", "open")
    .order("opened_at", { ascending: false })
    .limit(1);
  if (error) {
    if (isMissingShiftTable(error)) return "missing";
    throw new Error(error.message || "Could not read the shift");
  }
  const row = ((data ?? []) as unknown as Record<string, unknown>[]).find((r) => r.status === "open" && r.user_id === userId);
  return row ? toShift(row) : null;
}

/** Which cashier has this counter open now (to say so when it is taken). */
export async function fetchOpenShiftOnCounter(orgId: string, counter: string): Promise<PosShift | null> {
  const { data, error } = await shiftsTable()
    .select(COLUMNS)
    .eq("organization_id", orgId)
    .eq("status", "open")
    .eq("counter_name", counter)
    .limit(1);
  if (error) return null;
  const row = ((data ?? []) as unknown as Record<string, unknown>[]).find(
    (r) => r.status === "open" && String(r.counter_name).toLowerCase() === counter.toLowerCase(),
  );
  return row ? toShift(row) : null;
}

/** Words for a refused open (one open shift per counter and per cashier). */
export function openShiftErrorMessage(err: DbError, counter: string): string {
  if (isMissingShiftTable(err)) return MISSING_SHIFT_SQL;
  if (err?.code === "23505") {
    const text = `${err.message || ""} ${err.details || ""}`;
    if (text.includes("pos_shifts_one_open_per_cashier")) return "You already have a shift open. Close it first.";
    return `${counter} already has an open shift. Close it there, or pick another counter.`;
  }
  return err?.message || "Shift not opened";
}

export async function openPosShift(
  orgId: string,
  input: { counter: string; openingCash: number; cashierName: string | null },
): Promise<PosShift> {
  const counter = input.counter.trim();
  if (!counter) throw new Error("Pick the counter");
  const opening = Number(input.openingCash);
  if (!Number.isFinite(opening) || opening < 0) throw new Error("Opening cash must be 0 or more");
  const { data, error } = await shiftsTable()
    .insert({
      organization_id: orgId,
      counter_name: counter,
      opening_cash: Math.round(opening * 100) / 100,
      cashier_name: input.cashierName?.trim() || null,
    } as never)
    .select(COLUMNS)
    .single();
  if (error) throw new Error(openShiftErrorMessage(error, counter));
  return toShift(data as Record<string, unknown>);
}

// ── Shift figures ───────────────────────────────────────────────────────────────────────────

export type ShiftSaleRow = {
  id: string;
  sale_number: string | null;
  sale_type: string | null;
  customer_id: string | null;
  payment_method: string | null;
  payment_status: string | null;
  net_amount: number | null;
  paid_amount: number | null;
  sale_return_adjust: number | null;
  cash_amount: number | null;
  card_amount: number | null;
  upi_amount: number | null;
  refund_amount: number | null;
  is_cancelled: boolean | null;
  pos_shift_id: string | null;
  /** For the cash tally slip (discount and points redeemed in the shift). */
  discount_amount?: number | null;
  flat_discount_amount?: number | null;
  points_redeemed_amount?: number | null;
};

const SALE_COLUMNS =
  "id, sale_number, sale_type, customer_id, payment_method, payment_status, net_amount, paid_amount, sale_return_adjust, cash_amount, card_amount, upi_amount, refund_amount, is_cancelled, pos_shift_id, discount_amount, flat_discount_amount, points_redeemed_amount";

export type ShiftSummary = {
  bills: number;
  /** Bill value of the shift's bills. */
  sales: number;
  cash: number;
  upi: number;
  card: number;
  /** Credit (pay later) bills. */
  credit: number;
  /** Cash in the drawer from the bills (cash taken − cash paid back). */
  cashIn: number;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The shift's bills in figures, by the Cash Tally's rules (held and cancelled bills left out). */
export function summarizeShiftSales(sales: readonly ShiftSaleRow[]): ShiftSummary {
  const live = sales.filter((s) => !s.is_cancelled);
  const flows = aggregateCashTallyDrawerFlows({
    sales: live.map((s) => ({ ...s, sale_type: "pos" })),
    vouchers: [],
    advances: [],
    saleReturns: [],
    advanceRefunds: [],
  });
  const pos = flows.posSales;
  const counted = live.filter((s) => s.payment_status !== "hold" && !String(s.sale_number ?? "").startsWith("Hold/"));
  return {
    bills: counted.length,
    sales: round2(counted.reduce((sum, s) => sum + (Number(s.net_amount) || 0), 0)),
    cash: round2(pos.cash),
    upi: round2(pos.upi),
    card: round2(pos.card),
    credit: round2(pos.credit),
    cashIn: round2(flows.cashIn - flows.cashOut),
  };
}

/** Cash that should be in the drawer: opening + cash from the shift's bills. */
export const expectedShiftCash = (openingCash: number, summary: ShiftSummary) =>
  round2(computeExpectedDrawerCash(openingCash, summary.cashIn, 0));

/** Every bill of one shift. */
export async function fetchShiftSales(orgId: string, shiftId: string): Promise<ShiftSaleRow[]> {
  const rows = await fetchAllRows<ShiftSaleRow>(
    () =>
      supabase
        .from("sales")
        .select(SALE_COLUMNS)
        .eq("organization_id", orgId)
        .eq("pos_shift_id" as never, shiftId)
        .is("deleted_at", null)
        .order("id") as never,
  );
  return rows.filter((r) => r.pos_shift_id === shiftId);
}

/** Bills of many shifts (Shift Report), read in id batches. */
export async function fetchSalesOfShifts(orgId: string, shiftIds: readonly string[]): Promise<Map<string, ShiftSaleRow[]>> {
  const out = new Map<string, ShiftSaleRow[]>();
  if (shiftIds.length === 0) return out;
  const rows = await fetchInIdBatches<ShiftSaleRow>(shiftIds, (ids) =>
    supabase
      .from("sales")
      .select(SALE_COLUMNS)
      .eq("organization_id", orgId)
      .in("pos_shift_id" as never, ids as never)
      .is("deleted_at", null)
      .order("id") as never,
  );
  for (const r of rows) {
    if (!r.pos_shift_id) continue;
    const list = out.get(r.pos_shift_id) ?? [];
    list.push(r);
    out.set(r.pos_shift_id, list);
  }
  return out;
}

export async function closePosShift(
  orgId: string,
  shift: Pick<PosShift, "id" | "opening_cash">,
  input: { denominations: DenominationCount; closingCash: number; summary: ShiftSummary; notes: string | null },
): Promise<PosShift> {
  const closing = Number(input.closingCash);
  if (!Number.isFinite(closing) || closing < 0) throw new Error("Counted cash must be 0 or more");
  const { data, error } = await shiftsTable()
    .update({
      status: "closed",
      closing_cash: round2(closing),
      expected_cash: expectedShiftCash(shift.opening_cash, input.summary),
      totals: input.summary,
      denominations: input.denominations,
      notes: input.notes?.trim() || null,
    } as never)
    .eq("id", shift.id)
    .eq("organization_id", orgId)
    .select(COLUMNS)
    .single();
  if (error) {
    if (isMissingShiftTable(error)) throw new Error(MISSING_SHIFT_SQL);
    throw new Error(error.message || "Shift not closed");
  }
  return toShift(data as Record<string, unknown>);
}

/** Shifts opened from `fromIso` to `toIso` (newest first), and every shift still open. */
export async function fetchShiftsForReport(orgId: string, fromIso: string, toIso: string): Promise<PosShift[] | null> {
  try {
    const rows = await fetchAllRows<Record<string, unknown>>(
      () =>
        shiftsTable()
          .select(COLUMNS)
          .eq("organization_id", orgId)
          .or(`status.eq.open,and(opened_at.gte.${fromIso},opened_at.lte.${toIso})`)
          .order("opened_at", { ascending: false })
          .order("id") as never,
    );
    return rows
      .map(toShift)
      .filter((s) => s.status === "open" || (s.opened_at >= fromIso && s.opened_at <= toIso));
  } catch (e) {
    if (isMissingShiftTable(e as DbError)) return null;
    throw new Error((e as { message?: string })?.message || "Could not load shifts");
  }
}

export type ShiftGroupTotal = {
  key: string;
  shifts: number;
  bills: number;
  sales: number;
  cash: number;
  upi: number;
  card: number;
  credit: number;
  /** Closed shifts only: counted − expected (minus = short). */
  difference: number;
};

/** Totals per cashier or per counter for the report. */
export function groupShiftTotals(
  rows: ReadonlyArray<{ shift: PosShift; summary: ShiftSummary }>,
  by: "cashier" | "counter",
): ShiftGroupTotal[] {
  const map = new Map<string, ShiftGroupTotal>();
  for (const { shift, summary } of rows) {
    const key = by === "counter" ? shift.counter_name : shift.cashier_name || "Cashier";
    const g = map.get(key) ?? { key, shifts: 0, bills: 0, sales: 0, cash: 0, upi: 0, card: 0, credit: 0, difference: 0 };
    g.shifts += 1;
    g.bills += summary.bills;
    g.sales = round2(g.sales + summary.sales);
    g.cash = round2(g.cash + summary.cash);
    g.upi = round2(g.upi + summary.upi);
    g.card = round2(g.card + summary.card);
    g.credit = round2(g.credit + summary.credit);
    if (shift.status === "closed" && shift.difference != null) g.difference = round2(g.difference + shift.difference);
    map.set(key, g);
  }
  return [...map.values()].sort((a, b) => b.sales - a.sales || a.key.localeCompare(b.key));
}

// ── Discount limit per cashier (User Rights) ───────────────────────────────────────────────

/** The user's "Max discount on a POS bill (%)"; null = no limit. */
export function readPosDiscountLimit(permissions: unknown): number | null {
  const v = (permissions as { limits?: { pos_discount_percent?: unknown } } | null)?.limits?.pos_discount_percent;
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n < 100 ? n : null;
}

export type DiscountLine = { mrp: number; quantity: number; discountPercent?: number | null; discountAmount?: number | null };

/**
 * The discount the cashier gave: % and ₹ discounts typed on lines, plus the bill's flat
 * discount, against the bill at MRP. A price below MRP set on the item is not the cashier's.
 */
export function cashierDiscount(lines: readonly DiscountLine[], flatDiscountAmount: number) {
  let base = 0;
  let given = 0;
  let worstLine = 0;
  for (const l of lines) {
    const lineBase = Math.max(0, Number(l.mrp) || 0) * Math.max(0, Number(l.quantity) || 0);
    const lineGiven = (lineBase * Math.max(0, Number(l.discountPercent) || 0)) / 100 + Math.max(0, Number(l.discountAmount) || 0);
    base += lineBase;
    given += lineGiven;
    if (lineBase > 0) worstLine = Math.max(worstLine, (lineGiven / lineBase) * 100);
  }
  given += Math.max(0, Number(flatDiscountAmount) || 0);
  const percent = base > 0 ? (given / base) * 100 : 0;
  return { amount: round2(given), percent: Math.round(percent * 100) / 100, worstLinePercent: Math.round(worstLine * 100) / 100 };
}

/** Why the bill can't be saved by this cashier, or null when the discount is within the limit. */
export function discountLimitProblem(lines: readonly DiscountLine[], flatDiscountAmount: number, limit: number | null): string | null {
  if (limit == null) return null;
  const d = cashierDiscount(lines, flatDiscountAmount);
  // Paise rounding is not a breach.
  const over = (p: number) => p > limit + 0.01;
  if (over(d.percent)) return `Discount on this bill is ${d.percent}% (your limit is ${limit}%). Ask a manager to bill it.`;
  if (over(d.worstLinePercent)) return `One item has ${d.worstLinePercent}% off (your limit is ${limit}%). Ask a manager to bill it.`;
  return null;
}
