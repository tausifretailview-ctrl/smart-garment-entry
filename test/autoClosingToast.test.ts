// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { dismiss, toastFn } = vi.hoisted(() => ({ dismiss: vi.fn(), toastFn: vi.fn(() => "t1") }));
vi.mock("sonner", () => ({ toast: Object.assign(toastFn, { dismiss }) }));

import { showAutoClosingToast } from "@/lib/autoClosingToast";

describe("showAutoClosingToast", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    dismiss.mockClear();
    toastFn.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it("turns off sonner's own timer and closes the toast itself", () => {
    showAutoClosingToast("Order invoiced", { position: "top-center" }, 15_000);
    expect(toastFn).toHaveBeenCalledWith("Order invoiced", expect.objectContaining({ duration: Number.POSITIVE_INFINITY }));
    vi.advanceTimersByTime(14_999);
    expect(dismiss).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(dismiss).toHaveBeenCalledWith("t1");
  });

  it("waits for the app to come back when it is in the background", () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    showAutoClosingToast("Order invoiced", {}, 1_000);
    vi.advanceTimersByTime(60_000);
    expect(dismiss).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(5_000);
    expect(dismiss).toHaveBeenCalledWith("t1");
    hidden.mockRestore();
  });
});
