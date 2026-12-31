import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  createSessionOrgResolver,
  isShopSessionId,
  sessionIdOfPath,
} from "../../supabase/functions/_shared/whatsappSessionOrg";

/**
 * Common WhatsApp for a shop group (SQL 106, Dec 2026): Patel R Choice's six shops each linked
 * WhatsApp by their own QR, and all were unlinked together on 1 Dec 2026. With the switch on,
 * only the main shop links; the other shops' sends go through that one login.
 */
const MAIN = "11111111-1111-4111-8111-111111111111";
const SHOP_B = "22222222-2222-4222-8222-222222222222";
const ALONE = "33333333-3333-4333-8333-333333333333";

const lookupFor = (map: Record<string, string>) => vi.fn(async (id: string) => map[id] ?? id);

describe("which WhatsApp login a shop sends from", () => {
  it("reads the session id out of a gateway path", () => {
    expect(sessionIdOfPath(`/sessions/${SHOP_B}/send-text`)).toBe(SHOP_B);
    expect(sessionIdOfPath(`/sessions/${SHOP_B}`)).toBe(SHOP_B);
    expect(sessionIdOfPath("/sessions")).toBeNull();
    expect(sessionIdOfPath("/health")).toBeNull();
    expect(sessionIdOfPath("/campaigns/drop-number")).toBeNull();
    expect(isShopSessionId(SHOP_B)).toBe(true);
    // Bulk WhatsApp logins (one per user) and the support login are not shop logins.
    expect(isShopSessionId("u_" + SHOP_B)).toBe(false);
    expect(isShopSessionId("support")).toBe(false);
  });

  it("a shop on Common WhatsApp sends through the main shop's login; others through their own", async () => {
    const r = createSessionOrgResolver(lookupFor({ [SHOP_B]: MAIN }));
    expect(await r.rewritePath(`/sessions/${SHOP_B}/send-text`)).toBe(`/sessions/${MAIN}/send-text`);
    expect(await r.rewritePath(`/sessions/${SHOP_B}/send-file`)).toBe(`/sessions/${MAIN}/send-file`);
    expect(await r.rewritePath(`/sessions/${SHOP_B}/group-invite?groupId=120363@g.us`)).toBe(`/sessions/${MAIN}/group-invite?groupId=120363@g.us`);
    expect(await r.rewritePath(`/sessions/${SHOP_B}/status`)).toBe(`/sessions/${MAIN}/status`);
    // The main shop and a shop outside any group: unchanged.
    expect(await r.rewritePath(`/sessions/${MAIN}/send-text`)).toBe(`/sessions/${MAIN}/send-text`);
    expect(await r.rewritePath(`/sessions/${ALONE}/send-text`)).toBe(`/sessions/${ALONE}/send-text`);
  });

  it("leaves other paths and other kinds of login alone, without asking the database", async () => {
    const lookup = lookupFor({});
    const r = createSessionOrgResolver(lookup);
    for (const path of ["/health", "/sessions", "/campaigns/drop-number", `/sessions/u_${SHOP_B}/status`, "/sessions/support/send-text"]) {
      expect(await r.rewritePath(path)).toBe(path);
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  it("asks once a minute per shop, not on every message of a bill", async () => {
    let now = 1_000_000;
    const lookup = lookupFor({ [SHOP_B]: MAIN });
    const r = createSessionOrgResolver(lookup, { now: () => now });
    await Promise.all([r.resolve(SHOP_B), r.resolve(SHOP_B), r.resolve(SHOP_B)]);
    await r.resolve(SHOP_B);
    expect(lookup).toHaveBeenCalledTimes(1);
    now += 61_000;
    expect(await r.resolve(SHOP_B)).toBe(MAIN);
    expect(lookup).toHaveBeenCalledTimes(2);
    r.clear();
    await r.resolve(SHOP_B);
    expect(lookup).toHaveBeenCalledTimes(3);
  });

  it("the switch going off is followed within the minute", async () => {
    let now = 0;
    const map: Record<string, string> = { [SHOP_B]: MAIN };
    const r = createSessionOrgResolver(async (id) => map[id] ?? id, { now: () => now });
    expect(await r.resolve(SHOP_B)).toBe(MAIN);
    delete map[SHOP_B];
    now += 30_000;
    expect(await r.resolve(SHOP_B)).toBe(MAIN);
    now += 31_000;
    expect(await r.resolve(SHOP_B)).toBe(SHOP_B);
  });

  it("a failed or missing lookup (SQL 106 not run) means the shop's own login, and is asked again sooner", async () => {
    let now = 0;
    let mode: "throw" | "null" | "junk" | "ok" = "throw";
    const lookup = vi.fn(async () => {
      if (mode === "throw") throw new Error("function whatsapp_session_org does not exist");
      if (mode === "null") return null;
      if (mode === "junk") return "not-a-shop-id";
      return MAIN;
    });
    const r = createSessionOrgResolver(lookup, { now: () => now });
    expect(await r.resolve(SHOP_B)).toBe(SHOP_B);
    expect(await r.rewritePath(`/sessions/${SHOP_B}/send-text`)).toBe(`/sessions/${SHOP_B}/send-text`);
    mode = "null";
    now += 16_000;
    expect(await r.resolve(SHOP_B)).toBe(SHOP_B);
    mode = "junk";
    now += 16_000;
    expect(await r.resolve(SHOP_B)).toBe(SHOP_B);
    // SQL run and the switch turned on: picked up after the short wait, not a full minute.
    mode = "ok";
    now += 16_000;
    expect(await r.resolve(SHOP_B)).toBe(MAIN);
    expect(lookup).toHaveBeenCalledTimes(4);
  });
});

describe("every gateway request goes through the login lookup (source guards)", () => {
  const send = readFileSync("supabase/functions/_shared/builtinGatewaySend.ts", "utf8");
  const proxy = readFileSync("supabase/functions/whatsapp-gateway-proxy/index.ts", "utf8");

  it("gatewayRequest points the path at the login the shop sends from, unless asked for the shop's own", () => {
    const fn = send.slice(send.indexOf("export async function gatewayRequest("), send.indexOf("/** Same step plan as WappConnect"));
    expect(fn).toContain("opts.ownSession ? path : await sessionOrgs.rewritePath(path)");
    expect(fn).toContain("fetch(`${cfg.url}${sessionPath}`");
    expect(fn).not.toContain("fetch(`${cfg.url}${path}`");
  });

  it("only unlinking a shop's own old login asks for ownSession", () => {
    const uses = [...proxy.matchAll(/ownSession: true/g)].length;
    expect(uses).toBe(1);
    const fn = proxy.slice(proxy.indexOf("async function unlinkGroupOwnLogins("), proxy.indexOf("async function callerId("));
    expect(fn).toContain('{ method: "DELETE" }, undefined, { ownSession: true }');
    // Never the main shop's own login.
    expect(fn).toContain(".filter((id) => id !== organizationId)");
  });

  it("a shop on the common login cannot link or unlink, and its own old login's events are ignored", () => {
    expect(proxy).toContain('if (usesMain && (action === "start" || action === "logout"))');
    const event = proxy.slice(proxy.indexOf('if (action === "gateway-event")'), proxy.indexOf('if (action === "gateway-receipts")'));
    expect(event.indexOf("sessionOrgOf(supabaseAdmin, organizationId)) !== organizationId")).toBeGreaterThan(0);
    expect(event.indexOf("sessionOrgOf(supabaseAdmin, organizationId)) !== organizationId")).toBeLessThan(event.indexOf('.from("whatsapp_api_settings")'));
  });

  it("ticks and resends reach the bills of every shop on the login", () => {
    expect(proxy).toContain('.in("organization_id", tickOrgs)');
    expect([...proxy.matchAll(/\.in\("organization_id", await sessionMemberOrgs\(supabaseAdmin, organizationId\)\)/g)].length).toBe(1);
    // Resends moved to _shared/builtinResend.ts (PR 2319): the proxy hands it the login's shops.
    expect(proxy).toContain("resendFailedBills(supabaseAdmin, organizationId, await sessionMemberOrgs(supabaseAdmin, organizationId))");
    const resend = readFileSync("supabase/functions/_shared/builtinResend.ts", "utf8");
    expect([...resend.matchAll(/\.in\("organization_id", orgIds\)/g)].length).toBe(2);
  });

  it("only an admin can unlink the group's own logins", () => {
    const block = proxy.slice(proxy.indexOf('if (action === "group-unlink-own-logins")'), proxy.indexOf("return await handleControl(supabaseAdmin, action, organizationId, sessionOrg, phone);"));
    expect(block).toContain('if (role !== "admin") continue;');
    // Still behind the caller's role in this shop.
    expect(proxy).toContain("if (roleChecks[i].data === true) {");
  });
});
