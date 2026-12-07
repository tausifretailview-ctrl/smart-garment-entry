/**
 * Review B24 (Dec 2026): GST e-invoice / e-way bill portal logins are kept in
 * org_portal_credentials (SQL 161), which no browser can read. Settings → Save sends them to
 * save_portal_credentials and they are taken out of settings.sale_settings.einvoice_settings,
 * which every user of the shop can read. The screen gets back only yes / no per login.
 *
 * Before SQL 161 is run the two functions are missing: the logins then stay in settings as before.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { PORTAL_CREDENTIAL_KEYS, type PortalCredentialKey } from "../../../supabase/functions/_shared/portalCredentials";

export { PORTAL_CREDENTIAL_KEYS, type PortalCredentialKey };

export type PortalCredentialFlags = Partial<Record<PortalCredentialKey, boolean>> & {
  api_keys_saved?: boolean;
  ewb_api_keys_saved?: boolean;
};

type Row = Record<string, unknown>;

/** The logins typed (or still kept) in einvoice_settings, and einvoice_settings without them. */
export function splitPortalCredentials(einvoiceSettings: unknown): {
  rest: Row;
  values: Partial<Record<PortalCredentialKey, string>>;
} {
  const rest: Row = { ...((einvoiceSettings && typeof einvoiceSettings === "object" ? einvoiceSettings : {}) as Row) };
  const values: Partial<Record<PortalCredentialKey, string>> = {};
  for (const key of PORTAL_CREDENTIAL_KEYS) {
    const v = rest[key];
    if (typeof v === "string" && v.trim()) values[key] = v;
    delete rest[key];
  }
  return { rest, values };
}

/** The function is not in the database yet (SQL 161 not run). */
export function isMissingPortalCredentialsSql(error: unknown): boolean {
  const e = (error ?? {}) as { code?: string; message?: string };
  const msg = String(e.message || "");
  return e.code === "PGRST202" || e.code === "42883" || /could not find the function|does not exist/i.test(msg);
}

/** Which logins the shop has saved, or null before SQL 161. */
export async function fetchPortalCredentialFlags(client: SupabaseClient, organizationId: string): Promise<PortalCredentialFlags | null> {
  const { data, error } = await client.rpc("portal_credentials_status" as never, { p_organization_id: organizationId } as never);
  if (error) {
    if (isMissingPortalCredentialsSql(error)) return null;
    throw error;
  }
  return (data ?? {}) as PortalCredentialFlags;
}

/**
 * Saves the logins typed on the screen (blank keeps the saved one) and returns what is saved now.
 * "missing": SQL 161 is not run yet, keep the logins in settings as before.
 */
export async function savePortalCredentials(
  client: SupabaseClient,
  organizationId: string,
  values: Partial<Record<PortalCredentialKey, string>>,
): Promise<PortalCredentialFlags | "missing"> {
  const { data, error } = await client.rpc(
    "save_portal_credentials" as never,
    { p_organization_id: organizationId, p_values: values } as never,
  );
  if (error) {
    if (isMissingPortalCredentialsSql(error)) return "missing";
    throw error;
  }
  return (data ?? {}) as PortalCredentialFlags;
}

/**
 * einvoice_settings as Settings → Save writes it: without the logins once they are in the table,
 * with the yes / no marks the e-way bill buttons read.
 */
export function einvoiceSettingsForSave(rest: Row, flags: PortalCredentialFlags): Row {
  return { ...rest, api_keys_saved: !!flags.api_keys_saved, ewb_api_keys_saved: !!flags.ewb_api_keys_saved };
}

/** Placeholder of a login box: says a login is saved, since the box never shows it. */
export function portalCredentialPlaceholder(saved: boolean | undefined, fallback: string): string {
  return saved ? "Saved — type a new one to change it" : fallback;
}
