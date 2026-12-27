import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/errorLogger", () => ({ logError: vi.fn() }));

import {
  createTimeoutLogThrottle,
  describeQueryKey,
  MAX_TIMEOUT_LOGS_PER_HOUR,
  takeTimeoutLogSlot,
  TIMEOUT_LOG_GAP_MS,
} from "./statementTimeoutLog";

describe("takeTimeoutLogSlot", () => {
  it("writes one row per data per minute", () => {
    const t = createTimeoutLogThrottle();
    expect(takeTimeoutLogSlot(t, "read:invoice-dashboard", 1_000)).toBe(true);
    expect(takeTimeoutLogSlot(t, "read:invoice-dashboard", 1_000 + TIMEOUT_LOG_GAP_MS - 1)).toBe(false);
    expect(takeTimeoutLogSlot(t, "read:customer-ledger", 2_000)).toBe(true);
    expect(takeTimeoutLogSlot(t, "read:invoice-dashboard", 1_000 + TIMEOUT_LOG_GAP_MS)).toBe(true);
  });

  it("stops at the hourly cap and starts again the next hour", () => {
    const t = createTimeoutLogThrottle();
    for (let i = 0; i < MAX_TIMEOUT_LOGS_PER_HOUR; i++) {
      expect(takeTimeoutLogSlot(t, `read:k${i}`, 10 + i)).toBe(true);
    }
    expect(takeTimeoutLogSlot(t, "read:extra", 100)).toBe(false);
    expect(takeTimeoutLogSlot(t, "read:extra", 3_600_010)).toBe(true);
  });
});

describe("describeQueryKey", () => {
  it("names the data and picks the shop id out of the key", () => {
    const org = "0b8a6f6e-3c2d-4e5f-9a1b-2c3d4e5f6a7b";
    const d = describeQueryKey(["customer-ledger", org, { from: "2026-12-01" }]);
    expect(d.data).toBe("customer-ledger");
    expect(d.organizationId).toBe(org);
    expect(d.keyText).toContain("customer-ledger");
    expect(describeQueryKey(undefined).data).toBe("unknown");
  });
});
