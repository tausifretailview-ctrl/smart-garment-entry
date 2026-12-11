import { describe, expect, it } from "vitest";
import {
  fetchSaleReceiptSplitsForInvoices,
  reconcileSaleInvoiceWithSplit,
} from "@/utils/customerBalanceUtils";

// ELLA NOOR INV/26-27/4882: ₹16,450 bill, two identical UPI ₹8,000 receipts + ₹450 advance.
const SALE_ID = "11111111-1111-1111-1111-111111111111";
const upi = {
  reference_id: SALE_ID,
  reference_type: "sale",
  total_amount: 8000,
  discount_amount: 0,
  payment_method: "upi",
  description: "Payment received for invoice INV/26-27/4882 | Received in: ELLANOOR A/C",
};
const adv = {
  reference_id: SALE_ID,
  reference_type: "sale",
  total_amount: 450,
  discount_amount: 0,
  payment_method: "advance_adjustment",
  description: "Adjusted from advance balance for invoice (advance ADV/26-27/1270)",
};

const rpcClient = (rows: unknown[]) =>
  ({ rpc: async () => ({ data: rows, error: null }) }) as any;

describe("receipt split keeps identical receipts", () => {
  it("counts both ₹8,000 UPI receipts and settles the bill", async () => {
    const map = await fetchSaleReceiptSplitsForInvoices(
      rpcClient([upi, { ...upi }, adv]),
      "org",
      [{ id: SALE_ID, sale_number: "INV/26-27/4882", customer_id: null }],
    );
    const split = map.get(SALE_ID)!;
    expect(split.cash).toBe(16000);
    expect(split.adv).toBe(450);

    const rec = reconcileSaleInvoiceWithSplit(
      { net_amount: 16450, paid_amount: 16450, sale_return_adjust: 0 },
      split,
    );
    expect(rec.outstanding).toBe(0);
    expect(rec.payment_status).toBe("completed");
  });

  it("still drops the same voucher id read twice", async () => {
    const map = await fetchSaleReceiptSplitsForInvoices(
      rpcClient([{ ...upi, id: "v1" }, { ...upi, id: "v1" }]),
      "org",
      [{ id: SALE_ID, sale_number: "INV/26-27/4882", customer_id: null }],
    );
    expect(map.get(SALE_ID)!.cash).toBe(8000);
  });
});
