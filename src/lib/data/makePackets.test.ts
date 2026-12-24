import { describe, expect, it } from "vitest";
import { makePackets, PACKET_SQL_HINT, type MakePacketsDb } from "./makePackets";

const dbReturning = (data: unknown, error: { code?: string; message?: string } | null = null) => {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const db: MakePacketsDb = {
    rpc: (fn, args) => {
      calls.push({ fn, args });
      return Promise.resolve({ data, error });
    },
  };
  return { db, calls };
};

describe("makePackets", () => {
  it("sends the loose line and packet lines, reads the result", async () => {
    const { db, calls } = dbReturning({
      bill_number: "PKT-20261224-200000",
      pieces: 400,
      packets: 100,
      loose_after: 2600,
      made: [{ variant_id: "v1", packets: 100, pcs: 400, stock_after: 400 }],
    });
    const res = await makePackets(db, {
      organizationId: "org",
      fromVariantId: "loose",
      lines: [{ variant_id: "v1", pack_pcs: 4, packets: 100 }],
      notes: "  ",
    });
    expect(calls[0]).toEqual({
      fn: "make_packets",
      args: { p_organization_id: "org", p_from_variant_id: "loose", p_lines: [{ variant_id: "v1", pack_pcs: 4, packets: 100 }], p_notes: null },
    });
    expect(res).toEqual({
      billNumber: "PKT-20261224-200000",
      pieces: 400,
      packets: 100,
      looseAfter: 2600,
      made: [{ variantId: "v1", packets: 100, pcs: 400, stockAfter: 400 }],
    });
  });

  it("says to run the SQL when the function is missing", async () => {
    const { db } = dbReturning(null, { code: "PGRST202", message: "Could not find the function public.make_packets" });
    await expect(makePackets(db, { organizationId: "o", fromVariantId: "l", lines: [] })).rejects.toThrow(PACKET_SQL_HINT);
  });

  it("passes the database message through (not enough loose stock)", async () => {
    const { db } = dbReturning(null, { code: "22023", message: "Not enough loose stock: 400 pcs needed, 300 pcs in stock" });
    await expect(makePackets(db, { organizationId: "o", fromVariantId: "l", lines: [] })).rejects.toThrow(/Not enough loose stock/);
  });
});
