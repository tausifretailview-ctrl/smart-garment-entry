/**
 * SECURITY DEFINER functions skip Row Level Security. The 27 Sep 2026 guard pass
 * (20261231120100) put a shop check into every one that takes a shop or record id,
 * but a later CREATE OR REPLACE writes the body without it, and the
 * revoke_public_execute_on_new_functions event trigger then grants EXECUTE to every
 * logged-in user again. October's stock transfer SQL did exactly that to
 * reset_stock_from_transactions (any user could reset another shop's stock).
 *
 * Every function (re)defined after the guard pass must check membership itself,
 * revoke EXECUTE from authenticated, or be named in the re-guard migration.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const MIGRATIONS = join(root, "supabase/migrations");
const GUARD_PASS = "20261231120100_security_org_guards_on_definer_functions.sql";
/** SQL 249: closes the helpers in INTERNAL_ONLY again. */
const CLOSED = "20280131120000_close_internal_stock_functions.sql";
const REGUARD = "20270211120000_security_reguard_october_definer_functions.sql";

/** Called by logged-out website / login pages on purpose; they scope by slug themselves. */
const PUBLIC_BY_DESIGN = new Set([
  "submit_public_storefront_enquiry",
  "get_public_storefront_customer_perks",
  "check_public_storefront_offer_code",
  // Customer review page: the unguessable bill id in the link is the key (as for the online
  // invoice). They show only that bill's shop name and product names, and save a review that
  // waits for the shop's approval. Rate limited per bill.
  "get_public_review_form",
  "submit_public_product_review",
  // Same page, same key: returns the bill's random photo folder (so a photo's public address
  // does not carry the bill id) and writes at most one row per bill.
  "get_review_photo_folder",
  // Reserve & try / tell me when it's back: scoped by store slug, writes one Website enquiry row.
  "submit_public_storefront_request",
  // Website checkout (SQL 190): scoped by store slug, checks free stock of that shop's sizes and
  // saves one order row through submit_public_storefront_enquiry (same rate limit).
  "submit_public_storefront_order",
  // SQL 198: same checkout, then remembers the shopper by a random browser key (only its hash
  // is stored) and adds / finds the customer by mobile in the store's own shop.
  "submit_public_storefront_order_v2",
  // SQL 230: same checkout (calls the two above), then marks only that new order "awaiting payment".
  "submit_public_storefront_order_online",
  // "My orders": the random browser key is the key; only that browser's orders of that shop.
  "get_public_storefront_shopper",
  // Spin & Win page (/spin/<bill id>): the unguessable bill id is the key, as for the online
  // invoice. They return only the shop name, the wheel's prize names and this bill's result,
  // and write at most one result per bill. Rate limited per bill.
  "get_public_spin",
  "spin_for_sale",
]);

const ID_PARAM =
  /\b(p_organization_id|p_org_id|p_org|p_sale_id|p_bill_id|p_return_id|p_voucher_id|p_order_id|p_quotation_id|p_challan_id|p_product_id|p_target_product_id|p_source_product_id|p_supplier_id|p_target_supplier_id|p_source_supplier_id|p_customer_id|p_variant_id|p_advance_id|p_payment_link_id)\s+uuid\b/i;
const MEMBERSHIP_CHECK =
  /organization_members|user_belongs_to_org|get_user_organization_ids|has_org_role|is_org_admin|_assert_org_access|_assert_row_org_access|assert_org_member|platform_admin|_caller_org_scope/i;
/** A shop id the guard pass / re-guard check on the way in. */
const ORG_PARAM = /\b(p_organization_id|p_org_id|p_org)\s+uuid\b(?!\s*\[)/i;
/** A list of record ids (uuid[]): no guard pass covers these, the body has to scope rows itself. */
const ID_ARRAY_PARAM = /\b\w+\s+uuid\s*\[\]/i;
const FUNCTION_DEF =
  /create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?"?(\w+)"?\s*\(([\s\S]*?)\)\s*returns([\s\S]*?)(\$\w*\$)([\s\S]*?)\4([\s\S]*?);/gi;

type Def = { file: string; args: string; header: string; body: string };

function latestDefinitions(files: string[]): Map<string, Def> {
  const defs = new Map<string, Def>();
  for (const file of files) {
    const sql = readFileSync(join(MIGRATIONS, file), "utf8");
    for (const m of sql.matchAll(FUNCTION_DEF)) {
      defs.set(m[1].toLowerCase(), { file, args: m[2], header: `${m[3]} ${m[6]}`, body: m[5] });
    }
  }
  return defs;
}

/**
 * Helpers other database functions call; they check nothing themselves, so no login may call them.
 * Re-creating one (also through pg_get_functiondef + EXECUTE, which the regex above cannot see)
 * gives it back to every login through the event trigger: revoke it again in the same file.
 */
const INTERNAL_ONLY = [
  "_stock_transfer_return_to_sender",
  "reconcile_variant_stock_qty",
  "reconcile_variant_stock_qty_shop",
];

describe("SECURITY DEFINER functions keep their shop check", () => {
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
  const defs = latestDefinitions(files);
  const reguardSql = readFileSync(join(MIGRATIONS, REGUARD), "utf8");

  it("every definer function with a shop/record id defined after the guard pass is guarded or not callable", () => {
    const unguarded: string[] = [];
    for (const [name, def] of defs) {
      if (def.file <= GUARD_PASS) continue;
      if (!/security\s+definer/i.test(def.header)) continue;
      if (/returns\s+trigger/i.test(`returns${def.header}`)) continue;
      if (!ID_PARAM.test(def.args)) continue;
      if (MEMBERSHIP_CHECK.test(def.body) || PUBLIC_BY_DESIGN.has(name)) continue;
      // The re-guard only covers what existed then: a later copy must check for itself
      // (reconcile_variant_stock_qty was re-created by SQL 213 and open again until SQL 249).
      if (def.file <= REGUARD && reguardSql.includes(`'${name}'`)) continue;
      if (def.file <= CLOSED && INTERNAL_ONLY.includes(name)) continue;
      const revokedFromUsers = files
        .filter((f) => f >= def.file)
        .some((f) =>
          new RegExp(`revoke[^;]*\\b${name}\\b[^;]*from[^;]*\\bauthenticated\\b`, "i").test(
            readFileSync(join(MIGRATIONS, f), "utf8"),
          ),
        );
      if (!revokedFromUsers) unguarded.push(`${name} (${def.file})`);
    }
    expect(unguarded).toEqual([]);
  });

  it("every definer function that takes a list of ids (and no shop id) limits rows to the caller's shops", () => {
    // Any date: the guard pass only looked for single ids. 20270425120000 scoped the two
    // that slipped through (get_sale_items_gross_batch, get_stock_at_time_batch).
    const unscoped: string[] = [];
    for (const [name, def] of defs) {
      if (!/security\s+definer/i.test(def.header)) continue;
      if (!ID_ARRAY_PARAM.test(def.args) || ORG_PARAM.test(def.args)) continue;
      if (MEMBERSHIP_CHECK.test(def.body)) continue;
      unscoped.push(`${name} (${def.file})`);
    }
    expect(unscoped).toEqual([]);
  });

  it("internal stock helpers stay closed to logins after every re-creation", () => {
    const closedSql = readFileSync(join(MIGRATIONS, CLOSED), "utf8");
    expect(closedSql).toContain("REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated");
    for (const name of INTERNAL_ONLY) {
      expect(closedSql).toContain(`'${name}'`);
      const touched = new RegExp(`'${name}'|function\\s+(?:public\\.)?${name}\\s*\\(`, "i");
      const revoked = new RegExp(`revoke[^;]*\\b${name}\\b[^;]*from[^;]*\\bauthenticated\\b`, "i");
      const reopened = files
        .filter((f) => f > CLOSED)
        .filter((f) => {
          const sql = readFileSync(join(MIGRATIONS, f), "utf8");
          return touched.test(sql) && !revoked.test(sql);
        });
      expect(reopened, name).toEqual([]);
    }
  });

  it("re-guard migration guards reset_stock_from_transactions by the caller's shop", () => {
    expect(reguardSql).toContain("PERFORM public._assert_org_access(p_organization_id);");
    expect(reguardSql).toMatch(/p\.proname = 'reset_stock_from_transactions'/);
  });
});
