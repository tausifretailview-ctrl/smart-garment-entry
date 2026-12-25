import { logError } from "@/lib/errorLogger";

/**
 * Bill WhatsApp auto-send runs in the shop's browser after the bill is saved (the PDF is made
 * there). When it gave up, nothing was recorded: 25 Dec 2026 check found ~400 POS bills in 14 days
 * with no WhatsApp log at all (Dua by Saleem's 157 of 179). These helpers retry the steps that
 * fail on a shaky shop connection and record why a bill was not sent (app_error_logs,
 * operation "bill_whatsapp_not_sent"), so the cause shows on Admin Health.
 */

export const BILL_WHATSAPP_NOT_SENT = "bill_whatsapp_not_sent";

export type BillWhatsAppNotSentReason =
  | "pdf_not_made"
  | "pdf_upload_failed"
  | "send_request_failed"
  | "auto_send_error";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Run a network step; on a failure try again after `delaysMs` (default once after 2 s). */
export async function retryStep<T>(run: () => Promise<T>, delaysMs: readonly number[] = [2000]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (err) {
      if (attempt >= delaysMs.length) throw err;
      await sleep(delaysMs[attempt]);
    }
  }
}

/**
 * functions.invoke resolves with { error } instead of throwing. A fetch/relay error means the
 * request never reached send-whatsapp (no log row there), so it is worth one more try; an HTTP
 * error is send-whatsapp's own answer (already logged there, or a duplicate skip).
 */
export function isSendRequestNotDelivered(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = String((error as { name?: unknown }).name ?? "");
  return name === "FunctionsFetchError" || name === "FunctionsRelayError";
}

export function recordBillWhatsAppNotSent(
  organizationId: string,
  saleId: string,
  reason: BillWhatsAppNotSentReason,
  error?: unknown,
): void {
  void logError(
    {
      operation: BILL_WHATSAPP_NOT_SENT,
      organizationId,
      additionalContext: { sale_id: saleId, reason },
    },
    error ?? new Error(`Bill WhatsApp not sent: ${reason}`),
  );
}
