import { describe, expect, it } from "vitest";
import {
  allocateCnAdjustmentsToSaleReturns,
  saleReturnRunningBalanceCredit,
  takeSaleReturnSraAbsorption,
} from "@/utils/customerLedgerSaleReturnBalance";

describe("takeSaleReturnSraAbsorption", () => {
  it("SURAIYA ADVANI: SR/197 split over two bills + ₹900 refund ends at ₹0, not ₹1,300 Cr", () => {
    // INV 3224 ₹5,400 and INV 4059 ₹5,300 / INV 4953 ₹3,200 were paid by CN (SRA = full bill).
    const sra: Record<string, number> = { inv3224: 5400, inv4059: 5300, inv4953: 3200 };
    const returns = [
      { id: "sr175", net_amount: 9400, linked_sale_id: "inv4059", return_date: "2026-10-03" },
      { id: "sr197", net_amount: 5400, linked_sale_id: "inv4953", return_date: "2026-10-28" },
    ];
    const cnBySale = { inv3224: 5400, inv4059: 5300, inv4953: 3200 };
    const applied = allocateCnAdjustmentsToSaleReturns(returns, cnBySale);

    const sr175Absorbed = takeSaleReturnSraAbsorption({
      slices: applied.sr175.slices,
      linkedSaleId: "inv4059",
      consumedAmount: applied.sr175.applied,
      sraRemainingBySaleId: sra,
    });
    expect(sr175Absorbed).toBe(9400);

    const sr197Absorbed = takeSaleReturnSraAbsorption({
      slices: applied.sr197.slices,
      linkedSaleId: "inv4953",
      consumedAmount: applied.sr197.applied,
      sraRemainingBySaleId: sra,
    });
    expect(sr197Absorbed).toBe(4500);
    // Running credit 900, then the ₹900 CN refund → balance 0.
    expect(saleReturnRunningBalanceCredit(5400, sr197Absorbed) - 900).toBe(0);
  });

  it("CN applied by voucher on a bill without SRA keeps the gross credit (Hanif rule)", () => {
    const got = takeSaleReturnSraAbsorption({
      slices: [{ saleId: "inv1", saleNumber: null, applied: 3200 }],
      linkedSaleId: "inv1",
      consumedAmount: 3200,
      sraRemainingBySaleId: {},
    });
    expect(got).toBe(0);
  });

  it("billing absorb with no CN receipt uses the linked bill SRA (Imran)", () => {
    const sra = { inv1: 3780 };
    const got = takeSaleReturnSraAbsorption({
      slices: [],
      linkedSaleId: "inv1",
      consumedAmount: 3780,
      sraRemainingBySaleId: sra,
    });
    expect(got).toBe(3780);
    expect(saleReturnRunningBalanceCredit(7506, got)).toBe(3726);
  });

  it("two returns cannot both take one bill's SRA", () => {
    const sra = { inv1: 1000 };
    const a = takeSaleReturnSraAbsorption({ linkedSaleId: "inv1", consumedAmount: 1000, sraRemainingBySaleId: sra });
    const b = takeSaleReturnSraAbsorption({ linkedSaleId: "inv1", consumedAmount: 1000, sraRemainingBySaleId: sra });
    expect(a + b).toBe(1000);
  });
});
