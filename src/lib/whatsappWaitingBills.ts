import { supabase } from "@/integrations/supabase/client";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { getEdgeFunctionErrorMessage } from "@/utils/edgeFunctionError";

/**
 * Settings → WhatsApp → Waiting bills (Ezzy ERP WhatsApp).
 *
 * A bill sent while the shop's number was not linked fails with "not connected" and keeps what to
 * send (provider_response.retry). After relinking, the server resends only the last 24 hours by
 * itself (whatsapp-gateway-proxy resendAfterRelink). Older ones were simply never sent: 25 Dec 2026
 * SM Hair relinked on 24 Dec with 110 bills from 17–20 Dec left behind. Tausif chose a list the
 * shop sends from by hand (a 5-day-old bill can confuse a customer; 100 at once risks the number).
 */

export const WAITING_BILLS_DAYS = 7;
/** Gap between two resends: WhatsApp bans numbers that fire many messages in a row. */
export const WAITING_BILLS_GAP_MS = 5000;

export type WaitingBill = {
  logId: string;
  phone: string;
  referenceId: string | null;
  failedAt: string;
  message: string;
  fileUrl: string | null;
  filename: string;
  saleNumber: string | null;
  customerName: string | null;
};

type LogRow = {
  id: string;
  phone_number: string;
  reference_id: string | null;
  reference_type: string | null;
  created_at: string;
  status: string;
  error_message: string | null;
  provider_response: { retry?: { message?: string | null; fileUrl?: string | null; filename?: string | null } } | null;
};

const SENT = ["sent", "delivered", "read"];

/** Newest failed try per bill, minus bills that went out later (by hand, relink resend or this list). */
export function pickWaitingBills(failed: readonly LogRow[], sent: readonly Pick<LogRow, "reference_id" | "created_at">[]): LogRow[] {
  const lastSent = new Map<string, string>();
  for (const s of sent) {
    if (!s.reference_id) continue;
    const prev = lastSent.get(s.reference_id);
    if (!prev || prev < s.created_at) lastSent.set(s.reference_id, s.created_at);
  }
  const newest = new Map<string, LogRow>();
  for (const row of failed) {
    const retry = row.provider_response?.retry;
    if (!retry || (!retry.message && !retry.fileUrl)) continue;
    const key = row.reference_id ?? `${row.phone_number}|${retry.message ?? ""}`;
    const sentAt = row.reference_id ? lastSent.get(row.reference_id) : undefined;
    if (sentAt && sentAt > row.created_at) continue;
    const prev = newest.get(key);
    if (!prev || prev.created_at < row.created_at) newest.set(key, row);
  }
  return [...newest.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export async function loadWaitingBills(organizationId: string): Promise<WaitingBill[]> {
  const since = new Date(Date.now() - WAITING_BILLS_DAYS * 86_400_000).toISOString();
  const failed: LogRow[] = [];
  for (let from = 0; from < 2000; from += 1000) {
    const { data, error } = await supabase
      .from("whatsapp_logs")
      .select("id, phone_number, reference_id, reference_type, created_at, status, error_message, provider_response")
      .eq("organization_id", organizationId)
      .eq("provider", "builtin")
      .eq("status", "failed")
      .ilike("error_message", "%not connected%")
      .gte("created_at", since)
      .order("created_at", { ascending: true })
      .range(from, from + 999);
    if (error) throw error;
    failed.push(...((data ?? []) as unknown as LogRow[]));
    if (!data || data.length < 1000) break;
  }
  if (!failed.length) return [];

  const refIds = [...new Set(failed.map((r) => r.reference_id).filter((v): v is string => !!v))];
  const sent = await fetchInIdBatches<Pick<LogRow, "reference_id" | "created_at">>(refIds, (batch) =>
    supabase
      .from("whatsapp_logs")
      .select("reference_id, created_at")
      .eq("organization_id", organizationId)
      .in("status", SENT)
      .in("reference_id", batch),
  );
  const rows = pickWaitingBills(failed, sent);
  const saleIds = [...new Set(rows.map((r) => r.reference_id).filter((v): v is string => !!v))];
  const sales = await fetchInIdBatches<{ id: string; sale_number: string | null; customer_name: string | null }>(
    saleIds,
    (batch) => supabase.from("sales").select("id, sale_number, customer_name").eq("organization_id", organizationId).in("id", batch),
  );
  const saleById = new Map(sales.map((s) => [s.id, s]));
  return rows.map((r) => {
    const retry = r.provider_response?.retry ?? {};
    const sale = r.reference_id ? saleById.get(r.reference_id) : undefined;
    return {
      logId: r.id,
      phone: r.phone_number,
      referenceId: r.reference_id,
      failedAt: r.created_at,
      message: String(retry.message ?? ""),
      fileUrl: retry.fileUrl ? String(retry.fileUrl) : null,
      filename: String(retry.filename || "Invoice.pdf"),
      saleNumber: sale?.sale_number ?? null,
      customerName: sale?.customer_name ?? null,
    };
  });
}

/** Send one waiting bill again, exactly as saved (bill text and PDF link). */
export async function sendWaitingBill(organizationId: string, bill: WaitingBill): Promise<void> {
  const { data, error } = await supabase.functions.invoke("send-whatsapp", {
    body: {
      organizationId,
      phone: bill.phone,
      message: bill.message,
      templateType: "sales_invoice",
      referenceId: bill.referenceId,
      // Not "sale": the saved text already has the group invite line, and "sale" would add it again.
      referenceType: "sale_waiting",
      documentUrl: bill.fileUrl || undefined,
      documentFilename: bill.filename,
      useWappConnect: true,
      manualResend: true,
    },
  });
  if (error) throw new Error(await getEdgeFunctionErrorMessage(error, data, "Not sent"));
  if (data?.success === false) throw new Error(String(data.error || "Not sent"));
}
