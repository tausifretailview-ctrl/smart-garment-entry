import { describe, expect, it, vi } from "vitest";
import {
  OrgGroupWhatsAppSqlMissing,
  describeMainLogin,
  fetchOrgGroupWhatsApp,
  formatLinkedNumber,
  isMissingOrgGroupWhatsAppSql,
  setOrgGroupWhatsApp,
  toOrgGroupWhatsApp,
  unlinkGroupOwnLogins,
} from "./orgGroupWhatsApp";

/** Common WhatsApp for a shop group (SQL 106): one login, the main shop's, for every shop. */
const raw = {
  share_whatsapp: true,
  is_main: false,
  uses_main: true,
  main_organization_id: "main-1",
  main_name: "PATEL R CHOICE",
  main_on_builtin: true,
  main_status: "connected",
  main_number: "919876543210",
  can_switch: true,
  shops: 6,
};

describe("common WhatsApp: reading the group's setting", () => {
  it("reads what the database returns; a shop in no group gives null", () => {
    expect(toOrgGroupWhatsApp(raw)).toEqual({ ...raw });
    expect(toOrgGroupWhatsApp(null)).toBeNull();
    expect(toOrgGroupWhatsApp({})).toBeNull();
    // Anything not plainly true is off.
    expect(toOrgGroupWhatsApp({ ...raw, share_whatsapp: "yes", uses_main: 1, can_switch: null })).toMatchObject({
      share_whatsapp: false,
      uses_main: false,
      can_switch: false,
    });
    expect(toOrgGroupWhatsApp({ ...raw, main_name: "  ", main_number: "" })).toMatchObject({ main_name: "the main shop", main_number: null });
  });

  it("before SQL 106 is run it says so instead of failing", async () => {
    const db = { rpc: vi.fn(async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.get_org_group_whatsapp" } })) };
    await expect(fetchOrgGroupWhatsApp(db, "o1")).rejects.toBeInstanceOf(OrgGroupWhatsAppSqlMissing);
    await expect(setOrgGroupWhatsApp(db, "o1", true)).rejects.toBeInstanceOf(OrgGroupWhatsAppSqlMissing);
    expect(isMissingOrgGroupWhatsAppSql({ code: "42883" })).toBe(true);
    expect(isMissingOrgGroupWhatsAppSql({ code: "42501", message: "Only an admin of the main shop can change Common WhatsApp" })).toBe(false);
    expect(isMissingOrgGroupWhatsAppSql(null)).toBe(false);
  });

  it("the switch sends the shop and on / off, and passes the database's refusal on in its own words", async () => {
    const rpc = vi.fn(async () => ({ data: raw, error: null }));
    expect(await setOrgGroupWhatsApp({ rpc }, "shop-b", true)).toMatchObject({ share_whatsapp: true, main_organization_id: "main-1" });
    expect(rpc).toHaveBeenCalledWith("set_org_group_whatsapp", { p_organization_id: "shop-b", p_share: true });
    const refuse = { rpc: vi.fn(async () => ({ data: null, error: { code: "22023", message: "Link Ezzy ERP WhatsApp in the main shop first (Settings → WhatsApp)" } })) };
    await expect(setOrgGroupWhatsApp(refuse, "shop-b", true)).rejects.toThrow("Link Ezzy ERP WhatsApp in the main shop first");
  });
});

describe("common WhatsApp: unlinking the other shops' own logins", () => {
  it("asks the WhatsApp server through the MAIN shop and reports how many could not be unlinked", async () => {
    const invoke = vi.fn(async () => ({ data: { success: true, unlinked: 5, failed: [] }, error: null }));
    expect(await unlinkGroupOwnLogins(invoke, "main-1")).toBe(0);
    expect(invoke).toHaveBeenCalledWith("whatsapp-gateway-proxy", { body: { action: "group-unlink-own-logins", organizationId: "main-1" } });
    expect(await unlinkGroupOwnLogins(async () => ({ data: { success: false, unlinked: 3, failed: ["a", "b"] }, error: null }), "main-1")).toBe(2);
  });

  it("an older server function, an error or no network gives null: the switch is on, the page says what to do", async () => {
    expect(await unlinkGroupOwnLogins(async () => ({ data: { error: "Unknown action" }, error: new Error("400") }), "main-1")).toBeNull();
    expect(await unlinkGroupOwnLogins(async () => ({ data: {}, error: null }), "main-1")).toBeNull();
    expect(
      await unlinkGroupOwnLogins(async () => {
        throw new Error("Failed to fetch");
      }, "main-1"),
    ).toBeNull();
  });
});

describe("common WhatsApp: words on the page", () => {
  it("shows the linked number the Indian way", () => {
    expect(formatLinkedNumber("919876543210")).toBe("+91 98765 43210");
    expect(formatLinkedNumber("+91 98765-43210")).toBe("+91 98765 43210");
    expect(formatLinkedNumber("14155550123")).toBe("+14155550123");
    expect(formatLinkedNumber(null)).toBe("");
  });

  it("says whether the main shop is linked, and where to link it", () => {
    expect(describeMainLogin(toOrgGroupWhatsApp(raw)!)).toBe("PATEL R CHOICE is linked (+91 98765 43210).");
    expect(describeMainLogin({ ...toOrgGroupWhatsApp(raw)!, main_status: "logged_out", main_number: null })).toBe(
      "PATEL R CHOICE is not linked right now. Link it in PATEL R CHOICE: Settings → WhatsApp.",
    );
    expect(describeMainLogin({ ...toOrgGroupWhatsApp(raw)!, main_on_builtin: false })).toBe("PATEL R CHOICE is not on Ezzy ERP WhatsApp yet.");
  });
});
