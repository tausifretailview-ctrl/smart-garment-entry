// Website orders paid through the shop's own payment gateway (SQL 200).
// Used by storefront-payment-link (makes the link) and the Razorpay / PhonePe webhooks (mark paid).

/** "Pay ₹7,600 online" in the saved order text → 7600. The amount the shopper agreed to pay now. */
export function onlinePayAmountFromOrder(message: string | null | undefined): number | null {
  const text = String(message ?? "");
  for (const seg of text.split(" · ")) {
    const m = seg.trim().match(/^Pay ₹\s?([\d,]+(?:\.\d{1,2})?) online\b/);
    if (m) {
      const amount = Number(m[1].replace(/,/g, ""));
      return Number.isFinite(amount) && amount > 0 ? amount : null;
    }
  }
  return null;
}

/** A gateway can be offered on the public website only with live keys (never test / sandbox). */
export function websiteGatewayFor(
  settings: Record<string, unknown> | null,
  secrets: Record<string, unknown> | null,
): "razorpay" | "phonepe" | null {
  if (!settings) return null;
  const razorpayReady = settings.razorpay_enabled === true
    && /^rzp_live_/.test(String(settings.razorpay_key_id ?? ""))
    && Boolean(secrets?.razorpay_key_secret);
  const phonepeReady = settings.phonepe_enabled === true
    && settings.phonepe_environment === "production"
    && Boolean(String(settings.phonepe_merchant_id ?? "").trim())
    && Boolean(secrets?.phonepe_salt_key);
  const active = String(settings.active_gateway ?? "");
  if (active === "phonepe" && phonepeReady) return "phonepe";
  if (razorpayReady) return "razorpay";
  if (phonepeReady) return "phonepe";
  return null;
}

/**
 * Razorpay TEST keys (rzp_test_) saved for the shop: the website offers the Razorpay checkout only
 * when the store is opened with ?paytest=1, and a test payment never marks the order paid.
 */
export function websiteRazorpayTestReady(
  settings: Record<string, unknown> | null,
  secrets: Record<string, unknown> | null,
): boolean {
  return Boolean(settings)
    && settings!.razorpay_enabled === true
    && /^rzp_test_/.test(String(settings!.razorpay_key_id ?? ""))
    && Boolean(secrets?.razorpay_key_secret);
}

/** Store page to come back to after paying: the shop's store on inventoryshop.in or its own domain. */
export function safeStoreReturnUrl(raw: unknown, customDomain: string | null | undefined): string | null {
  if (typeof raw !== "string" || !raw || raw.length > 500) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    const host = url.hostname.toLowerCase();
    const own = String(customDomain ?? "").trim().toLowerCase().replace(/^www\./, "");
    const ok = host === "inventoryshop.in"
      || host.endsWith(".inventoryshop.in")
      || (own !== "" && (host === own || host === `www.${own}`));
    return ok ? url.toString() : null;
  } catch {
    return null;
  }
}

type Db = {
  // deno-lint-ignore no-explicit-any
  from: (table: string) => any;
};

/**
 * Gateway confirmed the money for a website order: the link is paid, the order shows
 * "Paid online ₹X", and a fully paid Booked order moves to Payment approved (status contacted).
 */
export async function markWebsiteOrderPaidOnline(
  db: Db,
  link: { id: string; organization_id: string; website_order_id: string; amount: number | string },
  amount: number,
  gatewayPaymentId: string,
): Promise<{ error: string | null; alreadyPaid?: boolean }> {
  const now = new Date().toISOString();
  // Only the first caller (checkout's own check or the webhook, whichever is first) adds the money.
  const { data: claimed, error: linkError } = await db
    .from("payment_links")
    .update({ status: "paid", paid_at: now, gateway_payment_id: gatewayPaymentId, updated_at: now })
    .eq("id", link.id)
    .eq("organization_id", link.organization_id)
    .neq("status", "paid")
    .select("id");
  if (linkError) return { error: String(linkError.message ?? linkError) };
  if (!claimed || claimed.length === 0) return { error: null, alreadyPaid: true };

  const { data: order, error: orderError } = await db
    .from("website_enquiries")
    .select("id, status, online_paid_amount")
    .eq("id", link.website_order_id)
    .eq("organization_id", link.organization_id)
    .maybeSingle();
  if (orderError) return { error: String(orderError.message ?? orderError) };
  if (!order) return { error: null };

  const paidBefore = Number(order.online_paid_amount ?? 0) || 0;
  const paidTotal = Math.round((paidBefore + amount) * 100) / 100;
  const fullyPaid = paidTotal + 0.5 >= Number(link.amount);
  const update: Record<string, unknown> = {
    online_paid_amount: paidTotal,
    online_paid_at: now,
    online_payment_id: gatewayPaymentId,
  };
  // "Place order & pay" orders wait hidden (SQL 230 awaiting_payment) until this point.
  if (order.status === "new" || order.status === "awaiting_payment") {
    if (fullyPaid) update.status = "contacted";
    else if (order.status === "awaiting_payment") update.status = "new";
  }
  const { error: updateError } = await db
    .from("website_enquiries")
    .update(update)
    .eq("id", order.id)
    .eq("organization_id", link.organization_id);
  return { error: updateError ? String(updateError.message ?? updateError) : null };
}
