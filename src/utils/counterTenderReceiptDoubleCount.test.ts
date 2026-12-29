import { describe, expect, it } from "vitest";
import {
  buildSaleReceiptSplitMap,
  maxSupportedPaid,
  reconcileSaleInvoiceWithSplit,
} from "@/utils/customerBalanceUtils";

// VELVET POS/26-27/2370 (GAURAVI): ₹3,445 bill, ₹500 cash at the counter on 15 Aug.
// Recording ₹1,060 on 29 Dec first turned the ₹500 into "Counter payment received for sale …"
// (RCP 11131), then saved RCP 11132. Paid is ₹1,560, balance ₹1,885 — not ₹2,060 / ₹1,385.
const SALE_ID = "22222222-2222-2222-2222-222222222222";
const sale = {
  id: SALE_ID,
  sale_number: "POS/26-27/2370",
  net_amount: 3445,
  sale_return_adjust: 0,
  paid_amount: 1560,
  cash_amount: 500,
  card_amount: 0,
  upi_amount: 0,
};
const rows = [
  {
    reference_id: SALE_ID,
    reference_type: "sale",
    total_amount: 500,
    discount_amount: 0,
    payment_method: "cash",
    description: "Counter payment received for sale POS/26-27/2370",
    voucher_date: "2026-08-15",
  },
  {
    reference_id: SALE_ID,
    reference_type: "sale",
    total_amount: 1060,
    discount_amount: 0,
    payment_method: "cash",
    description: "Payment received for POS sale POS/26-27/2370",
    voucher_date: "2026-12-29",
  },
];

describe("counter payment receipt is not counted next to the counter tender", () => {
  it("shows ₹1,560 paid and ₹1,885 balance", () => {
    const split = buildSaleReceiptSplitMap([sale], rows).get(SALE_ID);
    const rec = reconcileSaleInvoiceWithSplit(sale, split);
    expect(rec.paid_amount).toBe(1560);
    expect(rec.outstanding).toBe(1885);
    expect(rec.payment_status).toBe("partial");
    expect(maxSupportedPaid(sale, split)).toBe(1560);
  });

  it("still adds counter tender that was never written as a receipt", () => {
    const split = buildSaleReceiptSplitMap([sale], [rows[1]]).get(SALE_ID);
    const rec = reconcileSaleInvoiceWithSplit(sale, split);
    expect(rec.paid_amount).toBe(1560);
    expect(rec.outstanding).toBe(1885);
  });
});
