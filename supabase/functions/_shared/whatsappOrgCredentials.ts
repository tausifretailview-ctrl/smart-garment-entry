/**
 * Which WhatsApp key a server function sends a shop's message with.
 *
 * A shop on Ezzy's shared WhatsApp (`use_default_api` not false, or no key of its own) sends
 * with the platform key in platform_settings.default_whatsapp_api. That key is read here, on
 * the server, and never stored in the shop's whatsapp_api_settings row: shop admins can read
 * that row, so a copy there showed the platform key to every shop (security review, SQL 172).
 * Same rule as send-whatsapp.
 */
import { normalizeWhatsAppAccessToken } from "./whatsappAuth.ts";
import { normalizeWhatsAppApiBaseUrl, normalizeWhatsAppApiVersion } from "./whatsappUrl.ts";

export type OrgWhatsAppRow = {
  use_default_api?: boolean | null;
  phone_number_id?: string | null;
  access_token?: string | null;
  api_version?: string | null;
  custom_api_url?: string | null;
};

export type WhatsAppSendCredentials = {
  phoneNumberId: string;
  accessToken: string;
  /** `${baseUrl}/${apiVersion}/${phoneNumberId}/messages` */
  messagesUrl: string;
  usesPlatformKey: boolean;
};

function asText(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

/** True when the shop sends with the platform key rather than its own. */
export function orgUsesPlatformWhatsApp(row: OrgWhatsAppRow | null | undefined): boolean {
  if (!row) return true;
  if (row.use_default_api !== false) return true;
  return !asText(row.phone_number_id) || !normalizeWhatsAppAccessToken(row.access_token);
}

/** Pure: pick the key and address from the shop row and the platform default. */
export function pickWhatsAppSendCredentials(
  row: OrgWhatsAppRow | null | undefined,
  platformDefault: Record<string, unknown> | null | undefined,
): WhatsAppSendCredentials | null {
  const usesPlatformKey = orgUsesPlatformWhatsApp(row);
  const source: Record<string, unknown> | null = usesPlatformKey
    ? platformDefault ?? null
    : (row as Record<string, unknown>);
  if (!source) return null;

  const phoneNumberId = asText(source.phone_number_id);
  const accessToken = normalizeWhatsAppAccessToken(asText(source.access_token));
  if (!phoneNumberId || !accessToken) return null;

  const custom = asText(source.custom_api_url);
  const baseUrl = custom ? normalizeWhatsAppApiBaseUrl(custom) : "https://graph.facebook.com";
  const apiVersion = normalizeWhatsAppApiVersion(asText(source.api_version) || null);
  return {
    phoneNumberId,
    accessToken,
    messagesUrl: `${baseUrl}/${apiVersion}/${phoneNumberId}/messages`,
    usesPlatformKey,
  };
}

/** Load the shop row (and the platform default when needed) and pick the key. */
// deno-lint-ignore no-explicit-any
export async function resolveOrgWhatsAppSendCredentials(supabase: any, organizationId: string) {
  const { data: row } = await supabase
    .from("whatsapp_api_settings")
    .select("use_default_api, phone_number_id, access_token, api_version, custom_api_url")
    .eq("organization_id", organizationId)
    .maybeSingle();

  let platformDefault: Record<string, unknown> | null = null;
  if (orgUsesPlatformWhatsApp(row)) {
    const { data: platform } = await supabase
      .from("platform_settings")
      .select("setting_value")
      .eq("setting_key", "default_whatsapp_api")
      .maybeSingle();
    platformDefault = (platform?.setting_value as Record<string, unknown> | null) ?? null;
  }
  return pickWhatsAppSendCredentials(row, platformDefault);
}
