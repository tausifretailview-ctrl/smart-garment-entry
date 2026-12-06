import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  buildMobilePurchaseRpcPayload,
  entryTimeForAttempt,
  findPurchaseSavedByEarlierAttempt,
} from "./mobilePurchaseSave";
import { MOBILE_PURCHASE_DRAFT_AUTOSAVE_MS } from "./mobilePurchaseDraft";

/** B15: a phone purchase saved again after a network error must not make a second bill. */
describe("entryTimeForAttempt", () => {
  const now = () => "2026-12-06T10:00:00.000Z";

  it("starts a new entry time for a first save", () => {
    expect(entryTimeForAttempt(null, "fp-1", now)).toEqual({ billEntryAt: now(), isRetry: false });
  });

  it("keeps the first attempt's entry time when the same bill is saved again", () => {
    const prior = { fingerprint: "fp-1", billEntryAt: "2026-12-06T09:59:00.000Z" };
    expect(entryTimeForAttempt(prior, "fp-1", now)).toEqual({ billEntryAt: prior.billEntryAt, isRetry: true });
  });

  it("starts again when the bill was changed after the error", () => {
    const prior = { fingerprint: "fp-1", billEntryAt: "2026-12-06T09:59:00.000Z" };
    expect(entryTimeForAttempt(prior, "fp-2", now)).toEqual({ billEntryAt: now(), isRetry: false });
  });

  it("sends that entry time to the save function", () => {
    const { p_bill } = buildMobilePurchaseRpcPayload(
      {
        supplierId: "s1",
        supplierName: "ACME",
        supplierInvoiceNo: "",
        billDate: "2026-12-06",
        isDcPurchase: false,
        discountAmount: 0,
        otherCharges: 0,
      },
      [],
      "2026-12-06T09:59:00.000Z",
    );
    expect(p_bill.bill_entry_at).toBe("2026-12-06T09:59:00.000Z");
  });
});

function lookupClient(result: { data: unknown; error: unknown }) {
  const calls: Array<[string, ...unknown[]]> = [];
  const chain = {
    select: (c: string) => (calls.push(["select", c]), chain),
    eq: (c: string, v: unknown) => (calls.push(["eq", c, v]), chain),
    is: (c: string, v: unknown) => (calls.push(["is", c, v]), chain),
    limit: (n: number) => (calls.push(["limit", n]), Promise.resolve(result)),
  };
  const client = { from: vi.fn((t: string) => (calls.push(["from", t]), chain)) };
  return { client, calls };
}

describe("findPurchaseSavedByEarlierAttempt", () => {
  it("finds the live bill of this shop saved with that entry time", async () => {
    const { client, calls } = lookupClient({
      data: [{ id: "b1", software_bill_no: "PUR/25-26/7", net_amount: "1500" }],
      error: null,
    });
    await expect(findPurchaseSavedByEarlierAttempt(client, "org-1", "2026-12-06T09:59:00.000Z")).resolves.toEqual({
      id: "b1",
      software_bill_no: "PUR/25-26/7",
      net_amount: 1500,
    });
    expect(calls).toContainEqual(["from", "purchase_bills"]);
    expect(calls).toContainEqual(["eq", "organization_id", "org-1"]);
    expect(calls).toContainEqual(["eq", "bill_entry_at", "2026-12-06T09:59:00.000Z"]);
    expect(calls).toContainEqual(["is", "deleted_at", null]);
  });

  it("returns null when the first attempt never reached the database", async () => {
    const { client } = lookupClient({ data: [], error: null });
    await expect(findPurchaseSavedByEarlierAttempt(client, "org-1", "t")).resolves.toBeNull();
  });

  it("throws when the look-up fails, so the bill is not saved a second time blindly", async () => {
    const { client } = lookupClient({ data: null, error: { message: "Failed to fetch" } });
    await expect(findPurchaseSavedByEarlierAttempt(client, "org-1", "t")).rejects.toEqual({ message: "Failed to fetch" });
  });
});

describe("MobilePurchaseEntry save and draft (source)", () => {
  const src = readFileSync("src/pages/mobile/MobilePurchaseEntry.tsx", "utf8");

  it("looks for a bill saved by the earlier attempt before saving again", () => {
    const lookup = src.indexOf("findPurchaseSavedByEarlierAttempt(supabase");
    const rpc = src.lastIndexOf('supabase.rpc("save_purchase_bill_with_items_atomic"');
    expect(lookup).toBeGreaterThan(0);
    expect(rpc).toBeGreaterThan(lookup);
    expect(src).toContain("saveAttemptRef.current = null;");
  });

  it("B21: keeps the draft as the bill is typed and when the screen closes, not only in the background", () => {
    expect(src).toContain("window.setTimeout(persistDraft, MOBILE_PURCHASE_DRAFT_AUTOSAVE_MS)");
    expect(src).toContain("useEffect(() => () => persistDraftRef.current(), [])");
    expect(src).toMatch(/if \(saveLockRef\.current \|\| successRef\.current\) return;/);
    expect(MOBILE_PURCHASE_DRAFT_AUTOSAVE_MS).toBeLessThanOrEqual(2000);
  });
});
