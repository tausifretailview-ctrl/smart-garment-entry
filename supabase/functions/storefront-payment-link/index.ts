import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cleanOrderRef, isStoreOrderMessage } from "../_shared/storefrontOrderConfirm.ts";
import {
  onlinePayAmountFromOrder,
  safeStoreReturnUrl,
  websiteGatewayFor,
} from "../_shared/websiteOrderPayment.ts";

// storefront-payment-link (SQL 200, Dec 2026): a payment link for each website order, made with the
// shop's own Razorpay / PhonePe gateway (Settings → Payments). The link opens Google Pay, PhonePe,
// Paytm etc. — NPCI lets a website open those apps with the amount only for a verified merchant,
// which a gateway is; a plain UPI ID is declined. Money settles to the shop's own gateway account.
//
// Public (verify_jwt = false):
//   { mode: "check", slug }                              → { gateway: "razorpay" | "phonepe" | null }
//   { mode: "create", slug, customerPhone, message, orderRef, returnUrl }
//                                                        → { paymentUrl }
// "create" only works for a Booked order saved in the last 30 minutes for that store + mobile with
// exactly that text, and the amount comes from that saved order ("Pay ₹X online").

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const FRESH_MINUTES = 30;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

async function sha256Hex(input: string): Promise<string> {
  const buffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buffer)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Invalid JSON" });
  }

  const slug = String(body.slug ?? "").trim().toLowerCase();
  if (!slug || slug.length > 80 || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) return json(400, { error: "Invalid store" });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: orgRow } = await db.rpc("resolve_organization_by_public_slug", { p_slug: slug });
  const orgId = String((Array.isArray(orgRow) ? orgRow[0]?.id : orgRow?.id) ?? "");
  if (!UUID_RE.test(orgId)) return json(404, { error: "Store not found" });

  const [{ data: settings }, { data: secrets }] = await Promise.all([
    db.from("payment_gateway_settings").select("*").eq("organization_id", orgId).maybeSingle(),
    db.from("payment_gateway_secrets").select("*").eq("organization_id", orgId).maybeSingle(),
  ]);
  const gateway = websiteGatewayFor(settings, secrets);
  if (body.mode === "check") return json(200, { gateway });
  if (!gateway) return json(200, { error: "This store has no online payment set up", gateway: null });

  const phoneDigits = String(body.customerPhone ?? "").replace(/\D/g, "");
  const savedText = String(body.message ?? "").trim();
  const orderRef = cleanOrderRef(body.orderRef);
  if (phoneDigits.length < 10 || phoneDigits.length > 15) return json(400, { error: "Invalid mobile" });
  if (!isStoreOrderMessage(savedText) || savedText.length > 1000) return json(400, { error: "Not an order" });

  const since = new Date(Date.now() - FRESH_MINUTES * 60_000).toISOString();
  const { data: rows } = await db
    .from("website_enquiries")
    .select("id, kind, status, customer_name, customer_phone, message, created_at")
    .eq("organization_id", orgId)
    .eq("customer_phone", phoneDigits)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(5);
  const order = (rows ?? []).find((r: { message: string | null }) => String(r.message ?? "").trim() === savedText);
  if (!order || order.kind !== "order") return json(404, { error: "Order not found" });
  if (order.status !== "new") return json(409, { error: "This order is already paid or closed" });

  const amount = onlinePayAmountFromOrder(order.message);
  if (amount === null || amount > 1_000_000) return json(400, { error: "No online amount on this order" });

  // Same order asked twice (double tap, back button): give the same link.
  const { data: existing } = await db
    .from("payment_links")
    .select("payment_url, status")
    .eq("organization_id", orgId)
    .eq("website_order_id", order.id)
    .eq("status", "created")
    .not("payment_url", "is", null)
    .limit(1);
  if (existing?.[0]?.payment_url) return json(200, { paymentUrl: existing[0].payment_url, gateway });

  const { data: site } = await db
    .from("website_settings")
    .select("custom_domain")
    .eq("organization_id", orgId)
    .maybeSingle();
  const returnUrl = safeStoreReturnUrl(body.returnUrl, site?.custom_domain ?? null);
  const shopName = String(settings?.upi_business_name ?? "").trim();
  const description = `Order ${orderRef || ""}${shopName ? ` · ${shopName}` : ""}`.trim().slice(0, 240);

  let paymentUrl = "";
  let gatewayLinkId = "";

  if (gateway === "razorpay") {
    const auth = btoa(`${settings!.razorpay_key_id}:${secrets!.razorpay_key_secret}`);
    const payload: Record<string, unknown> = {
      amount: Math.round(amount * 100),
      currency: "INR",
      accept_partial: false,
      description,
      reference_id: `W${String(order.id).replace(/-/g, "").slice(0, 24)}${Date.now().toString(36)}`.slice(0, 40),
      customer: { name: String(order.customer_name ?? "").slice(0, 80) || "Customer", contact: `+91${phoneDigits.slice(-10)}` },
      notify: { sms: false, email: false },
      reminder_enable: false,
      expire_by: Math.floor(Date.now() / 1000) + 24 * 60 * 60,
      notes: { website_order_id: order.id, order_ref: orderRef },
    };
    if (returnUrl) {
      payload.callback_url = returnUrl;
      payload.callback_method = "get";
    }
    const res = await fetch("https://api.razorpay.com/v1/payment_links", {
      method: "POST",
      headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      console.error(`storefront-payment-link: Razorpay ${res.status}`, await res.text());
      return json(502, { error: "Could not open the payment page" });
    }
    const data = await res.json();
    paymentUrl = String(data.short_url ?? "");
    gatewayLinkId = String(data.id ?? "");
  } else {
    const transactionId = `W${Date.now()}${Math.random().toString(36).slice(2, 8)}`.slice(0, 34);
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const payload = {
      merchantId: settings!.phonepe_merchant_id,
      merchantTransactionId: transactionId,
      merchantUserId: `W${phoneDigits.slice(-10)}`,
      amount: Math.round(amount * 100),
      redirectUrl: returnUrl ?? `${supabaseUrl}/functions/v1/phonepe-webhook?txnId=${transactionId}`,
      redirectMode: "REDIRECT",
      callbackUrl: `${supabaseUrl}/functions/v1/phonepe-webhook`,
      mobileNumber: phoneDigits.slice(-10),
      paymentInstrument: { type: "PAY_PAGE" },
    };
    const payloadBase64 = btoa(JSON.stringify(payload));
    const checksum = `${await sha256Hex(payloadBase64 + "/pg/v1/pay" + secrets!.phonepe_salt_key)}###${secrets!.phonepe_salt_index || "1"}`;
    const res = await fetch("https://api.phonepe.com/apis/hermes/pg/v1/pay", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-VERIFY": checksum },
      body: JSON.stringify({ request: payloadBase64 }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      console.error(`storefront-payment-link: PhonePe ${res.status}`, JSON.stringify(data));
      return json(502, { error: "Could not open the payment page" });
    }
    paymentUrl = String(data.data?.instrumentResponse?.redirectInfo?.url ?? "");
    gatewayLinkId = transactionId;
  }

  if (!paymentUrl || !gatewayLinkId) return json(502, { error: "Could not open the payment page" });

  const { error: insertError } = await db.from("payment_links").insert({
    organization_id: orgId,
    website_order_id: order.id,
    customer_name: String(order.customer_name ?? "Customer").slice(0, 120),
    customer_phone: phoneDigits,
    invoice_number: orderRef || null,
    amount,
    gateway,
    gateway_link_id: gatewayLinkId,
    payment_url: paymentUrl,
    status: "created",
  });
  if (insertError) {
    // Without this row the webhook cannot find the order, so do not send the shopper to pay.
    console.error("storefront-payment-link: could not save the link", insertError);
    return json(500, { error: "Could not open the payment page" });
  }

  return json(200, { paymentUrl, gateway });
});
