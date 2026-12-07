/**
 * Review B24 (Dec 2026): GST e-invoice / e-way bill portal logins live in org_portal_credentials
 * (SQL 161), which only the server functions (service role) can read. They used to be in
 * settings.sale_settings.einvoice_settings, readable by every user of the shop.
 *
 * Until SQL 162 has removed them, a login still in settings wins (it may have been changed on an
 * old Settings screen after SQL 161 copied it). Before SQL 161 the table is missing and the
 * settings copy is used as before.
 */

export const PORTAL_CREDENTIAL_KEYS = [
  "api_client_id",
  "api_client_secret",
  "api_username",
  "api_password",
  "ewb_api_client_id",
  "ewb_api_client_secret",
  "ewb_api_username",
  "ewb_api_password",
] as const;

export type PortalCredentialKey = (typeof PORTAL_CREDENTIAL_KEYS)[number];

type Row = Record<string, unknown>;

/** einvoice_settings with each missing login filled from the stored row. */
export function mergePortalCredentials(einvoiceSettings: unknown, stored: Row | null | undefined): Row {
  const out: Row = { ...((einvoiceSettings && typeof einvoiceSettings === "object" ? einvoiceSettings : {}) as Row) };
  for (const key of PORTAL_CREDENTIAL_KEYS) {
    const inSettings = String(out[key] ?? "").trim();
    const saved = stored?.[key];
    if (!inSettings && typeof saved === "string" && saved.trim()) out[key] = saved;
  }
  return out;
}

type CredentialsClient = {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        maybeSingle: () => PromiseLike<{ data: Row | null; error: { message?: string; code?: string } | null }>;
      };
    };
  };
};

/** The shop's einvoice_settings with its portal logins, for a service-role client. */
export async function withPortalCredentials(
  client: CredentialsClient,
  organizationId: string,
  einvoiceSettings: unknown,
): Promise<Row> {
  const { data, error } = await client
    .from("org_portal_credentials")
    .select(PORTAL_CREDENTIAL_KEYS.join(", "))
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (error) {
    // Before SQL 161 the table does not exist; the logins are still in settings.
    console.warn("org_portal_credentials not read:", error.code || "", error.message || "");
    return mergePortalCredentials(einvoiceSettings, null);
  }
  return mergePortalCredentials(einvoiceSettings, data);
}
