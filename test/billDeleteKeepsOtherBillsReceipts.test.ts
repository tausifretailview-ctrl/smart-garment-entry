import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Code review 6 Dec 2026, item A1: deleting a bill also deleted the receipts of other bills.
 * soft_delete_sale / restore_sale matched vouchers with
 *   description ILIKE '%' || v_sale_number || '%'
 * so INV/26-27/12 took the receipts of INV/26-27/120 ... 129 with it. Migration 20270808120000
 * adds a whole-number check to that expression in the live functions.
 *
 * Reproduced on a local Postgres 16 with both functions as last defined here: deleting
 * INV/26-27/12 marked 8 of 9 vouchers deleted before (other bills', another customer's, a
 * payment moved to another bill) and only its own 3 after; restore brings back the same 3.
 */
const migration = readFileSync(
  join(process.cwd(), "supabase/migrations/20270808120000_bill_delete_keeps_other_bills_receipts.sql"),
  "utf8",
);

/** Same pattern as the migration's regexp_replace (Postgres \s = JS \s here). */
const TEXT_MATCH = /description\s+ILIKE\s+'%'\s*\|\|\s*v_sale_number\s*\|\|\s*'%'/gi;

/** Where each patched function was last defined in full in the repository. */
const LAST_DEFINED: Record<string, string> = {
  soft_delete_sale: "20261223130000_release_sale_credit.sql",
  restore_sale: "20260423155426_2880dcda-ec3e-4299-9b81-facb3e0f1f79.sql",
};

function functionBody(file: string, name: string): string {
  const text = readFileSync(join(process.cwd(), "supabase/migrations", file), "utf8");
  const start = text.search(new RegExp(`CREATE OR REPLACE FUNCTION (public\\.)?${name}\\(`, "i"));
  expect(start, `${name} in ${file}`).toBeGreaterThan(-1);
  const rest = text.slice(start);
  const end = rest.search(/\$(function)?\$\s*;/);
  return end > -1 ? rest.slice(0, end) : rest;
}

describe("deleting a bill keeps the receipts of other bills", () => {
  it("writes the migration's pattern the way this test reads it", () => {
    expect(migration).toContain(
      String.raw`'(description\s+ILIKE\s+''%''\s*\|\|\s*v_sale_number\s*\|\|\s*''%'')'`,
    );
    expect(migration).toContain(
      String.raw`'\1 AND public.voucher_text_belongs_to_sale(reference_id, description, p_sale_id, v_sale_number)'`,
    );
    expect(migration).toContain("p.proname IN ('soft_delete_sale', 'restore_sale')");
  });

  it("finds the match by bill number text once in each function's last full definition", () => {
    for (const [name, file] of Object.entries(LAST_DEFINED)) {
      const body = functionBody(file, name);
      expect(body.match(TEXT_MATCH)?.length, name).toBe(1);
      // The names the added check uses are the function's own.
      expect(body, name).toContain("p_sale_id");
      expect(body, name).toContain("v_sale_number");
    }
  });

  it("does not patch a function twice", () => {
    expect(migration).toContain("IF v_live LIKE '%voucher_text_belongs_to_sale%' THEN");
  });

  it("counts a number only when it is whole, and never another bill's or customer's voucher", () => {
    // Not part of a longer number, on either side.
    expect(migration).toContain("v_before !~ '[a-z0-9]'");
    expect(migration).toContain("v_after !~ '[a-z0-9]'");
    expect(migration).toContain("v_before IN ('/', '-') AND v_before2 ~ '[a-z0-9]'");
    expect(migration).toContain("v_after IN ('/', '-') AND v_after2 ~ '[a-z0-9]'");
    // Tied by id to another bill, or to another customer: not this bill's.
    expect(migration).toContain("IF EXISTS (SELECT 1 FROM sales s WHERE s.id = p_reference_id) THEN");
    expect(migration).toContain("RETURN v_customer_id IS NOT NULL AND v_customer_id = p_reference_id;");
  });

  it("reports each function after the patch and changes no table data", () => {
    expect(migration).toContain("'whole bill number'");
    expect(migration).toContain("'STILL MATCHES PART OF A NUMBER'");
    expect(migration).not.toMatch(/^\s*(UPDATE|DELETE|INSERT)\s/im);
  });
});

describe("POS exchange refund vouchers are removed for their own bill only", () => {
  const source = readFileSync(join(process.cwd(), "src/hooks/useSaveSale.tsx"), "utf8");

  it("matches the voucher text up to the end of the bill number", () => {
    expect(source).toContain('.ilike("description", `%POS exchange ${saleNumber}`)');
    expect(source).not.toContain('.ilike("description", `%POS exchange ${saleNumber}%`)');
  });

  it("still writes the voucher text ending with the bill number", () => {
    expect(source).toContain("`Refund paid for POS exchange ${params.saleNumber}`");
    expect(source).toContain("`Round off adjustment for POS exchange ${params.saleNumber}`");
  });
});
