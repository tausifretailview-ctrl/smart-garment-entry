import { describe, expect, it } from "vitest";
import {
  buildPineLabsCancel,
  buildPineLabsStatus,
  buildPineLabsTransactionNumber,
  buildPineLabsUpload,
  classifyPineLabsStatus,
  pineLabsUrl,
  posMethodForPineLabsMode,
  readPineLabsPayment,
  readPineLabsUpload,
  rupeesToPaise,
} from "../../../supabase/functions/_shared/pineLabs";

const creds = { merchantId: "665500", securityToken: " TOKEN-1 ", storeId: "1064120", clientId: "2166993" };

describe("Pine Labs cloud integration (documented V1 API)", () => {
  it("uses the documented UAT and production URLs", () => {
    expect(pineLabsUrl("uat", "upload")).toBe("https://www.plutuscloudserviceuat.in:8201/API/CloudBasedIntegration/V1/UploadBilledTransaction");
    expect(pineLabsUrl("production", "status")).toBe("https://www.plutuscloudservice.in:8201/API/CloudBasedIntegration/V1/GetCloudBasedTxnStatus");
    expect(pineLabsUrl("production", "cancel")).toBe("https://www.plutuscloudservice.in:8201/API/CloudBasedIntegration/V1/CancelTransaction");
  });

  it("sends the bill in paise with the payment mode code (1 card, 10 UPI, 0 any)", () => {
    const body = buildPineLabsUpload({ ...creds, transactionNumber: "PRCM26113019180042", mode: "upi", amount: 1299, cashier: "HARISH", autoCancelMinutes: 5 });
    expect(body).toEqual({
      TransactionNumber: "PRCM26113019180042",
      SequenceNumber: 1,
      AllowedPaymentMode: "10",
      Amount: 129900,
      MerchantID: 665500,
      SecurityToken: "TOKEN-1",
      StoreId: 1064120,
      TotalInvoiceAmount: 129900,
      UserID: "HARISH",
      ClientId: 2166993,
      AutoCancelDurationInMinutes: 5,
    });
    expect(buildPineLabsUpload({ ...creds, clientId: null, transactionNumber: "T1", mode: "card", amount: 10.5 })).toMatchObject({
      AllowedPaymentMode: "1",
      Amount: 1050,
    });
    expect(buildPineLabsUpload({ ...creds, transactionNumber: "T1", mode: "any", amount: 1 }).AllowedPaymentMode).toBe("0");
    expect(buildPineLabsUpload({ ...creds, clientId: "", transactionNumber: "T1", mode: "card", amount: 1 })).not.toHaveProperty("ClientId");
  });

  it("never sends a zero, negative or broken amount", () => {
    expect(rupeesToPaise(0.1 + 0.2)).toBe(30);
    expect(rupeesToPaise(22319)).toBe(2231900);
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => rupeesToPaise(bad)).toThrow();
  });

  it("status and cancel carry the PTRN; cancel carries the amount in paise", () => {
    expect(buildPineLabsStatus(creds, 501, "T1")).toEqual({
      MerchantID: 665500, SecurityToken: "TOKEN-1", StoreId: 1064120, PlutusTransactionReferenceID: 501, ClientId: 2166993, TransactionNumber: "T1",
    });
    expect(buildPineLabsCancel(creds, 501, 1000)).toEqual({
      MerchantID: 665500, SecurityToken: "TOKEN-1", StoreId: 1064120, PlutusTransactionReferenceID: 501, Amount: 100000, ClientId: 2166993,
    });
  });

  it("builds a unique bill reference of letters and digits, at most 20 long", () => {
    const ref = buildPineLabsTransactionNumber("PRCAMEN", new Date(2026, 10, 30, 19, 18, 5), 0.427);
    expect(ref).toBe("PRCAME26113019180542");
    expect(ref.length).toBeLessThanOrEqual(20);
    expect(buildPineLabsTransactionNumber("p-1 ", new Date(2026, 0, 2, 3, 4, 5), 0.05)).toBe("P126010203040505");
    expect(buildPineLabsTransactionNumber(null, new Date(2026, 0, 2, 3, 4, 5), 0)).toBe("26010203040500");
  });

  it("reads the upload answer (documented samples)", () => {
    expect(readPineLabsUpload({ ResponseCode: 0, ResponseMessage: "APPROVED", PlutusTransactionReferenceID: 501 })).toEqual({ ok: true, ptrn: 501 });
    expect(readPineLabsUpload({ ResponseCode: 1, ResponseMessage: "INVALID SOURCE IMEI/DEVICE", PlutusTransactionReferenceID: 0 })).toEqual({
      ok: false, message: "INVALID SOURCE IMEI/DEVICE",
    });
    expect(readPineLabsUpload(null)).toEqual({ ok: false, message: "Pine Labs did not accept the bill" });
  });

  it("classifies the status: only an APPROVED code 0 is paid; unknown codes keep waiting", () => {
    expect(classifyPineLabsStatus({ ResponseCode: 0, ResponseMessage: "TXN APPROVED" })).toBe("approved");
    expect(classifyPineLabsStatus({ ResponseCode: 0, ResponseMessage: "TXNAPPROVED" })).toBe("approved");
    expect(classifyPineLabsStatus({ ResponseCode: 1008, ResponseMessage: "TXN VOIDED" })).toBe("cancelled");
    expect(classifyPineLabsStatus({ ResponseCode: 1, ResponseMessage: "INVALID PLUTUS TXN REF ID" })).toBe("failed");
    expect(classifyPineLabsStatus({ ResponseCode: 1077, ResponseMessage: "PAYLATER_TXN_INITIATED" })).toBe("pending");
    expect(classifyPineLabsStatus({ ResponseCode: 1001, ResponseMessage: "TXN UPLOADED" })).toBe("pending");
    // An APPROVED word with a failing code is not a payment.
    expect(classifyPineLabsStatus({ ResponseCode: 5, ResponseMessage: "NOT APPROVED" })).toBe("pending");
    expect(classifyPineLabsStatus(null)).toBe("pending");
  });

  it("reads the payment details of the documented card and UPI answers", () => {
    const card = readPineLabsPayment({
      TransactionData: [
        { Tag: "TID", Value: "f7874878" }, { Tag: "MID", Value: "120000123123123" }, { Tag: "PaymentMode", Value: "CARD" },
        { Tag: "Amount", Value: "351" }, { Tag: "BatchNumber", Value: "19" }, { Tag: "RRN", Value: "000792514130" },
        { Tag: "ApprovalCode", Value: "849035" }, { Tag: "Invoice Number", Value: "46" }, { Tag: "Card Number", Value: "************5664" },
        { Tag: "Card Type", Value: "VISA" }, { Tag: "Acquirer Name", Value: "ICICI" },
      ],
    });
    expect(card).toEqual({
      paymentMode: "CARD", amount: "351", rrn: "000792514130", approvalCode: "849035", tid: "f7874878", mid: "120000123123123",
      cardNumber: "************5664", cardType: "VISA", invoiceNumber: "46", batchNumber: "19", acquirerName: "ICICI",
    });
    const upi = readPineLabsPayment({ TransactionData: [{ Tag: "PaymentMode", Value: "UPISALE" }, { Tag: "RRN", Value: "409426188065" }, { Tag: "InvoiceNumber", Value: "120" }] });
    expect([upi.paymentMode, upi.rrn, upi.invoiceNumber, upi.cardNumber]).toEqual(["UPISALE", "409426188065", "120", null]);
    expect(posMethodForPineLabsMode("UPISALE", "card")).toBe("upi");
    expect(posMethodForPineLabsMode("CARD", "upi")).toBe("card");
    expect(posMethodForPineLabsMode(null, "upi")).toBe("upi");
  });
});
