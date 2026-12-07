import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  einvoiceSettingsForSave,
  fetchPortalCredentialFlags,
  isMissingPortalCredentialsSql,
  portalCredentialPlaceholder,
  savePortalCredentials,
  splitPortalCredentials,
} from "./portalCredentials";
import { mergePortalCredentials, withPortalCredentials } from "../../../supabase/functions/_shared/portalCredentials";
import { ewbApiKeysSet } from "@/utils/ewayBill";

/** Review B24: GST portal logins are kept where no browser can read them. */
describe("Settings side", () => {
  it("takes the logins out of einvoice_settings; blank boxes send nothing", () => {
    const { rest, values } = splitPortalCredentials({
      enabled: true,
      api_email: "gst@shop.in",
      api_username: "KS_API",
      api_password: " pass with spaces ",
      api_client_id: "",
      ewb_api_client_secret: "   ",
    });
    expect(values).toEqual({ api_username: "KS_API", api_password: " pass with spaces " });
    expect(rest).toEqual({ enabled: true, api_email: "gst@shop.in" });
    expect(einvoiceSettingsForSave(rest, { api_keys_saved: true })).toEqual({
      enabled: true,
      api_email: "gst@shop.in",
      api_keys_saved: true,
      ewb_api_keys_saved: false,
    });
  });

  it("before SQL 161 the functions are missing: the old way is kept", async () => {
    expect(isMissingPortalCredentialsSql({ code: "PGRST202", message: "Could not find the function" })).toBe(true);
    expect(isMissingPortalCredentialsSql({ code: "42501", message: "Only an admin or manager" })).toBe(false);
    const missing = { rpc: async () => ({ data: null, error: { code: "PGRST202", message: "x" } }) } as never;
    await expect(savePortalCredentials(missing, "o1", { api_password: "p" })).resolves.toBe("missing");
    await expect(fetchPortalCredentialFlags(missing, "o1")).resolves.toBeNull();
    const refused = { rpc: async () => ({ data: null, error: { code: "42501", message: "Only an admin or manager of this shop" } }) } as never;
    await expect(savePortalCredentials(refused, "o1", { api_password: "p" })).rejects.toMatchObject({ code: "42501" });
  });

  it("a box with a saved login says so", () => {
    expect(portalCredentialPlaceholder(true, "••••")).toMatch(/^Saved/);
    expect(portalCredentialPlaceholder(false, "••••")).toBe("••••");
  });

  it("e-way bill buttons: the saved mark counts, the old keys in settings still count", () => {
    expect(ewbApiKeysSet({ ewb_api_keys_saved: true, api_email: "a@b.in" })).toBe(true);
    expect(ewbApiKeysSet({ ewb_api_keys_saved: true })).toBe(false); // the API email is still needed
    expect(ewbApiKeysSet({ ewb_api_client_id: "1", ewb_api_client_secret: "2", ewb_api_username: "3", ewb_api_password: "4", api_email: "a@b.in" })).toBe(true);
    expect(ewbApiKeysSet({ ewb_api_keys_saved: false, api_email: "a@b.in" })).toBe(false);
  });
});

describe("server functions", () => {
  it("fill each missing login from the locked table; one still in settings wins until SQL 162", () => {
    const merged = mergePortalCredentials(
      { enabled: true, api_username: "OLD_USER", api_password: "" },
      { api_username: "NEW_USER", api_password: "Stored", ewb_api_password: "Ewb" },
    );
    expect(merged).toEqual({ enabled: true, api_username: "OLD_USER", api_password: "Stored", ewb_api_password: "Ewb" });
  });

  it("read the table with the service-role client; before SQL 161 the settings copy is used", async () => {
    const client = (row: unknown, error: unknown = null) => ({
      from: (table: string) => {
        expect(table).toBe("org_portal_credentials");
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error }) }) }) };
      },
    });
    await expect(withPortalCredentials(client({ api_password: "Stored" }) as never, "o1", { enabled: true })).resolves.toEqual({
      enabled: true,
      api_password: "Stored",
    });
    await expect(
      withPortalCredentials(client(null, { code: "42P01", message: "relation does not exist" }) as never, "o1", { api_password: "InSettings" }),
    ).resolves.toEqual({ api_password: "InSettings" });
  });

  it("every function that logs in to the GST portal uses it", () => {
    const uses: Record<string, number> = {
      "generate-einvoice": 1,
      "cancel-einvoice": 1,
      "einvoice-note": 1,
      "eway-bill": 2,
      "test-einvoice-connection": 1,
    };
    for (const [fn, n] of Object.entries(uses)) {
      const src = readFileSync(`supabase/functions/${fn}/index.ts`, "utf8");
      expect(src.match(/await withPortalCredentials\(/g)?.length ?? 0, fn).toBe(n);
      expect(src, fn).not.toMatch(/=\s*saleSettings\??\.einvoice_settings\s*\|\|\s*\{\}/);
    }
  });
});

describe("SQL 161 / 162", () => {
  const sql161 = readFileSync("supabase/migrations/20270815120000_org_portal_credentials.sql", "utf8");
  const sql162 = readFileSync("supabase/migrations/20270815120100_portal_credentials_out_of_settings.sql", "utf8");

  it("the table is closed to browsers", () => {
    expect(sql161).toContain("ALTER TABLE public.org_portal_credentials ENABLE ROW LEVEL SECURITY;");
    expect(sql161).toContain("REVOKE ALL ON public.org_portal_credentials FROM anon, authenticated;");
    expect(sql161).not.toMatch(/CREATE POLICY[\s\S]*ON public\.org_portal_credentials/);
  });

  it("only an admin / manager of the shop saves; members see yes / no only", () => {
    expect(sql161).toMatch(/save_portal_credentials[\s\S]*m\.role IN \('admin'::app_role, 'manager'::app_role\)/);
    expect(sql161).toContain("REVOKE ALL ON FUNCTION public.portal_credentials_flags(uuid) FROM PUBLIC, anon, authenticated;");
    const status = sql161.slice(sql161.indexOf("CREATE OR REPLACE FUNCTION public.portal_credentials_status"), sql161.indexOf("REVOKE ALL ON FUNCTION public.portal_credentials_status"));
    expect(status).toContain("RETURN public.portal_credentials_flags(p_organization_id);");
    expect(status).not.toMatch(/api_password|SELECT \*/);
  });

  it("161 copies but keeps settings as it is; 162 copies again, then removes the logins from settings", () => {
    const afterFunctions = sql161.slice(sql161.lastIndexOf("-- Copy today's logins"));
    expect(afterFunctions).toContain("ON CONFLICT (organization_id) DO NOTHING;");
    expect(afterFunctions).not.toMatch(/- ARRAY\[|- v_keys/);
    expect(sql162.indexOf("INSERT INTO public.org_portal_credentials")).toBeLessThan(sql162.indexOf("- ARRAY["));
  });
});
