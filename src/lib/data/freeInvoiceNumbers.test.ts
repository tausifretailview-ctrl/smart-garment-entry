import { describe, expect, it } from "vitest";
import { fetchFreeInvoiceNumbers, findSeriesGaps, isInvoiceNumberReuseOn, isManualInvoiceNumberOn, typedInvoiceNumberFor } from "./freeInvoiceNumbers";
import { planSaleNumberPreview } from "@/utils/saleNumber";

const now = new Date("2026-12-01T10:00:00+05:30");
const plan = planSaleNumberPreview(null, now); // INV/26-27/N

describe("reuse a free invoice number", () => {
  it("finds the numbers missing below the highest bill, latest first", () => {
    const active = ["INV/26-27/1", "INV/26-27/2", "INV/26-27/4", "INV/26-27/7"];
    expect(findSeriesGaps(active, plan)).toEqual([6, 5, 3]);
    expect(plan.render(3)).toBe("INV/26-27/3");
  });

  it("nothing below the series start, no gap after the last bill, odd numbers ignored", () => {
    const custom = planSaleNumberPreview({ invoice_numbering_format: "WS/{###}", invoice_series_start: "WS/010" }, now);
    // Series starts after WS/010: 11 is the lowest number the series gives.
    expect(findSeriesGaps(["WS/011", "WS/014", "WS/13A", "WS/9"], custom)).toEqual([13, 12]);
    expect(custom.render(12)).toBe("WS/012");
    expect(findSeriesGaps([], plan)).toEqual([]);
    expect(findSeriesGaps(["INV/26-27/5"], plan, 2)).toEqual([4, 3]);
  });

  it("reads active numbers, then the deleted bills of the free numbers", async () => {
    const calls: string[] = [];
    const rows: Record<string, Record<string, unknown>[]> = {
      active: [{ sale_number: "INV/26-27/1" }, { sale_number: "INV/26-27/3" }, { sale_number: "INV/26-27/4" }],
      deleted: [{ id: "d2", sale_number: "INV/26-27/2", customer_name: "RAVI", net_amount: 2124, sale_date: "2026-11-30T10:00:00Z" }],
    };
    const db = {
      from: () => {
        let which = "active";
        const q: Record<string, unknown> = {};
        const chain = (name: string) => (...args: unknown[]) => {
          if (name === "not") which = "deleted";
          calls.push(name + (name === "like" ? `:${args[1]}` : ""));
          return q;
        };
        for (const m of ["select", "eq", "is", "not", "like", "in", "order"]) q[m] = chain(m);
        q.range = () => Promise.resolve({ data: rows[which], error: null });
        return q;
      },
    };
    const free = await fetchFreeInvoiceNumbers(db, "org", null, now);
    expect(free).toEqual([{ number: "INV/26-27/2", sequence: 2, deleted: { customerName: "RAVI", amount: 2124, date: "2026-11-30" } }]);
    expect(calls).toContain("like:INV/26-27/%");
  });

  it("is a shop setting, off by default", () => {
    expect([isInvoiceNumberReuseOn(null), isInvoiceNumberReuseOn({}), isInvoiceNumberReuseOn({ reuse_invoice_numbers: true })]).toEqual([false, false, true]);
  });
});

describe("typed invoice number (Settings → Sale: Type invoice number on every bill)", () => {
  it("is a shop setting, off by default", () => {
    expect([isManualInvoiceNumberOn(null), isManualInvoiceNumberOn({}), isManualInvoiceNumberOn({ manual_invoice_number: true })]).toEqual([false, false, true]);
  });

  it("uses the typed number only when it differs from the next number", () => {
    expect(typedInvoiceNumberFor(null, "INV/26-27/1971")).toBeNull();
    expect(typedInvoiceNumberFor("INV/26-27/1971", "INV/26-27/1971")).toBeNull();
    expect(typedInvoiceNumberFor("  INV/25-26/1945 ", "INV/26-27/1971")).toBe("INV/25-26/1945");
    expect(typedInvoiceNumberFor("   ", "INV/26-27/1971")).toBeNull();
  });
});
