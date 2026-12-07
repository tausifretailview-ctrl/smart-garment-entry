import { describe, expect, it, vi } from "vitest";
import {
  isMissingColumnError,
  isSaleOrderStillOpen,
  linkableSaleOrderLabel,
  markSaleOrderInvoiced,
  unmarkSaleOrderInvoiced,
} from "./saleOrderInvoiceLink";
import { CLOSED_SALE_ORDER_STATUSES } from "@/utils/saleOrderReservations";

function client(errors: Array<{ code?: string; message?: string } | null>, rowsBack: number[] = []) {
  const updates: unknown[] = [];
  const filters: string[][] = [];
  const from = vi.fn(() => ({
    update: (body: unknown) => {
      updates.push(body);
      const error = errors.shift() ?? null;
      const n = rowsBack.shift() ?? 1;
      const res = { error, data: error ? null : Array.from({ length: n }, (_, i) => ({ id: `o${i}` })) };
      const used: string[] = [];
      filters.push(used);
      const chain = {
        eq: (k: string) => (used.push(`eq:${k}`), chain),
        or: (f: string) => (used.push(`or:${f}`), chain),
        in: (k: string, v: string[]) => (used.push(`in:${k}:${v.join(",")}`), chain),
        select: () => chain,
        then: (f: (v: typeof res) => unknown) => Promise.resolve(res).then(f),
      };
      return chain;
    },
  }));
  return { sb: { from } as never, updates, filters };
}

function reader(rows: Array<{ data: unknown; error?: { code?: string; message?: string } | null }>) {
  const from = vi.fn(() => ({
    select: () => {
      const res = rows.shift()!;
      const chain = { eq: () => chain, maybeSingle: () => Promise.resolve({ data: res.data, error: res.error ?? null }) };
      return chain;
    },
  }));
  return { from } as never;
}

describe("Sale Bill → Sale Order No.", () => {
  it("marks the order Invoiced with the bill's id and number", async () => {
    const { sb, updates } = client([null]);
    await expect(markSaleOrderInvoiced(sb, "o1", { id: "s1", saleNumber: "INV/26-27/88" })).resolves.toBe(true);
    expect(updates[0]).toMatchObject({ status: "invoiced", invoiced_sale_id: "s1", invoiced_sale_number: "INV/26-27/88" });
  });

  it("only an order still open, or already this bill's, is marked (review B9)", async () => {
    const { sb, filters } = client([null]);
    await markSaleOrderInvoiced(sb, "o1", { id: "s1", saleNumber: "INV/1" });
    expect(filters[0]).toContain("or:status.in.(pending,partial),invoiced_sale_id.eq.s1");
    // Billed meanwhile by another bill / converted: nothing changed, reported.
    const busy = client([null], [0]);
    await expect(markSaleOrderInvoiced(busy.sb, "o1", { id: "s1", saleNumber: "INV/1" })).resolves.toBe(false);
  });

  it("checks the picked order again before the bill is saved", async () => {
    await expect(isSaleOrderStillOpen(reader([{ data: { status: "pending", deleted_at: null } }]), "o1")).resolves.toBe(true);
    await expect(isSaleOrderStillOpen(reader([{ data: { status: "partial", deleted_at: null } }]), "o1")).resolves.toBe(true);
    await expect(isSaleOrderStillOpen(reader([{ data: { status: "confirmed", deleted_at: null } }]), "o1")).resolves.toBe(false);
    await expect(
      isSaleOrderStillOpen(reader([{ data: { status: "invoiced", deleted_at: null, invoiced_sale_id: "s2" } }]), "o1", "s1"),
    ).resolves.toBe(false);
    await expect(
      isSaleOrderStillOpen(reader([{ data: { status: "invoiced", deleted_at: null, invoiced_sale_id: "s1" } }]), "o1", "s1"),
    ).resolves.toBe(true);
    await expect(isSaleOrderStillOpen(reader([{ data: { status: "pending", deleted_at: "2026-12-01" } }]), "o1")).resolves.toBe(false);
    await expect(isSaleOrderStillOpen(reader([{ data: null }]), "o1")).resolves.toBe(false);
    // Before SQL 56 (no invoiced_sale_id): read again without it.
    await expect(
      isSaleOrderStillOpen(reader([{ data: null, error: { code: "42703" } }, { data: { status: "pending", deleted_at: null } }]), "o1"),
    ).resolves.toBe(true);
    // A failed read does not stop the save.
    await expect(isSaleOrderStillOpen(reader([{ data: null, error: { code: "08006", message: "network" } }]), "o1")).resolves.toBe(true);
  });

  it("before SQL 56 (no columns) still sets the status", async () => {
    const { sb, updates } = client([{ code: "PGRST204", message: "Could not find the 'invoiced_at' column" }, null]);
    await expect(markSaleOrderInvoiced(sb, "o1", { id: "s1", saleNumber: "INV/1" })).resolves.toBe(true);
    expect(updates[1]).toEqual({ status: "invoiced" });
  });

  it("reports other failures", async () => {
    const { sb } = client([{ code: "42501", message: "permission denied" }]);
    await expect(markSaleOrderInvoiced(sb, "o1", { id: "s1", saleNumber: "INV/1" })).resolves.toBe(false);
  });

  it("an order unlinked on edit goes back to Pending", async () => {
    const { sb, updates } = client([null]);
    await unmarkSaleOrderInvoiced(sb, "o1");
    expect(updates[0]).toMatchObject({ status: "pending", invoiced_sale_id: null, invoiced_sale_number: null });
  });

  it("an invoiced order is closed: no stock held, not in pending items", () => {
    expect(CLOSED_SALE_ORDER_STATUSES).toContain("invoiced");
  });

  it("labels and missing-column detection", () => {
    expect(
      linkableSaleOrderLabel({ id: "o", order_number: "SO/26-27/2017", order_date: "2026-11-25", net_amount: 18450.4, salesman: "RAJU", status: "pending" }),
    ).toBe("SO/26-27/2017 · 25/11/2026 · ₹18,450 · RAJU");
    expect(isMissingColumnError({ code: "42703" })).toBe(true);
    expect(isMissingColumnError({ message: 'column "invoiced_sale_id" does not exist' })).toBe(true);
    expect(isMissingColumnError({ code: "23505" })).toBe(false);
  });
});
