import { describe, expect, it, vi } from "vitest";
import {
  fetchPineLabsSettings,
  isMissingPineLabsSql,
  linkPineLabsPayment,
  pineLabsCancel,
  pineLabsCheck,
  pineLabsMachines,
  pineLabsReady,
  pineLabsSendBill,
  savePineLabsSettings,
  toPineLabsSettings,
} from "./pineLabsTerminal";

const row = {
  enabled: true, environment: "production", merchant_id: " 665500 ", store_id: "1064120", client_id: "2166993",
  terminals: [{ name: "Counter 2", client_id: "2166994" }, { name: "dup", client_id: "2166993" }, { name: "no id", client_id: "" }],
  auto_cancel_minutes: 500,
};

describe("Pine Labs machine settings", () => {
  it("reads a settings row safely", () => {
    const s = toPineLabsSettings(row);
    expect(s).toMatchObject({ enabled: true, environment: "production", merchant_id: "665500", auto_cancel_minutes: 60 });
    expect(s.terminals).toEqual([{ name: "Counter 2", client_id: "2166994" }, { name: "dup", client_id: "2166993" }]);
    expect(toPineLabsSettings(null)).toMatchObject({ enabled: false, environment: "uat", auto_cancel_minutes: 5, terminals: [] });
  });

  it("is ready only when switched on with Merchant ID and Store ID", () => {
    expect(pineLabsReady(toPineLabsSettings(row))).toBe(true);
    expect(pineLabsReady(toPineLabsSettings({ ...row, enabled: false }))).toBe(false);
    expect(pineLabsReady(toPineLabsSettings({ ...row, store_id: "" }))).toBe(false);
    expect(pineLabsReady(null)).toBe(false);
  });

  it("lists the shop's machines once each, the main one first", () => {
    expect(pineLabsMachines(toPineLabsSettings(row))).toEqual([
      { name: "Main machine", client_id: "2166993" },
      { name: "Counter 2", client_id: "2166994" },
    ]);
  });

  it("knows when SQL 92 is not run, and reads / saves the row", async () => {
    expect(isMissingPineLabsSql({ code: "PGRST205", message: "Could not find the table 'public.pine_labs_settings' in the schema cache" })).toBe(true);
    expect(isMissingPineLabsSql({ code: "42501", message: "permission denied" })).toBe(false);
    const missing = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { code: "PGRST205", message: "" } }) }) }), upsert: vi.fn() }), rpc: vi.fn() };
    expect(await fetchPineLabsSettings(missing, "o")).toEqual({ settings: null, missingSql: true });
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const db = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }), upsert }), rpc: vi.fn() };
    expect((await fetchPineLabsSettings(db, "o")).settings?.merchant_id).toBe("665500");
    await savePineLabsSettings(db, "o", toPineLabsSettings(row), "u1");
    expect(upsert.mock.calls[0][0]).toMatchObject({ organization_id: "o", enabled: true, merchant_id: "665500", updated_by: "u1" });
    expect(upsert.mock.calls[0][1]).toEqual({ onConflict: "organization_id" });
  });
});

describe("Pine Labs machine calls", () => {
  it("sends the bill and needs a PTRN back", async () => {
    const invoke = vi.fn().mockResolvedValue({ transactionId: "t1", ptrn: 501, transactionNumber: "PRCM1" });
    expect(await pineLabsSendBill(invoke, { organizationId: "o", amount: 1299, mode: "upi", clientId: "2166993" })).toEqual({
      transactionId: "t1", ptrn: 501, transactionNumber: "PRCM1",
    });
    expect(invoke).toHaveBeenCalledWith({ action: "upload", organizationId: "o", amount: 1299, mode: "upi", clientId: "2166993" });
    await expect(pineLabsSendBill(vi.fn().mockResolvedValue({ error: "INVALID SOURCE IMEI/DEVICE" }), { organizationId: "o", amount: 1, mode: "card" })).rejects.toThrow(
      "INVALID SOURCE IMEI/DEVICE",
    );
  });

  it("reads status answers; payment details only on approved; unknown status keeps waiting", async () => {
    const paid = { status: "approved", message: "TXN APPROVED", ptrn: 501, payment: { paymentMode: "UPISALE", rrn: "409426188065" } };
    expect(await pineLabsCheck(vi.fn().mockResolvedValue(paid), "o", "t1")).toMatchObject({ status: "approved", payment: { rrn: "409426188065" } });
    expect(await pineLabsCheck(vi.fn().mockResolvedValue({ status: "weird", payment: { rrn: "x" } }), "o", "t1")).toMatchObject({ status: "pending", payment: null });
    expect(await pineLabsCancel(vi.fn().mockResolvedValue({ status: "pending", message: "taken up", cancelRefused: true }), "o", "t1")).toMatchObject({
      status: "pending", cancelRefused: true,
    });
  });

  it("links the saved bill to the payment (best effort)", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
    const db = { from: vi.fn() as never, rpc };
    expect(await linkPineLabsPayment(db, "o", "t1", "s1", "POS/1")).toBe(true);
    expect(rpc).toHaveBeenCalledWith("link_pine_labs_payment", { p_organization_id: "o", p_transaction_id: "t1", p_sale_id: "s1", p_sale_number: "POS/1" });
    expect(await linkPineLabsPayment({ from: vi.fn() as never, rpc: vi.fn().mockRejectedValue(new Error("x")) }, "o", "t1", "s1", "POS/1")).toBe(false);
  });
});
