// Pine Labs card machine (Plutus Smart) — Cloud Based Integration (SQL 92).
//
// POS calls this function; it calls Pine Labs with the shop's Security Token (which no browser can
// read) and records every attempt in pine_labs_transactions.
//
//   { action: "upload", organizationId, amount, mode: "card"|"upi"|"any", clientId?, counterName?,
//     referencePrefix?, cashier? }                       → { transactionId, ptrn, status: "pending" }
//   { action: "status", organizationId, transactionId }  → { status, message, payment? }
//   { action: "cancel", organizationId, transactionId }  → { status, message }
//
// Deploy: supabase functions deploy pine-labs-terminal  (merging to main does not deploy it).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  buildPineLabsCancel,
  buildPineLabsStatus,
  buildPineLabsTransactionNumber,
  buildPineLabsUpload,
  classifyPineLabsStatus,
  pineLabsUrl,
  readPineLabsPayment,
  readPineLabsUpload,
  type PineLabsAction,
  type PineLabsCredentials,
  type PineLabsEnvironment,
  type PineLabsMode,
  type PineLabsResponse,
} from "../_shared/pineLabs.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

/** One call to Pine Labs. Never logs the request (it carries the Security Token). */
async function callPineLabs(env: PineLabsEnvironment, action: PineLabsAction, body: Record<string, unknown>): Promise<PineLabsResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const res = await fetch(pineLabsUrl(env, action), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    try {
      return JSON.parse(text) as PineLabsResponse;
    } catch {
      throw new Error(`Pine Labs answered ${res.status} (not JSON)`);
    }
  } finally {
    clearTimeout(timer);
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "No authorization header" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    // Establish the caller BEFORE touching the service-role client.
    const asCaller = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await asCaller.auth.getUser();
    if (authError || !user) return json({ error: "Unauthorized" }, 401);

    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    const action = String(body?.action ?? "");
    const organizationId = String(body?.organizationId ?? "");
    if (!organizationId || !["upload", "status", "cancel"].includes(action)) {
      return json({ error: "Missing or unknown action" }, 400);
    }

    const admin = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // The body's organizationId is untrusted: check it against the caller's membership.
    const { data: membership, error: membershipError } = await admin
      .from("organization_members")
      .select("role")
      .eq("user_id", user.id)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (membershipError) return json({ error: "Could not verify shop access" }, 500);
    if (!membership) return json({ error: "Not authorized for this shop" }, 403);

    const [{ data: settings, error: settingsError }, { data: secret, error: secretError }] = await Promise.all([
      admin.from("pine_labs_settings").select("*").eq("organization_id", organizationId).maybeSingle(),
      admin.from("pine_labs_secrets").select("security_token").eq("organization_id", organizationId).maybeSingle(),
    ]);
    if (settingsError || secretError) return json({ error: "Could not load the Pine Labs settings" }, 500);
    if (!settings?.enabled) return json({ error: "The Pine Labs card machine is not switched on for this shop" }, 400);
    const merchantId = String(settings.merchant_id ?? "").trim();
    const storeId = String(settings.store_id ?? "").trim();
    const token = String(secret?.security_token ?? "").trim();
    if (!merchantId || !storeId || !token) {
      return json({ error: "Pine Labs Merchant ID, Store ID or Security Token is missing (Settings → Payment)" }, 400);
    }
    const env: PineLabsEnvironment = settings.environment === "production" ? "production" : "uat";

    // ── upload ───────────────────────────────────────────────────────────────────────────────────
    if (action === "upload") {
      const amount = Number(body?.amount);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) return json({ error: "Invalid amount" }, 400);
      const mode: PineLabsMode = body?.mode === "card" || body?.mode === "upi" ? body.mode : "any";
      // Only a machine of this shop: the shop's own Client ID or one listed under terminals.
      const allowedClients = new Set<string>(
        [String(settings.client_id ?? "").trim(), ...(Array.isArray(settings.terminals) ? settings.terminals : []).map(
          (t: { client_id?: unknown }) => String(t?.client_id ?? "").trim(),
        )].filter(Boolean),
      );
      const askedClient = String(body?.clientId ?? "").trim();
      const clientId = askedClient && allowedClients.has(askedClient) ? askedClient : String(settings.client_id ?? "").trim();
      const creds: PineLabsCredentials = { merchantId, securityToken: token, storeId, clientId: clientId || null };

      const transactionNumber = buildPineLabsTransactionNumber(String(body?.referencePrefix ?? ""), new Date(), Math.random());
      const { data: row, error: insertError } = await admin
        .from("pine_labs_transactions")
        .insert({
          organization_id: organizationId,
          transaction_number: transactionNumber,
          amount: Math.round(amount * 100) / 100,
          requested_mode: mode,
          environment: env,
          store_id: storeId,
          client_id: clientId || null,
          counter_name: String(body?.counterName ?? "").slice(0, 60) || null,
          status: "created",
          created_by: user.id,
        })
        .select("id")
        .single();
      if (insertError || !row) return json({ error: "Could not record the payment request" }, 500);

      let answer: PineLabsResponse;
      try {
        answer = await callPineLabs(env, "upload", buildPineLabsUpload({
          ...creds,
          transactionNumber,
          mode,
          amount,
          cashier: String(body?.cashier ?? "").trim() || null,
          autoCancelMinutes: Number(settings.auto_cancel_minutes) || 5,
        }));
      } catch (e) {
        const message = e instanceof Error && e.name === "AbortError" ? "Pine Labs did not answer in time" : "Could not reach Pine Labs";
        await admin.from("pine_labs_transactions").update({ status: "failed", response_message: message, updated_at: new Date().toISOString() }).eq("id", row.id);
        return json({ error: message }, 502);
      }
      const upload = readPineLabsUpload(answer);
      if (!upload.ok) {
        await admin.from("pine_labs_transactions").update({
          status: "failed",
          response_code: Number(answer?.ResponseCode) || null,
          response_message: upload.message,
          updated_at: new Date().toISOString(),
        }).eq("id", row.id);
        return json({ error: upload.message, transactionId: row.id }, 400);
      }
      await admin.from("pine_labs_transactions").update({
        status: "pending", ptrn: upload.ptrn, response_code: 0,
        response_message: String(answer?.ResponseMessage ?? ""), updated_at: new Date().toISOString(),
      }).eq("id", row.id);
      return json({ transactionId: row.id, ptrn: upload.ptrn, transactionNumber, status: "pending" });
    }

    // ── status / cancel: the attempt must belong to this shop ─────────────────────────────────────
    const transactionId = String(body?.transactionId ?? "");
    const { data: txn, error: txnError } = await admin
      .from("pine_labs_transactions")
      .select("*")
      .eq("id", transactionId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (txnError) return json({ error: "Could not read the payment request" }, 500);
    if (!txn) return json({ error: "Payment request not found" }, 404);
    const creds: PineLabsCredentials = { merchantId, securityToken: token, storeId, clientId: txn.client_id || null };
    const txnEnv: PineLabsEnvironment = txn.environment === "production" ? "production" : "uat";

    // A finished attempt is answered from the record (a paid bill is never asked about again).
    const finished = txn.status === "approved" || txn.status === "failed" || txn.status === "cancelled";
    const recordAnswer = () => json({
      status: txn.status,
      message: txn.response_message ?? "",
      ptrn: txn.ptrn,
      payment: txn.status === "approved"
        ? { paymentMode: txn.payment_mode, rrn: txn.rrn, approvalCode: txn.approval_code, cardNumber: txn.card_number, cardType: txn.card_type, tid: txn.tid }
        : null,
    });
    if (!txn.ptrn) return recordAnswer();

    const readStatus = async () => {
      const answer = await callPineLabs(txnEnv, "status", buildPineLabsStatus(creds, Number(txn.ptrn), txn.transaction_number));
      const state = classifyPineLabsStatus(answer);
      const message = String(answer?.ResponseMessage ?? "");
      if (state === "pending") return { state, message, payment: null };
      const payment = state === "approved" ? readPineLabsPayment(answer) : null;
      await admin.from("pine_labs_transactions").update({
        status: state,
        response_code: Number.isFinite(Number(answer?.ResponseCode)) ? Number(answer?.ResponseCode) : null,
        response_message: message,
        payment_mode: payment?.paymentMode ?? null,
        rrn: payment?.rrn ?? null,
        approval_code: payment?.approvalCode ?? null,
        tid: payment?.tid ?? null,
        mid: payment?.mid ?? null,
        card_number: payment?.cardNumber ?? null,
        card_type: payment?.cardType ?? null,
        invoice_number: payment?.invoiceNumber ?? null,
        batch_number: payment?.batchNumber ?? null,
        acquirer_name: payment?.acquirerName ?? null,
        transaction_data: answer?.TransactionData ?? null,
        updated_at: new Date().toISOString(),
      }).eq("id", txn.id).in("status", ["created", "pending"]);
      return { state, message, payment };
    };

    if (action === "status") {
      if (finished) return recordAnswer();
      try {
        const s = await readStatus();
        return json({
          status: s.state,
          message: s.message,
          ptrn: txn.ptrn,
          payment: s.payment
            ? { paymentMode: s.payment.paymentMode, rrn: s.payment.rrn, approvalCode: s.payment.approvalCode, cardNumber: s.payment.cardNumber, cardType: s.payment.cardType, tid: s.payment.tid }
            : null,
        });
      } catch {
        // Could not ask: the bill is still waiting as far as we know.
        return json({ status: "pending", message: "Could not reach Pine Labs; trying again", ptrn: txn.ptrn, payment: null });
      }
    }

    // ── cancel ───────────────────────────────────────────────────────────────────────────────────
    if (finished) return recordAnswer();
    try {
      // The customer may have paid a moment ago: read the status first, never cancel a paid bill.
      const before = await readStatus();
      if (before.state !== "pending") {
        return json({
          status: before.state, message: before.message, ptrn: txn.ptrn,
          payment: before.payment
            ? { paymentMode: before.payment.paymentMode, rrn: before.payment.rrn, approvalCode: before.payment.approvalCode, cardNumber: before.payment.cardNumber, cardType: before.payment.cardType, tid: before.payment.tid }
            : null,
        });
      }
      const answer = await callPineLabs(txnEnv, "cancel", buildPineLabsCancel(creds, Number(txn.ptrn), Number(txn.amount)));
      if (Number(answer?.ResponseCode) === 0) {
        await admin.from("pine_labs_transactions").update({
          status: "cancelled", response_message: "Cancelled from billing", updated_at: new Date().toISOString(),
        }).eq("id", txn.id).in("status", ["created", "pending"]);
        return json({ status: "cancelled", message: "Cancelled", ptrn: txn.ptrn, payment: null });
      }
      // Not cancelled (e.g. the machine has taken it up): say so, the app keeps waiting.
      return json({ status: "pending", message: String(answer?.ResponseMessage || "The machine has already taken up this bill"), ptrn: txn.ptrn, payment: null, cancelRefused: true });
    } catch {
      return json({ status: "pending", message: "Could not reach Pine Labs to cancel", ptrn: txn.ptrn, payment: null, cancelRefused: true });
    }
  } catch (e) {
    console.error("pine-labs-terminal failed:", e instanceof Error ? e.message : "unknown error");
    return json({ error: "Unexpected error" }, 500);
  }
});
