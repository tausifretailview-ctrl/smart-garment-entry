import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  rpcMissing: false,
  rpcValue: "7" as string | null,
  serviceBarcodes: [] as string[],
  taken: new Set<string>(),
}));

vi.mock("@/integrations/supabase/client", () => {
  const query = () => {
    const q: Record<string, unknown> = {};
    let inList: string[] | null = null;
    for (const m of ["select", "eq", "is", "limit"]) q[m] = () => q;
    q.in = (_c: string, list: string[]) => {
      inList = list;
      return q;
    };
    q.then = (resolve: (v: unknown) => void) =>
      resolve(
        inList
          ? { data: inList.filter((b) => db.taken.has(b)).map((barcode) => ({ barcode })), error: null }
          : { data: db.serviceBarcodes.map((barcode) => ({ barcode })), error: null },
      );
    return q;
  };
  return {
    supabase: {
      rpc: async () =>
        db.rpcMissing
          ? { data: null, error: { code: "PGRST202", message: "not found" } }
          : { data: db.rpcValue, error: null },
      from: () => query(),
    },
  };
});

import { highestServiceBarcode, nextServiceBarcode } from "@/lib/data/serviceBarcodeSeries";

describe("service barcode series", () => {
  beforeEach(() => {
    db.rpcMissing = false;
    db.rpcValue = "7";
    db.serviceBarcodes = [];
    db.taken = new Set();
  });

  it("ignores long goods-series numbers and text codes", () => {
    expect(highestServiceBarcode(["3", "12", "1050001001", "SRV9", "012", null])).toBe(12);
    expect(highestServiceBarcode([])).toBe(0);
  });

  it("uses the database function when it is there", async () => {
    expect(await nextServiceBarcode("org")).toBe("7");
    db.rpcValue = null;
    expect(await nextServiceBarcode("org")).toBe("");
  });

  it("starts at 1 and skips numbers used by goods before the SQL is run", async () => {
    db.rpcMissing = true;
    expect(await nextServiceBarcode("org")).toBe("1");
    db.serviceBarcodes = ["1", "2", "1050001001"];
    db.taken = new Set(["1", "2", "3", "4"]);
    expect(await nextServiceBarcode("org")).toBe("5");
  });
});
