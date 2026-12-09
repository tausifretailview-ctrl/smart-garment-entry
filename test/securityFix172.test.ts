import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  orgUsesPlatformWhatsApp,
  pickWhatsAppSendCredentials,
} from "../supabase/functions/_shared/whatsappOrgCredentials";
import { mergeRolesForOrg } from "../src/lib/userRolesMerge";

const platform = {
  phone_number_id: "PLAT_PHONE",
  access_token: "Bearer PLATFORM_KEY",
  custom_api_url: "https://crmapi.wappconnect.com/api/meta/",
  api_version: "v21.0",
};

describe("WhatsApp key for a shop (SQL 172)", () => {
  it("a shop on the shared WhatsApp sends with the platform key read on the server", () => {
    const creds = pickWhatsAppSendCredentials(
      { use_default_api: true, phone_number_id: "PLAT_PHONE", access_token: null },
      platform,
    );
    expect(creds).toEqual({
      phoneNumberId: "PLAT_PHONE",
      accessToken: "PLATFORM_KEY",
      messagesUrl: "https://crmapi.wappconnect.com/api/meta/v21.0/PLAT_PHONE/messages",
      usesPlatformKey: true,
    });
  });

  it("a shop with no key of its own falls back to the platform key", () => {
    expect(orgUsesPlatformWhatsApp({ use_default_api: false, phone_number_id: "X", access_token: "" })).toBe(true);
    expect(orgUsesPlatformWhatsApp(null)).toBe(true);
    expect(pickWhatsAppSendCredentials({ use_default_api: false, phone_number_id: "X" }, platform)?.accessToken).toBe(
      "PLATFORM_KEY",
    );
  });

  it("a shop with its own key sends with its own key and address", () => {
    const creds = pickWhatsAppSendCredentials(
      { use_default_api: false, phone_number_id: "OWN", access_token: "OWN_KEY", api_version: null },
      platform,
    );
    expect(creds?.accessToken).toBe("OWN_KEY");
    expect(creds?.usesPlatformKey).toBe(false);
    expect(creds?.messagesUrl).toBe("https://graph.facebook.com/v21.0/OWN/messages");
  });

  it("nothing to send with when the platform key is missing", () => {
    expect(pickWhatsAppSendCredentials({ use_default_api: true }, null)).toBeNull();
    expect(pickWhatsAppSendCredentials({ use_default_api: true }, { phone_number_id: "P" })).toBeNull();
  });

  it("portal functions no longer read the shop's copy of the key", () => {
    for (const f of ["portal-auth", "portal-order"]) {
      const src = readFileSync(`supabase/functions/${f}/index.ts`, "utf8");
      expect(src).toContain("resolveOrgWhatsAppSendCredentials");
      expect(src).not.toMatch(/waSettings\.access_token/);
    }
  });
});

describe("roles inside a shop (SQL 172)", () => {
  it("an all-shops admin row does not make a shop's salesman an admin there", () => {
    expect(mergeRolesForOrg(["admin"], "org-1", "user")).toEqual(["user"]);
  });

  it("a user who is not a member of the shop gets no shop role from user_roles", () => {
    expect(mergeRolesForOrg(["admin", "manager"], "org-1", null)).toEqual([]);
  });

  it("platform admin stays platform admin in every shop", () => {
    expect(mergeRolesForOrg(["platform_admin", "admin"], "org-1", "manager")).toEqual(["platform_admin", "manager"]);
  });

  it("the shop's own admin is admin", () => {
    expect(mergeRolesForOrg(["admin"], "org-1", "admin")).toEqual(["admin"]);
  });

  it("with no shop picked the all-shops roles are kept", () => {
    expect(mergeRolesForOrg(["admin", "admin"], null, null)).toEqual(["admin"]);
  });
});

describe("SQL 172 migration", () => {
  const sql = readFileSync("supabase/migrations/20270901120000_security_fix_whatsapp_key_roles_audit.sql", "utf8");

  it("blanks the platform key in shop rows with a trigger and a one-time update", () => {
    expect(sql).toMatch(/CREATE TRIGGER trg_whatsapp_settings_drop_platform_key/);
    expect(sql).toMatch(/BEFORE INSERT OR UPDATE ON public\.whatsapp_api_settings/);
    expect(sql).toMatch(/UPDATE public\.whatsapp_api_settings/);
  });

  it("stops create_organization giving the all-shops admin role", () => {
    expect(sql).toMatch(/proname = 'create_organization'/);
    expect(sql).toMatch(/user_roles/);
  });

  it("takes log_audit away from browser users only when nothing in the browser path needs it", () => {
    expect(sql).toMatch(/REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated/);
    expect(sql).toMatch(/proname = 'log_audit'/);
    expect(sql).toMatch(/NOT p\.prosecdef/);
  });
});
