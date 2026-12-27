import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import * as PDFLib from "https://esm.sh/pdf-lib@1.17.1";
import { sendViaBuiltinGateway } from "../_shared/builtinGatewaySend.ts";
import { resolveWappConnectFileUrl, sendViaWappConnect } from "../_shared/wappConnectSend.ts";
import { loadCreditBlockReason } from "../_shared/whatsappCredits.ts";
import {
  buildOrderConfirmText,
  cleanOrderRef,
  type ConfirmLineInput,
  isOnlinePayOrder,
  isStoreOrderMessage,
  parseStoreOrder,
  shopperWhatsAppNumber,
} from "../_shared/storefrontOrderConfirm.ts";
import { buildOrderConfirmPdf } from "../_shared/storefrontOrderPdf.ts";

// storefront-order-whatsapp (Dec 2026): right after a shopper places an order on the shop's
// website, send them "Order confirmed" text + an order PDF from the shop's own WhatsApp number
// (Settings → WhatsApp: Ezzy ERP WhatsApp or WappConnect). Shops on the Meta Business API are
// skipped: Meta refuses free text to a number that has not written first.
//
// Public (verify_jwt = false). Abuse limits: only an order saved in website_enquiries in the last
// 15 minutes for that store + mobile, only once per order, and the content must be that saved order.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const TEMPLATE_TYPE = "website_order_confirm";
const FRESH_MINUTES = 15;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

function readLines(raw: unknown): ConfirmLineInput[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 61).map((l: Record<string, unknown>) => ({
    productId: typeof l?.productId === "string" && UUID_RE.test(l.productId) ? l.productId : null,
    code: String(l?.code ?? ""),
    size: l?.size == null || l.size === "" ? null : String(l.size),
    qty: Number(l?.qty),
    priceLabel: l?.priceLabel == null || l.priceLabel === "" ? null : String(l.priceLabel),
  }));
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
  const phoneDigits = String(body.customerPhone ?? "").replace(/\D/g, "");
  const savedText = String(body.message ?? "").trim();
  const lines = readLines(body.lines);
  const orderRef = cleanOrderRef(body.orderRef);
  if (!slug || slug.length > 80 || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) return json(400, { error: "Invalid store" });
  if (phoneDigits.length < 10 || phoneDigits.length > 15) return json(400, { error: "Invalid mobile" });
  if (!isStoreOrderMessage(savedText) || savedText.length > 1000) return json(400, { error: "Not an order" });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const { data: orgRow } = await db.rpc("resolve_organization_by_public_slug", { p_slug: slug });
  const orgId = String((Array.isArray(orgRow) ? orgRow[0]?.id : orgRow?.id) ?? "");
  if (!UUID_RE.test(orgId)) return json(404, { error: "Store not found" });

  // The order the shopper just placed (same text, same mobile, last few minutes).
  const since = new Date(Date.now() - FRESH_MINUTES * 60_000).toISOString();
  const { data: enquiries } = await db
    .from("website_enquiries")
    .select("id, customer_name, customer_phone, message, created_at")
    .eq("organization_id", orgId)
    .eq("customer_phone", phoneDigits)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(5);
  const enquiry = (enquiries ?? []).find((e: { message: string | null }) => String(e.message ?? "").trim() === savedText);
  if (!enquiry) return json(404, { skipped: true, reason: "order not found" });

  // "Pay ₹X online": no "Order confirmed" before the money is in. The payment step sends it with
  // "Paid online" (and alerts the shop's number) once the gateway confirms: websiteOrderPaidWhatsApp.ts.
  if (isOnlinePayOrder(String(enquiry.message))) return json(200, { skipped: true, reason: "sent after payment" });

  const order = parseStoreOrder(String(enquiry.message), lines);
  if (!order) return json(400, { skipped: true, reason: "order lines do not match" });

  const { data: already } = await db
    .from("whatsapp_logs")
    .select("id")
    .eq("organization_id", orgId)
    .eq("template_type", TEMPLATE_TYPE)
    .eq("reference_id", enquiry.id)
    .limit(1);
  if (already?.length) return json(200, { skipped: true, reason: "already sent" });

  const { data: wa } = await db
    .from("whatsapp_api_settings")
    .select("is_active, send_provider")
    .eq("organization_id", orgId)
    .maybeSingle();
  const provider = String(wa?.send_provider ?? "");
  if (!wa?.is_active || (provider !== "builtin" && provider !== "wappconnect")) {
    return json(200, { skipped: true, reason: "shop WhatsApp not linked" });
  }
  let instanceId = "";
  if (provider === "wappconnect") {
    const { data: secret } = await db
      .from("whatsapp_wappconnect_secrets")
      .select("instance_id")
      .eq("organization_id", orgId)
      .maybeSingle();
    instanceId = String(secret?.instance_id ?? "").trim();
    if (!instanceId) return json(200, { skipped: true, reason: "no WappConnect instance" });
  } else {
    const blocked = await loadCreditBlockReason(db, orgId);
    if (blocked) return json(200, { skipped: true, reason: "message balance over" });
  }

  const [{ data: settings }, { data: org }] = await Promise.all([
    db.from("settings").select("business_name, address, mobile_number, gst_number, email_id").eq("organization_id", orgId).maybeSingle(),
    db.from("organizations").select("name, settings").eq("id", orgId).maybeSingle(),
  ]);
  const profile = (org?.settings as Record<string, any> | null)?.storefront_profile ?? {};
  const shopName = String(profile?.name || settings?.business_name || org?.name || "").trim();
  const shopAddress = String(profile?.address || settings?.address || "").trim();
  const shopPhone = String(settings?.mobile_number ?? "").trim();

  const productIds = [...new Set(order.lines.map((l) => l.productId).filter(Boolean))] as string[];
  const names: Record<string, string> = {};
  if (productIds.length) {
    const { data: products } = await db
      .from("products")
      .select("id, product_name")
      .eq("organization_id", orgId)
      .in("id", productIds.slice(0, 60));
    for (const p of products ?? []) names[p.id] = String(p.product_name ?? "");
  }

  const text = buildOrderConfirmText({
    shopName,
    shopPhone,
    customerName: String(enquiry.customer_name ?? ""),
    orderRef,
    order,
    names,
  });
  const to = shopperWhatsAppNumber(phoneDigits);
  const fileName = `Order_${(orderRef || "confirmation").replace(/[^\w-]+/g, "_")}.pdf`;

  let fileUrl = "";
  try {
    const pdfBase64 = await buildOrderConfirmPdf(PDFLib, {
      shopName,
      shopAddress,
      shopPhone,
      shopGst: String(settings?.gst_number ?? "").trim(),
      shopEmail: String(settings?.email_id ?? "").trim(),
      customerName: String(enquiry.customer_name ?? ""),
      customerPhone: phoneDigits,
      orderRef,
      orderDate: new Date(enquiry.created_at),
      order,
      names,
    });
    fileUrl = await resolveWappConnectFileUrl(db, orgId, pdfBase64, fileName, Deno.env.get("SUPABASE_URL") ?? "");
  } catch (err) {
    // Text still goes out; the shop can resend the bill from the ERP.
    console.error("[storefront-order-whatsapp] PDF failed:", orgId, err);
  }

  const result = provider === "builtin"
    ? await sendViaBuiltinGateway(orgId, to, { message: text, fileUrl: fileUrl || undefined, filename: fileName })
    : await sendViaWappConnect(instanceId, to, { message: text, fileUrl: fileUrl || undefined, filename: fileName });

  await db.from("whatsapp_logs").insert({
    organization_id: orgId,
    phone_number: to,
    message: text,
    template_type: TEMPLATE_TYPE,
    status: result.success ? "sent" : "failed",
    wamid: result.messageId || null,
    error_message: result.success ? null : String(result.error || "send failed"),
    reference_id: enquiry.id,
    reference_type: "website_enquiry",
    sent_at: new Date().toISOString(),
    provider,
  });
  if (!result.success) {
    console.error(`[storefront-order-whatsapp] send to ...${to.slice(-4)} failed:`, result.error);
    return json(200, { success: false, error: "WhatsApp not sent" });
  }
  return json(200, { success: true, pdf: Boolean(fileUrl) });
});
