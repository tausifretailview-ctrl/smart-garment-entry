import { supabase } from "@/integrations/supabase/client";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { getEdgeFunctionErrorMessage } from "@/utils/edgeFunctionError";
import { getEffectiveWhatsAppLogStatus } from "@/utils/whatsappLogStatus";
import type { WhatsAppCredits } from "@/utils/whatsappCredits";
import { isBulkWhatsAppEnabled } from "@/utils/whatsappFeatureSwitches";
import type { WaitingBill } from "@/lib/whatsappWaitingBills";
import { MESSAGE_GROUPS, NAMED_TYPES, searchFilter, waAppAccess, type DayStat, type LinkState, type MessageGroup, type WaAppAccess } from "@/lib/waApp";
import { fetchOrgGroupWhatsApp, type OrgGroupWhatsAppDb } from "@/lib/data/orgGroupWhatsApp";

/**
 * Reads of the WhatsApp phone app. Totals come from the per-day table (whatsapp_message_stats,
 * kept by the database), never from downloading the logs; the list reads light rows a page at a
 * time, and the text and the server's answer only for the message that is opened.
 */

/**
 * Whose rows a read is for: one shop, several shops of the login, or null = every shop on Ezzy ERP
 * (the software owner's login only; the database gives those rows to nobody else).
 */
export type ShopIds = readonly string[] | null;

/** Keeps a read to these shops. A login has a handful of shops, so the list is short. */
export function ofShops<Q>(query: Q, shops: ShopIds): Q {
  if (shops === null) return query;
  const q = query as unknown as { eq: (column: string, value: string) => unknown; in: (column: string, values: readonly string[]) => unknown };
  return (shops.length === 1 ? q.eq("organization_id", shops[0]) : q.in("organization_id", shops)) as Q;
}

const DAY_COLUMNS = "organization_id, stat_date, total_count, sent_count, delivered_count, read_count, failed_count, pending_count";

/** Day totals of one or more shops, `from` and `to` included (India dates). */
export function fetchDayStats(orgIds: readonly string[], from: string, to: string): Promise<DayStat[]> {
  return fetchInIdBatches<DayStat>(orgIds, (batch) =>
    supabase
      .from("whatsapp_message_stats")
      .select(DAY_COLUMNS)
      .in("organization_id", batch)
      .gte("stat_date", from)
      .lte("stat_date", to)
      .order("id"),
  );
}

// ── Messages ───────────────────────────────────────────────────────────────────────────────

/** The parts of the server's answer that decide the status, without the rest of it. */
const LIST_COLUMNS =
  "id, organization_id, phone_number, status, template_type, provider, created_at, delivered_at, read_at, error_message, reference_id, reference_type, " +
  "answer_status:provider_response->status, answer_code:provider_response->statusCode, answer_ok:provider_response->success, " +
  "answer_error:provider_response->error, answer_text:provider_response->message, answer_data:provider_response->data->connStatus";

type RawRow = {
  id: string;
  organization_id: string;
  phone_number: string;
  status: string;
  template_type: string;
  provider: string | null;
  created_at: string;
  delivered_at: string | null;
  read_at: string | null;
  error_message: string | null;
  reference_id: string | null;
  reference_type: string | null;
  answer_status?: unknown;
  answer_code?: unknown;
  answer_ok?: unknown;
  answer_error?: unknown;
  answer_text?: unknown;
  answer_data?: unknown;
};

export type MessageRow = Omit<RawRow, `answer_${string}`> & {
  /** Status as shown: legacy rows are corrected from the server's answer and the times. */
  shown: string;
  answer: Record<string, unknown> | null;
};

function toMessageRow(r: RawRow): MessageRow {
  const { answer_status, answer_code, answer_ok, answer_error, answer_text, answer_data, ...row } = r;
  const answer: Record<string, unknown> = {};
  if (answer_status != null) answer.status = answer_status;
  if (answer_code != null) answer.statusCode = answer_code;
  if (answer_ok != null) answer.success = answer_ok;
  if (answer_error != null) answer.error = answer_error;
  if (answer_text != null) answer.message = answer_text;
  if (answer_data != null) answer.data = { connStatus: answer_data, message: answer_text };
  const provider_response = Object.keys(answer).length ? answer : null;
  return { ...row, answer: provider_response, shown: getEffectiveWhatsAppLogStatus({ ...row, provider_response }) };
}

export type MessageFilter = {
  /** ISO moments: the picked days in the phone's own time. */
  from: string;
  to: string;
  /** "delivered" = reached the phone, read or not (as on Home). */
  status: "all" | "read" | "delivered" | "sent" | "failed" | "pending";
  group: MessageGroup | "all";
  search: string;
};

export const MESSAGE_PAGE = 40;

/** One page of the shops' messages, the latest first. `before` = the last row already shown. */
export async function fetchMessages(shops: ShopIds, f: MessageFilter, before: string | null, rows = MESSAGE_PAGE): Promise<MessageRow[]> {
  let q = ofShops(supabase.from("whatsapp_logs").select(LIST_COLUMNS), shops)
    .gte("created_at", f.from)
    // Up to and with the last shown moment: rows of the same moment are not lost (doubles are dropped).
    .lte("created_at", before ?? f.to);
  if (f.status === "delivered") q = q.in("status", ["delivered", "read"]);
  else if (f.status !== "all") q = q.eq("status", f.status);
  if (f.group === "other") q = q.not("template_type", "in", `(${NAMED_TYPES.join(",")})`);
  else if (f.group !== "all") {
    const types = MESSAGE_GROUPS.find((g) => g.id === f.group)?.types ?? [];
    q = q.in("template_type", types as string[]);
  }
  const words = searchFilter(f.search);
  if (words) q = q.or(words);
  const { data, error } = await q.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(rows);
  if (error) throw error;
  return ((data ?? []) as unknown as RawRow[]).map(toMessageRow);
}

/** How many messages of each kind went to WhatsApp in the period. */
export async function countByGroup(shops: readonly string[], from: string, to: string): Promise<{ id: MessageGroup; label: string; count: number }[]> {
  const counts = await Promise.all(
    MESSAGE_GROUPS.map(async (g) => {
      const base = ofShops(supabase.from("whatsapp_logs").select("id", { count: "exact", head: true }), shops)
        .gte("created_at", from)
        .lte("created_at", to)
        .in("status", ["sent", "delivered", "read"]);
      const { count, error } = await (g.id === "other"
        ? base.not("template_type", "in", `(${NAMED_TYPES.join(",")})`)
        : base.in("template_type", g.types as string[]));
      if (error) throw error;
      return { id: g.id, label: g.label, count: count ?? 0 };
    }),
  );
  return counts;
}

export const FAILED_SAMPLE = 500;

/** The period's latest messages that did not go (at most FAILED_SAMPLE), for the reasons. */
export async function fetchFailed(shops: ShopIds, from: string, to: string): Promise<MessageRow[]> {
  const { data, error } = await ofShops(supabase.from("whatsapp_logs").select(LIST_COLUMNS), shops)
    .eq("status", "failed")
    .gte("created_at", from)
    .lte("created_at", to)
    .order("created_at", { ascending: false })
    .limit(FAILED_SAMPLE);
  if (error) throw error;
  return ((data ?? []) as unknown as RawRow[]).map(toMessageRow);
}

export type MessageDetail = {
  id: string;
  message: string | null;
  sent_at: string | null;
  delivered_at: string | null;
  read_at: string | null;
  error_message: string | null;
  provider: string | null;
  provider_response: Record<string, unknown> | null;
};

/** The whole message, read when it is opened. */
export async function fetchMessage(id: string): Promise<MessageDetail | null> {
  const { data, error } = await supabase
    .from("whatsapp_logs")
    .select("id, message, sent_at, delivered_at, read_at, error_message, provider, provider_response")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data as unknown as MessageDetail | null;
}

/**
 * The bill as saved when WhatsApp was logged out (text and PDF link): sent like the "waiting bills"
 * list does, and the old line then says "Sent again". Null = nothing was saved for it.
 */
export function savedBill(row: MessageRow, detail: MessageDetail | null | undefined): WaitingBill | null {
  const retry = detail?.provider_response?.retry as { message?: string | null; fileUrl?: string | null; filename?: string | null } | undefined;
  if (row.status !== "failed" || row.provider !== "builtin" || !retry || (!retry.message && !retry.fileUrl)) return null;
  return {
    logId: row.id,
    phone: row.phone_number,
    referenceId: row.reference_id,
    failedAt: row.created_at,
    message: String(retry.message ?? ""),
    fileUrl: retry.fileUrl ? String(retry.fileUrl) : null,
    filename: String(retry.filename || "Invoice.pdf"),
    saleNumber: null,
    customerName: null,
  };
}

/** The old failed line of a message that has now gone out. */
export async function markSentAgain(logId: string): Promise<void> {
  const { error } = await supabase.from("whatsapp_logs").update({ status: "retried" }).eq("id", logId);
  // The message did go: a line that still says "Not sent" is no reason to send it once more.
  if (error) console.warn("whatsapp_logs: could not mark as sent again:", error.message);
}

// ── Whom a message was for ─────────────────────────────────────────────────────────────────

export type MessageAbout = { name: string | null; number: string | null; amount: number | null };

const NOT_A_NAME = /^(walk[- ]?in( customer)?|cash( customer)?|customer)$/i;
const cleanName = (n: string | null | undefined) => {
  const t = String(n ?? "").trim();
  return t && !NOT_A_NAME.test(t) ? t : null;
};

const kindOf = (r: Pick<MessageRow, "reference_type" | "template_type">): "sales" | "sale_orders" | "quotations" | "customers" | null => {
  const ref = r.reference_type ?? "";
  if (ref === "sale" || ref === "sale_waiting") return "sales";
  if (ref === "sale_order") return "sale_orders";
  if (ref === "quotation") return "quotations";
  if (ref === "customer") return "customers";
  if (!ref && /^(sales_)?invoice(_pdf)?$/.test(r.template_type)) return "sales";
  return null;
};

/**
 * Customer, number and amount of the bill / order each message was sent for, by reference id.
 * Nothing for the software owner (`shops` null): bills are open to the shop alone.
 */
export async function fetchMessageAbout(shops: ShopIds, rows: readonly MessageRow[]): Promise<Record<string, MessageAbout>> {
  if (shops === null) return {};
  const ids: Record<string, string[]> = { sales: [], sale_orders: [], quotations: [], customers: [] };
  for (const r of rows) {
    const kind = r.reference_id ? kindOf(r) : null;
    if (kind) ids[kind].push(r.reference_id!);
  }
  const out: Record<string, MessageAbout> = {};
  const none = () => [] as never[];
  const [sales, orders, quotes, customers] = await Promise.all([
    fetchInIdBatches<{ id: string; sale_number: string; customer_name: string; net_amount: number }>(ids.sales, (batch) =>
      supabase.from("sales").select("id, sale_number, customer_name, net_amount").in("organization_id", shops).in("id", batch).order("id"),
    ).catch(none),
    fetchInIdBatches<{ id: string; order_number: string; customer_name: string; net_amount: number }>(ids.sale_orders, (batch) =>
      supabase.from("sale_orders").select("id, order_number, customer_name, net_amount").in("organization_id", shops).in("id", batch).order("id"),
    ).catch(none),
    fetchInIdBatches<{ id: string; quotation_number: string; customer_name: string; net_amount: number }>(ids.quotations, (batch) =>
      supabase.from("quotations").select("id, quotation_number, customer_name, net_amount").in("organization_id", shops).in("id", batch).order("id"),
    ).catch(none),
    fetchInIdBatches<{ id: string; customer_name: string }>(ids.customers, (batch) =>
      supabase.from("customers").select("id, customer_name").in("organization_id", shops).in("id", batch).order("id"),
    ).catch(none),
  ]);
  for (const s of sales) out[s.id] = { name: cleanName(s.customer_name), number: s.sale_number, amount: Number(s.net_amount) || null };
  for (const o of orders) out[o.id] = { name: cleanName(o.customer_name), number: o.order_number, amount: Number(o.net_amount) || null };
  for (const q of quotes) out[q.id] = { name: cleanName(q.customer_name), number: q.quotation_number, amount: Number(q.net_amount) || null };
  for (const c of customers) out[c.id] = { name: cleanName(c.customer_name), number: null, amount: null };
  return out;
}

// ── Links and balance ──────────────────────────────────────────────────────────────────────

export type LinkAnswer = {
  status?: LinkState;
  qr?: string | null;
  pairingCode?: string | null;
  connectedNumber?: string | null;
  /** Other shops where this same number is linked too. */
  sharedWith?: string[];
  /** Why WhatsApp last dropped the number (bulk number only). */
  lastDisconnect?: { code: number | null; reason: string; at: string } | null;
};

/** The shop's bill number: ask the WhatsApp server (Railway) to link, unlink or say how it is. */
export async function callShopLink(orgId: string, action: "start" | "status" | "logout", phone?: string): Promise<LinkAnswer> {
  const { data, error } = await supabase.functions.invoke("whatsapp-gateway-proxy", {
    body: { action, organizationId: orgId, ...(phone ? { phone } : {}) },
  });
  if (error) throw new Error(await getEdgeFunctionErrorMessage(error, data, "Could not reach the WhatsApp server"));
  return (data ?? {}) as LinkAnswer;
}

/** After linking, the shop's bills go from this number (Settings → WhatsApp does the same). */
export async function sendBillsFromOwnNumber(orgId: string): Promise<void> {
  const { error } = await supabase.rpc("set_whatsapp_send_provider", { p_organization_id: orgId, p_send_provider: "builtin" });
  if (error) throw error;
  // A new shop's settings row is made just now: asking again saves "connected" in it.
  await callShopLink(orgId, "status").catch(() => null);
}

export type SavedLink = { organization_id: string; send_provider: string | null; builtin_status: string | null; builtin_connected_number: string | null };

/** Each shop's link as the server last saved it (owner / manager of that shop only). */
export function fetchSavedLinks(orgIds: readonly string[]): Promise<SavedLink[]> {
  return fetchInIdBatches<SavedLink>(orgIds, (batch) =>
    supabase
      .from("whatsapp_api_settings")
      .select("organization_id, send_provider, builtin_status, builtin_connected_number")
      .in("organization_id", batch)
      .order("organization_id"),
  );
}

/** Is each shop's bill number linked: true / false, or null when it is not known or not linked here. */
export async function fetchLinkedShops(orgIds: readonly string[]): Promise<Record<string, boolean | null>> {
  const rows = await fetchSavedLinks(orgIds);
  const out: Record<string, boolean | null> = {};
  await Promise.all(
    rows.map(async (l) => {
      if (l.send_provider !== "builtin") return void (out[l.organization_id] = null);
      if (l.builtin_status === "connected") return void (out[l.organization_id] = true);
      // Common WhatsApp (SQL 106): this shop sends through the main shop's number, its own is off.
      const group = await fetchOrgGroupWhatsApp(supabase as unknown as OrgGroupWhatsAppDb, l.organization_id).catch(() => null);
      out[l.organization_id] = group?.uses_main ? group.main_status === "connected" : false;
    }),
  );
  return out;
}

// ── The login's other shops ────────────────────────────────────────────────────────────────

/**
 * What this login may use in each of its shops, by the same rules as inside the shop.
 * `settingsOf`: a shop's settings row, from the shared cache (asked only where bulk could be on).
 */
export async function fetchShopRights(
  userId: string,
  shops: readonly { id: string; member_role?: string | null; organization_type?: string | null }[],
  settingsOf: (shopId: string) => Promise<{ sale_settings?: unknown } | null>,
): Promise<Record<string, WaAppAccess>> {
  const rights = await fetchInIdBatches<{ organization_id: string; permissions: unknown }>(
    shops.map((s) => s.id),
    (batch) => supabase.from("user_permissions").select("organization_id, permissions").eq("user_id", userId).in("organization_id", batch).order("organization_id"),
  );
  const permissions = new Map(rights.map((r) => [r.organization_id, r.permissions]));
  const access = await Promise.all(
    shops.map(async (s) => {
      const may = (bulkEnabled: boolean) =>
        waAppAccess({
          role: s.member_role,
          organizationType: s.organization_type,
          permissions: (permissions.get(s.id) ?? null) as Parameters<typeof waAppAccess>[0]["permissions"],
          bulkEnabled,
        });
      const bulkOn = may(true).bulk && isBulkWhatsAppEnabled((await settingsOf(s.id).catch(() => null))?.sale_settings);
      return [s.id, may(bulkOn)] as const;
    }),
  );
  return Object.fromEntries(access);
}

/** The shop's message balance; null when the shop is not on a balance. */
export async function fetchCredits(orgId: string): Promise<WhatsAppCredits | null> {
  const { data, error } = await supabase.from("whatsapp_message_credits").select("*").eq("organization_id", orgId).maybeSingle();
  if (error) return null;
  return (data ?? null) as WhatsAppCredits | null;
}
