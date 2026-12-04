import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const src = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "PosDeliveryChallan.tsx"), "utf8");

describe("POS DC header actions", () => {
  it("stores header callbacks instead of running them when the page opens", () => {
    // Registered once through a ref (a new handler each render redrew the screen in a loop).
    expect(src).toContain("setOnNewChallan(() => () => dcRef.current.resetChallan())");
    expect(src).toContain("setOnClearCart(() => () => dcRef.current.resetChallan())");
    expect(src).toContain("setOnReprintLast(() => () => dcRef.current.handleReprintLast())");
    expect(src).not.toMatch(/setOnReprintLast\(dc\.handleReprintLast\)/);
    expect(src).not.toMatch(/setOnNewChallan\(dc\.resetChallan\)/);
    expect(src).not.toMatch(/setOnClearCart\(dc\.resetChallan\)/);
  });
});
