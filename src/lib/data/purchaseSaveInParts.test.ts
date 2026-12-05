/** @vitest-environment jsdom */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  PURCHASE_PART_MAX,
  PURCHASE_PART_MIN,
  PURCHASE_PART_START,
  PURCHASE_PART_TRIES,
  PurchasePartlySavedError,
  canSavePurchaseInParts,
  decidePartlySaved,
  isMissingAppendRpc,
  isRetryablePartError,
  nextPartSize,
  purchaseBillIdentity,
  readPartlySavedPurchase,
  savePurchaseBillInParts,
  writePartlySavedPurchase,
  type PartlySavedPurchase,
  type PurchaseBillRow,
} from "./purchaseSaveInParts";

/**
 * A large purchase bill is saved in parts (SQL 108). Dec 2026: an Excel import of 5,036 lines
 * failed with "canceling statement due to statement timeout (57014)" because the whole bill went
 * to the database in one statement.
 */
type Call = { fn: string; first?: number; count: number };
const TIMEOUT = { code: "57014", message: "canceling statement due to statement timeout" };

/** A database that keeps the bill's lines by line number, like the real functions do. */
function fakeDb(opts: { failAppend?: (call: number, first: number, count: number) => unknown; failCreate?: (call: number) => unknown; createSavesAnyway?: boolean } = {}) {
  const calls: Call[] = [];
  const lines = new Map<number, unknown>();
  let bill: PurchaseBillRow | null = null;
  let creates = 0;
  let appends = 0;
  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
    const items = (args.p_items as unknown[]) ?? [];
    if (fn === "save_purchase_bill_with_items_atomic") {
      creates += 1;
      calls.push({ fn, count: items.length });
      const err = opts.failCreate?.(creates);
      if (err && !opts.createSavesAnyway) return { data: null, error: err as never };
      bill = { id: `bill-${creates}`, software_bill_no: "PUR/26-27/1", total_items: items.length };
      items.forEach((it, i) => lines.set(i + 1, it));
      return err ? { data: null, error: err as never } : { data: { ...bill }, error: null };
    }
    const first = Number(args.p_first_line_number);
    appends += 1;
    calls.push({ fn, first, count: items.length });
    const err = opts.failAppend?.(appends, first, items.length);
    if (err) return { data: null, error: err as never };
    let inserted = 0;
    items.forEach((it, i) => {
      if (!lines.has(first + i)) {
        lines.set(first + i, it);
        inserted += 1;
      }
    });
    if (bill) bill.total_items = lines.size;
    return { data: { ok: true, inserted, skipped: items.length - inserted, total_items: lines.size }, error: null };
  });
  return {
    db: { rpc },
    calls,
    lines,
    loadBill: async (id: string) => (bill && bill.id === id ? { ...bill } : null),
    billNow: () => bill,
    creates: () => creates,
  };
}

const items = (n: number) => Array.from({ length: n }, (_, i) => ({ line: i + 1 }));
const noSleep = async () => undefined;
const bill = { supplier_name: "OPENNING STOCK" };

describe("a large purchase bill is saved in parts", () => {
  it("5,036 lines: the first part makes the bill, the rest is added in order, every line once", async () => {
    const f = fakeDb();
    const progress: number[] = [];
    const row = await savePurchaseBillInParts(f.db, {
      organizationId: "o1", bill, items: items(5036), loadBill: f.loadBill, sleep: noSleep,
      onProgress: (p) => progress.push(p.saved),
    });
    expect(f.creates()).toBe(1);
    expect(f.calls[0]).toEqual({ fn: "save_purchase_bill_with_items_atomic", count: PURCHASE_PART_START });
    // Each later part starts on the line after the last one saved.
    let next = PURCHASE_PART_START + 1;
    for (const c of f.calls.slice(1)) {
      expect(c.fn).toBe("append_purchase_bill_items_atomic");
      expect(c.first).toBe(next);
      expect(c.count).toBeLessThanOrEqual(PURCHASE_PART_MAX);
      next += c.count;
    }
    expect(next).toBe(5037);
    expect(f.lines.size).toBe(5036);
    expect([...f.lines.keys()].sort((a, b) => a - b)[5035]).toBe(5036);
    expect((f.lines.get(5036) as { line: number }).line).toBe(5036);
    expect(row.total_items).toBe(5036);
    expect(progress[0]).toBe(PURCHASE_PART_START);
    expect(progress[progress.length - 1]).toBe(5036);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
  });

  it("a part that times out is sent again, smaller, and the bill still gets every line once", async () => {
    // The second call times out twice.
    const f = fakeDb({ failAppend: (call) => (call <= 2 ? TIMEOUT : null) });
    const sleeps: number[] = [];
    await savePurchaseBillInParts(f.db, { organizationId: "o1", bill, items: items(900), loadBill: f.loadBill, sleep: async (ms) => void sleeps.push(ms) });
    const appends = f.calls.slice(1);
    expect(appends[0].first).toBe(251);
    expect(appends[1]).toMatchObject({ first: 251, count: Math.floor(appends[0].count / 2) });
    expect(appends[2]).toMatchObject({ first: 251, count: Math.floor(appends[1].count / 2) });
    expect(sleeps).toEqual([1000, 2000]);
    expect(f.lines.size).toBe(900);
    expect(f.creates()).toBe(1);
  });

  it("a connection lost AFTER the database saved the part: sending it again adds nothing twice", async () => {
    const f = fakeDb();
    let dropped = false;
    const rpc = f.db.rpc;
    const db = {
      rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
        const res = await rpc(fn, args);
        if (fn === "append_purchase_bill_items_atomic" && !dropped) {
          dropped = true;
          throw new TypeError("Failed to fetch");
        }
        return res;
      }),
    };
    await savePurchaseBillInParts(db, { organizationId: "o1", bill, items: items(700), loadBill: f.loadBill, sleep: noSleep });
    expect(f.lines.size).toBe(700);
    expect((f.lines.get(251) as { line: number }).line).toBe(251);
  });

  it("a part that keeps failing leaves the bill partly saved, and says how to finish it", async () => {
    const f = fakeDb({ failAppend: (_c, first) => (first >= 251 ? TIMEOUT : null) });
    const err = await savePurchaseBillInParts(f.db, { organizationId: "o1", bill, items: items(800), loadBill: f.loadBill, sleep: noSleep }).catch((e) => e);
    expect(err).toBeInstanceOf(PurchasePartlySavedError);
    expect(err).toMatchObject({ billId: "bill-1", softwareBillNo: "PUR/26-27/1", savedLines: 250, totalLines: 800, cause: TIMEOUT });
    expect(err.message).toBe(
      "PUR/26-27/1 is partly saved: 250 of 800 lines are in. Do not change the lines. Click Save again to add the rest (nothing is added twice).",
    );
    expect(f.calls.filter((c) => c.fn === "append_purchase_bill_items_atomic")).toHaveLength(PURCHASE_PART_TRIES);
    expect(f.lines.size).toBe(250);
  });

  it("the next Save adds the rest to the same bill: no second bill", async () => {
    let failing = true;
    const f = fakeDb({ failAppend: () => (failing ? TIMEOUT : null) });
    const all = items(800);
    const err = await savePurchaseBillInParts(f.db, { organizationId: "o1", bill, items: all, loadBill: f.loadBill, sleep: noSleep }).catch((e) => e);
    failing = false;
    const before = f.calls.length;
    const row = await savePurchaseBillInParts(f.db, { organizationId: "o1", bill, items: all, resume: { billId: err.billId }, loadBill: f.loadBill, sleep: noSleep });
    expect(f.creates()).toBe(1);
    expect(f.calls.slice(before).every((c) => c.fn === "append_purchase_bill_items_atomic")).toBe(true);
    expect(f.calls[before].first).toBe(251);
    expect(f.lines.size).toBe(800);
    expect(row).toMatchObject({ id: "bill-1", total_items: 800 });
  });

  it("the partly saved bill was deleted meanwhile: says so instead of adding lines to nothing", async () => {
    const f = fakeDb();
    await expect(
      savePurchaseBillInParts(f.db, { organizationId: "o1", bill, items: items(400), resume: { billId: "gone" }, loadBill: async () => null, sleep: noSleep }),
    ).rejects.toThrow("The partly saved bill was not found");
    expect(f.calls).toHaveLength(0);
  });

  it("a rule the data breaks is not retried: in part 1 nothing is saved, later the bill is partly saved", async () => {
    const bad = { code: "P0001", message: "Line 3: qty must be greater than 0" };
    const f1 = fakeDb({ failCreate: () => bad });
    await expect(savePurchaseBillInParts(f1.db, { organizationId: "o1", bill, items: items(400), loadBill: f1.loadBill, sleep: noSleep })).rejects.toBe(bad);
    expect(f1.calls).toHaveLength(1);
    expect(f1.lines.size).toBe(0);

    const badLater = { code: "P0001", message: "Line 300: purchase barcode J9 does not match stocked item" };
    const f2 = fakeDb({ failAppend: () => badLater });
    const err = await savePurchaseBillInParts(f2.db, { organizationId: "o1", bill, items: items(400), loadBill: f2.loadBill, sleep: noSleep }).catch((e) => e);
    expect(err).toBeInstanceOf(PurchasePartlySavedError);
    expect(err.cause).toBe(badLater);
    // Sent once only.
    expect(f2.calls.filter((c) => c.fn === "append_purchase_bill_items_atomic")).toHaveLength(1);
  });

  it("part 1 timed out but the database made the bill: that bill is used, a second one is never made", async () => {
    const f = fakeDb({ failCreate: (call) => (call === 1 ? TIMEOUT : null), createSavesAnyway: true });
    const find = vi.fn(async () => f.billNow());
    const row = await savePurchaseBillInParts(f.db, { organizationId: "o1", bill, items: items(600), loadBill: f.loadBill, findCreatedBill: find, sleep: noSleep });
    expect(find).toHaveBeenCalledTimes(1);
    expect(f.creates()).toBe(1);
    expect(f.lines.size).toBe(600);
    expect(row.id).toBe("bill-1");
  });

  it("part 1 timed out and no bill was made: tried again with fewer lines; still failing means nothing is saved", async () => {
    const f = fakeDb({ failCreate: (call) => (call <= 2 ? TIMEOUT : null) });
    await savePurchaseBillInParts(f.db, { organizationId: "o1", bill, items: items(600), loadBill: f.loadBill, findCreatedBill: async () => null, sleep: noSleep });
    expect(f.calls.slice(0, 3).map((c) => c.count)).toEqual([250, 125, 62]);
    expect(f.lines.size).toBe(600);

    const never = fakeDb({ failCreate: () => TIMEOUT });
    await expect(
      savePurchaseBillInParts(never.db, { organizationId: "o1", bill, items: items(600), loadBill: never.loadBill, findCreatedBill: async () => null, sleep: noSleep }),
    ).rejects.toBe(TIMEOUT);
    expect(never.calls).toHaveLength(PURCHASE_PART_TRIES);
    expect(never.lines.size).toBe(0);
  });
});

describe("part size follows how long the last part took", () => {
  it("slow parts are halved, quick ones grow, within limits", () => {
    expect(nextPartSize(250, 5000)).toBe(125);
    expect(nextPartSize(250, 3000)).toBe(250);
    expect(nextPartSize(250, 800)).toBe(375);
    expect(nextPartSize(400, 100)).toBe(PURCHASE_PART_MAX);
    expect(nextPartSize(30, 9000)).toBe(PURCHASE_PART_MIN);
  });

  it("a slow database gets smaller parts, a quick one bigger", async () => {
    const run = async (msPerPart: number) => {
      let t = 0;
      const f = fakeDb();
      const db = { rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => { t += msPerPart; return f.db.rpc(fn, args); }) };
      await savePurchaseBillInParts(db, { organizationId: "o1", bill, items: items(3000), loadBill: f.loadBill, sleep: noSleep, now: () => t });
      return f.calls.slice(1).map((c) => c.count);
    };
    const slow = await run(6000);
    const quick = await run(300);
    expect(Math.max(...slow)).toBeLessThanOrEqual(125);
    expect(Math.min(...slow.slice(0, -1))).toBeGreaterThanOrEqual(PURCHASE_PART_MIN);
    expect(quick[0]).toBe(375);
    expect(Math.max(...quick)).toBe(PURCHASE_PART_MAX);
  });
});

describe("what counts as worth sending again", () => {
  it("time-outs, a busy database and lost connections are; broken rules are not", () => {
    for (const e of [TIMEOUT, { code: "40P01", message: "deadlock detected" }, { message: "TypeError: Failed to fetch" }, { status: 503, message: "Service Unavailable" }, { message: "upstream request timeout" }, new TypeError("Load failed")]) {
      expect(isRetryablePartError(e), JSON.stringify(e)).toBe(true);
    }
    for (const e of [{ code: "P0001", message: "Line 4: qty must be greater than 0" }, { code: "42501", message: "Not authorized for organization" }, { code: "23505", message: "duplicate key value" }, null, undefined]) {
      expect(isRetryablePartError(e), JSON.stringify(e)).toBe(false);
    }
  });
});

describe("before SQL 108 is run", () => {
  it("the check says no, so a large bill is saved in one step as before (never half started)", async () => {
    const missing = { code: "PGRST202", message: "Could not find the function public.append_purchase_bill_items_atomic" };
    expect(await canSavePurchaseInParts({ rpc: async () => ({ data: null, error: missing }) }, "o1")).toBe(false);
    expect(isMissingAppendRpc(missing)).toBe(true);
    expect(isMissingAppendRpc(TIMEOUT)).toBe(false);
    expect(await canSavePurchaseInParts({ rpc: async () => { throw new Error("Failed to fetch"); } }, "o1")).toBe(false);
    const rpc = vi.fn(async () => ({ data: { ok: true, inserted: 0 }, error: null }));
    expect(await canSavePurchaseInParts({ rpc }, "o1")).toBe(true);
    // Asked with no items and no bill: nothing can be changed by it.
    expect(rpc).toHaveBeenCalledWith("append_purchase_bill_items_atomic", { p_organization_id: "o1", p_bill_id: null, p_items: [], p_first_line_number: 1 });
  });
});

describe("the next Save after a partly saved bill", () => {
  const prior: PartlySavedPurchase = { billId: "b1", softwareBillNo: "PUR/26-27/1", fingerprint: "fp-1", identity: "sup|OPENNING STOCK|1|2026-12-01", savedLines: 1500, totalLines: 5036, at: 1 };

  it("same bill and same lines: add the rest", () => {
    expect(decidePartlySaved(prior, { fingerprint: "fp-1", identity: prior.identity })).toEqual({ kind: "resume", billId: "b1" });
  });

  it("same bill but the lines were changed: refused, adding by line number would be wrong", () => {
    expect(decidePartlySaved(prior, { fingerprint: "fp-2", identity: prior.identity })).toEqual({ kind: "changed", softwareBillNo: "PUR/26-27/1", savedLines: 1500, totalLines: 5036 });
  });

  it("another bill (other supplier, invoice number or date) is saved normally", () => {
    expect(decidePartlySaved(prior, { fingerprint: "fp-9", identity: "sup|ACME|77|2026-12-02" })).toEqual({ kind: "new" });
    expect(decidePartlySaved(null, { fingerprint: "fp-1", identity: prior.identity })).toEqual({ kind: "new" });
  });

  it("the bill's identity ignores case and spaces", () => {
    expect(purchaseBillIdentity({ supplierId: " s1 ", supplierName: " Openning Stock ", supplierInvoiceNo: " inv-1 ", billDate: "2026-12-01" })).toBe("s1|OPENNING STOCK|INV-1|2026-12-01");
  });

  describe("kept on this computer", () => {
    beforeEach(() => localStorage.clear());
    it("is read back per shop and login, and removed when the bill is finished", () => {
      expect(readPartlySavedPurchase("o1", "u1")).toBeNull();
      writePartlySavedPurchase("o1", "u1", prior);
      expect(readPartlySavedPurchase("o1", "u1")).toEqual(prior);
      expect(readPartlySavedPurchase("o2", "u1")).toBeNull();
      expect(readPartlySavedPurchase("o1", "u2")).toBeNull();
      writePartlySavedPurchase("o1", "u1", null);
      expect(readPartlySavedPurchase("o1", "u1")).toBeNull();
    });
    it("damaged or half-written text is ignored", () => {
      localStorage.setItem("ezzy-purchase-partly-saved:o1:u1", "{not json");
      expect(readPartlySavedPurchase("o1", "u1")).toBeNull();
      localStorage.setItem("ezzy-purchase-partly-saved:o1:u1", JSON.stringify({ billId: "b1" }));
      expect(readPartlySavedPurchase("o1", "u1")).toBeNull();
    });
  });
});

describe("Purchase Entry uses it (source guards)", () => {
  const page = readFileSync("src/pages/PurchaseEntry.tsx", "utf8");
  const sql = readFileSync("supabase/migrations/20270724120000_purchase_bill_save_in_parts.sql", "utf8");

  it("a partly saved bill is looked for before the duplicate-bill warning, which would see it as a copy", () => {
    const resume = page.indexOf("const decision = decidePartlySaved(prior, {");
    const dup = page.indexOf("if (!pendingSaveRef.current && !resumeBillId) {");
    expect(resume).toBeGreaterThan(0);
    expect(dup).toBeGreaterThan(resume);
  });

  it("the supplier-invoice and same-day checks leave the partly saved bill out (they would change the invoice number or stop the Save)", () => {
    // Found by the browser test: the second Save bumped the invoice number and started another bill.
    const same = page.indexOf("const partlySavedSameBill =");
    const unique = page.indexOf("const clashExcludeId = isEditMode ? editingBillId : partlySavedSameBill ? partlySavedPrior!.billId : null;");
    expect(same).toBeGreaterThan(0);
    expect(unique).toBeGreaterThan(same);
    // A clash check started early is used only when it left out the same bill (else it is asked again).
    expect(page).toContain("prefetchedClash.excludeBillId === (clashExcludeId ?? null)");
    // The early check asks which bill to leave out by the same partly saved rule.
    expect(page).toContain("clashExcludeBillId: (invoiceNo) => purchaseClashExcludeBillId(invoiceNo),");
    expect(page).toContain("return prior.identity ===");
    expect(page).toContain("if (!isEditMode && !overrideDuplicateRef.current && !partlySavedSameBill && billData.supplier_id && currentOrganization?.id) {");
  });

  it("large bills go in parts only when the database function is there; small bills stay one step", () => {
    expect(page).toContain("rpcItems.length > PURCHASE_PARTS_MIN_LINES &&");
    expect(page).toContain("(await canSavePurchaseInParts(supabase as never, currentOrganization.id))");
  });

  it("a partly saved bill is remembered, and never rolled back or re-made", () => {
    const block = page.slice(page.indexOf("if (partsError instanceof PurchasePartlySavedError) {"), page.indexOf("posSaveMark(\"save_bill_rpc\");"));
    expect(block).toContain("writePartlySavedPurchase(partsOrgId, partlyKeyUser, left);");
    expect(block).toContain("throw partsError;");
    expect(page).toContain('title: "Bill partly saved — click Save again"');
  });

  it("SQL 108: a line number already on the bill is skipped, and the time limit is a function setting", () => {
    expect(sql).toMatch(/WHERE NOT EXISTS \(\s*SELECT 1 FROM public\.purchase_items pi\s*WHERE pi\.bill_id = p_bill_id\s*AND pi\.line_number = \(v_first \+ t\.ordinality - 1\)::integer/);
    expect(sql).toContain("SET statement_timeout TO '120s'");
    expect(sql).toContain("ALTER FUNCTION public.save_purchase_bill_with_items_atomic(uuid, jsonb, jsonb) SET statement_timeout TO '120s';");
    expect(sql).toContain("FOR UPDATE");
  });
});
