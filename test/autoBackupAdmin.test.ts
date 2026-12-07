import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Review B25: a backup is started only by an admin of that shop (not an admin of any shop). */
describe("auto-backup admin check", () => {
  it("reads the caller's role in this organization", () => {
    const src = readFileSync("supabase/functions/auto-backup/index.ts", "utf8");
    expect(src).not.toContain("rpc('has_role'");
    expect(src).toContain(".select('role')");
    expect(src).toContain("(membership as { role?: string }).role !== 'admin'");
  });
});
