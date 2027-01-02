import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
/** SQL 250: customer balances read one customer's vouchers and returns, not the whole shop's. */
const SQL250 = "20280201120000_customer_balance_one_customer_reads.sql";

const later = readdirSync(MIGRATIONS)
  .filter((f) => f.endsWith(".sql") && f > SQL250)
  .map((f) => ({ file: f, sql: readFileSync(join(MIGRATIONS, f), "utf8") }));

describe("customer balances stay narrowed to one customer (SQL 250)", () => {
  it("sale-return rules change in the shop + customer version, which both screens use", () => {
    // Changing only the whole-shop version would leave customer search with the old rules.
    const shopOnly = later.filter(
      ({ sql }) =>
        /function\s+public\._org_sale_return_balance_remaining\s*\(\s*p_organization_id\s+uuid\s*\)\s*returns/i.test(sql) &&
        !/function\s+public\._org_sale_return_balance_remaining\s*\(\s*p_organization_id\s+uuid\s*,/i.test(sql),
    );
    expect(shopOnly.map((f) => f.file)).toEqual([]);
  });

  it("a re-created reconcile_customer_balance keeps the one-customer receipts filter", () => {
    const wide = later.filter(
      ({ sql }) =>
        /create\s+or\s+replace\s+function\s+public\.reconcile_customer_balance\b/i.test(sql) &&
        !sql.includes("/* one customer receipts */"),
    );
    expect(wide.map((f) => f.file)).toEqual([]);
  });

  it("the voucher helpers do not get SET search_path back", () => {
    const slow = later.filter(({ sql }) =>
      /alter\s+function\s+public\.(_is_settlement_memo_receipt|_is_sale_day_receipt|_sale_return_remaining_credit_for_balance)\b[^;]*\bset\s+search_path/i.test(sql),
    );
    expect(slow.map((f) => f.file)).toEqual([]);
  });
});
