import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { friendlyGatewayError, gatewayRequest, whatsAppSessionOrg } from "./builtinGatewaySend.ts";
import { formatPhoneNumber } from "./whatsappPhone.ts";
import { planWappConnectSendSteps } from "./wappConnectSend.ts";
import { loadCreditBlockReason } from "./whatsappCredits.ts";

/**
 * Ezzy ERP WhatsApp bills that failed are sent again by themselves, one by one with a gap (the gateway
 * waits 8-15 s between bills), so a long list never floods the shop's number.
 *
 * - Dec 2026: only bills that failed with "not connected", after the number linked again.
 * - 31 Dec 2026 (Tausif, after the server's disk filled up and bills failed with ENOSPC): any bill that
 *   failed for a server-side reason (disk full, gateway restarting, timeout, PDF download) is resent too,
 *   on the next "connected" event or after the shop's next bill goes out, at most MAX_RESEND_TRIES times.
 */

/** error_message of a failed bill handed to the gateway to resend (status pending meanwhile). */
export const RESEND_MARK = "Resending after WhatsApp linked again";
/** Bills that failed within this window are resent. */
export const RESEND_WINDOW_MS = 24 * 60 * 60 * 1000;
/**
 * A bill handed to the gateway stays with it this long before it may be handed over again. Baileys
 * reconnects several times a day, and every reconnect fires a resend; without this gate a bill still in
 * the gateway's queue (or sent, with its result report lost) went out twice.
 */
const RESEND_RETRY_AFTER_MS = 30 * 60 * 1000;
/** A bill that keeps failing is given up after this many automatic tries (Retry by hand still works). */
export const MAX_RESEND_TRIES = 3;

/** Failures a resend cannot fix: wrong number, the day's limit, a bad file or an empty message. */
const PERMANENT_ERROR_RE =
  /invalid phone|with country code|daily send limit|message is required|requires a message|must be https|file too large|invalid group|credits/i;

/** Whether a failed Ezzy ERP WhatsApp send is worth sending again by itself. */
export function isRetryableBuiltinError(error: string | null | undefined): boolean {
  const e = String(error ?? "").trim();
  if (!e) return false;
  return !PERMANENT_ERROR_RE.test(e);
}

export interface FailedBill {
  id: string;
  phone_number: string;
  reference_id: string | null;
  message: string | null;
  status: string;
  error_message: string | null;
  created_at: string;
  provider_response: {
    retry?: { message?: string | null; fileUrl?: string | null; filename?: string | null; singleMessage?: boolean };
    /** When this bill was last handed to the gateway for a resend (ISO). */
    resend_handed_at?: string | null;
    /** Automatic resends handed to the gateway so far. */
    resend_tries?: number;
  } | null;
}

/** A pending bill handed to the gateway recently is still its job: leave it alone. */
export function resendHandedRecently(row: Pick<FailedBill, "status" | "provider_response">, now = Date.now()): boolean {
  if (row.status !== "pending") return false;
  const at = Date.parse(String(row.provider_response?.resend_handed_at ?? ""));
  return Number.isFinite(at) && now - at < RESEND_RETRY_AFTER_MS;
}

/** Which failed / pending rows to hand to the gateway now. */
export function isResendCandidate(row: Pick<FailedBill, "status" | "error_message" | "provider_response">, now = Date.now()): boolean {
  if (!row.provider_response?.retry) return false;
  if (row.status === "failed") {
    return isRetryableBuiltinError(row.error_message) && (Number(row.provider_response.resend_tries) || 0) < MAX_RESEND_TRIES;
  }
  return row.status === "pending" && row.error_message === RESEND_MARK && !resendHandedRecently(row, now);
}

/**
 * Hands the bills of these shops (one WhatsApp login: the shop, or its group on Common WhatsApp) that
 * failed in the last 24 hours to the gateway, which sends them one by one with a gap and reports each
 * result (gateway-resend-result). A bill already sent again by hand, or an older failed try of the same
 * bill, is not sent twice. Returns how many were handed over.
 */
export async function resendFailedBills(
  supabaseAdmin: SupabaseClient,
  sessionOrgId: string,
  memberOrgIds: string[],
): Promise<number> {
  const since = new Date(Date.now() - RESEND_WINDOW_MS).toISOString();
  const orgIds = memberOrgIds.length ? memberOrgIds : [sessionOrgId];
  const { data, error } = await supabaseAdmin
    .from("whatsapp_logs")
    .select("id, phone_number, reference_id, message, status, error_message, created_at, provider_response")
    .in("organization_id", orgIds)
    .eq("provider", "builtin")
    .in("status", ["failed", "pending"])
    .gte("created_at", since)
    .not("provider_response->retry", "is", null)
    .order("created_at", { ascending: true })
    .limit(300);
  if (error) throw error;
  const candidates = ((data ?? []) as FailedBill[]).filter((row) => isResendCandidate(row));
  if (!candidates.length) return 0;

  if (await loadCreditBlockReason(supabaseAdmin, sessionOrgId)) return 0;

  const billKey = (row: { phone_number: string; reference_id: string | null; message?: string | null }) =>
    `${row.phone_number}|${row.reference_id ?? row.message ?? ""}`;
  // Sent later (by hand or a newer bill send) for the same customer and bill: skip.
  const { data: sentRows } = await supabaseAdmin
    .from("whatsapp_logs")
    .select("phone_number, reference_id, message, created_at")
    .in("organization_id", orgIds)
    .in("status", ["sent", "delivered", "read"])
    .gte("created_at", since)
    .in("phone_number", [...new Set(candidates.map((r) => r.phone_number))]);
  const lastSent = new Map<string, string>();
  for (const row of (sentRows ?? []) as { phone_number: string; reference_id: string | null; message: string | null; created_at: string }[]) {
    const key = billKey(row);
    if (!lastSent.has(key) || lastSent.get(key)! < row.created_at) lastSent.set(key, row.created_at);
  }
  const newest = new Map<string, FailedBill>();
  const skipped: string[] = [];
  for (const row of candidates) {
    const key = billKey(row);
    const sentAt = lastSent.get(key);
    if (sentAt && sentAt > row.created_at) {
      skipped.push(row.id);
      continue;
    }
    const prev = newest.get(key);
    if (prev) skipped.push(prev.id);
    newest.set(key, row);
  }
  if (skipped.length) {
    await supabaseAdmin
      .from("whatsapp_logs")
      .update({ status: "failed", error_message: "Not resent: this bill was sent again later" })
      .in("id", skipped);
  }

  const jobs = [...newest.values()].flatMap((row) => {
    const retry = row.provider_response?.retry ?? {};
    const phone = formatPhoneNumber(row.phone_number);
    const fileUrl = String(retry.fileUrl ?? "").trim();
    const steps = planWappConnectSendSteps({
      hasFile: Boolean(fileUrl),
      message: String(retry.message ?? ""),
      singleMessage: retry.singleMessage !== false,
    }).map((step) => ({ kind: step.role === "file" ? "file" : "text", message: step.message }));
    if (!phone || !steps.length) return [];
    return [{ logId: row.id, phone, fileUrl: fileUrl || undefined, filename: retry.filename || "Invoice.pdf", steps }];
  });
  if (!jobs.length) return 0;

  const handedAt = new Date().toISOString();
  const byId = new Map([...newest.values()].map((r) => [r.id, r]));
  // Claim each bill only if it is still as read, so two sends of the shop at the same moment never
  // hand the same bill over twice.
  const claimed = await Promise.all(
    jobs.map(async (job) => {
      const prev = byId.get(job.logId)!;
      const tries = (Number(prev.provider_response?.resend_tries) || 0) + (prev.status === "failed" ? 1 : 0);
      let q = supabaseAdmin
        .from("whatsapp_logs")
        .update({
          status: "pending",
          error_message: RESEND_MARK,
          provider_response: { ...(prev.provider_response ?? {}), resend_handed_at: handedAt, resend_tries: tries },
        })
        .eq("id", job.logId)
        .eq("status", prev.status);
      q = prev.error_message === null ? q.is("error_message", null) : q.eq("error_message", prev.error_message);
      const { data: rows } = await q.select("id");
      return rows && rows.length ? job : null;
    }),
  );
  const handed = claimed.filter((j): j is (typeof jobs)[number] => j !== null);
  if (!handed.length) return 0;
  const ids = handed.map((j) => j.logId);
  const result = await gatewayRequest(`/sessions/${encodeURIComponent(sessionOrgId)}/resend`, {
    method: "POST",
    body: { jobs: handed },
  });
  if (!result.ok || result.data.success === false) {
    // Left failed, so the next try hands them over again.
    await supabaseAdmin
      .from("whatsapp_logs")
      .update({
        status: "failed",
        error_message: friendlyGatewayError(String(result.data?.error ?? "WhatsApp session is not connected")),
      })
      .in("id", ids)
      .eq("error_message", RESEND_MARK);
    return 0;
  }
  return handed.length;
}

/** Every shop that sends through this shop's login: itself, and its group's other shops on Common WhatsApp. */
export async function whatsAppSessionMemberOrgs(supabaseAdmin: SupabaseClient, organizationId: string): Promise<string[]> {
  const { data, error } = await supabaseAdmin.rpc("whatsapp_session_member_orgs", { p_organization_id: organizationId });
  const ids = !error && Array.isArray(data) ? (data as unknown[]).map((v) => String(v)).filter(Boolean) : [];
  return ids.includes(organizationId) ? ids : [organizationId, ...ids];
}

/** After a shop's bill went out: hand its login's earlier failed bills to the gateway (never throws). */
export async function resendFailedBillsAfterSend(supabaseAdmin: SupabaseClient, organizationId: string): Promise<void> {
  try {
    const sessionOrg = await whatsAppSessionOrg(organizationId);
    const handed = await resendFailedBills(supabaseAdmin, sessionOrg, await whatsAppSessionMemberOrgs(supabaseAdmin, sessionOrg));
    if (handed) console.log(`[builtin-resend] handed ${handed} failed bills of ${sessionOrg} to the gateway`);
  } catch (e) {
    console.error("[builtin-resend] resend after send failed", e);
  }
}
