import * as PDFLib from "https://esm.sh/pdf-lib@1.17.1";
import { sendViaBuiltinGateway } from "./builtinGatewaySend.ts";
import { resolveWappConnectFileUrl, sendViaWappConnect } from "./wappConnectSend.ts";
import { loadCreditBlockReason } from "./whatsappCredits.ts";
import {
  buildOrderConfirmText,
  buildShopOrderAlertText,
  cleanOrderRef,
  parseSavedStoreOrder,
  type SavedLineHint,
  shopAlertWhatsAppNumber,
  shopperWhatsAppNumber,
  withOnlinePayment,
} from "./storefrontOrderConfirm.ts";
import { buildOrderConfirmPdf } from "./storefrontOrderPdf.ts";

// Website order paid on the shop's payment gateway (Razorpay popup / payment link, PhonePe), Dec 2026.
// Called once per order, right after markWebsiteOrderPaidOnline claimed the payment:
//   1. the shop's own number gets "New website order - PAID" (template_type website_order_paid_shop)
//   2. the shopper gets "Order confirmed" text + order PDF with "Paid online ₹X" (website_order_confirm;
//      for "Pay online" orders storefront-order-whatsapp waits for this instead of sending at booking).
// Sent from the shop's WhatsApp (Ezzy ERP WhatsApp or WappConnect), like storefront-order-whatsapp.
// Never throws: the payment is already recorded, a WhatsApp problem only goes to the logs.

const SHOPPER_TEMPLATE = "website_order_confirm";
const SHOP_TEMPLATE = "website_order_paid_shop";

// deno-lint-ignore no-explicit-any
type Db = any;

export type PaidLink = {
  organization_id: string;
  website_order_id: string;
  invoice_number?: string | null;
  gateway?: string | null;
};

async function alreadyLogged(db: Db, orgId: string, template: string, enquiryId: string): Promise<boolean> {
  const { data } = await db
    .from("whatsapp_logs")
    .select("id")
    .eq("organization_id", orgId)
    .eq("template_type", template)
    .eq("reference_id", enquiryId)
    .limit(1);
  return Boolean(data?.length);
}

/** Runs after the response is sent (Supabase EdgeRuntime), so the gateway gets its answer at once. */
export function sendWebsiteOrderPaidWhatsAppInBackground(
  db: Db,
  link: PaidLink,
  amount: number,
  paymentId: string,
): void {
  const task = sendWebsiteOrderPaidWhatsApp(db, link, amount, paymentId).catch((err) =>
    console.error("[website-order-paid-whatsapp] failed:", link.organization_id, err)
  );
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (runtime?.waitUntil) runtime.waitUntil(task);
}

export async function sendWebsiteOrderPaidWhatsApp(
  db: Db,
  link: PaidLink,
  amount: number,
  paymentId: string,
): Promise<{ shop: string; shopper: string }> {
  const orgId = link.organization_id;
  const result = { shop: "skipped", shopper: "skipped" };

  const { data: enquiry } = await db
    .from("website_enquiries")
    .select("id, customer_name, customer_phone, message, created_at, order_lines")
    .eq("id", link.website_order_id)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (!enquiry) return result;

  const { data: wa } = await db
    .from("whatsapp_api_settings")
    .select("is_active, send_provider")
    .eq("organization_id", orgId)
    .maybeSingle();
  const provider = String(wa?.send_provider ?? "");
  if (!wa?.is_active || (provider !== "builtin" && provider !== "wappconnect")) {
    console.log("[website-order-paid-whatsapp] shop WhatsApp not linked:", orgId);
    return result;
  }
  let instanceId = "";
  if (provider === "wappconnect") {
    const { data: secret } = await db
      .from("whatsapp_wappconnect_secrets")
      .select("instance_id")
      .eq("organization_id", orgId)
      .maybeSingle();
    instanceId = String(secret?.instance_id ?? "").trim();
    if (!instanceId) return result;
  } else if (await loadCreditBlockReason(db, orgId)) {
    console.log("[website-order-paid-whatsapp] message balance over:", orgId);
    return result;
  }

  // Product + size of each line (cart order), so names and sizes read like the booking message.
  const rawLines = Array.isArray(enquiry.order_lines) ? enquiry.order_lines.slice(0, 60) : [];
  const variantIds = rawLines.map((l: Record<string, unknown>) => String(l?.variant_id ?? "")).filter(Boolean);
  const sizes: Record<string, string> = {};
  if (variantIds.length) {
    const { data: variants } = await db
      .from("product_variants")
      .select("id, size")
      .eq("organization_id", orgId)
      .in("id", variantIds);
    for (const v of variants ?? []) sizes[v.id] = String(v.size ?? "");
  }
  const hints: SavedLineHint[] = rawLines.map((l: Record<string, unknown>) => ({
    productId: l?.product_id ? String(l.product_id) : null,
    size: l?.variant_id ? sizes[String(l.variant_id)] || null : null,
  }));

  const parsed = parseSavedStoreOrder(String(enquiry.message ?? ""), hints);
  if (!parsed) {
    console.error("[website-order-paid-whatsapp] could not read the order text:", enquiry.id);
    return result;
  }
  const order = withOnlinePayment(parsed, { amount, gateway: link.gateway, paymentId });
  const orderRef = cleanOrderRef(link.invoice_number);

  const [{ data: settings }, { data: org }, { data: site }] = await Promise.all([
    db.from("settings")
      .select("business_name, address, mobile_number, owner_phone, gst_number, email_id")
      .eq("organization_id", orgId)
      .maybeSingle(),
    db.from("organizations").select("name, settings").eq("id", orgId).maybeSingle(),
    db.from("website_settings").select("whatsapp_number").eq("organization_id", orgId).maybeSingle(),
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

  const customerName = String(enquiry.customer_name ?? "");
  const phoneDigits = String(enquiry.customer_phone ?? "").replace(/\D/g, "");

  const send = async (to: string, message: string, fileUrl?: string, filename?: string) =>
    provider === "builtin"
      ? await sendViaBuiltinGateway(orgId, to, { message, fileUrl, filename })
      : await sendViaWappConnect(instanceId, to, { message, fileUrl, filename });

  const log = async (to: string, message: string, template: string, r: { success: boolean; messageId?: string; error?: string }) => {
    await db.from("whatsapp_logs").insert({
      organization_id: orgId,
      phone_number: to,
      message,
      template_type: template,
      status: r.success ? "sent" : "failed",
      wamid: r.messageId || null,
      error_message: r.success ? null : String(r.error || "send failed"),
      reference_id: enquiry.id,
      reference_type: "website_enquiry",
      sent_at: new Date().toISOString(),
      provider,
    });
  };

  // 1. The shop's own number.
  const shopTo = shopAlertWhatsAppNumber(
    [site?.whatsapp_number, settings?.owner_phone, settings?.mobile_number],
    phoneDigits,
  );
  if (shopTo && !(await alreadyLogged(db, orgId, SHOP_TEMPLATE, enquiry.id))) {
    const text = buildShopOrderAlertText({ customerName, customerPhone: phoneDigits, orderRef, order, names });
    const r = await send(shopTo, text);
    await log(shopTo, text, SHOP_TEMPLATE, r);
    result.shop = r.success ? "sent" : "failed";
    if (!r.success) console.error(`[website-order-paid-whatsapp] shop alert to ...${shopTo.slice(-4)} failed:`, r.error);
  }

  // 2. The shopper: order confirmation with "Paid online" + PDF.
  if (phoneDigits.length >= 10 && !(await alreadyLogged(db, orgId, SHOPPER_TEMPLATE, enquiry.id))) {
    const text = buildOrderConfirmText({ shopName, shopPhone, customerName, orderRef, order, names });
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
        customerName,
        customerPhone: phoneDigits,
        orderRef,
        orderDate: new Date(enquiry.created_at),
        order,
        names,
      });
      fileUrl = await resolveWappConnectFileUrl(db, orgId, pdfBase64, fileName, Deno.env.get("SUPABASE_URL") ?? "");
    } catch (err) {
      console.error("[website-order-paid-whatsapp] PDF failed:", orgId, err);
    }
    const r = await send(to, text, fileUrl || undefined, fileName);
    await log(to, text, SHOPPER_TEMPLATE, r);
    result.shopper = r.success ? "sent" : "failed";
    if (!r.success) console.error(`[website-order-paid-whatsapp] shopper send to ...${to.slice(-4)} failed:`, r.error);
  }
  return result;
}
