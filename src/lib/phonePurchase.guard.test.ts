import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MONEY_WRITE_RPCS, STOCK_WRITE_RPCS } from "./liveStockRefresh";

/** SQL 247: 2-3 phones and a computer save purchase bills at the same moment. */
const sql = readFileSync(resolve(process.cwd(), "supabase/migrations/20280129120000_phone_purchase_entry.sql"), "utf8");
const body = (name: string) => {
  const from = sql.indexOf(`FUNCTION public.${name}(`);
  return sql.slice(from, sql.indexOf("$$;", from));
};

describe("save_phone_purchase", () => {
  const save = body("save_phone_purchase");
  it("checks the right before anything, then takes turns per shop, then looks for the same bill", () => {
    const right = save.indexOf("can_add_phone_purchase(");
    const lock = save.indexOf("pg_advisory_xact_lock(hashtextextended(p_organization_id::text, 0))");
    const same = save.indexOf("bill_entry_at", lock);
    expect(right).toBeGreaterThan(-1);
    expect(lock).toBeGreaterThan(right);
    expect(same).toBeGreaterThan(lock);
  });
  it("saves the bill with the function the computer uses", () => {
    expect(save).toContain("save_purchase_bill_with_items_atomic(");
  });
  it("is known as a stock and money write, so open screens reload", () => {
    expect([...STOCK_WRITE_RPCS]).toContain("save_phone_purchase");
    expect([...MONEY_WRITE_RPCS]).toContain("save_phone_purchase");
  });
});

describe("rights", () => {
  it("a salesman needs the shop's switch and his own tick", () => {
    const right = body("can_add_phone_purchase");
    expect(right).toContain("field_sales_purchase_entry");
    expect(right).toContain("field_purchase_access");
    expect(right).toContain("field_sales_access");
  });
  it("the helper functions are not open to clients", () => {
    for (const fn of ["phone_purchase_same_price", "phone_purchase_never_billed", "phone_purchase_is_company_code", "phone_purchase_pick_size", "phone_purchase_bill_json"]) {
      expect(sql).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^;]*FROM PUBLIC, anon, authenticated;`));
    }
    for (const fn of ["can_add_phone_purchase", "save_phone_purchase", "phone_purchase_bills", "phone_purchase_bill"]) {
      expect(sql).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^;]*FROM PUBLIC, anon;`));
    }
  });
});
