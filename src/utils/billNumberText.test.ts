import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { textNamesBillNumber } from "./billNumberText";

/** Code review (Dec 2026): payments were matched to bills by "description contains the number". */
describe("textNamesBillNumber", () => {
  it("finds the bill number only as a whole number", () => {
    expect(textNamesBillNumber("Against INV/26-27/12", "INV/26-27/12")).toBe(true);
    expect(textNamesBillNumber("Payment for bill INV/26-27/12, cash", "inv/26-27/12")).toBe(true);
    expect(textNamesBillNumber("Against INV/26-27/120", "INV/26-27/12")).toBe(false);
    expect(textNamesBillNumber("Against INV/26-27/120 and INV/26-27/12", "INV/26-27/12")).toBe(true);
  });

  it("a short supplier bill number does not match dates, amounts or other bills", () => {
    expect(textNamesBillNumber("Paid on 12/11/2026", "12")).toBe(false);
    expect(textNamesBillNumber("Rs 1200 paid", "12")).toBe(false);
    expect(textNamesBillNumber("Bill PB/26-27/12", "12")).toBe(false);
    expect(textNamesBillNumber("Bill no 12 paid", "12")).toBe(true);
    expect(textNamesBillNumber("Bill no. 12", "12")).toBe(true);
  });

  it("nothing to match gives false", () => {
    expect(textNamesBillNumber("anything", "")).toBe(false);
    expect(textNamesBillNumber(null, "12")).toBe(false);
  });

  it("the same rule as the database function (SQL 144)", () => {
    const sql = readFileSync("supabase/migrations/20270808120000_bill_delete_keeps_other_bills_receipts.sql", "utf8");
    expect(sql).toContain("AND NOT (v_before IN ('/', '-') AND v_before2 ~ '[a-z0-9]')");
    expect(sql).toContain("AND NOT (v_after IN ('/', '-') AND v_after2 ~ '[a-z0-9]')");
  });
});

describe("where it is used", () => {
  it("supplier ledgers match payments to bills by the whole bill number", () => {
    for (const f of ["src/utils/supplierLedgerTransactions.ts", "src/components/FloatingSupplierLedger.tsx"]) {
      const src = readFileSync(f, "utf8");
      expect(src.match(/textNamesBillNumber\(v\.description, (r|billRef)\)/g), f).toHaveLength(2);
      expect(src, f).not.toMatch(/\(v\.description \|\| ""\)\.includes\((r|billRef)\)/);
    }
  });

  it("SQL 165 adds the whole-number check to the Sales Invoice dashboard totals", () => {
    const sql = readFileSync("supabase/migrations/20270817120000_invoice_stats_whole_bill_number.sql", "utf8");
    expect(sql).toContain("'\\1 AND public.text_names_bill_number(rr.description, fs.sale_number)'");
    expect(sql).toContain("pg_get_functiondef(v_oid)");
    expect(sql).toContain("Run SQL 144 first");
  });
});
