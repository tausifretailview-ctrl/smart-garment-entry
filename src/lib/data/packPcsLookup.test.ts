import { describe, expect, it } from "vitest";
import { createPackPcsLookup } from "./packPcsLookup";

describe("createPackPcsLookup", () => {
  it("reads a line once and keeps it", async () => {
    let reads = 0;
    const lookup = createPackPcsLookup(async () => {
      reads++;
      return { data: { pack_pcs: 4 }, error: null };
    });
    expect(await lookup.get("v1")).toBe(4);
    expect(await lookup.get("v1")).toBe(4);
    expect(reads).toBe(1);
  });

  it("uses pack_pcs from the row without a read", async () => {
    const lookup = createPackPcsLookup(async () => {
      throw new Error("no read expected");
    });
    expect(await lookup.get("v1", { pack_pcs: 6 })).toBe(6);
    expect(await lookup.get("v2", { pack_pcs: null })).toBeNull();
  });

  it("treats a failed read (column missing) as a normal line and tries again later", async () => {
    let reads = 0;
    const lookup = createPackPcsLookup(async () => {
      reads++;
      return { data: null, error: { code: "42703" } };
    });
    expect(await lookup.get("v1")).toBeNull();
    expect(await lookup.get("v1")).toBeNull();
    expect(reads).toBe(2);
  });
});
