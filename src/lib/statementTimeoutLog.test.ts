import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/errorLogger", () => ({ logError: vi.fn() }));

import { logError } from "@/lib/errorLogger";

import {
  createTimeoutLogThrottle,
  describeQueryKey,
  isPermissionDenied,
  logIfPermissionDenied,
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

describe("permission denied logging", () => {
  it("knows a refused routine call", () => {
    expect(isPermissionDenied({ code: "42501", message: "x" })).toBe(true);
    expect(isPermissionDenied({ message: "permission denied for function get_customer_segment_counts" })).toBe(true);
    expect(isPermissionDenied({ message: "Not authorized for this organization" })).toBe(true);
    expect(isPermissionDenied({ code: "57014", message: "canceling statement due to statement timeout" })).toBe(false);
    expect(isPermissionDenied(null)).toBe(false);
  });

  it("writes the routine and shop once a minute, skips other errors", () => {
    const spy = vi.mocked(logError);
    spy.mockClear();
    logIfPermissionDenied("get_customer_segment_counts", "org-1", { code: "PGRST116", message: "no rows" });
    expect(spy).not.toHaveBeenCalled();
    logIfPermissionDenied("get_customer_segment_counts", "org-1", { code: "42501", message: "Not authorized" });
    logIfPermissionDenied("get_customer_segment_counts", "org-1", { code: "42501", message: "Not authorized" });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toMatchObject({
      operation: "rpc_permission_denied",
      organizationId: "org-1",
      additionalContext: { data: "get_customer_segment_counts" },
    });
  });
});
