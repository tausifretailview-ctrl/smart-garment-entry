import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** SQL 174 (shop groups review): the fixes stay in the migration copy. */
const sql = readFileSync("supabase/migrations/20270920120000_org_group_speed_deleted_reset_fixes.sql", "utf8");

const fn = (name: string) => {
  const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  expect(start).toBeGreaterThanOrEqual(0);
  return sql.slice(start, sql.indexOf("\n$$;", start));
};

describe("SQL 174: shop groups", () => {
  it("indexes the matching mobile / GSTIN keys", () => {
    expect(sql).toMatch(/CREATE INDEX IF NOT EXISTS idx_customers_org_group_phone_key\s+ON public\.customers \(public\.org_group_phone_key\(phone\)\)/);
    expect(sql).toMatch(/CREATE INDEX IF NOT EXISTS idx_suppliers_org_group_supplier_key\s+ON public\.suppliers \(public\.org_group_supplier_key\(gst_number, phone\)\)/);
  });

  it("copies a points change back to 0 when the shop has points history, and rejoins after Reset data", () => {
    const body = fn("trg_org_group_customer_sync");
    expect(body).toMatch(/NOT EXISTS \(SELECT 1 FROM public\.customer_points_history h WHERE h\.customer_id = NEW\.id\)/);
    expect(body).toContain("v_rejoin := true");
    expect(body).toMatch(/IF v_rejoin THEN[\s\S]*WHERE c\.id = NEW\.id/);
  });

  it("does not put a deleted customer or supplier back in its shop", () => {
    const copyCheck = (body: string, table: string) => {
      const at = body.indexOf(`SELECT 1 FROM public.${table} `, body.indexOf("AND NOT EXISTS ("));
      return body.slice(at, body.indexOf(");", at));
    };
    expect(copyCheck(fn("trg_org_group_customer_sync"), "customers")).not.toContain("deleted_at");
    expect(copyCheck(fn("trg_org_group_supplier_sync"), "suppliers")).not.toContain("deleted_at");
    const sync = fn("org_group_initial_sync");
    for (const have of sync.match(/have AS \([\s\S]*?\), /g) ?? []) expect(have).not.toContain("deleted_at");
    expect(sync.match(/have AS \(/g)).toHaveLength(2);
  });

  it("shows the other shops as not linked when the main shop leaves Ezzy ERP WhatsApp", () => {
    const body = fn("trg_whatsapp_settings_group_follow");
    expect(body).toMatch(/OLD\.send_provider = 'builtin' AND NEW\.send_provider IS DISTINCT FROM 'builtin'/);
    expect(body).toContain("org_group_whatsapp_release");
  });
});
