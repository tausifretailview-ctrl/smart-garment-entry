import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  claimFieldSalesDevice,
  claimFieldSalesDeviceWithMove,
  fieldSalesDeviceLabel,
  getFieldSalesDeviceId,
  isMissingDeviceCheck,
  nativeFieldSalesDeviceId,
  resolveFieldSalesDeviceId,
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

  it("extra device (SQL 243): ok, marked extra", async () => {
    await expect(call({ data: { status: "ok", extra: true }, error: null }).run()).resolves.toEqual({ status: "ok", extra: true });
    await expect(call({ data: { status: "ok" }, error: null }).run()).resolves.toEqual({ status: "ok" });
  });

  it("another phone, all devices used (SQL 243): says how many are allowed", async () => {
    const { run } = call({
      data: { status: "other_device", device_label: "iPad · browser", bound_at: null, last_seen_at: null, max_devices: 2 },
      error: null,
    });
    await expect(run()).resolves.toMatchObject({ status: "other_device", maxDevices: 2 });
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

describe("Android id: the same phone after a reinstall (SQL 158)", () => {
  beforeEach(() => localStorage.clear());
  const device = (identifier: string | null) => ({ getId: vi.fn(async () => ({ identifier })) });
  type Answer = { data: unknown; error: { message?: string; code?: string } | null };

  it("reads Android's id; no plugin, an empty or placeholder id, or an error: none", async () => {
    await expect(nativeFieldSalesDeviceId(device("a1b2c3d4e5f60718"))).resolves.toBe("and-a1b2c3d4e5f60718");
    await expect(nativeFieldSalesDeviceId(null)).resolves.toBeNull();
    await expect(nativeFieldSalesDeviceId(device(""))).resolves.toBeNull();
    await expect(nativeFieldSalesDeviceId(device("unknown"))).resolves.toBeNull();
    await expect(nativeFieldSalesDeviceId(device("0000000000000000"))).resolves.toBeNull();
    await expect(nativeFieldSalesDeviceId({ getId: async () => Promise.reject(new Error("no")) })).resolves.toBeNull();
  });

  it("without the plugin (older app, browser): the stored id, as before", async () => {
    const stored = getFieldSalesDeviceId();
    await expect(resolveFieldSalesDeviceId(null)).resolves.toEqual({ id: stored, previous: null });
  });

  it("a fresh install with the new app: the Android id, kept", async () => {
    await expect(resolveFieldSalesDeviceId(device("a1b2c3d4e5f60718"))).resolves.toEqual({ id: "and-a1b2c3d4e5f60718", previous: null });
    expect(getFieldSalesDeviceId()).toBe("and-a1b2c3d4e5f60718");
  });

  it("a phone set up with its old id: the Android id, with the old id to move from", async () => {
    const old = getFieldSalesDeviceId();
    await expect(resolveFieldSalesDeviceId(device("a1b2c3d4e5f60718"))).resolves.toEqual({ id: "and-a1b2c3d4e5f60718", previous: old });
  });

  it("moves the login to the Android id; the old id is still sent for the salesman's other shops", async () => {
    const old = getFieldSalesDeviceId();
    const rpc = vi.fn(async (): Promise<Answer> => ({ data: { status: "ok" }, error: null }));
    const out = await claimFieldSalesDeviceWithMove(rpc, "org", { id: "and-a1b2c3d4e5f60718", previous: old }, "Android 17 · app");
    expect(out).toEqual({ claim: { status: "ok" }, deviceId: "and-a1b2c3d4e5f60718" });
    expect(rpc).toHaveBeenCalledWith("claim_salesman_device", {
      p_organization_id: "org",
      p_device_id: "and-a1b2c3d4e5f60718",
      p_device_label: "Android 17 · app",
      p_previous_device_id: old,
    });
    // Second shop of the same salesman, still set up with the old id: it can move too.
    await expect(resolveFieldSalesDeviceId(device("a1b2c3d4e5f60718"))).resolves.toEqual({ id: "and-a1b2c3d4e5f60718", previous: old });
    expect(getFieldSalesDeviceId()).toBe("and-a1b2c3d4e5f60718");
  });

  it("another phone: still refused, and the old id is kept", async () => {
    const old = getFieldSalesDeviceId();
    const rpc = vi.fn(async (): Promise<Answer> => ({
      data: { status: "other_device", device_label: "Android 13 · app", bound_at: null, last_seen_at: null },
      error: null,
    }));
    const out = await claimFieldSalesDeviceWithMove(rpc, "org", { id: "and-a1b2c3d4e5f60718", previous: old }, "x");
    expect(out.claim.status).toBe("other_device");
    expect(getFieldSalesDeviceId()).toBe(old);
  });

  it("SQL 158 not run: asks the old way with the old id, never 'nothing to check'", async () => {
    const old = getFieldSalesDeviceId();
    const rpc = vi.fn(async (_fn: string, args: Record<string, unknown>): Promise<Answer> =>
      "p_previous_device_id" in args
        ? { data: null, error: { code: "PGRST202", message: "Could not find the function public.claim_salesman_device" } }
        : { data: { status: "ok" }, error: null },
    );
    const out = await claimFieldSalesDeviceWithMove(rpc, "org", { id: "and-a1b2c3d4e5f60718", previous: old }, "x");
    expect(out).toEqual({ claim: { status: "ok" }, deviceId: old });
    expect(rpc).toHaveBeenLastCalledWith("claim_salesman_device", { p_organization_id: "org", p_device_id: old, p_device_label: "x" });
    expect(getFieldSalesDeviceId()).toBe(old);
  });

  it("a network error is thrown (the last answer is kept by the caller)", async () => {
    const rpc = vi.fn(async (): Promise<Answer> => ({ data: null, error: { message: "Failed to fetch" } }));
    await expect(claimFieldSalesDeviceWithMove(rpc, "org", { id: "and-a1b2c3d4e5f60718", previous: "old-id-123" }, "x")).rejects.toThrow(
      "Failed to fetch",
    );
  });
});
