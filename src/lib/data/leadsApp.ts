import { supabase } from "@/integrations/supabase/client";
import {
  addLeadFollowUp,
  isLeadActive,
  leadFromRow,
  type Lead,
  type LeadStage,
  type LeadStatus,
  type LeadTemperature,
} from "@/lib/data/leads";
import {
  cleanMessageTexts,
  isMissingLeadsAppSql,
  quoteTotals,
  SQL233_HINT,
  type MessageTexts,
  type QuoteLine,
  type QuoteTax,
} from "@/lib/leadsApp";
import { fetchAllRows } from "@/lib/data/fetchInIdBatches";
import type { SaleOrderVariantSearchResult } from "@/utils/saleOrderProductSearch";

/**
 * Reads and saves of the Leads app (SQL 233). The leads themselves come from
 * src/lib/data/leads.ts, shared with Sales → Leads; the row rules decide which leads a staff
 * login gets, so nothing here filters by login.
 */

type DbError = { message?: string; code?: string } | null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SQL 83 / SQL 233 tables and columns are not in the generated types
const db = supabase as unknown as { from: (t: string) => any; rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError }> };

const fail = (error: DbError): Error =>
  new Error(isMissingLeadsAppSql(error) ? SQL233_HINT : error?.message || "Not saved. Check the internet and try again.");

export type LeadHistoryKind = "call" | "note" | "whatsapp" | "quotation" | "closed";
export type LeadHistoryRow = {
  id: string;
  lead_id: string;
  note: string;
  kind: LeadHistoryKind;
  outcome: string | null;
  status: LeadStatus | null;
  next_follow_up_date: string | null;
  quotation_id: string | null;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
};

const HISTORY_COLS = "id, lead_id, note, kind, outcome, status, next_follow_up_date, quotation_id, created_by, created_by_name, created_at";

export async function fetchLeadHistory(leadId: string): Promise<LeadHistoryRow[]> {
  const { data, error } = await db
    .from("lead_followups")
    .select(HISTORY_COLS)
    .eq("lead_id", leadId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw fail(error);
  return (data ?? []) as LeadHistoryRow[];
}

/** Leads followed up since `fromIso` (a call result, an office note or closing the lead). */
export async function fetchFollowedUpSince(orgId: string, fromIso: string): Promise<{ lead_id: string; created_by: string | null }[]> {
  return fetchAllRows<{ lead_id: string; created_by: string | null }>(() =>
    db
      .from("lead_followups")
      .select("lead_id, created_by")
      .eq("organization_id", orgId)
      .gte("created_at", fromIso)
      .in("kind", ["call", "note", "closed"])
      .order("created_at")
      .order("id"),
  );
}

export async function updateLead(orgId: string, id: string, patch: Record<string, unknown>): Promise<Lead> {
  const { data, error } = await db.from("leads").update(patch).eq("id", id).eq("organization_id", orgId).select("*").maybeSingle();
  if (error) throw fail(error);
  if (!data) throw new Error("This lead is not on your list any more.");
  return leadFromRow(data as Record<string, unknown>);
}

/** Result of a call or visit: one line in the history, and the lead's next date, heat and stage. */
export async function saveLeadCall(
  orgId: string,
  lead: Lead,
  f: {
    outcome: string;
    outcomeText: string;
    note: string;
    nextDate: string;
    nextTime: string;
    temperature: LeadTemperature | null;
    byName: string | null;
  },
): Promise<void> {
  const typed = f.note.trim();
  await addLeadFollowUp(orgId, lead, {
    note: typed ? `${f.outcomeText}: ${typed}` : f.outcomeText,
    status: "open",
    nextDate: f.nextDate,
    nextTime: f.nextTime,
    byName: f.byName,
    kind: "call",
    outcome: f.outcome,
    temperature: f.temperature,
    stage: lead.stage === "new" ? "talking" : lead.stage,
  });
}

/** Confirmed, Hold or Cancelled. `value` = the quotation's amount when the deal is confirmed on it. */
export async function closeLead(
  orgId: string,
  lead: Lead,
  c: { status: Exclude<LeadStatus, "open">; reason: string; nextDate: string | null; nextTime: string | null; value?: number | null; byName: string | null; note: string },
): Promise<void> {
  await addLeadFollowUp(orgId, lead, {
    note: c.note,
    status: c.status,
    reason: c.reason,
    nextDate: c.nextDate,
    nextTime: c.nextTime,
    byName: c.byName,
    kind: "closed",
    outcome: c.status,
  });
  if (c.value && c.value > 0) await updateLead(orgId, lead.id, { expected_value: c.value });
}

/** Tapping a step (New, Talking, Quotation): an open lead again when it was closed. */
export function moveLeadStage(orgId: string, lead: Lead, stage: LeadStage): Promise<Lead> {
  return updateLead(orgId, lead.id, isLeadActive(lead.status) ? { stage } : { stage, status: "open", status_reason: null });
}

export async function noteWhatsApp(orgId: string, leadId: string, note: string, byName: string | null): Promise<void> {
  const { error } = await db.from("lead_followups").insert({
    organization_id: orgId,
    lead_id: leadId,
    note,
    kind: "whatsapp",
    created_by_name: byName?.trim() || null,
  });
  if (error) throw fail(error);
}

// ── Quotations of a lead ───────────────────────────────────────────────────────────────────

export type LeadQuotation = {
  id: string;
  lead_id: string;
  quotation_number: string;
  quotation_date: string;
  valid_until: string | null;
  net_amount: number;
  status: string;
  created_by: string | null;
  customer_name: string;
  tax_type: string | null;
};
const QUOTE_COLS = "id, lead_id, quotation_number, quotation_date, valid_until, net_amount, status, created_by, customer_name, tax_type";

/** Newest first. The lead ids are checked against the leads the login sees by the caller. */
export async function fetchLeadQuotations(orgId: string, leadId?: string): Promise<LeadQuotation[]> {
  let q = db.from("quotations").select(QUOTE_COLS).eq("organization_id", orgId).is("deleted_at", null);
  q = leadId ? q.eq("lead_id", leadId) : q.not("lead_id", "is", null);
  const { data, error } = await q.order("created_at", { ascending: false }).limit(leadId ? 30 : 200);
  if (error) throw fail(error);
  return ((data ?? []) as LeadQuotation[]).map((r) => ({ ...r, net_amount: Number(r.net_amount) || 0 }));
}

/** The lines of a saved quotation, with today's stock and GST. */
export async function fetchQuotationLines(quotationId: string): Promise<{ lines: QuoteLine[]; discountPercent: number }> {
  const { data, error } = await db
    .from("quotation_items")
    .select("product_id, variant_id, product_name, size, color, barcode, hsn_code, quantity, unit_price, mrp, discount_percent, gst_percent, created_at")
    .eq("quotation_id", quotationId)
    .is("deleted_at", null)
    .order("created_at")
    .order("id");
  if (error) throw fail(error);
  const rows = (data ?? []) as Record<string, unknown>[];
  const ids = [...new Set(rows.map((r) => String(r.variant_id)))];
  const stock = new Map<string, number>();
  if (ids.length > 0) {
    const s = await db.from("product_variants").select("id, stock_qty").in("id", ids);
    for (const v of (s.data ?? []) as { id: string; stock_qty: number | null }[]) stock.set(v.id, Number(v.stock_qty) || 0);
  }
  return {
    discountPercent: rows.length ? Number(rows[0].discount_percent) || 0 : 0,
    lines: rows.map((r) => ({
      productId: String(r.product_id),
      variantId: String(r.variant_id),
      name: String(r.product_name ?? ""),
      size: String(r.size ?? ""),
      color: String(r.color ?? ""),
      barcode: String(r.barcode ?? ""),
      hsn: String(r.hsn_code ?? ""),
      rate: Number(r.unit_price) || 0,
      mrp: Number(r.mrp) || 0,
      gst: Number(r.gst_percent) || 0,
      qty: Number(r.quantity) || 0,
      stock: stock.get(String(r.variant_id)) ?? null,
    })),
  };
}

/** Saves the lead's quotation (a draft is changed in place; one already sent gets a new number). */
export async function saveLeadQuotation(
  orgId: string,
  leadId: string,
  q: { lines: readonly QuoteLine[]; discountPercent: number; tax: QuoteTax; validUntil: string; terms: string; draftId: string | null },
): Promise<{ id: string; number: string; net: number }> {
  const t = quoteTotals(q.lines, q.discountPercent, q.tax);
  const { data, error } = await db.rpc("leads_app_save_quotation", {
    p_org: orgId,
    p_lead: leadId,
    p_header: {
      valid_until: q.validUntil,
      tax_type: q.tax,
      gross_amount: t.gross,
      discount_amount: t.discount,
      gst_amount: t.gst,
      round_off: t.roundOff,
      net_amount: t.net,
      terms_conditions: q.terms,
    },
    p_items: q.lines.map((l) => ({
      product_id: l.productId,
      variant_id: l.variantId,
      product_name: l.name,
      quantity: l.qty,
      unit_price: l.rate,
      mrp: l.mrp,
      discount_percent: q.discountPercent,
      gst_percent: l.gst,
    })),
    p_quotation: q.draftId,
  });
  if (error) throw fail(error);
  const r = data as { id: string; quotation_number: string; net_amount: number };
  return { id: r.id, number: r.quotation_number, net: Number(r.net_amount) || t.net };
}

export async function markQuotationSent(orgId: string, quotationId: string, note: string): Promise<void> {
  const { error } = await db.rpc("leads_app_quotation_sent", { p_org: orgId, p_quotation: quotationId, p_note: note });
  if (error) throw fail(error);
}

export async function makeOrderFromQuotation(
  orgId: string,
  quotationId: string,
  customerId: string | null,
): Promise<{ id: string; number: string; existed: boolean }> {
  const { data, error } = await db.rpc("leads_app_make_order", { p_org: orgId, p_quotation: quotationId, p_customer: customerId });
  if (error) throw fail(error);
  const r = data as { id: string; order_number: string; existed: boolean };
  return { id: r.id, number: r.order_number, existed: r.existed === true };
}

// ── The shop's own ready messages ──────────────────────────────────────────────────────────

export async function fetchLeadMessages(orgId: string): Promise<MessageTexts> {
  const { data, error } = await db.from("lead_app_settings").select("messages").eq("organization_id", orgId).maybeSingle();
  if (error) {
    if (isMissingLeadsAppSql(error)) return {};
    throw fail(error);
  }
  return cleanMessageTexts((data as { messages?: unknown } | null)?.messages);
}

export async function saveLeadMessages(orgId: string, messages: MessageTexts): Promise<void> {
  const { error } = await db
    .from("lead_app_settings")
    .upsert({ organization_id: orgId, messages: cleanMessageTexts(messages), updated_at: new Date().toISOString() }, { onConflict: "organization_id" });
  if (error) throw fail(error);
}

/** Another staff member's lead with this mobile number, which this login cannot see. */
export async function fetchMobileTaken(orgId: string, mobile: string): Promise<{ staff: string | null } | null> {
  const { data, error } = await db.rpc("leads_app_mobile_taken", { p_org: orgId, p_mobile: mobile });
  // Only a help while typing: a failed check must not stop the staff from saving.
  if (error || !data) return null;
  return { staff: (data as { staff?: string | null }).staff ?? null };
}

/** The item of a scanned barcode, for the quotation. */
export async function fetchVariantByBarcode(orgId: string, barcode: string): Promise<SaleOrderVariantSearchResult | null> {
  const { data, error } = await supabase
    .from("product_variants")
    .select(
      "id, barcode, size, color, stock_qty, sale_price, mrp, product_id, products!inner(product_name, brand, category, style, color, hsn_code, gst_per, organization_id, status, deleted_at)",
    )
    .eq("organization_id", orgId)
    .eq("barcode", barcode)
    .is("deleted_at", null)
    .eq("products.organization_id", orgId)
    .eq("products.status", "active")
    .is("products.deleted_at", null)
    .order("active", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  const p = data?.products;
  if (!data || !p) return null;
  return {
    id: data.id,
    product_id: data.product_id,
    size: data.size ?? "",
    sale_price: Number(data.sale_price) || 0,
    mrp: Number(data.mrp) || Number(data.sale_price) || 0,
    barcode: data.barcode ?? "",
    stock_qty: Number(data.stock_qty) || 0,
    product_name: p.product_name,
    brand: p.brand ?? "",
    category: p.category ?? "",
    color: data.color || p.color || "",
    style: p.style ?? "",
    gst_per: Number(p.gst_per) || 0,
    hsn_code: p.hsn_code ?? "",
  };
}
