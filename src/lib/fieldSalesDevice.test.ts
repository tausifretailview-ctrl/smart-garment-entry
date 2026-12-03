import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  claimFieldSalesDevice,
  fieldSalesDeviceLabel,
  getFieldSalesDeviceId,
  isMissingDeviceCheck,
  readLastDeviceClaim,
  saveLastDeviceClaim,
} from "./fieldSalesDevice";

describe("fieldSalesDeviceLabel", () => {
  it("names an Android phone with its model", () => {
    const ua = "Mozilla/5.0 (Linux; Android 14; SM-A146B Build/UP1A.231005.007; wv) AppleWebKit/537.36 Chrome/120 Mobile";
    expect(fieldSalesDeviceLabel(ua, true)).toBe("Android 14 · SM-A146B · app");
  });
  it("leaves out the hidden model of newer Chrome", () => {
    const ua = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36";
    expect(fieldSalesDeviceLabel(ua, false)).toBe("Android 10 · browser");
  });
  it("names an iPhone and a computer", () => {
    expect(fieldSalesDeviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", false)).toBe("iPhone · browser");
    expect(fieldSalesDeviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", false)).toBe("Windows computer · browser");
  });
});

describe("getFieldSalesDeviceId", () => {
  beforeEach(() => localStorage.clear());
  it("makes one id and keeps it", () => {
    const id = getFieldSalesDeviceId();
    expect(id.length).toBeGreaterThanOrEqual(8);
    expect(getFieldSalesDeviceId()).toBe(id);
  });
});

describe("claimFieldSalesDevice", () => {
  const call = (answer: { data: unknown; error: { message?: string; code?: string } | null }) => {
    const rpc = vi.fn(async () => answer);
    return { rpc, run: () => claimFieldSalesDevice(rpc, "org", "device-1234", "Android 14 · app") };
  };

  it("sends the org, phone id and label", async () => {
    const { rpc, run } = call({ data: { status: "ok" }, error: null });
    await expect(run()).resolves.toEqual({ status: "ok" });
    expect(rpc).toHaveBeenCalledWith("claim_salesman_device", {
      p_organization_id: "org",
      p_device_id: "device-1234",
      p_device_label: "Android 14 · app",
    });
  });

  it("another phone: returns that phone's name and dates", async () => {
    const { run } = call({
      data: { status: "other_device", device_label: "Android 13 · RMX3511 · app", bound_at: "2026-12-01T05:00:00Z", last_seen_at: null },
      error: null,
    });
    await expect(run()).resolves.toEqual({
      status: "other_device",
      deviceLabel: "Android 13 · RMX3511 · app",
      boundAt: "2026-12-01T05:00:00Z",
      lastSeenAt: null,
    });
  });

  it("not a field sales login, or no answer: nothing to check", async () => {
    await expect(call({ data: { status: "not_field_sales" }, error: null }).run()).resolves.toEqual({ status: "not_checked" });
    await expect(call({ data: null, error: null }).run()).resolves.toEqual({ status: "not_checked" });
  });

  it("SQL 116 not run: nothing to check; other errors are thrown", async () => {
    await expect(call({ data: null, error: { code: "PGRST202", message: "Could not find the function" } }).run()).resolves.toEqual({
      status: "not_checked",
    });
    await expect(call({ data: null, error: { message: "Failed to fetch" } }).run()).rejects.toThrow("Failed to fetch");
  });
});

describe("isMissingDeviceCheck / last claim", () => {
  beforeEach(() => localStorage.clear());
  it("knows a missing function", () => {
    expect(isMissingDeviceCheck({ message: "Could not find the function public.claim_salesman_device" })).toBe(true);
    expect(isMissingDeviceCheck({ message: "permission denied" })).toBe(false);
    expect(isMissingDeviceCheck(null)).toBe(false);
  });
  it("remembers the last answer per shop and login", () => {
    expect(readLastDeviceClaim("o", "u")).toBeNull();
    saveLastDeviceClaim("o", "u", "other_device");
    expect(readLastDeviceClaim("o", "u")).toBe("other_device");
    expect(readLastDeviceClaim("o", "u2")).toBeNull();
  });
});
