import { describe, expect, it } from "vitest";
import {
  dispatchDetailsToForm,
  mergeDispatchIntoB2B,
  parseDispatchForm,
  pickInvoiceDispatch,
} from "./saleDispatchDetails";
import { parseSaleB2BForm, saleB2BToForm } from "@/utils/industrialMode";

describe("sale dispatch details", () => {
  it("parses the Dispatch page form", () => {
    expect(
      parseDispatchForm({ cartons: "3", rolls: " 2 ", transporter_name: " VRL ", vehicle_no: "mh 12 ab-1234", lr_no: "", lr_date: "2026-12-15" }),
    ).toEqual({ cartons: 3, rolls: 2, transporter_name: "VRL", vehicle_no: "MH12AB1234", lr_date: "2026-12-15" });
    expect(() => parseDispatchForm({ cartons: "2.5", rolls: "", transporter_name: "", vehicle_no: "", lr_no: "", lr_date: "" })).toThrow(/Cartons/);
  });

  it("keeps the bill's other b2b keys and clears empty ones", () => {
    const merged = mergeDispatchIntoB2B({ customer_po_no: "PO1", vehicle_no: "OLD1", supply_type: "SEZWP" }, { cartons: 4 });
    expect(merged).toEqual({ customer_po_no: "PO1", supply_type: "SEZWP", cartons: 4 });
    expect(mergeDispatchIntoB2B({ cartons: 2 }, {})).toBeNull();
    expect(mergeDispatchIntoB2B(null, { vehicle_no: "MH12AB1234" })).toEqual({ vehicle_no: "MH12AB1234", transport_mode: "road" });
  });

  it("bill details win; the order's fill the gaps", () => {
    expect(pickInvoiceDispatch({ vehicle_no: "A1234" }, { vehicle_no: "B9999", cartons: 5 })).toEqual({ vehicle_no: "A1234", cartons: 5 });
    expect(pickInvoiceDispatch(null, null)).toBeNull();
    expect(dispatchDetailsToForm({ cartons: 0, rolls: 7 })).toMatchObject({ cartons: "0", rolls: "7" });
  });

  it("an Industrial mode bill edit keeps cartons and rolls", () => {
    const form = saleB2BToForm({ customer_po_no: "PO7", cartons: 3, rolls: 1 });
    expect(parseSaleB2BForm(form)).toEqual({ customer_po_no: "PO7", cartons: 3, rolls: 1 });
  });
});
