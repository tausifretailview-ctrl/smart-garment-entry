import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/errorLogger", () => ({ logError: vi.fn() }));
import { isSendRequestNotDelivered, retryStep } from "./billWhatsAppAutoSend";

describe("bill WhatsApp auto-send helpers", () => {
  it("retries a failed step once", async () => {
    const run = vi.fn().mockRejectedValueOnce(new Error("Failed to fetch")).mockResolvedValueOnce("ok");
    await expect(retryStep(run, [0])).resolves.toBe("ok");
    expect(run).toHaveBeenCalledTimes(2);
    const bad = vi.fn().mockRejectedValue(new Error("down"));
    await expect(retryStep(bad, [0])).rejects.toThrow("down");
    expect(bad).toHaveBeenCalledTimes(2);
  });

  it("only network errors count as not delivered", () => {
    expect(isSendRequestNotDelivered({ name: "FunctionsFetchError" })).toBe(true);
    expect(isSendRequestNotDelivered({ name: "FunctionsRelayError" })).toBe(true);
    expect(isSendRequestNotDelivered({ name: "FunctionsHttpError" })).toBe(false);
    expect(isSendRequestNotDelivered(null)).toBe(false);
  });
});
