import { supabase } from "@/integrations/supabase/client";
import { appendSocialLinkLines, instagramUrl, webUrl } from "@/utils/whatsappInvoiceCaption";

/**
 * "Links on WhatsApp bills" (Settings > WhatsApp): the five links that go under every WhatsApp bill.
 * The boxes save into settings.bill_barcode_settings; Save also copies them into
 * whatsapp_api_settings.social_links so the server-side senders see the same links.
 */
export type BillLinkKey = "instagram_link" | "facebook_link" | "website_link" | "google_review_link" | "whatsapp_group_link";

export const BILL_LINK_KEYS: BillLinkKey[] = [
  "instagram_link",
  "facebook_link",
  "website_link",
  "google_review_link",
  "whatsapp_group_link",
];

/** bill_barcode_settings key → whatsapp_api_settings.social_links key. */
export const SOCIAL_KEY: Record<BillLinkKey, string> = {
  instagram_link: "instagram",
  facebook_link: "facebook",
  website_link: "website",
  google_review_link: "google_review",
  whatsapp_group_link: "whatsapp_group",
};

export type BillLinks = Partial<Record<BillLinkKey, string>>;

/** What is wrong with a link box, in plain words; null when it is fine or empty. */
export function billLinkProblem(key: BillLinkKey, raw: string | undefined | null): string | null {
  const v = String(raw ?? "").trim();
  if (!v) return null;
  const low = v.toLowerCase();
  switch (key) {
    case "instagram_link":
      if (/facebook\.com|fb\.com|fb\.me/.test(low)) return "This is a Facebook link. Put it in the Facebook box.";
      return instagramUrl(v) ? null : "Not an Instagram link or @handle, so it is not sent.";
    case "facebook_link":
      if (/instagram\.com|instagr\.am/.test(low)) return "This is an Instagram link, not Facebook. Paste your Facebook page link or clear this box.";
      return webUrl(v) ? null : "Not a web address, so it is not sent.";
    case "website_link":
      if (/instagram\.com/.test(low)) return "This is an Instagram link. Put it in the Instagram box.";
      if (/facebook\.com/.test(low)) return "This is a Facebook link. Put it in the Facebook box.";
      return webUrl(v) ? null : "Not a web address, so it is not sent.";
    case "google_review_link":
      return /^https?:\/\/\S+$/i.test(v) ? null : "Must start with https:// (copy it from Google Business Profile), else it is not sent.";
    case "whatsapp_group_link":
      if (!webUrl(v)) return "Not a web address, so it is not sent.";
      return /chat\.whatsapp\.com\//.test(low) ? null : "WhatsApp group invite links start with https://chat.whatsapp.com/";
  }
}

/** The lines a customer sees at the end of a WhatsApp bill for these links (same rule as the senders). */
export function billLinkPreviewLines(links: BillLinks): string[] {
  const text = appendSocialLinkLines("", {
    instagram: links.instagram_link,
    facebook: links.facebook_link,
    website: links.website_link,
    google_review: links.google_review_link,
    whatsapp_group: links.whatsapp_group_link,
  });
  return text.split("\n").map((l) => l.trim()).filter(Boolean);
}

/** Older links kept only in whatsapp_api_settings.social_links, for boxes still empty on this page. */
export function linksMissingFromBoxes(boxes: BillLinks, socialLinks: unknown): BillLinks {
  const social = (socialLinks && typeof socialLinks === "object" ? socialLinks : {}) as Record<string, unknown>;
  const out: BillLinks = {};
  for (const key of BILL_LINK_KEYS) {
    if (String(boxes[key] ?? "").trim()) continue;
    const old =
      String(social[SOCIAL_KEY[key]] ?? "").trim() ||
      (key === "google_review_link" ? String(social.google_review_link ?? "").trim() : "");
    if (old) out[key] = old;
  }
  return out;
}

/**
 * After Save Settings: copy the five boxes into whatsapp_api_settings.social_links (also clearing a
 * link the owner emptied), so no older link keeps going out. Nothing happens when the shop has no
 * WhatsApp settings row yet or nothing changed. Throws on a refused write.
 */
export async function syncBillLinksToWhatsAppSettings(orgId: string, boxes: BillLinks): Promise<boolean> {
  const { data, error } = await supabase
    .from("whatsapp_api_settings")
    .select("id, social_links")
    .eq("organization_id", orgId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return false;
  const current = ((data as { social_links?: unknown }).social_links ?? {}) as Record<string, unknown>;
  const next: Record<string, unknown> = { ...(current && typeof current === "object" ? current : {}) };
  for (const key of BILL_LINK_KEYS) next[SOCIAL_KEY[key]] = String(boxes[key] ?? "").trim();
  if (Object.prototype.hasOwnProperty.call(next, "google_review_link")) next.google_review_link = next.google_review;
  const changed = Object.keys(next).some((k) => String(next[k] ?? "") !== String(current?.[k] ?? ""));
  if (!changed) return false;
  const { error: updateError } = await supabase
    .from("whatsapp_api_settings")
    .update({ social_links: next } as never)
    .eq("id", (data as { id: string }).id)
    .eq("organization_id", orgId);
  if (updateError) throw updateError;
  return true;
}
