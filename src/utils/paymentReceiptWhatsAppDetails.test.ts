import { describe, expect, it } from "vitest";
import {
  chequeDescriptionSuffix,
  parseReceiptPaymentDetails,
  whatsappPaymentReceiptPaymentDetailLines,
} from "./paymentReceiptWhatsApp";

describe("payment receipt WhatsApp: cheque details", () => {
  it("writes the same cheque suffix the Accounts receipt screen writes", () => {
    expect(chequeDescriptionSuffix("004512", "2026-12-05")).toBe(" | Cheque No: 004512, Date: 05/12/2026");
    expect(chequeDescriptionSuffix("004512", "05/12/2026")).toBe(" | Cheque No: 004512, Date: 05/12/2026");
    expect(chequeDescriptionSuffix("004512")).toBe(" | Cheque No: 004512");
    expect(chequeDescriptionSuffix("  ", "2026-12-05")).toBe("");
  });

  it("reads cheque no. and date back from a voucher description", () => {
    expect(parseReceiptPaymentDetails("Payment for: INV/26-27/1419 | Cheque No: 004512, Date: 05/12/2026 | Discount: ₹10.00")).toEqual({
      chequeNumber: "004512",
      chequeDate: "05/12/2026",
    });
    expect(parseReceiptPaymentDetails("Payment for: INV/1 | Cheque No: 7781")).toEqual({ chequeNumber: "7781" });
    expect(parseReceiptPaymentDetails("Payment for: INV/1 | Transaction ID: UTR998, UPI Date: 01/12/2026")).toEqual({ transactionId: "UTR998" });
    expect(parseReceiptPaymentDetails(null)).toEqual({});
  });

  it("adds Cheque No and Cheque Date lines after the payment mode", () => {
    expect(whatsappPaymentReceiptPaymentDetailLines({ chequeNumber: "004512", chequeDate: "2026-12-05" })).toBe(
      "\nCheque No: 004512\nCheque Date: 05/12/2026",
    );
    expect(
      whatsappPaymentReceiptPaymentDetailLines({ description: "Payment for: INV/1 | Cheque No: 004512, Date: 05/12/2026" }),
    ).toBe("\nCheque No: 004512\nCheque Date: 05/12/2026");
    expect(whatsappPaymentReceiptPaymentDetailLines({ description: "Payment for: INV/1 | Transaction ID: UTR998" })).toBe(
      "\nRef / Txn ID: UTR998",
    );
    expect(whatsappPaymentReceiptPaymentDetailLines({ description: "Payment for: INV/1" })).toBe("");
  });
});
