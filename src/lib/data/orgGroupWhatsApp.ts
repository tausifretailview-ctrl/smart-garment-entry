/**
 * Common WhatsApp for a shop group (SQL 106, migration 20270722120000).
 *
 * Patel R Choice (Dec 2026): six shops each linked "Ezzy ERP WhatsApp" by their own QR and number;
 * when the links dropped one morning every shop had to be linked again. With the switch on, only the
 * MAIN shop links WhatsApp (one QR, one link to look after);
 * every other shop of the group sends through that one login. Templates, automatic-send switches,
 * message history and credits stay each shop's own. Replies come to the main shop.
 */
type DbError = { code?: string; message?: string } | null;
type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: DbError }>;
export type OrgGroupWhatsAppDb = { rpc: Rpc };

export type OrgGroupWhatsApp = {
  /** The switch. */
  share_whatsapp: boolean;
  /** The shop asked about is the group's main shop. */
  is_main: boolean;
  /** The shop asked about sends through the main shop's login right now. */
  uses_main: boolean;
  main_organization_id: string;
  main_name: string;
  /** The main shop is on Ezzy ERP WhatsApp (needed to switch on). */
  main_on_builtin: boolean;
  main_status: string | null;
  main_number: string | null;
  /** The login is an admin of the main shop. */
  can_switch: boolean;
  shops: number;
};

/** SQL 106 has not been run yet. */
export function isMissingOrgGroupWhatsAppSql(err: DbError): boolean {
  if (!err) return false;
  if (err.code === "PGRST202" || err.code === "42883") return true;
  const msg = String(err.message || "");
  return /(get|set)_org_group_whatsapp/i.test(msg) && /schema cache|does not exist|not find/i.test(msg);
}

export class OrgGroupWhatsAppSqlMissing extends Error {
  constructor() {
    super("Run SQL 106 (common WhatsApp) in Supabase first.");
  }
}

export function toOrgGroupWhatsApp(raw: unknown): OrgGroupWhatsApp | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.main_organization_id !== "string" || !r.main_organization_id) return null;
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return {
    share_whatsapp: r.share_whatsapp === true,
    is_main: r.is_main === true,
    uses_main: r.uses_main === true,
    main_organization_id: r.main_organization_id,
    main_name: text(r.main_name) ?? "the main shop",
    main_on_builtin: r.main_on_builtin === true,
    main_status: text(r.main_status),
    main_number: text(r.main_number),
    can_switch: r.can_switch === true,
    shops: Number(r.shops) || 0,
  };
}

/** null when the shop is in no group. */
export async function fetchOrgGroupWhatsApp(db: OrgGroupWhatsAppDb, organizationId: string): Promise<OrgGroupWhatsApp | null> {
  const { data, error } = await db.rpc("get_org_group_whatsapp", { p_organization_id: organizationId });
  if (error) {
    if (isMissingOrgGroupWhatsAppSql(error)) throw new OrgGroupWhatsAppSqlMissing();
    throw new Error(error.message || "Could not read the group's WhatsApp setting");
  }
  return toOrgGroupWhatsApp(data);
}

export async function setOrgGroupWhatsApp(db: OrgGroupWhatsAppDb, organizationId: string, share: boolean): Promise<OrgGroupWhatsApp | null> {
  const { data, error } = await db.rpc("set_org_group_whatsapp", { p_organization_id: organizationId, p_share: share });
  if (error) {
    if (isMissingOrgGroupWhatsAppSql(error)) throw new OrgGroupWhatsAppSqlMissing();
    throw new Error(error.message || "Could not change Common WhatsApp");
  }
  return toOrgGroupWhatsApp(data);
}

type InvokeFn = (name: string, opts: { body: Record<string, unknown> }) => PromiseLike<{ data: unknown; error: unknown }>;

/**
 * After switching on: unlink the other shops' own logins on the WhatsApp server (they are not used
 * any more, and would still take replies and a linked-device place on their phones). Returns how many shops could not be unlinked (0 = all
 * done), or null when the WhatsApp server function is not updated yet. The switch works either way;
 * a login left behind only keeps using one of the phone's linked devices.
 */
export async function unlinkGroupOwnLogins(invoke: InvokeFn, mainOrganizationId: string): Promise<number | null> {
  try {
    const { data, error } = await invoke("whatsapp-gateway-proxy", {
      body: { action: "group-unlink-own-logins", organizationId: mainOrganizationId },
    });
    if (error) return null;
    const failed = (data as { failed?: unknown } | null)?.failed;
    return Array.isArray(failed) ? failed.length : null;
  } catch {
    return null;
  }
}

/** "+91 98765 43210" for a 12-digit Indian number, else "+<digits>". */
export function formatLinkedNumber(number: string | null | undefined): string {
  const d = String(number ?? "").replace(/\D/g, "");
  if (!d) return "";
  return d.length === 12 && d.startsWith("91") ? `+91 ${d.slice(2, 7)} ${d.slice(7)}` : `+${d}`;
}

/** One line: is the main shop's WhatsApp linked? */
export function describeMainLogin(info: Pick<OrgGroupWhatsApp, "main_name" | "main_on_builtin" | "main_status" | "main_number">): string {
  if (!info.main_on_builtin) return `${info.main_name} is not on Ezzy ERP WhatsApp yet.`;
  if (info.main_status === "connected") {
    const n = formatLinkedNumber(info.main_number);
    return `${info.main_name} is linked${n ? ` (${n})` : ""}.`;
  }
  return `${info.main_name} is not linked right now. Link it in ${info.main_name}: Settings → WhatsApp.`;
}
