/**
 * Post-dated cheques (PDC) from customers (SQL 237, Dec 2026).
 *
 * A pending PDC does not change the customer's balance. On or after its date the office
 * clicks Clear (Accounts → PDC Cheques): Record Payments opens filled in from the cheque,
 * and saving that receipt posts it in the ledger and marks the cheque cleared with the
 * receipt number. Salesmen add cheques from the Field Sales app.
 */
import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import { supabase } from "@/integrations/supabase/client";

export type PdcStatus = "pending" | "deposited" | "cleared" | "bounced" | "cancelled";

export interface PdcCheque {
  id: string;
  organization_id: string;
  customer_id: string;
  cheque_number: string;
  /** yyyy-MM-dd */
  cheque_date: string;
  amount: number;
  bank_name: string | null;
  /** yyyy-MM-dd */
  received_date: string;
  status: PdcStatus;
  notes: string | null;
  source: "office" | "field_app";
  received_by_name: string | null;
  created_at: string;
  deposited_at: string | null;
  cleared_at: string | null;
  cleared_voucher_number: string | null;
  bounced_at: string | null;
  bounce_reason: string | null;
  customers?: { customer_name: string | null; phone: string | null } | null;
}

export interface PdcChequeInput {
  customer_id: string;
  cheque_number: string;
  cheque_date: string;
  amount: number;
  bank_name?: string | null;
  received_date?: string;
  notes?: string | null;
  source?: "office" | "field_app";
  received_by_name?: string | null;
}

/** Shown on screens before SQL 237 is run. */
export const SQL237_HINT =
  "PDC cheques need SQL 237 (pdc_cheques) to be run in the Supabase SQL editor first.";

export const PDC_STATUS_LABEL: Record<PdcStatus, string> = {
  pending: "Pending",
  deposited: "Deposited",
  cleared: "Cleared",
  bounced: "Bounced",
  cancelled: "Cancelled",
};

/** Statuses still waiting for money (not in the ledger yet). */
export const PDC_OPEN_STATUSES: readonly PdcStatus[] = ["pending", "deposited"];

export function isPdcOpen(status: PdcStatus): boolean {
  return PDC_OPEN_STATUSES.includes(status);
}

export type PdcDueBucket = "overdue" | "today" | "week" | "later" | "closed";

/** Where an open cheque sits against today: date passed, today, within 7 days, later. */
export function pdcDueBucket(cheque: Pick<PdcCheque, "status" | "cheque_date">, today: Date = new Date()): PdcDueBucket {
  if (!isPdcOpen(cheque.status)) return "closed";
  const days = differenceInCalendarDays(parseISO(cheque.cheque_date), today);
  if (days < 0) return "overdue";
  if (days === 0) return "today";
  if (days <= 7) return "week";
  return "later";
}

export interface PdcSummaryPart {
  count: number;
  amount: number;
}

export interface PdcSummary {
  /** Date passed, still not cleared. */
  overdue: PdcSummaryPart;
  today: PdcSummaryPart;
  /** Next 7 days (after today). */
  week: PdcSummaryPart;
  /** Every open cheque (pending + deposited). */
  open: PdcSummaryPart;
  bounced: PdcSummaryPart;
}

const part = (): PdcSummaryPart => ({ count: 0, amount: 0 });

export function summarisePdc(cheques: readonly PdcCheque[], today: Date = new Date()): PdcSummary {
  const s: PdcSummary = { overdue: part(), today: part(), week: part(), open: part(), bounced: part() };
  for (const c of cheques) {
    const amt = Number(c.amount) || 0;
    if (c.status === "bounced") {
      s.bounced.count += 1;
      s.bounced.amount += amt;
      continue;
    }
    const b = pdcDueBucket(c, today);
    if (b === "closed") continue;
    s.open.count += 1;
    s.open.amount += amt;
    if (b === "overdue" || b === "today" || b === "week") {
      s[b].count += 1;
      s[b].amount += amt;
    }
  }
  return s;
}

/** Open cheques per day (yyyy-MM-dd → count / amount), for the calendar dots. */
export function pdcByDate(cheques: readonly PdcCheque[]): Map<string, PdcSummaryPart> {
  const m = new Map<string, PdcSummaryPart>();
  for (const c of cheques) {
    if (!isPdcOpen(c.status)) continue;
    const p = m.get(c.cheque_date) ?? part();
    p.count += 1;
    p.amount += Number(c.amount) || 0;
    m.set(c.cheque_date, p);
  }
  return m;
}

export function pdcDueLabel(cheque: Pick<PdcCheque, "status" | "cheque_date">, today: Date = new Date()): string {
  if (!isPdcOpen(cheque.status)) return "";
  const days = differenceInCalendarDays(parseISO(cheque.cheque_date), today);
  if (days < 0) return `${-days}d past date`;
  if (days === 0) return "Due today";
  if (days === 1) return "Tomorrow";
  return `In ${days} days`;
}

export function validatePdcInput(input: Partial<PdcChequeInput>): string | null {
  if (!input.customer_id) return "Pick the customer";
  if (!String(input.cheque_number ?? "").trim()) return "Type the cheque number";
  if (!input.cheque_date) return "Pick the cheque date";
  const amt = Number(input.amount);
  if (!Number.isFinite(amt) || amt <= 0) return "Type the cheque amount";
  return null;
}

export const ymd = (d: Date) => format(d, "yyyy-MM-dd");
export const defaultPdcDate = () => ymd(addDays(new Date(), 7));

export const formatPdcDate = (v: string | null | undefined) => (v ? format(parseISO(v), "dd/MM/yyyy") : "");

export const formatRupee = (n: number) =>
  `₹${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;

/** Missing table (SQL 237 not run yet). */
export function isPdcTableMissing(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  if (!e) return false;
  return e.code === "42P01" || e.code === "PGRST205" || /pdc_cheques/.test(String(e.message ?? ""));
}

// pdc_cheques is not in the generated types yet.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDb = { from: (t: string) => any };
const db = () => supabase as unknown as AnyDb;

const PDC_COLUMNS =
  "id, organization_id, customer_id, cheque_number, cheque_date, amount, bank_name, received_date, status, notes, source, received_by_name, created_at, deposited_at, cleared_at, cleared_voucher_number, bounced_at, bounce_reason, customers(customer_name, phone)";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function normalise(rows: any[] | null): PdcCheque[] {
  return (rows ?? []).map((r) => ({ ...r, amount: Number(r.amount) || 0 }));
}

/** All cheques of the shop (most shops have a few hundred at most); newest date last. */
export async function fetchOrgPdcCheques(organizationId: string): Promise<PdcCheque[]> {
  const all: unknown[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db()
      .from("pdc_cheques")
      .select(PDC_COLUMNS)
      .eq("organization_id", organizationId)
      .order("cheque_date", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    all.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return normalise(all as PdcCheque[]);
}

export async function fetchCustomerPdcCheques(organizationId: string, customerId: string): Promise<PdcCheque[]> {
  const { data, error } = await db()
    .from("pdc_cheques")
    .select(PDC_COLUMNS)
    .eq("organization_id", organizationId)
    .eq("customer_id", customerId)
    .order("cheque_date", { ascending: true })
    .limit(500);
  if (error) throw error;
  return normalise(data);
}

export async function fetchPdcCheque(id: string): Promise<PdcCheque | null> {
  const { data, error } = await db().from("pdc_cheques").select(PDC_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw error;
  return data ? normalise([data])[0] : null;
}

export async function createPdcCheque(organizationId: string, input: PdcChequeInput): Promise<void> {
  const { error } = await db()
    .from("pdc_cheques")
    .insert({
      organization_id: organizationId,
      customer_id: input.customer_id,
      cheque_number: input.cheque_number.trim(),
      cheque_date: input.cheque_date,
      amount: Math.round(Number(input.amount) * 100) / 100,
      bank_name: input.bank_name?.trim() || null,
      received_date: input.received_date || ymd(new Date()),
      notes: input.notes?.trim() || null,
      source: input.source ?? "office",
      received_by_name: input.received_by_name?.trim() || null,
    });
  if (error) throw error;
}

export async function updatePdcCheque(id: string, patch: Record<string, unknown>): Promise<void> {
  const { error } = await db().from("pdc_cheques").update(patch).eq("id", id);
  if (error) throw error;
}

export async function deletePdcCheque(id: string): Promise<void> {
  const { error } = await db().from("pdc_cheques").delete().eq("id", id);
  if (error) throw error;
}

export const markPdcDeposited = (id: string) =>
  updatePdcCheque(id, { status: "deposited", deposited_at: new Date().toISOString() });

export const markPdcBounced = (id: string, reason: string) =>
  updatePdcCheque(id, { status: "bounced", bounced_at: new Date().toISOString(), bounce_reason: reason.trim() || null });

export const markPdcCancelled = (id: string) => updatePdcCheque(id, { status: "cancelled" });

/** Back to pending (undo a bounce / cancel / deposit). */
export const reopenPdc = (id: string) =>
  updatePdcCheque(id, { status: "pending", bounced_at: null, bounce_reason: null, deposited_at: null });

export const markPdcCleared = (id: string, voucherNumber: string | null) =>
  updatePdcCheque(id, {
    status: "cleared",
    cleared_at: new Date().toISOString(),
    cleared_voucher_number: voucherNumber,
  });

/** Receipt description note for a cleared PDC. */
export function pdcReceiptDescription(c: Pick<PdcCheque, "cheque_number" | "bank_name">): string {
  return `PDC cheque ${c.cheque_number}${c.bank_name ? ` (${c.bank_name})` : ""}`;
}

/** Query param on Record Payments that opens a cheque to clear. */
export const PDC_CLEAR_PARAM = "pdc";

export const PDC_QUERY_HEAD = "pdc-cheques";
