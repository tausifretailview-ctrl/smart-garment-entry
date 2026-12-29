import { describe, expect, it } from "vitest";
import {
  codCollectedModeLabel,
  codMobileMissing,
  codPendingAmount,
  codState,
  isCashOnDeliveryEnabled,
} from "./cashOnDelivery";
import { formatInvoicePaymentModeFallback } from "./invoicePaymentModeDisplay";
import { buildPosDashboardPaymentMethodOrFilter } from "./posDashboardSales";

describe("Cash on Delivery", () => {
  it("is off unless the Settings → Sale switch is on", () => {
    expect(isCashOnDeliveryEnabled(undefined)).toBe(false);
    expect(isCashOnDeliveryEnabled({})).toBe(false);
    expect(isCashOnDeliveryEnabled({ cash_on_delivery_enabled: true })).toBe(true);
  });

  it("is pending until the bill is paid, then shows the collected mode", () => {
    expect(codState({ is_cod: false, payment_status: "pending" })).toBeNull();
    expect(codState({ is_cod: true, payment_status: "pending" })).toBe("pending");
    expect(codState({ is_cod: true, payment_status: "partial" })).toBe("pending");
    expect(codState({ is_cod: true, payment_status: "completed", payment_method: "upi" })).toBe("collected");
    expect(codState({ is_cod: true, payment_status: "pending", is_cancelled: true })).toBeNull();
    expect(codCollectedModeLabel({ is_cod: true, payment_status: "completed", payment_method: "upi" })).toBe("UPI");
    expect(codCollectedModeLabel({ is_cod: true, payment_status: "pending", payment_method: "pay_later" })).toBe("");
  });

  it("counts only the money still to collect", () => {
    expect(codPendingAmount({ is_cod: true, payment_status: "pending", net_amount: 1500, paid_amount: 0 })).toBe(1500);
    expect(codPendingAmount({ is_cod: true, payment_status: "partial", net_amount: 1500, paid_amount: 500 })).toBe(1000);
    expect(codPendingAmount({ is_cod: true, payment_status: "completed", net_amount: 1500, paid_amount: 1500 })).toBe(0);
    expect(codPendingAmount({ is_cod: false, payment_status: "pending", net_amount: 1500 })).toBe(0);
  });

  it("needs a 10 digit mobile", () => {
    expect(codMobileMissing("")).toBe(true);
    expect(codMobileMissing("98765")).toBe(true);
    expect(codMobileMissing("+91 98765 43210")).toBe(false);
  });

  it("prints as COD (not a word with 'cash' that some layouts read as Cash)", () => {
    expect(formatInvoicePaymentModeFallback("cod")).toBe("COD");
  });

  it("POS dashboard COD method filter reads the is_cod tag", () => {
    expect(buildPosDashboardPaymentMethodOrFilter("cod")).toBe("is_cod.eq.true");
  });
});
