import { describe, expect, it } from "vitest";
import { createMrpPickKeyGuard, isMrpPickKey, MRP_PICK_OPEN_GUARD_MS } from "./mrpPickKeyGuard";

function guardAt() {
  let t = 1_000;
  const guard = createMrpPickKeyGuard(() => t);
  return { guard, wait: (ms: number) => (t += ms) };
}

describe("MRP window: which keys may pick a price", () => {
  it("a scan of the next item while the window is open picks nothing", () => {
    const { guard, wait } = guardAt();
    guard.opened();
    wait(2_000);
    // "8902345678901" + Enter from a scanner, about 10 ms a key.
    const verdicts = [..."8902345678901", "Enter"].map((k) => {
      const v = guard.key(k);
      wait(10);
      return v;
    });
    // The first digit looks like a hand's key (its pick waits); every key after it is the scan.
    expect(verdicts[0]).toBe("pass");
    expect(verdicts.slice(1).every((v) => v === "scan")).toBe(true);
  });

  it("the scanner's own Enter, or a double Enter, right after the window opens picks nothing", () => {
    const { guard, wait } = guardAt();
    guard.opened();
    wait(80);
    expect(guard.key("Enter")).toBe("just-opened");
    wait(120);
    expect(guard.key("2")).toBe("just-opened");
    wait(MRP_PICK_OPEN_GUARD_MS);
    expect(guard.key("2")).toBe("pass");
  });

  it("a cashier's keys work: arrows at once, then Enter or a number", () => {
    const { guard, wait } = guardAt();
    guard.opened();
    wait(100);
    expect(guard.key("ArrowDown")).toBe("pass"); // moving is allowed straight away
    wait(400);
    expect(guard.key("Enter")).toBe("pass");
    wait(900);
    expect(guard.key("3")).toBe("pass");
  });

  it("knows the keys that pick", () => {
    expect(["1", "9", "Enter", " "].every(isMrpPickKey)).toBe(true);
    expect(["0", "a", "ArrowDown", "Escape", "Tab"].some(isMrpPickKey)).toBe(false);
  });
});
