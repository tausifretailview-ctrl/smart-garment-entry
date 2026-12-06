import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Code review 6 Dec 2026, item A1 (returns): deleting a sale return or purchase return also
 * deleted the vouchers of other returns. The four return functions matched vouchers with
 *   description ILIKE '%' || v_return_number || '%'
 * (no voucher-type filter), so SR/26-27/1 took the vouchers naming SR/26-27/10 ... 19 with it.
 * Migration 20270811120000 adds the whole-number check of 20270808120000 to that expression
 * in the live functions.
 *
 * Reproduced on a local Postgres 16 with the four functions as last defined here: deleting
 * SR/26-27/1 marked 5 vouchers deleted before (two of them of SR/26-27/12 and SR/26-27/17)
 * and only its own 3 after; deleting PR/2 took the voucher of PR/25 before, not after.
 * Restore brings back the same vouchers in both cases.
 */
const migration = readFileSync(
  join(process.cwd(), "supabase/migrations/20270811120000_return_delete_keeps_other_returns_vouchers.sql"),
  "utf8",
);

const LAST_DEFINED_IN = "20260410052716_fe414edb-6fc4-4b91-9c91-7dcc9fbcbff3.sql";
const FUNCTIONS = [
  "soft_delete_sale_return",
  "restore_sale_return",
  "soft_delete_purchase_return",
  "restore_purchase_return",
];

/** Same pattern and replacement as the migration's regexp_replace. */
const TEXT_MATCH = /(description\s+ILIKE\s+'%'\s*\|\|\s*v_return_number\s*\|\|\s*'%')/gi;
const REPLACEMENT = "($1 AND public.text_names_bill_number(description, v_return_number))";

function functionBody(name: string): string {
  const text = readFileSync(join(process.cwd(), "supabase/migrations", LAST_DEFINED_IN), "utf8");
  const start = text.search(new RegExp(`CREATE OR REPLACE FUNCTION (public\\.)?${name}\\(`, "i"));
  expect(start, name).toBeGreaterThan(-1);
  const rest = text.slice(start);
  const end = rest.search(/\$(function)?\$\s*;/);
  return end > -1 ? rest.slice(0, end) : rest;
}

describe("deleting a return keeps the vouchers of other returns", () => {
  it("writes the migration's pattern the way this test reads it", () => {
    expect(migration).toContain(
      String.raw`'(description\s+ILIKE\s+''%''\s*\|\|\s*v_return_number\s*\|\|\s*''%'')'`,
    );
    expect(migration).toContain(
      String.raw`'(\1 AND public.text_names_bill_number(description, v_return_number))'`,
    );
    for (const name of FUNCTIONS) expect(migration).toContain(`'${name}'`);
  });

  it("finds the loose match once in each function and nothing by text is left after the patch", () => {
    for (const name of FUNCTIONS) {
      const body = functionBody(name);
      expect(body.match(TEXT_MATCH)?.length, name).toBe(1);
      expect(body, name).toContain("v_return_number");

      const patched = body.replace(TEXT_MATCH, REPLACEMENT);
      // Every text match now also needs the whole number.
      const loose = patched.match(TEXT_MATCH)?.length ?? 0;
      const checked =
        patched.split("AND public.text_names_bill_number(description, v_return_number))").length - 1;
      expect(checked, name).toBe(loose);
      // The voucher tied to the return by id is still taken, with or without the text.
      expect(patched, name).toMatch(/reference_id = p_return_id/);
    }
  });

  it("keeps the 'tied by id' side outside the added check", () => {
    const sale = functionBody("soft_delete_sale_return").replace(TEXT_MATCH, REPLACEMENT);
    expect(sale).toContain(
      "((description ILIKE '%' || v_return_number || '%' AND public.text_names_bill_number(description, v_return_number)) OR reference_id = p_return_id)",
    );
    const purchase = functionBody("soft_delete_purchase_return").replace(TEXT_MATCH, REPLACEMENT);
    expect(purchase).toContain(
      "(reference_id = p_return_id OR (description ILIKE '%' || v_return_number || '%' AND public.text_names_bill_number(description, v_return_number)))",
    );
  });

  it("needs the helper of 20270808120000 and does not patch a function twice", () => {
    expect(migration).toContain("to_regprocedure('public.text_names_bill_number(text, text)') IS NULL");
    expect(migration).toContain("IF v_live ~* 'text_names_bill_number' THEN");
    const helper = readFileSync(
      join(process.cwd(), "supabase/migrations/20270808120000_bill_delete_keeps_other_bills_receipts.sql"),
      "utf8",
    );
    expect(helper).toMatch(/FUNCTION public\.text_names_bill_number\(\s*p_text text,\s*p_number text\s*\)/i);
  });

  it("reports each function after the patch and changes no table data", () => {
    expect(migration).toContain("'whole return number'");
    expect(migration).toContain("'STILL ANY TEXT WITH THE NUMBER'");
    expect(migration).not.toMatch(/^\s*(UPDATE|DELETE|INSERT)\s/im);
  });
});
