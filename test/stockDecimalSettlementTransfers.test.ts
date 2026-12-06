import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { STOCK_WRITE_RPCS } from "@/lib/liveStockRefresh";

/**
 * Code review 6 Dec 2026, stock items A7, A8, A9, B12, B13. Migration 20270809120000 rewrites
 * named expressions in the live stock functions. These tests apply the same patterns to each
 * function's last full definition in the repository, so a pattern that stops matching is seen.
 *
 * Reproduced on a local Postgres 16 with the functions as last defined here:
 *   before -> after
 *   buy 2.5 kg then 0.4 kg: stock 3 -> 2.9
 *   count 8 against 10, purchase of 20 saved, Settle: stock 8 -> 28
 *   count 2.25 kg against 2.9: stock 2 -> 2.25
 *   accept / reject a transfer whose batch row exists: "duplicate key" -> done
 *   purchase bill with a freight line: cannot cancel / delete -> done, freight stock stays 0
 *   restore a sale with an alteration line: service stock -1 -> 0
 *   permanent delete after an item change: old item 10 -> 6 before, stays 10 after
 */
const migration = readFileSync(
  join(process.cwd(), "supabase/migrations/20270809120000_stock_decimal_purchases_settlement_transfers.sql"),
  "utf8",
);

/** Where each patched function was last defined in full in the repository. */
const LAST_DEFINED: Record<string, string> = {
  _apply_bulk_purchase_insert_effects: "20260930120800_fix_purchase_save_stock_guardrail.sql",
  _apply_purchase_chunk_effects: "20270724120000_purchase_bill_save_in_parts.sql",
  soft_delete_purchase_bill: "20261031120000_restore_purchase_new_product_auto_delete.sql",
  restore_purchase_bill: "20260911140000_remove_purchase_bill_product_auto_delete.sql",
  hard_delete_purchase_bill: "20261028130000_hard_delete_purchase_bill.sql",
  cancel_purchase_bill: "20260430154000_fix_purchase_bill_cancel_and_guard3_history.sql",
  accept_stock_transfer: "20270603120000_stock_transfer_accept_sender_price.sql",
  _stock_transfer_return_to_sender: "20270313120000_stock_transfer_accept_flow.sql",
  cancel_stock_transfer: "20270313120000_stock_transfer_accept_flow.sql",
  restore_sale: "20260423155426_2880dcda-ec3e-4299-9b81-facb3e0f1f79.sql",
  soft_delete_sale_return: "20260410052716_fe414edb-6fc4-4b91-9c91-7dcc9fbcbff3.sql",
  restore_sale_return: "20260410052716_fe414edb-6fc4-4b91-9c91-7dcc9fbcbff3.sql",
  soft_delete_purchase_return: "20260410052716_fe414edb-6fc4-4b91-9c91-7dcc9fbcbff3.sql",
  restore_purchase_return: "20260410052716_fe414edb-6fc4-4b91-9c91-7dcc9fbcbff3.sql",
};

function functionBody(name: string): string {
  const file = LAST_DEFINED[name];
  const text = readFileSync(join(process.cwd(), "supabase/migrations", file), "utf8");
  const start = text.search(new RegExp(`CREATE OR REPLACE FUNCTION (public\\.)?${name}\\(`, "i"));
  expect(start, `${name} in ${file}`).toBeGreaterThan(-1);
  const rest = text.slice(start);
  const tag = rest.match(/AS\s+(\$[a-z_]*\$)/i)?.[1] ?? "$$";
  const bodyStart = rest.indexOf(tag) + tag.length;
  const end = rest.indexOf(tag, bodyStart);
  return end > -1 ? rest.slice(0, end) : rest;
}

// The migration's patterns in JavaScript form (Postgres \m and \M are word edges).
const QTY_CAST = /(\b(?:delta|agg|a|i)\.(?:qty|net_qty))\s*::\s*(?:integer|int4|int)\b/gi;
const BATCH_INSERT = /(INSERT\s+INTO\s+(?:public\.)?batch_stock\s*\([^)]*\)\s*VALUES\s*\([^;]*\))\s*;/gi;
const SET_BASED_LINE = /(deleted_at\s+IS\s+(?:NOT\s+)?NULL\s+AND\s+((?:pi\.)?)sku_id\s+IS\s+NOT\s+NULL)/gi;
const LOOP_LINE = /IF\s+v_item\.(variant_id|sku_id)\s+IS\s+NOT\s+NULL\s+THEN/gi;
const TYPE_LIST_END = /('purchase_decrease')(\s*\))/gi;

describe("stock functions: decimal purchases, settlement, transfers, service lines", () => {
  it("writes the migration's patterns the way this test reads them", () => {
    expect(migration).toContain(String.raw`'(\m(?:delta|agg|a|i)\.(?:qty|net_qty))\s*::\s*(?:integer|int4|int)\M'`);
    expect(migration).toContain(
      String.raw`'(INSERT\s+INTO\s+(?:public\.)?batch_stock\s*\([^)]*\)\s*VALUES\s*\([^;]*\))\s*;'`,
    );
    expect(migration).toContain(
      String.raw`'(deleted_at\s+IS\s+(?:NOT\s+)?NULL\s+AND\s+((?:pi\.)?)sku_id\s+IS\s+NOT\s+NULL)'`,
    );
    expect(migration).toContain(String.raw`'IF\s+v_item\.(variant_id|sku_id)\s+IS\s+NOT\s+NULL\s+THEN'`);
    expect(migration).toContain(String.raw`'(''purchase_decrease'')(\s*\))'`);
  });

  it("removes every whole-number cast of a purchase quantity", () => {
    const expected: Record<string, number> = {
      _apply_bulk_purchase_insert_effects: 2,
      _apply_purchase_chunk_effects: 2,
      soft_delete_purchase_bill: 2,
      restore_purchase_bill: 3,
      hard_delete_purchase_bill: 2,
    };
    for (const [name, count] of Object.entries(expected)) {
      const body = functionBody(name);
      expect(body.match(QTY_CAST)?.length, name).toBe(count);
      const patched = body.replace(QTY_CAST, "$1");
      expect(patched, name).not.toMatch(/\b(qty|net_qty)\s*::\s*int/i);
    }
  });

  it("leaves the bill's whole-number totals alone", () => {
    // purchase_bills.total_qty is an INTEGER column; its cast is not a stock quantity.
    const body = functionBody("_apply_purchase_chunk_effects");
    const patched = body.replace(QTY_CAST, "$1");
    expect(patched).toContain("COALESCE(SUM(pi.qty), 0)::integer");
    expect(patched).toContain("COUNT(*)::integer");
  });

  it("joins a transfer's stock to the batch row that is already there", () => {
    for (const name of ["accept_stock_transfer", "_stock_transfer_return_to_sender", "cancel_stock_transfer"]) {
      const body = functionBody(name);
      expect(body, name).not.toMatch(/ON\s+CONFLICT\s*\(\s*variant_id\s*,\s*bill_number\s*\)/i);
      expect(body.match(BATCH_INSERT)?.length, name).toBe(1);
      const patched = body.replace(BATCH_INSERT, "$1\n    ON CONFLICT (variant_id, bill_number)\n    DO UPDATE SET x = 1;");
      // The whole VALUES list stays in front of ON CONFLICT.
      expect(patched, name).toMatch(/v_line\.qty\)\s+ON CONFLICT \(variant_id, bill_number\)/);
    }
  });

  it("skips service lines in delete, cancel and restore", () => {
    const setBased: Record<string, number> = {
      soft_delete_purchase_bill: 5,
      restore_purchase_bill: 4,
      cancel_purchase_bill: 1,
    };
    for (const [name, count] of Object.entries(setBased)) {
      expect(functionBody(name).match(SET_BASED_LINE)?.length, name).toBe(count);
    }
    const loops = [
      "cancel_purchase_bill",
      "restore_sale",
      "soft_delete_sale_return",
      "restore_sale_return",
      "soft_delete_purchase_return",
      "restore_purchase_return",
    ];
    for (const name of loops) {
      const body = functionBody(name);
      expect(body.match(LOOP_LINE)?.length, name).toBe(1);
      const patched = body.replace(LOOP_LINE, "IF v_item.$1 IS NOT NULL AND NOT public.variant_is_service(v_item.$1) THEN");
      expect(patched, name).toMatch(/NOT public\.variant_is_service\(v_item\.(variant_id|sku_id)\) THEN/);
    }
  });

  it("keeps the legacy 'bring the item back' step of a purchase restore for service items too", () => {
    const body = functionBody("restore_purchase_bill");
    const patched = body.replace(SET_BASED_LINE, "$1 AND NOT public.variant_is_service($2sku_id)");
    // That step reads lines with no deleted_at test, so the pattern does not reach it.
    expect(patched).toMatch(/WHERE pi\.bill_id = p_bill_id\s+AND pi\.sku_id IS NOT NULL\s*\)/);
  });

  it("counts item-change movements when a purchase bill is deleted for good", () => {
    const body = functionBody("hard_delete_purchase_bill");
    expect(body).not.toContain("purchase_sku_change_out");
    expect(body.match(TYPE_LIST_END)?.length).toBe(1);
  });

  it("settles by the difference the count found, not by the counted figure", () => {
    expect(migration).toContain("ADD COLUMN IF NOT EXISTS stock_at_scan numeric");
    expect(migration).toContain("BEFORE INSERT OR UPDATE OF counted_qty, system_qty, scanned_at");
    expect(migration).toContain("v_new := GREATEST(0, ROUND(v_current + v_scan.counted_qty - v_scan.stock_at_scan, 3));");
    // A scan made before the column exists still settles to the count, and a matched row is left alone.
    expect(migration).toContain("v_new := GREATEST(0, ROUND(v_scan.counted_qty, 3));");
    expect(migration).toContain("IF v_scan.counted_qty = v_scan.system_qty THEN");
    // Settling a row must not refresh the noted stock.
    expect(migration).toMatch(/IF NEW\.settled THEN\s+RETURN NEW;/);
    expect(migration).not.toMatch(/ROUND\(v_scan\.counted_qty\)::integer/);
  });

  it("tells other tabs when a large purchase bill is saved in parts", () => {
    expect(STOCK_WRITE_RPCS.has("append_purchase_bill_items_atomic")).toBe(true);
  });
});
