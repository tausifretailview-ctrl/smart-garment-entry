/**
 * Calendar - Planner (Nov 2026, SQL 80 `20270617120000_planner_entries.sql`): work entries on
 * dates — tasks, payment collections, cheque deposits, supplier payments and other notes — with
 * the employees they are for. A pending entry on or before today shows red until it is done.
 * Phase 1 is a reminder only: nothing here posts to the accounts.
 */
import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { addDays, addMonths, differenceInCalendarDays, endOfMonth, format, parseISO, startOfMonth } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/data/fetchInIdBatches";

export type PlannerType = "task" | "collection" | "cheque" | "supplier_payment" | "other";
export type PlannerStatus = "pending" | "done" | "cancelled";
export type ChequeStatus = "received" | "deposited" | "cleared" | "bounced";
export type PlannerPriority = "normal" | "high";
/** Phase 3 (SQL 81): how an entry repeats. */
export type RepeatUnit = "day" | "week" | "month" | "year";
const REPEAT_UNIT_IDS: readonly RepeatUnit[] = ["day", "week", "month", "year"];

export const PLANNER_TYPES: ReadonlyArray<{ id: PlannerType; label: string; short: string; chip: string; dot: string }> = [
  { id: "task", label: "Task", short: "Task", chip: "bg-blue-50 text-blue-800 border-blue-200", dot: "bg-blue-500" },
  { id: "collection", label: "Payment collection", short: "Collection", chip: "bg-emerald-50 text-emerald-800 border-emerald-200", dot: "bg-emerald-500" },
  { id: "cheque", label: "Cheque deposit", short: "Cheque", chip: "bg-violet-50 text-violet-800 border-violet-200", dot: "bg-violet-500" },
  { id: "supplier_payment", label: "Supplier payment", short: "Supplier pay", chip: "bg-amber-50 text-amber-800 border-amber-200", dot: "bg-amber-500" },
  { id: "other", label: "Other", short: "Other", chip: "bg-slate-50 text-slate-700 border-slate-200", dot: "bg-slate-400" },
];

export const CHEQUE_STATUSES: ReadonlyArray<{ id: ChequeStatus; label: string }> = [
  { id: "received", label: "Received" },
  { id: "deposited", label: "Deposited" },
  { id: "cleared", label: "Cleared" },
  { id: "bounced", label: "Bounced" },
];

export const plannerTypeInfo = (t: PlannerType) => PLANNER_TYPES.find((x) => x.id === t) ?? PLANNER_TYPES[4];

export type PlannerEntry = {
  id: string;
  organization_id: string;
  entry_date: string;
  entry_time: string | null;
  entry_type: PlannerType;
  title: string;
  notes: string | null;
  customer_id: string | null;
  supplier_id: string | null;
  party_name: string | null;
  amount: number | null;
  cheque_number: string | null;
  bank_name: string | null;
  cheque_status: ChequeStatus | null;
  priority: PlannerPriority;
  status: PlannerStatus;
  assigned_employee_ids: string[];
  done_at: string | null;
  created_at: string;
  /** Phase 3 (SQL 81): null = does not repeat. */
  repeat_unit: RepeatUnit | null;
  repeat_every: number;
  repeat_until: string | null;
  repeat_anchor: string | null;
  series_id: string | null;
  /** A later date of a repeat, worked out on the screen (not a row yet): shown faded. */
  projected?: boolean;
};

/** What the entry form saves. */
export type PlannerEntryInput = {
  entry_date: string;
  entry_time: string | null;
  entry_type: PlannerType;
  title: string;
  notes: string | null;
  customer_id: string | null;
  supplier_id: string | null;
  party_name: string | null;
  amount: number | null;
  cheque_number: string | null;
  bank_name: string | null;
  cheque_status: ChequeStatus | null;
  priority: PlannerPriority;
  status: PlannerStatus;
  assigned_employee_ids: string[];
  repeat_unit: RepeatUnit | null;
  repeat_every: number;
  repeat_until: string | null;
};

/** Today as yyyy-MM-dd in the device's time zone (the shop's day). */
export const todayIso = (now: Date = new Date()) => format(now, "yyyy-MM-dd");

/** Pending and its day has come (today) or passed: shown red until done. A repeat's later date is never red. */
export const isRedEntry = (e: Pick<PlannerEntry, "status" | "entry_date" | "projected">, today: string) =>
  !e.projected && e.status === "pending" && e.entry_date <= today;

export const isOverdueEntry = (e: Pick<PlannerEntry, "status" | "entry_date" | "projected">, today: string) =>
  !e.projected && e.status === "pending" && e.entry_date < today;

/** A cheque's own status decides done / pending: cleared is done; bounced stays pending (follow up). */
export function statusForCheque(cs: ChequeStatus | null, current: PlannerStatus): PlannerStatus {
  if (current === "cancelled") return current;
  if (cs === "cleared") return "done";
  return "pending";
}

/** A short label for the entry's state, e.g. "Overdue", "Due today", "Done", "Bounced". */
export function entryStateLabel(e: Pick<PlannerEntry, "status" | "entry_date" | "entry_type" | "cheque_status">, today: string): string {
  if (e.status === "done") return e.entry_type === "cheque" && e.cheque_status === "cleared" ? "Cleared" : "Done";
  if (e.status === "cancelled") return "Cancelled";
  if (e.entry_type === "cheque" && e.cheque_status === "bounced") return "Bounced";
  if (e.entry_date < today) return "Overdue";
  if (e.entry_date === today) return "Due today";
  if (e.entry_type === "cheque" && e.cheque_status === "deposited") return "Deposited";
  return "Pending";
}

export type GridDay = { iso: string; day: number; inMonth: boolean };

/** Weeks Monday → Sunday covering the month (like a printed calendar). */
export function monthGrid(year: number, month0: number): GridDay[][] {
  const first = startOfMonth(new Date(year, month0, 1));
  const last = endOfMonth(first);
  const lead = (first.getDay() + 6) % 7; // Monday = 0
  let d = addDays(first, -lead);
  const weeks: GridDay[][] = [];
  while (weeks.length === 0 || d <= last) {
    const week: GridDay[] = [];
    for (let i = 0; i < 7; i += 1) {
      week.push({ iso: format(d, "yyyy-MM-dd"), day: d.getDate(), inMonth: d.getMonth() === month0 });
      d = addDays(d, 1);
    }
    weeks.push(week);
  }
  return weeks;
}

/** Entries of each date: red (pending, due) first, then pending, then by time; done last. */
export function groupByDate(entries: readonly PlannerEntry[], today: string): Map<string, PlannerEntry[]> {
  const rank = (e: PlannerEntry) =>
    e.projected ? 2 : e.status === "pending" ? (e.entry_date <= today ? 0 : 1) : e.status === "done" ? 3 : 4;
  const out = new Map<string, PlannerEntry[]>();
  for (const e of entries) {
    const list = out.get(e.entry_date) ?? [];
    list.push(e);
    out.set(e.entry_date, list);
  }
  for (const list of out.values()) {
    list.sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (a.priority === "high" ? 0 : 1) - (b.priority === "high" ? 0 : 1) ||
        String(a.entry_time ?? "99").localeCompare(String(b.entry_time ?? "99")) ||
        a.created_at.localeCompare(b.created_at),
    );
  }
  return out;
}

export type PlannerFilter = {
  type?: PlannerType | "all";
  /** Only entries tagged with this employee. */
  employeeId?: string | null;
  status?: "all" | "pending" | "done";
};

export function filterEntries(entries: readonly PlannerEntry[], f: PlannerFilter): PlannerEntry[] {
  return entries.filter(
    (e) =>
      (!f.type || f.type === "all" || e.entry_type === f.type) &&
      (!f.employeeId || e.assigned_employee_ids.includes(f.employeeId)) &&
      (!f.status || f.status === "all" || (f.status === "pending" ? e.status === "pending" : e.status === "done")),
  );
}

export type PlannerSummary = { dueToday: number; overdue: number; collectionAmount: number; chequesToDeposit: number };

/** Top cards: today's and overdue pending entries, collections still to get, cheques not yet deposited. */
export function summarize(entries: readonly PlannerEntry[], today: string): PlannerSummary {
  const s: PlannerSummary = { dueToday: 0, overdue: 0, collectionAmount: 0, chequesToDeposit: 0 };
  for (const e of entries) {
    if (e.status !== "pending" || e.projected) continue;
    if (e.entry_date === today) s.dueToday += 1;
    if (e.entry_date < today) s.overdue += 1;
    if (e.entry_type === "collection") s.collectionAmount += Number(e.amount) || 0;
    if (e.entry_type === "cheque" && (e.cheque_status ?? "received") === "received") s.chequesToDeposit += 1;
  }
  return s;
}

/** Form checks; returns the problem, or null when the entry can be saved. */
export function validateEntry(input: PlannerEntryInput): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.entry_date)) return "Pick a date";
  if (!input.title.trim()) return "Write what is to be done";
  if (input.amount != null && (!Number.isFinite(input.amount) || input.amount < 0)) return "Amount must be 0 or more";
  if (input.repeat_unit) {
    const every = Number(input.repeat_every);
    if (!Number.isInteger(every) || every < 1 || every > 99) return "Repeat every 1 to 99";
    if (input.repeat_until && input.repeat_until < input.entry_date) return "Repeat until must be on or after the date";
  }
  return null;
}

/** A title from the type and party when none is typed: "Collect payment – Ramesh Traders". */
export function defaultTitle(type: PlannerType, party: string | null): string {
  const p = party?.trim();
  const base =
    type === "collection" ? "Collect payment" :
    type === "cheque" ? "Deposit cheque" :
    type === "supplier_payment" ? "Pay supplier" :
    "";
  return base && p ? `${base} – ${p}` : base;
}

// ── Database ─────────────────────────────────────────────────────────────────────────────

type DbError = { code?: string; message?: string } | null;

export function isMissingPlannerTable(err: DbError): boolean {
  if (!err) return false;
  if (["42P01", "PGRST205"].includes(String(err.code))) return true;
  return /planner_entries/i.test(String(err.message || "")) && /does not exist|schema cache|not find/i.test(String(err.message || ""));
}

const MISSING_SQL = "Run SQL 80 (Calendar - Planner) in the database first.";
const MISSING_REPEAT_SQL = "Run SQL 81 (Planner repeating entries) in the database first.";

const COLUMNS =
  "id, organization_id, entry_date, entry_time, entry_type, title, notes, customer_id, supplier_id, party_name, amount, cheque_number, bank_name, cheque_status, priority, status, assigned_employee_ids, done_at, created_at";
const REPEAT_COLUMNS = "repeat_unit, repeat_every, repeat_until, repeat_anchor, series_id";

/** SQL 81 adds the repeat columns: until it is run the planner works as before, without repeats. */
export function isMissingRepeatColumns(err: DbError): boolean {
  if (!err) return false;
  const msg = String(err.message || "");
  if (!/repeat_(unit|every|until|anchor)|series_id/i.test(msg)) return false;
  return ["42703", "PGRST204"].includes(String(err.code)) || /does not exist|schema cache|could not find/i.test(msg);
}

/** null = not known yet (try with repeats), false = SQL 81 not run. */
let repeatColumns: boolean | null = null;
/** The repeat options in the form are on unless the database is known to be without SQL 81. */
export const isPlannerRepeatReady = () => repeatColumns !== false;
/** Tests only. */
export const resetPlannerRepeatSupport = () => {
  repeatColumns = null;
};
const selectColumns = () => (repeatColumns === false ? COLUMNS : `${COLUMNS}, ${REPEAT_COLUMNS}`);

/** Entry rows for a query; asks again without the repeat columns when SQL 81 is not run. */
async function selectEntries(build: (columns: string) => unknown): Promise<PlannerEntry[]> {
  const withRepeat = repeatColumns !== false;
  try {
    const rows = await fetchAllRows<Record<string, unknown>>(() => build(selectColumns()) as never);
    if (withRepeat) repeatColumns = true;
    return rows.map(toEntry);
  } catch (e) {
    if (withRepeat && isMissingRepeatColumns(e as DbError)) {
      repeatColumns = false;
      return selectEntries(build);
    }
    throw e;
  }
}

const table = () => supabase.from("planner_entries" as never);

function toEntry(r: Record<string, unknown>): PlannerEntry {
  return {
    id: String(r.id),
    organization_id: String(r.organization_id),
    entry_date: String(r.entry_date ?? "").slice(0, 10),
    entry_time: r.entry_time ? String(r.entry_time).slice(0, 5) : null,
    entry_type: (r.entry_type as PlannerType) ?? "task",
    title: String(r.title ?? ""),
    notes: (r.notes as string | null) ?? null,
    customer_id: (r.customer_id as string | null) ?? null,
    supplier_id: (r.supplier_id as string | null) ?? null,
    party_name: (r.party_name as string | null) ?? null,
    amount: r.amount == null ? null : Number(r.amount),
    cheque_number: (r.cheque_number as string | null) ?? null,
    bank_name: (r.bank_name as string | null) ?? null,
    cheque_status: (r.cheque_status as ChequeStatus | null) ?? null,
    priority: r.priority === "high" ? "high" : "normal",
    status: (r.status as PlannerStatus) ?? "pending",
    assigned_employee_ids: Array.isArray(r.assigned_employee_ids) ? (r.assigned_employee_ids as unknown[]).map(String) : [],
    done_at: (r.done_at as string | null) ?? null,
    created_at: String(r.created_at ?? ""),
    repeat_unit: REPEAT_UNIT_IDS.includes(r.repeat_unit as RepeatUnit) ? (r.repeat_unit as RepeatUnit) : null,
    repeat_every: Math.max(1, Number(r.repeat_every) || 1),
    repeat_until: r.repeat_until ? String(r.repeat_until).slice(0, 10) : null,
    repeat_anchor: r.repeat_anchor ? String(r.repeat_anchor).slice(0, 10) : null,
    series_id: (r.series_id as string | null) ?? null,
  };
}

/** Entries from `from` to `to` (yyyy-MM-dd, both included). null before SQL 80 is run. */
export async function fetchPlannerRange(orgId: string, from: string, to: string): Promise<PlannerEntry[] | null> {
  try {
    return await selectEntries((columns) =>
      table()
        .select(columns)
        .eq("organization_id", orgId)
        .is("deleted_at", null)
        .gte("entry_date", from)
        .lte("entry_date", to)
        .order("entry_date")
        .order("id"),
    );
  } catch (e) {
    if (isMissingPlannerTable(e as DbError)) return null;
    throw new Error((e as { message?: string })?.message || "Could not load the planner");
  }
}

const clean = (s: string | null | undefined) => {
  const t = (s ?? "").trim();
  return t ? t : null;
};

function toRow(input: PlannerEntryInput, withRepeat: boolean) {
  const isCheque = input.entry_type === "cheque";
  const chequeStatus = isCheque ? input.cheque_status ?? "received" : null;
  const repeat = withRepeat
    ? {
        repeat_unit: input.repeat_unit,
        repeat_every: input.repeat_unit ? Math.max(1, Math.round(Number(input.repeat_every) || 1)) : 1,
        repeat_until: input.repeat_unit ? input.repeat_until || null : null,
      }
    : {};
  return {
    ...repeat,
    entry_date: input.entry_date,
    entry_time: input.entry_time || null,
    entry_type: input.entry_type,
    title: input.title.trim(),
    notes: clean(input.notes),
    customer_id: input.customer_id,
    supplier_id: input.supplier_id,
    party_name: clean(input.party_name),
    amount: input.amount,
    cheque_number: isCheque ? clean(input.cheque_number) : null,
    bank_name: isCheque ? clean(input.bank_name) : null,
    cheque_status: chequeStatus,
    priority: input.priority,
    status: isCheque ? statusForCheque(chequeStatus, input.status) : input.status,
    assigned_employee_ids: [...new Set(input.assigned_employee_ids)],
  };
}

/** Add an entry (no id) or save changes to one. */
export async function savePlannerEntry(orgId: string, input: PlannerEntryInput, id?: string): Promise<PlannerEntry> {
  const problem = validateEntry(input);
  if (problem) throw new Error(problem);
  const withRepeat = repeatColumns !== false;
  if (!withRepeat && input.repeat_unit) throw new Error(MISSING_REPEAT_SQL);
  const row = toRow(input, withRepeat);
  const columns = selectColumns();
  const { data, error } = id
    ? await table().update(row as never).eq("id", id).eq("organization_id", orgId).select(columns).single()
    : await table().insert({ ...row, organization_id: orgId } as never).select(columns).single();
  if (error) {
    if (withRepeat && isMissingRepeatColumns(error)) {
      repeatColumns = false;
      if (input.repeat_unit) throw new Error(MISSING_REPEAT_SQL);
      return savePlannerEntry(orgId, input, id);
    }
    if (isMissingPlannerTable(error)) throw new Error(MISSING_SQL);
    throw new Error(error.message || "Entry not saved");
  }
  return toEntry(data as Record<string, unknown>);
}

/** Mark done / pending / cancelled, or move a cheque on (deposited, cleared, bounced). */
export async function updatePlannerStatus(
  orgId: string,
  entry: Pick<PlannerEntry, "id" | "entry_type" | "status">,
  patch: { status?: PlannerStatus; cheque_status?: ChequeStatus },
): Promise<void> {
  const next: Record<string, unknown> = {};
  if (patch.cheque_status && entry.entry_type === "cheque") {
    next.cheque_status = patch.cheque_status;
    next.status = statusForCheque(patch.cheque_status, patch.status ?? entry.status);
  } else if (patch.status) {
    next.status = patch.status;
    // A cheque marked done by hand is a cleared cheque.
    if (entry.entry_type === "cheque" && patch.status === "done") next.cheque_status = "cleared";
  }
  const { error } = await table().update(next as never).eq("id", entry.id).eq("organization_id", orgId);
  if (error) throw new Error(isMissingPlannerTable(error) ? MISSING_SQL : error.message || "Not saved");
}

/** Remove an entry (kept in the database as deleted). */
export async function removePlannerEntry(orgId: string, id: string): Promise<void> {
  const { error } = await table()
    .update({ deleted_at: new Date().toISOString() } as never)
    .eq("id", id)
    .eq("organization_id", orgId);
  if (error) throw new Error(error.message || "Entry not removed");
}

/** Pending entries due today or earlier (menu badge); only `employeeId`'s when given. 0 before SQL 80. */
export async function countPlannerDue(orgId: string, today: string, employeeId: string | null): Promise<number> {
  let q = table()
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)
    .eq("status", "pending")
    .is("deleted_at", null)
    .lte("entry_date", today);
  if (employeeId) q = q.contains("assigned_employee_ids", [employeeId]);
  const { count, error } = await q;
  if (error) return 0;
  return count ?? 0;
}

/** Ids of the same entries as countPlannerDue (menu badge; at most 500). */
export async function fetchPlannerDueIds(orgId: string, today: string, employeeId: string | null): Promise<string[]> {
  let q = table()
    .select("id")
    .eq("organization_id", orgId)
    .eq("status", "pending")
    .is("deleted_at", null)
    .lte("entry_date", today);
  if (employeeId) q = q.contains("assigned_employee_ids", [employeeId]);
  const { data, error } = await q.order("id").limit(500);
  if (error) return [];
  return ((data ?? []) as Array<{ id: string }>).map((r) => String(r.id));
}

/** The logged-in user's own Employee Master rows (for "Mine"). */
export async function fetchMyEmployeeIds(orgId: string, userId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from("employees")
    .select("id")
    .eq("organization_id", orgId)
    .eq("user_id", userId)
    .is("deleted_at", null);
  if (error) return [];
  return (data ?? []).map((r) => String(r.id));
}

export type PlannerEmployee = { id: string; employee_name: string; designation: string | null; phone?: string | null };

export async function fetchPlannerEmployees(orgId: string): Promise<PlannerEmployee[]> {
  const { data, error } = await supabase
    .from("employees")
    .select("id, employee_name, designation, phone, status")
    .eq("organization_id", orgId)
    .is("deleted_at", null)
    .order("employee_name");
  if (error) throw new Error(error.message || "Could not load employees");
  return (data ?? [])
    .filter((e) => (e.status ?? "active") !== "inactive")
    .map((e) => ({
      id: String(e.id),
      employee_name: String(e.employee_name),
      designation: e.designation ?? null,
      phone: (e as { phone?: string | null }).phone ?? null,
    }));
}

export type PartyHit = { id: string; name: string; phone: string | null };

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Customers (or suppliers) whose name or phone matches what is typed. */
export async function searchParties(orgId: string, kind: "customer" | "supplier", q: string): Promise<PartyHit[]> {
  // Commas and brackets would break the "or" filter text.
  const text = q.replace(/[,()]/g, " ").trim();
  if (text.length < 2) return [];
  const like = `%${escapeLike(text)}%`;
  if (kind === "customer") {
    const { data, error } = await supabase
      .from("customers")
      .select("id, customer_name, phone")
      .eq("organization_id", orgId)
      .is("deleted_at", null)
      .or(`customer_name.ilike.${pgFilterValue(like)},phone.ilike.${pgFilterValue(like)}`)
      .order("customer_name")
      .limit(8);
    if (error) return [];
    return (data ?? []).map((r) => ({ id: String(r.id), name: String(r.customer_name), phone: r.phone ?? null }));
  }
  const { data, error } = await supabase
    .from("suppliers")
    .select("id, supplier_name, phone")
    .eq("organization_id", orgId)
    .is("deleted_at", null)
    .or(`supplier_name.ilike.${pgFilterValue(like)},phone.ilike.${pgFilterValue(like)}`)
    .order("supplier_name")
    .limit(8);
  if (error) return [];
  return (data ?? []).map((r) => ({ id: String(r.id), name: String(r.supplier_name), phone: r.phone ?? null }));
}

// ── Phase 2: from the shop's own records (read only) ───────────────────────────────────────

/** A bill, quotation or lead shown on the calendar from its own date (not a planner entry). */
export type PlannerAutoItem = {
  kind: "bill_due" | "quote_follow_up" | "lead_follow_up";
  id: string;
  date: string;
  number: string;
  customer_id: string | null;
  customer_name: string;
  /** Bill: still to receive. Quotation: its value. Lead: expected value. */
  amount: number;
  /** Lead: its own mobile (a lead is not a customer). */
  phone?: string | null;
  /** Lead: the staff member following it up. */
  employee_id?: string | null;
};

export const AUTO_KIND_INFO: Record<PlannerAutoItem["kind"], { label: string; short: string; chip: string; dot: string }> = {
  bill_due: { label: "Bill due", short: "Bill due", chip: "bg-orange-50 text-orange-800 border-orange-200", dot: "bg-orange-500" },
  quote_follow_up: { label: "Quotation follow-up", short: "Follow-up", chip: "bg-cyan-50 text-cyan-800 border-cyan-200", dot: "bg-cyan-500" },
  lead_follow_up: { label: "Lead follow-up", short: "Lead", chip: "bg-fuchsia-50 text-fuchsia-800 border-fuchsia-200", dot: "bg-fuchsia-500" },
};

/** Still to receive on a bill: net − paid − sale return adjusted (never below 0). */
export const billBalance = (b: { net_amount?: number | null; paid_amount?: number | null; sale_return_adjust?: number | null }) =>
  Math.max(0, Number(b.net_amount || 0) - Number(b.paid_amount || 0) - Number(b.sale_return_adjust || 0));

/** Auto items are red from their date on: the bill is unpaid / the follow-up is not done. */
export const isRedAuto = (a: Pick<PlannerAutoItem, "date">, today: string) => a.date <= today;

/** Unpaid sale bills whose due date is between `from` and `to`. */
export async function fetchBillsDue(orgId: string, from: string, to: string): Promise<PlannerAutoItem[]> {
  try {
    const rows = await fetchAllRows<Record<string, unknown>>(
      () =>
        supabase
          .from("sales")
          .select("id, sale_number, customer_id, customer_name, net_amount, paid_amount, sale_return_adjust, payment_status, due_date")
          .eq("organization_id", orgId)
          .is("deleted_at", null)
          .eq("is_cancelled", false)
          .neq("payment_status", "completed")
          .gte("due_date", from)
          .lte("due_date", to)
          .order("due_date")
          .order("id") as never,
    );
    return rows
      .map((r) => ({
        kind: "bill_due" as const,
        id: String(r.id),
        date: String(r.due_date ?? "").slice(0, 10),
        number: String(r.sale_number ?? ""),
        customer_id: (r.customer_id as string | null) ?? null,
        customer_name: String(r.customer_name ?? ""),
        amount: billBalance(r as { net_amount?: number; paid_amount?: number; sale_return_adjust?: number }),
      }))
      .filter((b) => b.date && b.amount >= 0.5);
  } catch {
    return [];
  }
}

/** Unpaid sale bills already past their due date (top card). */
export async function countBillsOverdue(orgId: string, today: string): Promise<number> {
  const { count, error } = await supabase
    .from("sales")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)
    .is("deleted_at", null)
    .eq("is_cancelled", false)
    .neq("payment_status", "completed")
    .lt("due_date", today);
  return error ? 0 : count ?? 0;
}

/** Quotations with a follow-up date between `from` and `to` that are not confirmed or cancelled. */
export async function fetchQuotationFollowUps(orgId: string, from: string, to: string): Promise<PlannerAutoItem[]> {
  try {
    const rows = await fetchAllRows<Record<string, unknown>>(
      () =>
        supabase
          .from("quotations")
          .select("id, quotation_number, customer_id, customer_name, net_amount, follow_up_date, status")
          .eq("organization_id", orgId)
          .is("deleted_at", null)
          .gte("follow_up_date", from)
          .lte("follow_up_date", to)
          .order("follow_up_date")
          .order("id") as never,
    );
    return rows
      .filter((r) => !["confirmed", "cancelled"].includes(String(r.status ?? "")))
      .map((r) => ({
        kind: "quote_follow_up" as const,
        id: String(r.id),
        date: String(r.follow_up_date ?? "").slice(0, 10),
        number: String(r.quotation_number ?? ""),
        customer_id: (r.customer_id as string | null) ?? null,
        customer_name: String(r.customer_name ?? ""),
        amount: Number(r.net_amount) || 0,
      }))
      .filter((q) => q.date);
  } catch {
    // Follow-up dates come with industrial mode's SQL; without it there are none.
    return [];
  }
}

export function groupAutoByDate(items: readonly PlannerAutoItem[]): Map<string, PlannerAutoItem[]> {
  const out = new Map<string, PlannerAutoItem[]>();
  for (const a of items) {
    const list = out.get(a.date) ?? [];
    list.push(a);
    out.set(a.date, list);
  }
  for (const list of out.values()) list.sort((a, b) => (a.kind === b.kind ? b.amount - a.amount : a.kind === "bill_due" ? -1 : 1));
  return out;
}

// ── Cheque register ────────────────────────────────────────────────────────────────────────

export type ChequeView = "to_deposit" | "deposited" | "bounced" | "cleared" | "all";

export const CHEQUE_VIEWS: ReadonlyArray<{ id: ChequeView; label: string }> = [
  { id: "to_deposit", label: "To deposit" },
  { id: "deposited", label: "Deposited, not cleared" },
  { id: "bounced", label: "Bounced" },
  { id: "cleared", label: "Cleared" },
  { id: "all", label: "All" },
];

/** Where a cheque entry is in the register. */
export function chequeViewOf(e: Pick<PlannerEntry, "cheque_status" | "status">): Exclude<ChequeView, "all"> | null {
  if (e.status === "cancelled") return null;
  const cs = e.cheque_status ?? "received";
  if (cs === "cleared" || e.status === "done") return "cleared";
  if (cs === "bounced") return "bounced";
  if (cs === "deposited") return "deposited";
  return "to_deposit";
}

export type ChequeTotals = Record<Exclude<ChequeView, "all">, { count: number; amount: number }>;

export function chequeTotals(cheques: readonly PlannerEntry[]): ChequeTotals {
  const t: ChequeTotals = {
    to_deposit: { count: 0, amount: 0 },
    deposited: { count: 0, amount: 0 },
    bounced: { count: 0, amount: 0 },
    cleared: { count: 0, amount: 0 },
  };
  for (const c of cheques) {
    const v = chequeViewOf(c);
    if (!v) continue;
    t[v].count += 1;
    t[v].amount += Number(c.amount) || 0;
  }
  return t;
}

/** Cheques in the register view, by cheque date (oldest first: those to act on come first). */
export function chequesInView(cheques: readonly PlannerEntry[], view: ChequeView): PlannerEntry[] {
  return cheques
    .filter((c) => (view === "all" ? chequeViewOf(c) !== null : chequeViewOf(c) === view))
    .sort((a, b) => a.entry_date.localeCompare(b.entry_date) || a.created_at.localeCompare(b.created_at));
}

/** Every cheque entry (any date) for the register. null before SQL 80 is run. */
export async function fetchCheques(orgId: string): Promise<PlannerEntry[] | null> {
  try {
    return await selectEntries((columns) =>
      table()
        .select(columns)
        .eq("organization_id", orgId)
        .eq("entry_type", "cheque")
        .is("deleted_at", null)
        .order("entry_date")
        .order("id"),
    );
  } catch (e) {
    if (isMissingPlannerTable(e as DbError)) return null;
    throw new Error((e as { message?: string })?.message || "Could not load cheques");
  }
}

// ── Phase 3: repeating entries (SQL 81) ────────────────────────────────────────────────────

export const REPEAT_UNITS: ReadonlyArray<{ id: RepeatUnit; one: string; many: string; every: string }> = [
  { id: "day", one: "day", many: "days", every: "Every day" },
  { id: "week", one: "week", many: "weeks", every: "Every week" },
  { id: "month", one: "month", many: "months", every: "Every month" },
  { id: "year", one: "year", many: "years", every: "Every year" },
];

/** "Every month", "Every 2 weeks", "Every day until 31 Mar 2027". */
export function repeatLabel(e: Pick<PlannerEntry, "repeat_unit" | "repeat_every" | "repeat_until">): string {
  const u = REPEAT_UNITS.find((x) => x.id === e.repeat_unit);
  if (!u) return "";
  const every = Math.max(1, e.repeat_every || 1);
  const base = every === 1 ? u.every : `Every ${every} ${u.many}`;
  return e.repeat_until ? `${base} until ${format(parseISO(e.repeat_until), "d MMM yyyy")}` : base;
}

/** A missed task or note starts again from today; a missed payment still comes one by one. */
export const repeatSkipsMissed = (t: PlannerType) => t === "task" || t === "other";

/**
 * The first date of a repeat after `after` and on or after `notBefore` (null when past `until`).
 * Counts from `anchor`, so the 31st of every month is the last day of short months and the 31st
 * again after. Same rule as `planner_next_repeat_date` in SQL 81.
 */
export function nextRepeatDate(
  anchor: string,
  after: string,
  unit: RepeatUnit,
  every: number,
  until: string | null,
  notBefore: string | null,
): string | null {
  const a = parseISO(anchor);
  const dayAfter = format(addDays(parseISO(after), 1), "yyyy-MM-dd");
  const target = notBefore && notBefore > dayAfter ? notBefore : dayAfter;
  const t = parseISO(target);
  let step = Math.max(1, Math.round(every) || 1);
  let candidate: Date;
  if (unit === "day" || unit === "week") {
    if (unit === "week") step *= 7;
    const k = Math.max(1, Math.ceil(differenceInCalendarDays(t, a) / step));
    candidate = addDays(a, k * step);
  } else {
    if (unit === "year") step *= 12;
    const months = (t.getFullYear() - a.getFullYear()) * 12 + (t.getMonth() - a.getMonth());
    let k = Math.max(1, Math.floor(months / step) - 1);
    candidate = addMonths(a, k * step);
    while (format(candidate, "yyyy-MM-dd") < target) {
      k += 1;
      candidate = addMonths(a, k * step);
    }
  }
  const iso = format(candidate, "yyyy-MM-dd");
  return until && iso > until ? null : iso;
}

/**
 * The later dates of each pending repeat from `from` to `to` (only today onwards), shown faded:
 * they become real entries one at a time as the current one is done.
 */
export function projectRepeats(
  heads: readonly PlannerEntry[],
  real: readonly PlannerEntry[],
  from: string,
  to: string,
  today: string,
  maxPerHead = 62,
): PlannerEntry[] {
  const taken = new Set(real.filter((e) => e.series_id).map((e) => `${e.series_id}|${e.entry_date}`));
  const seen = new Set<string>();
  const out: PlannerEntry[] = [];
  for (const h of heads) {
    if (!h.repeat_unit || h.status !== "pending" || h.projected || seen.has(h.id)) continue;
    seen.add(h.id);
    const anchor = h.repeat_anchor ?? h.entry_date;
    const series = h.series_id ?? h.id;
    let d = nextRepeatDate(anchor, h.entry_date, h.repeat_unit, h.repeat_every, h.repeat_until, repeatSkipsMissed(h.entry_type) ? today : null);
    let n = 0;
    while (d && d <= to && n < maxPerHead) {
      if (d >= from && d >= today && !taken.has(`${series}|${d}`)) {
        out.push({
          ...h,
          id: `${h.id}@${d}`,
          entry_date: d,
          status: "pending",
          cheque_status: h.entry_type === "cheque" ? "received" : null,
          cheque_number: h.entry_type === "cheque" ? null : h.cheque_number,
          done_at: null,
          projected: true,
        });
        n += 1;
      }
      d = nextRepeatDate(anchor, d, h.repeat_unit, h.repeat_every, h.repeat_until, null);
    }
  }
  return out;
}

/** Pending repeats dated before `before` (their later dates can fall in the month on screen). */
export async function fetchRepeatHeads(orgId: string, before: string): Promise<PlannerEntry[]> {
  if (repeatColumns === false) return [];
  try {
    const rows = await selectEntries((columns) =>
      table()
        .select(columns)
        .eq("organization_id", orgId)
        .eq("status", "pending")
        .is("deleted_at", null)
        .not("repeat_unit", "is", null)
        .lt("entry_date", before)
        .order("entry_date")
        .order("id"),
    );
    return rows.filter((e) => e.repeat_unit && e.status === "pending" && e.entry_date < before);
  } catch {
    return [];
  }
}

// ── Phase 3: today's work (morning alert, staff WhatsApp, Field Sales "My tasks") ───────────

/**
 * Pending entries dated `upto` or earlier, oldest first (only `employeeId`'s when given). At most
 * `limit` rows; `total` is how many there are. null before SQL 80 is run.
 */
export async function fetchPendingUpTo(
  orgId: string,
  upto: string,
  employeeId: string | null,
  limit = 300,
): Promise<{ entries: PlannerEntry[]; total: number } | null> {
  const run = async (columns: string) => {
    let q = table()
      .select(columns, { count: "exact" })
      .eq("organization_id", orgId)
      .eq("status", "pending")
      .is("deleted_at", null)
      .lte("entry_date", upto);
    if (employeeId) q = q.contains("assigned_employee_ids", [employeeId]);
    return q.order("entry_date").order("id").limit(limit);
  };
  let res = await run(selectColumns());
  if (res.error && repeatColumns !== false && isMissingRepeatColumns(res.error)) {
    repeatColumns = false;
    res = await run(selectColumns());
  }
  if (res.error) {
    if (isMissingPlannerTable(res.error)) return null;
    throw new Error(res.error.message || "Could not load the planner");
  }
  const entries = ((res.data ?? []) as unknown as Record<string, unknown>[])
    .map(toEntry)
    .filter((e) => e.status === "pending" && e.entry_date <= upto && (!employeeId || e.assigned_employee_ids.includes(employeeId)));
  return { entries, total: Math.max(entries.length, res.count ?? 0) };
}

/** Pending entries dated `from` to `to` for one employee (Field Sales "Coming up"). */
export async function fetchEmployeeUpcoming(orgId: string, employeeId: string, from: string, to: string): Promise<PlannerEntry[]> {
  const rows = await selectEntries((columns) =>
    table()
      .select(columns)
      .eq("organization_id", orgId)
      .eq("status", "pending")
      .is("deleted_at", null)
      .contains("assigned_employee_ids", [employeeId])
      .gte("entry_date", from)
      .lte("entry_date", to)
      .order("entry_date")
      .order("id"),
  );
  return rows.filter((e) => e.status === "pending" && e.entry_date >= from && e.entry_date <= to && e.assigned_employee_ids.includes(employeeId));
}

/** Field Sales: the salesman's due work (Home card and My tasks share it). */
export const fsTasksDueKey = (orgId: string | undefined, employeeId: string | null, today: string) =>
  ["fs-my-tasks-due", orgId, employeeId, today] as const;

export type MorningDigest = {
  overdue: PlannerEntry[];
  dueToday: PlannerEntry[];
  /** Collections due today or before. */
  collectionAmount: number;
  /** Cheques dated today or before, not deposited yet. */
  chequesToDeposit: number;
};

/** Today's work for the morning alert: overdue first (oldest first), then today's (high priority, then by time). */
export function morningDigest(pending: readonly PlannerEntry[], today: string): MorningDigest {
  const d: MorningDigest = { overdue: [], dueToday: [], collectionAmount: 0, chequesToDeposit: 0 };
  for (const e of pending) {
    if (e.status !== "pending" || e.projected || e.entry_date > today) continue;
    (e.entry_date < today ? d.overdue : d.dueToday).push(e);
    if (e.entry_type === "collection") d.collectionAmount += Number(e.amount) || 0;
    if (e.entry_type === "cheque" && (e.cheque_status ?? "received") === "received") d.chequesToDeposit += 1;
  }
  const byPriority = (a: PlannerEntry, b: PlannerEntry) =>
    (a.priority === "high" ? 0 : 1) - (b.priority === "high" ? 0 : 1) ||
    String(a.entry_time ?? "99").localeCompare(String(b.entry_time ?? "99"));
  d.overdue.sort((a, b) => a.entry_date.localeCompare(b.entry_date) || byPriority(a, b));
  d.dueToday.sort(byPriority);
  return d;
}

/**
 * Each staff member's pending work for `day` plus anything overdue (dated before today), tagged
 * entries only, for "Send staff their list".
 */
export function staffWorkLists(
  pending: readonly PlannerEntry[],
  employees: readonly PlannerEmployee[],
  day: string,
  today: string,
): Array<{ employee: PlannerEmployee; entries: PlannerEntry[] }> {
  const onList = (e: PlannerEntry) => e.entry_date === day || (e.entry_date < today && e.entry_date < day);
  return employees
    .map((employee) => ({
      employee,
      entries: pending
        .filter((e) => e.status === "pending" && !e.projected && onList(e) && e.assigned_employee_ids.includes(employee.id))
        .sort((a, b) => a.entry_date.localeCompare(b.entry_date) || String(a.entry_time ?? "99").localeCompare(String(b.entry_time ?? "99"))),
    }))
    .filter((x) => x.entries.length > 0);
}

// ── Phase 3: WhatsApp reminders (sent from the phone / WhatsApp Web, no API credits) ────────

const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const shortDate = (iso: string) => format(parseISO(iso), "d MMM yyyy");

/** "due today", "due since 5 Dec 2026", "due on 5 Dec 2026". */
export function duePhrase(date: string, today: string): string {
  if (date === today) return "due today";
  return date < today ? `due since ${shortDate(date)}` : `due on ${shortDate(date)}`;
}

/** A phone WhatsApp can open: 10 digits (India, 91 added) or a number with its country code. */
export function whatsAppPhone(phone: string | null | undefined): string | null {
  const digits = String(phone ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return null;
}

/** Message to the customer for a collection or a cheque; null for entries with nothing to tell them. */
export function customerReminderText(
  e: Pick<PlannerEntry, "entry_type" | "entry_date" | "party_name" | "amount" | "cheque_number" | "bank_name" | "cheque_status" | "status">,
  shop: string,
  today: string,
): string | null {
  const hello = `Hello ${e.party_name?.trim() || "Sir/Madam"},`;
  const from = shop.trim() || "us";
  const amount = e.amount != null && e.amount > 0 ? rupees(e.amount) : null;
  if (e.entry_type === "collection" && e.status === "pending") {
    const what = amount ? `a payment of ${amount} is` : "your payment is";
    return `${hello}\n\nThis is a gentle reminder from ${from}: ${what} ${duePhrase(e.entry_date, today)}.\nPlease arrange the payment at the earliest.\n\nThank you.`;
  }
  if (e.entry_type === "cheque" && e.status === "pending") {
    const cheque = [e.cheque_number ? `cheque no. ${e.cheque_number}` : "cheque", e.bank_name ? `(${e.bank_name})` : null, amount ? `for ${amount}` : null]
      .filter(Boolean)
      .join(" ");
    if (e.cheque_status === "bounced") {
      return `${hello}\n\nYour ${cheque} dated ${shortDate(e.entry_date)} has been returned unpaid by the bank.\nPlease arrange the payment at the earliest.\n\nThank you,\n${from}`;
    }
    if ((e.cheque_status ?? "received") === "received") {
      const when = e.entry_date <= today ? "today" : `on ${shortDate(e.entry_date)}`;
      return `${hello}\n\nWe will deposit your ${cheque} ${when}. Kindly keep sufficient balance in the account.\n\nThank you,\n${from}`;
    }
  }
  return null;
}

/** Message to the customer for an unpaid bill or a quotation follow-up. */
export function autoReminderText(a: PlannerAutoItem, shop: string, today: string): string {
  const hello = `Hello ${a.customer_name.trim() || "Sir/Madam"},`;
  const from = shop.trim() || "us";
  if (a.kind === "lead_follow_up") {
    return `${hello}\n\nThank you for your enquiry. We are following up to help you further.\nPlease let us know a convenient time to talk or visit.\n\nRegards,\n${from}`;
  }
  if (a.kind === "bill_due") {
    return `${hello}\n\nThis is a gentle reminder from ${from}: ${rupees(a.amount)} is pending on bill ${a.number}, ${duePhrase(a.date, today)}.\nPlease arrange the payment at the earliest.\n\nThank you.`;
  }
  return `${hello}\n\nThank you for your interest. We are following up on our quotation ${a.number}${a.amount > 0 ? ` for ${rupees(a.amount)}` : ""}.\nPlease let us know if we can go ahead with the order.\n\nRegards,\n${from}`;
}

/** One staff member's list for the day: "1. Collect payment – Gupta · ₹18,500 · overdue since 28 Nov". */
export function staffDayText(name: string, entries: readonly PlannerEntry[], shop: string, day: string, today: string): string {
  const lines = entries.map((e, i) => {
    const bits = [
      e.title,
      e.party_name && !e.title.toLowerCase().includes(e.party_name.toLowerCase()) ? e.party_name : null,
      e.amount != null && e.amount > 0 ? rupees(e.amount) : null,
      e.entry_time ? format(parseISO(`2000-01-01T${e.entry_time}`), "h:mm a") : null,
      e.entry_date < day ? `overdue since ${shortDate(e.entry_date)}` : null,
      e.priority === "high" ? "HIGH PRIORITY" : null,
    ].filter(Boolean);
    return `${i + 1}. ${bits.join(" · ")}`;
  });
  const when = day === today ? "today" : format(parseISO(day), "EEEE, d MMM");
  const head = `Hello ${name.trim() || "there"},\n\nYour work for ${when}${shop.trim() ? ` (${shop.trim()})` : ""}:`;
  return `${head}\n${lines.join("\n")}\n\nPlease mark each one done in the app once it is finished.`;
}

/** A customer's phone from Customer Master (for WhatsApp reminders). */
export async function fetchCustomerPhone(orgId: string, customerId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("customers")
    .select("phone")
    .eq("organization_id", orgId)
    .eq("id", customerId)
    .maybeSingle();
  if (error) return null;
  return (data as { phone?: string | null } | null)?.phone ?? null;
}
