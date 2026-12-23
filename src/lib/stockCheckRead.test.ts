import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { readVariantsInChunks, readWithOneRetry, stockCheckFailMessage, STOCK_READ_CHUNK } from "./stockCheckRead";

const deps = () => ({ refreshSession: vi.fn(async () => ({ error: null })), wait: vi.fn(async () => {}) });

describe("readWithOneRetry", () => {
  it("returns the first good answer without retrying", async () => {
    const d = deps();
    const read = vi.fn(async () => ({ data: [1], error: null }));
    expect(await readWithOneRetry(read, d)).toEqual({ data: [1], error: null });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("refreshes the login and reads again when the token expired", async () => {
    const d = deps();
    const read = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: { code: "PGRST301", message: "JWT expired" } })
      .mockResolvedValueOnce({ data: [1], error: null });
    expect((await readWithOneRetry(read, d)).data).toEqual([1]);
    expect(d.refreshSession).toHaveBeenCalledTimes(1);
    expect(d.wait).not.toHaveBeenCalled();
  });

  it("waits and reads again once on another failure (thrown too)", async () => {
    const d = deps();
    const read = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce({ data: [2], error: null });
    expect((await readWithOneRetry(read, d)).data).toEqual([2]);
    expect(d.wait).toHaveBeenCalledTimes(1);
  });

  it("gives the error when the second read fails too", async () => {
    const d = deps();
    const err = { message: "canceling statement due to statement timeout", code: "57014" };
    const read = vi.fn(async () => ({ data: null, error: err }));
    expect((await readWithOneRetry(read, d)).error).toBe(err);
    expect(read).toHaveBeenCalledTimes(2);
  });
});

describe("readVariantsInChunks", () => {
  it("reads long id lists in parts and joins the rows", async () => {
    const ids = Array.from({ length: STOCK_READ_CHUNK * 2 + 3 }, (_, i) => `id${i}`);
    const readPart = vi.fn(async (part: string[]) => ({ data: part.map((id) => ({ id })), error: null }));
    const result = await readVariantsInChunks(ids, readPart, deps());
    expect(readPart).toHaveBeenCalledTimes(3);
    expect(result.data).toHaveLength(ids.length);
  });
});

describe("stockCheckFailMessage", () => {
  it("names the reason", () => {
    expect(stockCheckFailMessage({ message: "boom", code: "XX000" })).toContain("boom, XX000");
    expect(stockCheckFailMessage({ message: "JWT expired", code: "PGRST301" })).toContain("login expired");
    expect(stockCheckFailMessage({ message: "" })).toBe("Failed to check stock availability. Please try again.");
  });
});
