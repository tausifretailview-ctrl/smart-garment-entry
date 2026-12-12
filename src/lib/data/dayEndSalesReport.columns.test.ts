import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";

/**
 * The Day-End report failed for every shop because it asked customer_advances for a column it
 * does not have (Dec 2026). Every column the loader selects must be in the table's generated row.
 */
const root = resolve(__dirname, "../../..");
const loader = readFileSync(resolve(root, "src/lib/data/dayEndSalesReport.ts"), "utf8");
const types = readFileSync(resolve(root, "src/integrations/supabase/types.ts"), "utf8");

function rowColumns(table: string): Set<string> {
  const start = types.indexOf(`      ${table}: {\n        Row: {`);
  expect(start, `table ${table} in types.ts`).toBeGreaterThan(-1);
  const body = types.slice(start, types.indexOf("        }", start + table.length + 30));
  return new Set([...body.matchAll(/^\s{10}(\w+)\??:/gm)].map((m) => m[1]));
}

describe("Day-End report loader columns", () => {
  const reads = [...loader.matchAll(/\.from\("(\w+)"\)[^;]*?\.select\("([^"]+)"\)/g)];
  it("reads the tables it needs", () => {
    expect(reads.map((r) => r[1])).toEqual(
      expect.arrayContaining(["voucher_entries", "customer_advances", "sale_returns", "advance_refunds", "daily_tally_snapshot", "sales"]),
    );
  });
  for (const [, table, cols] of reads) {
    it(`${table}: ${cols}`, () => {
      const known = rowColumns(table);
      const missing = cols.split(",").map((c) => c.trim()).filter((c) => !known.has(c));
      expect(missing).toEqual([]);
    });
  }
});
