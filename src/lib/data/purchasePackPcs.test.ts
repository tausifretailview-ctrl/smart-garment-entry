import { describe, expect, it } from "vitest";
import { packPcsWrites, savePackPcsForLines, type PurchasePackPcsDb } from "./purchasePackPcs";

describe("purchase Pcs/Pkt", () => {
  it("groups writes by value and skips lines never filled", () => {
    const groups = packPcsWrites([
      { sku_id: "a", pack_pcs: "5" },
      { sku_id: "b", pack_pcs: "5" },
      { sku_id: "c", pack_pcs: "" },
      { sku_id: "d" },
      { sku_id: "", pack_pcs: "4" },
      { sku_id: "e", pack_pcs: "1" },
    ]);
    expect(groups.get(5)).toEqual(["a", "b"]);
    expect(groups.get(null)).toEqual(["c", "e"]);
    expect(groups.size).toBe(2);
  });

  it("writes each group with one update", async () => {
    const calls: { value: number | null; ids: string[] }[] = [];
    const db = {
      from: () => ({
        update: (row: { pack_pcs: number | null }) => ({
          eq: () => ({
            in: (_c: string, ids: string[]) => {
              calls.push({ value: row.pack_pcs, ids });
              return Promise.resolve({ data: null, error: null });
            },
          }),
        }),
      }),
    } as unknown as PurchasePackPcsDb;
    await savePackPcsForLines(db, "org", [{ sku_id: "a", pack_pcs: "5" }, { sku_id: "b", pack_pcs: "" }]);
    expect(calls).toEqual([{ value: 5, ids: ["a"] }, { value: null, ids: ["b"] }]);
  });
});
