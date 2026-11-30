/**
 * Lead management (Nov 2026, SQL 83): customer enquiries and their follow-ups.
 *
 * A lead keeps its own name / mobile / email / address and is never copied into Customer
 * Master: when the deal is done the shop creates the customer with the real details, and the
 * lead only links to it (customer_id) for reports. Follow-up dates show on Calendar - Planner
 * while the lead is open or on hold.
 */
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/data/fetchInIdBatches";
import type { PlannerAutoItem } from "@/lib/data/planner";

export type LeadStatus = "open" | "hold" | "confirmed" | "cancelled";
export type LeadSource = "walk_in" | "phone" | "whatsapp" | "website" | "reference" | "social" | "field_sales" | "other";

export const LEAD_STATUSES: ReadonlyArray<{ id: LeadStatus; label: string; chip: string }> = [
  { id: "open", label: "Open", chip: "bg-blue-50 text-blue-700 border-blue-200" },
  { id: "hold", label: "Hold", chip: "bg-amber-50 text-amber-800 border-amber-200" },
  { id: "confirmed", label: "Confirmed", chip: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  { id: "cancelled", label: "Cancelled", chip: "bg-red-50 text-red-700 border-red-200" },
];
export const leadStatusInfo = (s: LeadStatus) => LEAD_STATUSES.find((x) => x.id === s) ?? LEAD_STATUSES[0];

export const LEAD_SOURCES: ReadonlyArray<{ id: LeadSource; label: string }> = [
  { id: "walk_in", label: "Walk-in" },
  { id: "phone", label: "Phone call" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "website", label: "Website" },
  { id: "reference", label: "Reference" },
  { id: "social", label: "Instagram / Facebook" },
  { id: "field_sales", label: "Field Sales" },
  { id: "other", label: "Other" },
];
export const leadSourceLabel = (s: LeadSource | null) => LEAD_SOURCES.find((x) => x.id === s)?.label ?? "—";

/** Open and on-hold leads still need follow-up; confirmed / cancelled are closed. */
export const isLeadActive = (s: LeadStatus) => s === "open" || s === "hold";
/** Hold and Cancel ask for a reason. */
export const leadStatusNeedsReason = (s: LeadStatus) => s === "hold" || s === "cancelled";

export type Lead = {
  id: string;
  organization_id: string;
  lead_date: string;
  name: string;
  mobile: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  source: LeadSource | null;
  requirement: string | null;
  expected_value: number | null;
  status: LeadStatus;
  status_reason: string | null;
  follow_up_date: string | null;
  follow_up_time: string | null;
  assigned_employee_id: string | null;
  customer_id: string | null;
  closed_at: string | null;
  created_at: string;
};

export type LeadInput = Omit<Lead, "id" | "organization_id" | "closed_at" | "created_at">;

export type LeadFollowUp = {
  id: string;
  lead_id: string;
  note: string;
  status: LeadStatus | null;
  next_follow_up_date: string | null;
  created_by_name: string | null;
  created_at: string;
};

const LEAD_COLS =
  "id, organization_id, lead_date, name, mobile, email, address, city, source, requirement, expected_value, status, status_reason, follow_up_date, follow_up_time, assigned_employee_id, customer_id, closed_at, created_at";

type DbError = { message?: string; code?: string } | null | undefined;
/** Before SQL 83 the tables do not exist. */
export function isMissingLeadsTable(err: DbError): boolean {
  if (!err) return false;
  return err.code === "42P01" || err.code === "PGRST205" || /relation .*leads.* does not exist|could not find the table/i.test(String(err.message ?? ""));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- generated types do not list the new tables yet
const db = supabase as unknown as { from: (t: string) => any };

const clean = (v: string | null | undefined) => {
  const t = String(v ?? "").trim();
  return t ? t : null;
};

function toLead(r: Record<string, unknown>): Lead {
  return {
    id: String(r.id),
    organization_id: String(r.organization_id),
    lead_date: String(r.lead_date ?? "").slice(0, 10),
    name: String(r.name ?? ""),
    mobile: (r.mobile as string | null) ?? null,
    email: (r.email as string | null) ?? null,
    address: (r.address as string | null) ?? null,
    city: (r.city as string | null) ?? null,
    source: (r.source as LeadSource | null) ?? null,
    requirement: (r.requirement as string | null) ?? null,
    expected_value: r.expected_value == null ? null : Number(r.expected_value),
    status: (r.status as LeadStatus) ?? "open",
    status_reason: (r.status_reason as string | null) ?? null,
    follow_up_date: r.follow_up_date ? String(r.follow_up_date).slice(0, 10) : null,
    follow_up_time: r.follow_up_time ? String(r.follow_up_time).slice(0, 5) : null,
    assigned_employee_id: (r.assigned_employee_id as string | null) ?? null,
    customer_id: (r.customer_id as string | null) ?? null,
    closed_at: (r.closed_at as string | null) ?? null,
    created_at: String(r.created_at ?? ""),
  };
}

/** The shop's leads, newest first. null before SQL 83 is run. */
export async function fetchLeads(orgId: string): Promise<Lead[] | null> {
  try {
    const rows = await fetchAllRows<Record<string, unknown>>(
      () =>
        db
          .from("leads")
          .select(LEAD_COLS)
          .eq("organization_id", orgId)
          .is("deleted_at", null)
          .order("lead_date", { ascending: false })
          .order("id"),
    );
    return rows.map(toLead);
  } catch (e) {
    if (isMissingLeadsTable(e as DbError)) return null;
    throw e;
  }
}

function leadRow(input: LeadInput) {
  return {
    lead_date: input.lead_date,
    name: input.name.trim(),
    mobile: clean(input.mobile),
    email: clean(input.email),
    address: clean(input.address),
    city: clean(input.city),
    source: input.source,
    requirement: clean(input.requirement),
    expected_value: input.expected_value != null && input.expected_value > 0 ? input.expected_value : null,
    status: input.status,
    status_reason: leadStatusNeedsReason(input.status) ? clean(input.status_reason) : null,
    // A closed lead has nothing more to follow up.
    follow_up_date: isLeadActive(input.status) ? input.follow_up_date || null : null,
    follow_up_time: isLeadActive(input.status) && input.follow_up_date ? input.follow_up_time || null : null,
    assigned_employee_id: input.assigned_employee_id,
    customer_id: input.status === "confirmed" ? input.customer_id : null,
  };
}

export async function saveLead(orgId: string, input: LeadInput, id?: string): Promise<string> {
  if (!input.name.trim()) throw new Error("Enter the customer's name");
  if (leadStatusNeedsReason(input.status) && !clean(input.status_reason)) {
    throw new Error(input.status === "hold" ? "Write why the lead is on hold" : "Write why the lead is cancelled");
  }
  const row = leadRow(input);
  if (id) {
    const { error } = await db.from("leads").update(row).eq("id", id).eq("organization_id", orgId);
    if (error) throw new Error(isMissingLeadsTable(error) ? "Run SQL 83 (Leads) in the database first." : error.message);
    return id;
  }
  const { data, error } = await db.from("leads").insert({ ...row, organization_id: orgId }).select("id").single();
  if (error) throw new Error(isMissingLeadsTable(error) ? "Run SQL 83 (Leads) in the database first." : error.message);
  return String((data as { id: string }).id);
}

export async function removeLead(orgId: string, id: string): Promise<void> {
  const { error } = await db.from("leads").update({ deleted_at: new Date().toISOString() }).eq("id", id).eq("organization_id", orgId);
  if (error) throw new Error(error.message);
}

export async function fetchLeadFollowUps(leadId: string): Promise<LeadFollowUp[]> {
  const { data, error } = await db
    .from("lead_followups")
    .select("id, lead_id, note, status, next_follow_up_date, created_by_name, created_at")
    .eq("lead_id", leadId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) return [];
  return (data ?? []) as LeadFollowUp[];
}

/**
 * A follow-up: the note goes into the lead's history, and the lead takes the new status and the
 * next follow-up date (cleared when the lead is closed).
 */
export async function addLeadFollowUp(
  orgId: string,
  lead: Pick<Lead, "id" | "status">,
  f: { note: string; status: LeadStatus; reason?: string | null; nextDate: string | null; byName: string | null },
): Promise<void> {
  const note = f.note.trim();
  if (!note) throw new Error("Write what was discussed");
  if (leadStatusNeedsReason(f.status) && f.status !== lead.status && !clean(f.reason)) {
    throw new Error(f.status === "hold" ? "Write why the lead is on hold" : "Write why the lead is cancelled");
  }
  const active = isLeadActive(f.status);
  const { error } = await db.from("lead_followups").insert({
    organization_id: orgId,
    lead_id: lead.id,
    note,
    status: f.status,
    next_follow_up_date: active ? f.nextDate || null : null,
    created_by_name: clean(f.byName),
  });
  if (error) throw new Error(isMissingLeadsTable(error) ? "Run SQL 83 (Leads) in the database first." : error.message);
  const patch: Record<string, unknown> = {
    status: f.status,
    follow_up_date: active ? f.nextDate || null : null,
  };
  if (!active || !f.nextDate) patch.follow_up_time = null;
  if (f.status !== lead.status) patch.status_reason = leadStatusNeedsReason(f.status) ? clean(f.reason) : null;
  const res = await db.from("leads").update(patch).eq("id", lead.id).eq("organization_id", orgId);
  if (res.error) throw new Error(res.error.message);
}

// ── Pure helpers ───────────────────────────────────────────────────────────────────────────

export type LeadsSummary = {
  open: number;
  hold: number;
  dueToday: number;
  overdue: number;
  confirmedThisMonth: number;
  /** Confirmed out of closed (confirmed + cancelled), whole %; null when none closed. */
  conversionPct: number | null;
};

export function summarizeLeads(leads: readonly Lead[], today: string): LeadsSummary {
  const month = today.slice(0, 7);
  let confirmed = 0;
  let cancelled = 0;
  const out: LeadsSummary = { open: 0, hold: 0, dueToday: 0, overdue: 0, confirmedThisMonth: 0, conversionPct: null };
  for (const l of leads) {
    if (l.status === "open") out.open += 1;
    if (l.status === "hold") out.hold += 1;
    if (isLeadActive(l.status) && l.follow_up_date) {
      if (l.follow_up_date === today) out.dueToday += 1;
      else if (l.follow_up_date < today) out.overdue += 1;
    }
    if (l.status === "confirmed") {
      confirmed += 1;
      if ((l.closed_at ?? "").slice(0, 7) === month) out.confirmedThisMonth += 1;
    }
    if (l.status === "cancelled") cancelled += 1;
  }
  out.conversionPct = confirmed + cancelled > 0 ? Math.round((confirmed / (confirmed + cancelled)) * 100) : null;
  return out;
}

export type LeadView = "due" | LeadStatus | "all";
export const LEAD_VIEWS: ReadonlyArray<{ id: LeadView; label: string }> = [
  { id: "due", label: "Follow-up due" },
  { id: "open", label: "Open" },
  { id: "hold", label: "Hold" },
  { id: "confirmed", label: "Confirmed" },
  { id: "cancelled", label: "Cancelled" },
  { id: "all", label: "All" },
];

/** Follow-up due: open / on hold with a follow-up date today or earlier. */
export const isLeadDue = (l: Pick<Lead, "status" | "follow_up_date">, today: string) =>
  isLeadActive(l.status) && !!l.follow_up_date && l.follow_up_date <= today;

export function filterLeads(
  leads: readonly Lead[],
  opts: { view: LeadView; search: string; employeeId: string | null; today: string },
): Lead[] {
  const q = opts.search.trim().toLowerCase();
  const digits = q.replace(/\D/g, "");
  return leads
    .filter((l) => {
      if (opts.view === "due" && !isLeadDue(l, opts.today)) return false;
      if (opts.view !== "due" && opts.view !== "all" && l.status !== opts.view) return false;
      if (opts.employeeId && l.assigned_employee_id !== opts.employeeId) return false;
      if (!q) return true;
      return (
        l.name.toLowerCase().includes(q) ||
        (l.email ?? "").toLowerCase().includes(q) ||
        (l.city ?? "").toLowerCase().includes(q) ||
        (l.requirement ?? "").toLowerCase().includes(q) ||
        (digits.length >= 3 && (l.mobile ?? "").replace(/\D/g, "").includes(digits))
      );
    })
    .sort((a, b) =>
      opts.view === "due"
        ? (a.follow_up_date ?? "").localeCompare(b.follow_up_date ?? "") || a.name.localeCompare(b.name)
        : b.lead_date.localeCompare(a.lead_date) || b.created_at.localeCompare(a.created_at),
    );
}

export function leadWhatsAppText(l: Pick<Lead, "name" | "requirement">, shop: string): string {
  const hello = `Hello ${l.name.trim() || "Sir/Madam"},`;
  const about = l.requirement?.trim() ? ` about ${l.requirement.trim()}` : "";
  return `${hello}\n\nThank you for your enquiry${about}. We are following up to help you further.\nPlease let us know a convenient time to talk or visit.\n\nRegards,\n${shop.trim() || "us"}`;
}

/** Calendar - Planner: open / on-hold leads with a follow-up date between `from` and `to`. */
export async function fetchLeadFollowUpsForPlanner(orgId: string, from: string, to: string): Promise<PlannerAutoItem[]> {
  try {
    const rows = await fetchAllRows<Record<string, unknown>>(
      () =>
        db
          .from("leads")
          .select("id, name, mobile, expected_value, follow_up_date, status, assigned_employee_id")
          .eq("organization_id", orgId)
          .is("deleted_at", null)
          .gte("follow_up_date", from)
          .lte("follow_up_date", to)
          .order("follow_up_date")
          .order("id"),
    );
    return rows
      .filter((r) => isLeadActive((r.status as LeadStatus) ?? "open") && r.follow_up_date)
      .map((r) => ({
        kind: "lead_follow_up" as const,
        id: String(r.id),
        date: String(r.follow_up_date).slice(0, 10),
        number: String(r.mobile ?? ""),
        customer_id: null,
        customer_name: String(r.name ?? ""),
        amount: Number(r.expected_value) || 0,
        phone: (r.mobile as string | null) ?? null,
        employee_id: (r.assigned_employee_id as string | null) ?? null,
      }));
  } catch {
    // Before SQL 83 there are no leads.
    return [];
  }
}
