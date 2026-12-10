import { supabase } from "@/integrations/supabase/client";

/**
 * Customer app host suffix, e.g. "inventoryshop.in" → https://demo.inventoryshop.in/t/<token>?shop=<shop>.
 * Unset = no customer links are created (the feature stays off everywhere).
 */
export function customerPageBaseDomain(): string {
  const raw = (import.meta.env.VITE_CUSTOMER_PAGE_DOMAIN as string | undefined) ?? "";
  return raw.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "").toLowerCase();
}

/**
 * Every shop's customer page is served from one shared host (demo.<domain>), so no shop needs
 * its own DNS record. The shop travels in ?shop=, which the customer app reads.
 */
export const SHARED_CUSTOMER_PAGE_LABEL = "demo";

export function buildCustomerPageUrl(subdomain: string, token: string, baseDomain: string): string {
  const shop = encodeURIComponent(subdomain.trim().toLowerCase());
  return `https://${SHARED_CUSTOMER_PAGE_LABEL}.${baseDomain}/t/${encodeURIComponent(token)}?shop=${shop}`;
}

export type CustomerPageLinkFailure =
  | "no_domain"
  | "page_off"
  | "whatsapp_switch_off"
  | "no_subdomain"
  | "rpc_failed";

export type CustomerPageLinkResult =
  | { ok: true; url: string }
  | { ok: false; reason: CustomerPageLinkFailure; detail?: string };

/** Settings → Sale → Customer points is on for this shop. False when it cannot be read. */
async function shopGivesCustomerPoints(organizationId: string): Promise<boolean> {
  try {
    const { data } = await supabase.from("settings").select("sale_settings").eq("organization_id", organizationId).maybeSingle();
    return customerPointsOn((data as { sale_settings?: unknown } | null)?.sale_settings);
  } catch {
    return false;
  }
}

/** True when the shop's sale settings have customer points (CRM) switched on. */
export function customerPointsOn(saleSettings: unknown): boolean {
  return !!saleSettings && typeof saleSettings === "object" && (saleSettings as Record<string, unknown>).enable_points_system === true;
}

/** The bill page opened at the customer's points (TokenPage scrolls to #points). */
export function customerPagePointsUrl(link: string): string {
  return link ? `${link.split("#")[0]}#points` : "";
}

async function buildCustomerPageLink(
  organizationId: string,
  saleId: string,
  requireWhatsAppSwitch: boolean,
): Promise<CustomerPageLinkResult> {
  const baseDomain = customerPageBaseDomain();
  if (!baseDomain) return { ok: false, reason: "no_domain" };
  if (!organizationId || !saleId) return { ok: false, reason: "rpc_failed" };
  try {
    const [settingsRes, orgRes] = await Promise.all([
      supabase
        .from("customer_page_settings")
        .select("enabled, add_link_to_whatsapp")
        .eq("organization_id", organizationId)
        .maybeSingle(),
      supabase.from("organizations").select("public_subdomain").eq("id", organizationId).maybeSingle(),
    ]);
    const settings = settingsRes.data;
    const subdomain = orgRes.data?.public_subdomain?.trim();
    if (!settings?.enabled) return { ok: false, reason: "page_off" };
    if (!subdomain) return { ok: false, reason: "no_subdomain" };
    // The WhatsApp message carries the link when "Add bill link to WhatsApp" is on, or when
    // the shop gives customer points (Settings → Sale): the customer checks points and offers
    // from it. Read only when the switch is off.
    if (requireWhatsAppSwitch && !settings.add_link_to_whatsapp && !(await shopGivesCustomerPoints(organizationId))) {
      return { ok: false, reason: "whatsapp_switch_off" };
    }

    const { data, error } = await supabase.rpc("create_customer_link", { p_sale_id: saleId });
    const token = !error && data && typeof data === "object" ? (data as { token?: unknown }).token : null;
    if (typeof token !== "string" || !token) return { ok: false, reason: "rpc_failed", detail: error?.message };
    return { ok: true, url: buildCustomerPageUrl(subdomain, token, baseDomain) };
  } catch (err) {
    return { ok: false, reason: "rpc_failed", detail: err instanceof Error ? err.message : undefined };
  }
}

/**
 * Link for a WhatsApp message: when the shop has Customer page on and either "Add bill link
 * to WhatsApp" or customer points (Settings → Sale). Returns "" when off or on any error, so
 * the WhatsApp send always goes ahead unchanged. Each call creates one customer link (new
 * bill or a manual send).
 */
export async function createCustomerPageLinkForWhatsApp(
  organizationId: string,
  saleId: string,
): Promise<string> {
  const result = await buildCustomerPageLink(organizationId, saleId, true);
  return result.ok ? result.url : "";
}

/**
 * Explicit "give me this bill's customer link" (copy button). Needs only Customer page
 * on, not the WhatsApp switch, and says why when it cannot make one.
 */
export async function createCustomerPageLinkForSale(
  organizationId: string,
  saleId: string,
): Promise<CustomerPageLinkResult> {
  if (!customerPageBaseDomain()) {
    // A missing web address only matters to a shop that turned Customer page on; for
    // everyone else it is just "feature not on" and the caller stays quiet.
    let enabled = false;
    try {
      const { data } = await supabase
        .from("customer_page_settings")
        .select("enabled")
        .eq("organization_id", organizationId)
        .maybeSingle();
      enabled = data?.enabled === true;
    } catch {
      enabled = false;
    }
    return { ok: false, reason: enabled ? "no_domain" : "page_off" };
  }
  return buildCustomerPageLink(organizationId, saleId, false);
}

export function customerPageLinkFailureMessage(result: Extract<CustomerPageLinkResult, { ok: false }>): string {
  switch (result.reason) {
    case "no_domain":
      return "The customer page web address is not set in the app. Add VITE_CUSTOMER_PAGE_DOMAIN to the ERP project in Vercel and redeploy.";
    case "page_off":
      return "Customer page is off. Turn it on in Settings → WhatsApp → Customer page.";
    case "whatsapp_switch_off":
      return "Add bill link to WhatsApp message is off in Settings → WhatsApp → Customer page.";
    case "no_subdomain":
      return "This shop has no customer page web address yet. Contact support to activate it.";
    default:
      return /mobile/i.test(result.detail ?? "")
        ? "This bill has no valid 10-digit mobile number, so a customer link cannot be made."
        : "Could not create the link. Please try again.";
  }
}

/** The bill page opened at its star rating (TokenPage scrolls to #rate). */
export function customerPageReviewUrl(link: string): string {
  return link ? `${link.split("#")[0]}#rate` : "";
}

/**
 * Caption text: fill {customer_page_link}; when the shop's template has no such
 * placeholder, add the link as a last line so turning the switch on is enough.
 * Every bill message also asks for a review: WappConnect sends plain text (no
 * buttons), so the "Review shopping" button is a link to the bill's stars.
 */
export function appendCustomerPageLinkLine(
  message: string,
  link: string,
  opts: { billLine?: boolean; pointsLine?: boolean } = {},
): string {
  if (!link) return message;
  const reviewUrl = customerPageReviewUrl(link);
  const pointsUrl = customerPagePointsUrl(link);
  const lines: string[] = [];
  // The PDF caption already carries the bill, so it asks only for the review.
  if (opts.billLine !== false && !message.includes(link)) lines.push(`🧾 View your bill: ${link}`);
  // Customer points on (Settings → Sale): the app link, opened at the customer's points.
  if (opts.pointsLine && !message.includes(pointsUrl)) lines.push(`🎁 Your points & offers: ${pointsUrl}`);
  if (!message.includes(reviewUrl)) lines.push(`⭐ Review your shopping: ${reviewUrl}`);
  return lines.length ? `${message.trimEnd()}\n\n${lines.join("\n")}` : message;
}

/**
 * No bill link (Customer page off): ask for a review on the shop's Google page instead,
 * when it has one and the message does not already carry it.
 */
export function appendGoogleReviewLine(message: string, googleReviewLink: string): string {
  const link = googleReviewLink.trim();
  if (!/^https?:\/\//i.test(link) || message.includes(link)) return message;
  return `${message.trimEnd()}\n\n⭐ Review your shopping: ${link}`;
}

export type CustomerAppLinkProblem = "no_domain" | "page_off" | "no_subdomain";

/**
 * Settings → Sale (customer points on): why a WhatsApp bill message would carry no Bills & Offers
 * app link, or null when it does. Same conditions as buildCustomerPageLink.
 */
export function customerAppLinkProblem(opts: {
  baseDomain: string;
  pageEnabled: boolean;
  subdomain: string | null | undefined;
}): CustomerAppLinkProblem | null {
  if (!opts.baseDomain) return "no_domain";
  if (!opts.pageEnabled) return "page_off";
  if (!String(opts.subdomain ?? "").trim()) return "no_subdomain";
  return null;
}
