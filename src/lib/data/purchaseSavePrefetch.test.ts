import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.fn();
const clashMock = vi.fn();
const sameDayMock = vi.fn();
const dcMock = vi.fn();
const order: string[] = [];

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (...args: unknown[]) => rpcMock(...args) },
}));
vi.mock("@/lib/data/purchaseDuplicateChecks", () => ({
  findActiveBillWithSupplierInvoice: (...args: unknown[]) => clashMock(...args),
  fetchSameDaySupplierBills: (...args: unknown[]) => sameDayMock(...args),
}));
vi.mock("@/utils/dcBarcodeMix", () => ({
  findDcMixedBarcodes: (...args: unknown[]) => dcMock(...args),
}));

import { skuSetKey, startPurchaseSavePrefetch } from "./purchaseSavePrefetch";

const base = {
  organizationId: "org-1",
  supplierId: "sup-1",
  billDate: "2026-12-05",
  isEditMode: false,
  allocateInvoiceNo: true,
  typedInvoiceNo: "41",
  lines: [{ sku_id: "a" }, { sku_id: "b" }],
  askDcMix: true,
  isDcPurchase: false,
  clashExcludeBillId: () => null,
};

describe("startPurchaseSavePrefetch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    order.length = 0;
    rpcMock.mockImplementation(async () => {
      order.push("allocate");
      return { data: "42", error: null };
    });
    clashMock.mockImplementation(async () => {
      order.push("clash");
      return null;
    });
    sameDayMock.mockImplementation(async () => {
      order.push("sameDay");
      return [];
    });
    dcMock.mockImplementation(async () => {
      order.push("dc");
      return [];
    });
  });

  it("starts every read at once and checks the clash on the allocated number", async () => {
    const p = startPurchaseSavePrefetch(base);
    // Started without waiting for one another (the clash waits only for the number).
    expect(rpcMock).toHaveBeenCalledWith("allocate_supplier_invoice_number", {
      p_organization_id: "org-1",
      p_supplier_id: "sup-1",
    });
    expect(sameDayMock).toHaveBeenCalledWith("org-1", "sup-1", "2026-12-05");
    expect(dcMock).toHaveBeenCalledTimes(1);

    await expect(p.clash).resolves.toEqual({ supplierId: "sup-1", invoiceNo: "42", excludeBillId: null, bill: null });
    expect(clashMock).toHaveBeenCalledWith("org-1", "sup-1", "42", null);
    expect(order.indexOf("allocate")).toBeLessThan(order.indexOf("clash"));
  });

  it("checks the typed number when it was typed by hand, and does not allocate", async () => {
    const p = startPurchaseSavePrefetch({ ...base, allocateInvoiceNo: false, typedInvoiceNo: " INV-7 " });
    expect(p.allocation).toBeNull();
    await expect(p.clash).resolves.toMatchObject({ invoiceNo: "INV-7" });
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("asks which bill to ignore for the number actually checked", async () => {
    const exclude = vi.fn(() => "bill-partly-saved");
    const p = startPurchaseSavePrefetch({ ...base, clashExcludeBillId: exclude });
    await expect(p.clash).resolves.toMatchObject({ excludeBillId: "bill-partly-saved" });
    expect(exclude).toHaveBeenCalledWith("42");
    expect(clashMock).toHaveBeenCalledWith("org-1", "sup-1", "42", "bill-partly-saved");
  });

  it("leaves the clash to the save when the allocation fails", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { message: "down" } });
    const p = startPurchaseSavePrefetch(base);
    await expect(p.allocation).resolves.toMatchObject({ error: { message: "down" } });
    await expect(p.clash).resolves.toBeNull();
    expect(clashMock).not.toHaveBeenCalled();
  });

  it("never rejects: failed reads resolve to null / empty", async () => {
    rpcMock.mockRejectedValue(new Error("offline"));
    sameDayMock.mockRejectedValue(new Error("offline"));
    dcMock.mockRejectedValue(new Error("offline"));
    const p = startPurchaseSavePrefetch(base);
    await expect(p.allocation).resolves.toMatchObject({ data: null });
    await expect(p.clash).resolves.toBeNull();
    await expect(p.sameDayBills).resolves.toEqual([]);
    await expect(p.dcMixed).resolves.toEqual([]);

    clashMock.mockRejectedValue(new Error("offline"));
    const typed = startPurchaseSavePrefetch({ ...base, allocateInvoiceNo: false });
    await expect(typed.clash).resolves.toBeNull();
  });

  it("an edited bill neither allocates nor reads same-day bills; its clash check ignores itself", async () => {
    const p = startPurchaseSavePrefetch({
      ...base,
      isEditMode: true,
      askDcMix: false,
      clashExcludeBillId: () => "bill-9",
    });
    expect(p.allocation).toBeNull();
    expect(p.sameDayBills).toBeNull();
    expect(p.dcMixed).toBeNull();
    await expect(p.clash).resolves.toMatchObject({ invoiceNo: "41", excludeBillId: "bill-9" });
  });

  it("does nothing without a shop, and only the DC read without a supplier", () => {
    expect(startPurchaseSavePrefetch({ ...base, organizationId: null })).toEqual({
      allocation: null,
      clash: null,
      sameDayBills: null,
      dcMixed: null,
    });
    const p = startPurchaseSavePrefetch({ ...base, supplierId: null });
    expect(p.allocation).toBeNull();
    expect(p.clash).toBeNull();
    expect(p.sameDayBills).toBeNull();
    expect(p.dcMixed).not.toBeNull();
  });
});

describe("skuSetKey", () => {
  it("compares SKU sets regardless of order, repeats and blanks", () => {
    expect(skuSetKey([{ sku_id: "b" }, { sku_id: "a" }, { sku_id: "b" }, { sku_id: "" }])).toBe(
      skuSetKey([{ sku_id: "a" }, { sku_id: "b" }]),
    );
    expect(skuSetKey([{ sku_id: "a" }])).not.toBe(skuSetKey([{ sku_id: "a" }, { sku_id: "c" }]));
  });
});
