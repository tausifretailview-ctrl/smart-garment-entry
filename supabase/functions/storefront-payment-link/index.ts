import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cleanOrderRef, isStoreOrderMessage } from "../_shared/storefrontOrderConfirm.ts";
import { sendWebsiteOrderPaidWhatsAppInBackground } from "../_shared/websiteOrderPaidWhatsApp.ts";
import {
  onlinePayAmountFromOrder,
  safeStoreReturnUrl,
  websiteGatewayFor,
  websiteRazorpayTestReady,
  markWebsiteOrderPaidOnline,
} from "../_shared/websiteOrderPayment.ts";
import { checkOnlinePayAmount, loadWebsiteOrderPricing } from "../_shared/websiteOrderAmount.ts";
import { recheckOpenLink, RECHECK_MAX_AGE_MS, sweepOpenWebsitePayments } from "../_shared/websitePaymentRecheck.ts";
import {
  isInternalDispatch,
  isServiceRoleRequest,
  parseDispatchTicketFromBody,
  parseDispatchTicketHeader,
} from "../_shared/internalDispatch.ts";

// storefront-payment-link (SQL 200, Dec 2026): a payment link for each website order, made with the
// shop's own Razorpay / PhonePe gateway (Settings → Payments). The link opens Google Pay, PhonePe,
// Paytm etc. — NPCI lets a website open those apps with the amount only for a verified merchant,
// which a gateway is; a plain UPI ID is declined. Money settles to the shop's own gateway account.
//
// Public (verify_jwt = false):
//   { mode: "check", slug }                              → { gateway: "razorpay" | "phonepe" | null }
//   { mode: "create", slug, customerPhone, message, orderRef, returnUrl }
//                                                        → { paymentUrl }
//   { mode: "order", slug, customerPhone, message, orderRef }  (Razorpay Standard Checkout)
//                                                        → { orderId, amount (paise), currency, keyId, name, test }
//   { mode: "verify", slug, razorpay_order_id, razorpay_payment_id, razorpay_signature }
//                                                        → { paid: true, test } | 400 on a bad signature
//   { mode: "status", slug, razorpay_order_id }          → { paid }   (after a reload)
//   { mode: "unpaid", slug, customerPhone, message }     → { ok }     (payment could not start:
//                                                          the waiting order becomes Booked)
// Internal (pg_cron every 10 minutes with a one-time ticket, SQL 248):
//   { mode: "sweep", ticket }                            → { checked, paid }  asks Razorpay / PhonePe
//                                                          about payments still open and records the paid ones
// "create" and "order" only work for a Booked order saved in the last 30 minutes for that store +
// mobile with exactly that text, and the amount comes from that saved order ("Pay ₹X online").
// The Key Secret never leaves the server: the browser only gets the Key ID and the order id.
// Test keys (rzp_test_): only when the store asks with test: true (?paytest=1 on the store page),
// saved as gateway "razorpay_test", and a test payment never marks the order paid.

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

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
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

  if (body.mode === "sweep") {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    if (!(await isCronCall(req, body, admin))) return json(401, { error: "Not authorized" });
    return json(200, await sweepOpenWebsitePayments(admin));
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
  // Razorpay Standard Checkout (popup on the store page): live keys, or test keys when asked for.
  const razorpayTest = !gateway && body.test === true && websiteRazorpayTestReady(settings, secrets);
  const standardCheckout = gateway === "razorpay" || razorpayTest;
  if (body.mode === "check") {
    return json(200, {
      gateway: razorpayTest ? "razorpay" : gateway,
      checkout: standardCheckout ? "standard" : gateway ? "link" : null,
      test: razorpayTest,
      // This version handles SQL 230 "awaiting payment" orders (order / unpaid / status modes).
      // The store saves orders that way only when it sees this, so an older function still works.
      awaiting: true,
    });
  }

  if (body.mode === "verify") {
    if (!standardCheckout && !websiteRazorpayTestReady(settings, secrets)) {
      return json(400, { error: "This store has no Razorpay checkout" });
    }
    return await verifyRazorpayPayment(db, orgId, body, settings!, secrets!);
  }

  if (body.mode === "status") return await razorpayOrderStatus(db, orgId, body, settings, secrets);

  if (body.mode === "unpaid" ? false : body.mode === "order" ? !standardCheckout : !gateway) {
    return json(200, { error: "This store has no online payment set up", gateway: null });
  }

  const phoneDigits = String(body.customerPhone ?? "").replace(/\D/g, "");
  const savedText = String(body.message ?? "").trim();
  const orderRef = cleanOrderRef(body.orderRef);
  if (phoneDigits.length < 10 || phoneDigits.length > 15) return json(400, { error: "Invalid mobile" });
  if (!isStoreOrderMessage(savedText) || savedText.length > 1000) return json(400, { error: "Not an order" });

  const since = new Date(Date.now() - FRESH_MINUTES * 60_000).toISOString();
  const { data: rows } = await db
    .from("website_enquiries")
    .select("id, kind, status, customer_name, customer_phone, message, order_lines, created_at")
    .eq("organization_id", orgId)
    .eq("customer_phone", phoneDigits)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(5);
  const order = (rows ?? []).find((r: { message: string | null }) => String(r.message ?? "").trim() === savedText);
  if (!order || order.kind !== "order") return json(404, { error: "Order not found" });
  // new = Booked; awaiting_payment = "Place order & pay" saved, not paid yet (SQL 230).
  if (order.status !== "new" && order.status !== "awaiting_payment") {
    return json(409, { error: "This order is already paid or closed" });
  }

  // Online payment could not start at all: show the order to the shop as Booked (pay by QR).
  if (body.mode === "unpaid") {
    // Also for an order already Booked (status new): the update is what tells the ERP to show the
    // "New website order" alert, which waits for payment on an online-pay order.
    await db.from("website_enquiries").update({ status: "new" }).eq("id", order.id).eq("organization_id", orgId);
    return json(200, { ok: true });
  }

  const claimedAmount = onlinePayAmountFromOrder(order.message);
  if (claimedAmount === null || claimedAmount > 1_000_000) return json(400, { error: "No online amount on this order" });

  // The order text comes from the shopper's browser: price the saved lines with the shop's own
  // website prices (and the real offer code / points) before asking for money (audit 2 Jan 2027).
  const pricing = await loadWebsiteOrderPricing(db, orgId, order.order_lines, order.message, phoneDigits);
  const amountCheck = checkOnlinePayAmount({ message: order.message, ...pricing });
  if (!amountCheck.ok) {
    console.error(
      `storefront-payment-link: amount check failed (${amountCheck.reason}) order ${order.id}: ` +
        `asks ${claimedAmount}, website prices ${amountCheck.expectedTotal ?? "unknown"}`,
    );
    return json(409, {
      error: "Prices in your bag have changed. Please open your bag again and place the order.",
      reason: "amount_check",
    });
  }
  const amount = amountCheck.amount;

  if (body.mode === "order") {
    return await createRazorpayOrder(db, {
      orgId,
      order,
      amount,
      orderRef,
      phoneDigits,
      keyId: String(settings!.razorpay_key_id),
      keySecret: String(secrets!.razorpay_key_secret),
      shopName: String(settings?.upi_business_name ?? "").trim(),
      test: razorpayTest,
    });
  }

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

// deno-lint-ignore no-explicit-any
type Db = any;

/** Razorpay order for the Standard Checkout popup (POST /v1/orders). Same order again → same id. */
async function createRazorpayOrder(
  db: Db,
  p: {
    orgId: string;
    order: { id: string; customer_name: string | null };
    amount: number;
    orderRef: string;
    phoneDigits: string;
    keyId: string;
    keySecret: string;
    shopName: string;
    test: boolean;
  },
): Promise<Response> {
  const paise = Math.round(p.amount * 100);
  if (paise < 100) return json(400, { error: "Amount must be at least ₹1" });
  const gatewayName = p.test ? "razorpay_test" : "razorpay";
  const reply = (orderId: string) =>
    json(200, { orderId, amount: paise, currency: "INR", keyId: p.keyId, name: p.shopName, test: p.test });

  // Double tap / popup closed and opened again: reuse the Razorpay order already made for it.
  const { data: existing } = await db
    .from("payment_links")
    .select("gateway_link_id, amount")
    .eq("organization_id", p.orgId)
    .eq("website_order_id", p.order.id)
    .eq("gateway", gatewayName)
    .eq("status", "created")
    .like("gateway_link_id", "order_%")
    .limit(1);
  const reuse = existing?.[0];
  if (reuse?.gateway_link_id && Math.round(Number(reuse.amount) * 100) === paise) return reply(reuse.gateway_link_id);

  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: { Authorization: `Basic ${btoa(`${p.keyId}:${p.keySecret}`)}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      amount: paise,
      currency: "INR",
      receipt: (p.orderRef || `W${String(p.order.id).replace(/-/g, "").slice(0, 20)}`).slice(0, 40),
      notes: { website_order_id: p.order.id, order_ref: p.orderRef },
    }),
  });
  if (res.status === 401) {
    console.error("storefront-payment-link: Razorpay refused the shop's keys (401)");
    return json(401, { error: "The shop's Razorpay keys were not accepted" });
  }
  if (!res.ok) {
    console.error(`storefront-payment-link: Razorpay order ${res.status}`, await res.text());
    return json(500, { error: "Could not start the payment" });
  }
  const data = await res.json();
  const orderId = String(data?.id ?? "");
  if (!/^order_[A-Za-z0-9]+$/.test(orderId)) return json(500, { error: "Could not start the payment" });

  const { error: insertError } = await db.from("payment_links").insert({
    organization_id: p.orgId,
    website_order_id: p.order.id,
    customer_name: String(p.order.customer_name ?? "Customer").slice(0, 120),
    customer_phone: p.phoneDigits,
    invoice_number: p.orderRef || null,
    amount: p.amount,
    gateway: gatewayName,
    gateway_link_id: orderId,
    payment_url: null,
    status: "created",
  });
  if (insertError) {
    // Without this row neither the check below nor the webhook can find the order.
    console.error("storefront-payment-link: could not save the Razorpay order", insertError);
    return json(500, { error: "Could not start the payment" });
  }
  return reply(orderId);
}

/**
 * The popup said "paid": check razorpay_signature = HMAC-SHA256(order_id + "|" + payment_id, Key Secret).
 * Only a matching signature marks the order paid (test payments mark only their own row).
 */
async function verifyRazorpayPayment(
  db: Db,
  orgId: string,
  body: Record<string, unknown>,
  settings: Record<string, unknown>,
  secrets: Record<string, unknown>,
): Promise<Response> {
  const orderId = String(body.razorpay_order_id ?? "");
  const paymentId = String(body.razorpay_payment_id ?? "");
  const signature = String(body.razorpay_signature ?? "");
  if (!orderId || !paymentId || !signature) return json(400, { error: "Missing payment details" });
  if (!/^order_[A-Za-z0-9]{1,40}$/.test(orderId) || !/^pay_[A-Za-z0-9]{1,40}$/.test(paymentId) || !/^[0-9a-f]{64}$/i.test(signature)) {
    return json(400, { error: "Invalid payment details" });
  }

  const { data: link } = await db
    .from("payment_links")
    .select("*")
    .eq("organization_id", orgId)
    .eq("gateway_link_id", orderId)
    .maybeSingle();
  if (!link || !link.website_order_id) return json(404, { error: "Payment not found" });

  const keySecret = String(secrets.razorpay_key_secret ?? "");
  const expected = await hmacSha256Hex(keySecret, `${orderId}|${paymentId}`);
  if (!keySecret || !timingSafeEqual(expected, signature.toLowerCase())) {
    console.error("storefront-payment-link: Razorpay signature mismatch");
    return json(400, { error: "Payment could not be verified" });
  }

  // ---- Verified beyond this point ----
  if (link.gateway === "razorpay_test") {
    const now = new Date().toISOString();
    await db
      .from("payment_links")
      .update({ status: "paid", paid_at: now, gateway_payment_id: paymentId, updated_at: now })
      .eq("id", link.id)
      .eq("organization_id", orgId);
    return json(200, { paid: true, test: true });
  }

  // Only money Razorpay has CAPTURED counts (audit 2 Jan 2027). Shops whose account captures by
  // hand: capture now so the money is not refunded. If the payment can't be read, or capture does
  // not go through, the order is left as "Payment not completed" and the webhook (payment.captured
  // / order.paid) finishes it; a signature alone never marks it paid.
  const auth = btoa(`${settings.razorpay_key_id}:${keySecret}`);
  const paise = Math.round(Number(link.amount) * 100);
  let captured = false;
  try {
    const readPayment = () =>
      fetch(`https://api.razorpay.com/v1/payments/${paymentId}`, { headers: { Authorization: `Basic ${auth}` } });
    let res = await readPayment();
    if (!res.ok && res.status >= 500) res = await readPayment(); // one more try on a Razorpay hiccup
    let payment = res.ok ? await res.json() : null;
    if (payment && (payment.order_id !== orderId || Number(payment.amount) !== paise)) {
      console.error(`storefront-payment-link: payment ${paymentId} is not for order ${orderId} / ${paise} paise`);
      return json(400, { error: "Payment could not be verified" });
    }
    if (payment?.status === "authorized") {
      const cap = await fetch(`https://api.razorpay.com/v1/payments/${paymentId}/capture`, {
        method: "POST",
        headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
        body: JSON.stringify({ amount: paise, currency: "INR" }),
      });
      payment = cap.ok ? await cap.json() : payment;
      if (!cap.ok) console.error(`storefront-payment-link: capture ${paymentId} failed ${cap.status}`, await cap.text());
    }
    captured = payment?.status === "captured";
    if (!res.ok) console.error(`storefront-payment-link: could not read payment ${paymentId} (${res.status})`);
  } catch (e) {
    console.error("storefront-payment-link: Razorpay payment fetch/capture failed", e);
  }
  if (!captured) {
    return json(202, {
      paid: false,
      pending: true,
      error: "Your payment is being confirmed by the bank. The shop will confirm your order on WhatsApp",
    });
  }

  const { error, alreadyPaid } = await markWebsiteOrderPaidOnline(db, link, Number(link.amount), paymentId);
  if (error) {
    console.error("storefront-payment-link: could not mark the order paid", error);
    return json(500, { error: "Paid, but the shop could not be updated. The shop will confirm on WhatsApp." });
  }
  // Shop's own number + shopper on WhatsApp, once (the webhook may have marked it paid first).
  if (!alreadyPaid) sendWebsiteOrderPaidWhatsAppInBackground(db, link, Number(link.amount), paymentId);
  return json(200, { paid: true, test: false });
}

/** pg_cron (one-time ticket), the dispatch secret or the service role: never the public. */
async function isCronCall(req: Request, body: unknown, admin: Db): Promise<boolean> {
  if (isInternalDispatch(req) || isServiceRoleRequest(req)) return true;
  const ticket = parseDispatchTicketHeader(req) ?? parseDispatchTicketFromBody(body);
  if (!ticket) return false;
  const { data, error } = await admin.rpc("consume_backup_dispatch_ticket", { p_id: ticket.id, p_token: ticket.token });
  return !error && data === true;
}

/**
 * Was this popup order paid (popup check or webhook)? Only says yes / no. A payment still open is
 * asked about at Razorpay once more here, so a shopper who paid and reloaded sees it confirmed.
 */
async function razorpayOrderStatus(
  db: Db,
  orgId: string,
  body: Record<string, unknown>,
  settings: Record<string, unknown> | null,
  secrets: Record<string, unknown> | null,
): Promise<Response> {
  const orderId = String(body.razorpay_order_id ?? "");
  if (!/^order_[A-Za-z0-9]{1,40}$/.test(orderId)) return json(400, { error: "Invalid payment details" });
  const { data: link } = await db
    .from("payment_links")
    .select("id, organization_id, website_order_id, gateway, gateway_link_id, amount, invoice_number, status, created_at")
    .eq("organization_id", orgId)
    .eq("gateway_link_id", orderId)
    .maybeSingle();
  if (link?.status === "paid") return json(200, { paid: true });
  const age = link ? Date.now() - new Date(link.created_at).getTime() : Infinity;
  if (link?.status === "created" && link.gateway === "razorpay" && age > 15_000 && age < RECHECK_MAX_AGE_MS) {
    return json(200, { paid: await recheckOpenLink(db, link, settings, secrets) });
  }
  return json(200, { paid: false });
}
