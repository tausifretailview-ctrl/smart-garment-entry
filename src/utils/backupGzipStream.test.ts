import { describe, expect, it } from "vitest";
import {
  fetchAllRows,
  forEachBackupPage,
  GzipBackupJsonWriter,
} from "../../supabase/functions/_shared/backupFetch";

async function gunzipText(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return await new Response(stream).text();
}

/** Fake client: `rows` filtered by eq/in, paged by range, like PostgREST with a page cap. */
function fakeClient(rowsByTable: Record<string, Record<string, unknown>[]>) {
  const calls: string[] = [];
  return {
    calls,
    from(table: string) {
      let filtered = rowsByTable[table] ?? [];
      const q = {
        select: () => q,
        eq: (col: string, val: unknown) => {
          filtered = filtered.filter((r) => r[col] === val);
          return q;
        },
        in: (col: string, vals: unknown[]) => {
          filtered = filtered.filter((r) => vals.includes(r[col]));
          return q;
        },
        order: () => q,
        range: async (from: number, to: number) => {
          calls.push(`${table}:${from}-${to}`);
          return { data: filtered.slice(from, to + 1), error: null };
        },
      };
      return q;
    },
  };
}

describe("nightly backup gzip stream", () => {
  it("writes the same JSON shape as before, compressed", async () => {
    const out = new GzipBackupJsonWriter();
    await out.begin();
    await out.startTable("sales");
    await out.writeRows([{ id: "s1", net_amount: 100 }]);
    await out.writeRows([{ id: "s2", net_amount: 250 }]);
    await out.endTable();
    await out.startTable("sale_returns");
    await out.endTable();
    await out.startTable("sale_items");
    await out.writeRows([{ id: "i1", sale_id: "s1" }]);
    await out.endTable();
    const { bytes, rawBytes } = await out.finish({ organization_id: "org1", records_count: { sales: 2 } });

    const text = await gunzipText(bytes);
    expect(rawBytes).toBe(new TextEncoder().encode(text).length);
    expect(JSON.parse(text)).toEqual({
      data: {
        sales: [{ id: "s1", net_amount: 100 }, { id: "s2", net_amount: 250 }],
        sale_returns: [],
        sale_items: [{ id: "i1", sale_id: "s1" }],
      },
      metadata: { organization_id: "org1", records_count: { sales: 2 } },
    });
  });

  it("pages past the 1000-row cap and hands pages over one by one", async () => {
    const sales = Array.from({ length: 2500 }, (_, i) => ({ id: `s${i}`, organization_id: "org1" }));
    const client = fakeClient({ sales: [...sales, { id: "x", organization_id: "other" }] });
    const pageSizes: number[] = [];
    const { count, error } = await forEachBackupPage(
      client,
      "sales",
      { column: "organization_id", value: "org1" },
      (page) => {
        pageSizes.push(page.length);
      },
    );
    expect(error).toBeNull();
    expect(count).toBe(2500);
    expect(pageSizes).toEqual([1000, 1000, 500]);
  });

  it("reads line items in id chunks of 200", async () => {
    const ids = Array.from({ length: 450 }, (_, i) => `s${i}`);
    const items = ids.map((id, i) => ({ id: `i${i}`, sale_id: id }));
    const client = fakeClient({ sale_items: items });
    const { rows, error } = await fetchAllRows(client, "sale_items", { column: "sale_id", inValues: ids });
    expect(error).toBeNull();
    expect(rows).toHaveLength(450);
    expect(client.calls).toHaveLength(3);
  });
});
