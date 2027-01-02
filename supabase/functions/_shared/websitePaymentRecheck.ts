// Website orders still "Payment not completed": ask the gateway itself (audit 2 Jan 2027, item 5).
//
// A payment is normally recorded by the popup's own check or by the gateway's webhook. Both can be
// missed (shopper closes the page, webhook secret wrong, webhook lost), and then a paid order
// stays hidden. Every 10 minutes pg_cron (SQL 248) calls storefront-payment-link { mode: "sweep" },
// which asks Razorpay / PhonePe about each payment still open and records the paid ones through
// the same markWebsiteOrderPaidOnline the webhook uses (so a payment is never counted twice).
//
// The rules without network are in websitePaymentRecheckRules.ts (tested in
// src/storefront/websitePaymentRecheck.test.ts).

import { markWebsiteOrderPaidOnline } from "./websiteOrderPayment.ts";
import { sendWebsiteOrderPaidWhatsAppInBackground } from "./websiteOrderPaidWhatsApp.ts";

import {
  paidPaymentOfLink,
  paymentForOrder,
  phonepeStatusPaid,
  RECHECK_MAX_AGE_MS,
  RECHECK_MIN_AGE_MS,
  recheckDue,
} from "./websitePaymentRecheckRules.ts";

export { RECHECK_MAX_AGE_MS } from "./websitePaymentRecheckRules.ts";

// ---------------------------------------------------------------------------------------------

// deno-lint-ignore no-explicit-any
type Db = any;

export type OpenLink = {
  id: string;
  organization_id: string;
  website_order_id: string;
  gateway: string;
  gateway_link_id: string;
  amount: number | string;
  invoice_number?: string | null;
};

async function sha256Hex(input: string): Promise<string> {
  const buffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buffer)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function recordPaid(db: Db, link: OpenLink, paymentId: string): Promise<boolean> {
  const amount = Number(link.amount);
  const { error, alreadyPaid } = await markWebsiteOrderPaidOnline(db, link, amount, paymentId);
  if (error) {
    console.error(`website payment recheck: could not mark order paid (${link.gateway_link_id})`, error);
    return false;
  }
  if (!alreadyPaid) sendWebsiteOrderPaidWhatsAppInBackground(db, link, amount, paymentId);
  return true;
}

/** Asks Razorpay about one open website payment; records it when the money is captured. */
export async function recheckRazorpayLink(db: Db, link: OpenLink, keyId: string, keySecret: string): Promise<boolean> {
  const auth = `Basic ${btoa(`${keyId}:${keySecret}`)}`;
  const paise = Math.round(Number(link.amount) * 100);
  const ref = link.gateway_link_id;
  try {
    if (/^order_[A-Za-z0-9]{1,40}$/.test(ref)) {
      const res = await fetch(`https://api.razorpay.com/v1/orders/${ref}/payments`, { headers: { Authorization: auth } });
      if (!res.ok) return false;
      const data = await res.json();
      const hit = paymentForOrder(data?.items, ref, paise);
      if (!hit) return false;
      if (hit.status === "authorized") {
        const cap = await fetch(`https://api.razorpay.com/v1/payments/${hit.id}/capture`, {
          method: "POST",
          headers: { Authorization: auth, "Content-Type": "application/json" },
          body: JSON.stringify({ amount: paise, currency: "INR" }),
        });
        const captured = cap.ok ? await cap.json() : null;
        if (captured?.status !== "captured") return false;
      }
      return await recordPaid(db, link, hit.id);
    }
    if (/^plink_[A-Za-z0-9]{1,40}$/.test(ref)) {
      const res = await fetch(`https://api.razorpay.com/v1/payment_links/${ref}`, { headers: { Authorization: auth } });
      if (!res.ok) return false;
      const paymentId = paidPaymentOfLink(await res.json(), paise);
      return paymentId ? await recordPaid(db, link, paymentId) : false;
    }
  } catch (e) {
    console.error(`website payment recheck: Razorpay ${ref}`, e);
  }
  return false;
}

/** PhonePe Check Status API (v1) for one open website payment. */
export async function recheckPhonepeLink(
  db: Db,
  link: OpenLink,
  merchantId: string,
  saltKey: string,
  saltIndex: string,
): Promise<boolean> {
  const ref = link.gateway_link_id;
  if (!/^[A-Za-z0-9_-]{1,38}$/.test(ref) || !merchantId) return false;
  try {
    const path = `/pg/v1/status/${merchantId}/${ref}`;
    const res = await fetch(`https://api.phonepe.com/apis/hermes${path}`, {
      headers: {
        "Content-Type": "application/json",
        "X-VERIFY": `${await sha256Hex(path + saltKey)}###${saltIndex || "1"}`,
        "X-MERCHANT-ID": merchantId,
      },
    });
    if (!res.ok) return false;
    const paymentId = phonepeStatusPaid(await res.json(), ref, Math.round(Number(link.amount) * 100));
    return paymentId ? await recordPaid(db, link, paymentId) : false;
  } catch (e) {
    console.error(`website payment recheck: PhonePe ${ref}`, e);
    return false;
  }
}

/** One open link, with that shop's keys (live keys only: a test payment never marks an order). */
export async function recheckOpenLink(
  db: Db,
  link: OpenLink,
  settings: Record<string, unknown> | null,
  secrets: Record<string, unknown> | null,
): Promise<boolean> {
  if (!settings || !secrets || !link.website_order_id) return false;
  if (link.gateway === "razorpay") {
    const keyId = String(settings.razorpay_key_id ?? "");
    const keySecret = String(secrets.razorpay_key_secret ?? "");
    if (!/^rzp_live_/.test(keyId) || !keySecret) return false;
    return await recheckRazorpayLink(db, link, keyId, keySecret);
  }
  if (link.gateway === "phonepe") {
    const saltKey = String(secrets.phonepe_salt_key ?? "");
    if (settings.phonepe_environment !== "production" || !saltKey) return false;
    return await recheckPhonepeLink(
      db,
      link,
      String(settings.phonepe_merchant_id ?? "").trim(),
      saltKey,
      String(secrets.phonepe_salt_index ?? "1"),
    );
  }
  return false;
}

/** The cron run: every open website payment that is due, at most 60 and about 45 seconds. */
export async function sweepOpenWebsitePayments(db: Db, nowMs = Date.now()): Promise<{ checked: number; paid: number }> {
  const { data: rows, error } = await db
    .from("payment_links")
    .select("id, organization_id, website_order_id, gateway, gateway_link_id, amount, invoice_number, created_at")
    .eq("status", "created")
    .not("website_order_id", "is", null)
    .in("gateway", ["razorpay", "phonepe"])
    .gte("created_at", new Date(nowMs - RECHECK_MAX_AGE_MS).toISOString())
    .lte("created_at", new Date(nowMs - RECHECK_MIN_AGE_MS).toISOString())
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) {
    console.error("website payment recheck: could not read open payments", error);
    return { checked: 0, paid: 0 };
  }
  const due = ((rows ?? []) as Array<OpenLink & { created_at: string }>)
    .filter((r) => recheckDue(new Date(r.created_at).getTime(), nowMs))
    .slice(0, 60);

  const keys = new Map<string, { settings: Record<string, unknown> | null; secrets: Record<string, unknown> | null }>();
  const started = Date.now();
  let checked = 0;
  let paid = 0;
  for (const link of due) {
    if (Date.now() - started > 45_000) break;
    let k = keys.get(link.organization_id);
    if (!k) {
      const [{ data: settings }, { data: secrets }] = await Promise.all([
        db.from("payment_gateway_settings").select("*").eq("organization_id", link.organization_id).maybeSingle(),
        db.from("payment_gateway_secrets").select("*").eq("organization_id", link.organization_id).maybeSingle(),
      ]);
      k = { settings: settings ?? null, secrets: secrets ?? null };
      keys.set(link.organization_id, k);
    }
    checked += 1;
    if (await recheckOpenLink(db, link, k.settings, k.secrets)) paid += 1;
  }
  return { checked, paid };
}
