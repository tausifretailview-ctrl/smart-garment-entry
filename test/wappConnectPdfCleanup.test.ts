import { describe, expect, it } from "vitest";
import { purgeOldWappConnectPdfs } from "../supabase/functions/_shared/wappConnectPdfCleanup";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-20T00:00:00Z");

function fakeStorage(ages: number[]) {
  let files = ages.map((d, i) => ({ id: `id${i}`, name: `f${i}.pdf`, created_at: new Date(NOW - d * DAY).toISOString() }));
  const removed: string[] = [];
  const listed: string[] = [];
  return {
    removed,
    listed,
    client: {
      storage: {
        from: (bucket: string) => ({
          list: async (path: string, opts: { limit: number }) => {
            listed.push(`${bucket}:${path}`);
            const sorted = [...files].sort((a, b) => a.created_at.localeCompare(b.created_at));
            return { data: [{ id: null, name: "sub", created_at: null }, ...sorted].slice(0, opts.limit), error: null };
          },
          remove: async (paths: string[]) => {
            removed.push(...paths);
            files = files.filter((f) => !paths.includes(`org1/wappconnect/${f.name}`));
            return { error: null };
          },
        }),
      },
    },
  };
}

describe("purgeOldWappConnectPdfs", () => {
  it("deletes only this shop's wappconnect copies older than 30 days", async () => {
    const s = fakeStorage([1, 10, 29, 31, 90, 200]);
    const r = await purgeOldWappConnectPdfs(s.client, "org1", 30, NOW);
    expect(r).toEqual({ files_deleted: 3 });
    expect(s.listed[0]).toBe("invoice-pdfs:org1/wappconnect");
    expect(s.removed.sort()).toEqual(["org1/wappconnect/f3.pdf", "org1/wappconnect/f4.pdf", "org1/wappconnect/f5.pdf"]);
  });

  it("never uses a window shorter than 7 days", async () => {
    const s = fakeStorage([1, 3, 6, 8]);
    const r = await purgeOldWappConnectPdfs(s.client, "org1", 0, NOW);
    expect(r.files_deleted).toBe(1);
  });

  it("refuses a bad shop id", async () => {
    const s = fakeStorage([100]);
    expect((await purgeOldWappConnectPdfs(s.client, "", 30, NOW)).files_deleted).toBe(0);
    expect((await purgeOldWappConnectPdfs(s.client, "a/b", 30, NOW)).files_deleted).toBe(0);
    expect(s.removed).toEqual([]);
  });
});
