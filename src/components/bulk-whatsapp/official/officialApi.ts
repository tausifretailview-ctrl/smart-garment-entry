import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getEdgeFunctionErrorMessage } from "@/utils/edgeFunctionError";
import type { OfficialMedia, OfficialTemplate } from "../../../../supabase/functions/_shared/officialWhatsApp";

/** Official WhatsApp API (Meta) calls of the Bulk WhatsApp page: edge function whatsapp-official. */
export async function callOfficial<T = Record<string, unknown>>(
  organizationId: string | null,
  action: string,
  extra: Record<string, unknown> = {},
): Promise<T> {
  const { data, error } = await supabase.functions.invoke("whatsapp-official", { body: { action, organizationId, ...extra } });
  if (error) throw new Error(await getEdgeFunctionErrorMessage(error, data, "The official WhatsApp API did not answer. Try again"));
  return (data ?? {}) as T;
}

export interface OfficialAccountInfo {
  phone: string | null;
  name: string | null;
  wabaId: string;
  quality: string | null;
  messagingLimit: string | null;
  onBusinessApp: boolean;
  connected: boolean;
  note: string | null;
  tokenExpiresAt: string | null;
  /** A message was delivered once, so the payment method at Meta works. */
  delivered: boolean;
}

export type OfficialStatus =
  | { available: false }
  | {
      available: true;
      isAdmin: boolean;
      appId: string;
      configId: string;
      version: string;
      usedToday: number;
      account: OfficialAccountInfo | null;
    };

export const officialStatusKey = (orgId: string) => ["bulk-official-status", orgId];
export const officialTemplatesKey = (orgId: string) => ["bulk-official-templates", orgId];

/**
 * Is the option open for this shop, and is a number connected? Any failure (not set up yet, function
 * not live) means the option stays hidden and the page works as before.
 */
export function useOfficialStatus(organizationId: string) {
  return useQuery({
    queryKey: officialStatusKey(organizationId),
    queryFn: () => callOfficial<OfficialStatus>(organizationId, "status"),
    enabled: Boolean(organizationId),
    staleTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

export interface OfficialTemplateList {
  templates: OfficialTemplate[];
  /** Poster last used per template name. */
  media: Record<string, OfficialMedia>;
}

/** From Meta, newest state; asks again every minute while one waits for approval. */
export function useOfficialTemplates(organizationId: string, enabled: boolean) {
  return useQuery({
    queryKey: officialTemplatesKey(organizationId),
    queryFn: () => callOfficial<OfficialTemplateList>(organizationId, "templates"),
    enabled,
    staleTime: 60_000,
    retry: false,
    refetchInterval: (q) => (q.state.data?.templates.some((t) => t.status === "PENDING") ? 60_000 : false),
  });
}

export const WHATSAPP_MANAGER_URL = "https://business.facebook.com/wa/manage/home/";
export const META_PRICING_URL = "https://business.whatsapp.com/products/platform-pricing";
/** Meta's price of one offer message to an Indian number with 18% GST (0.8631 + GST), Dec 2026. Shown as "about". */
export const OFFER_PRICE_INR = 1.02;
