import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { EwayBillPrint, type EwbPrintData } from "./EwayBillPrint";
import { ewbDeliveryColumns, isMissingEwbDeliveryColumns } from "../../../supabase/functions/_shared/ewayBill";

const data: EwbPrintData = {
  ewb: {
    id: "e1", sale_id: "s1", ewb_no: "123456789012", ewb_date: "2026-12-25T10:00:00Z", valid_till: "2026-12-26T18:29:00Z",
    status: "active", test_mode: false, trans_mode: "road", distance_km: 150, transporter_id: null, transporter_name: null,
    vehicle_no: "MH00AB1234", vehicle_type: "R", trans_doc_no: null, trans_doc_date: null,
  },
  doc: { number: "INV/1", date: "2026-12-25", value: 75000, supplyLabel: "Regular", irn: null, ackNo: null },
  seller: { name: "SHOP", gstin: "27AAAAA0000A1Z5", address: "Main Road, Mumbai 400001" },
  buyer: { name: "CUSTOMER", gstin: "27BBBBB0000B1Z5", address: "Station Road, Pune 411001" },
  hsn: ["6403"],
  printedAt: "",
};

describe("e-way bill print: Place of Delivery", () => {
  it("shows the town, PIN and state sent for the e-way bill, not the customer's address", () => {
    const html = renderToStaticMarkup(
      <EwayBillPrint data={{ ...data, delivery: { to_place: "Surat", to_pin: "395003", to_state_code: "24" } }} />,
    );
    expect(html).toContain("Surat, Gujarat - 395003");
    expect(html).not.toContain("411001");
  });

  it("uses the customer's address for e-way bills made before the place was kept", () => {
    expect(renderToStaticMarkup(<EwayBillPrint data={data} />)).toContain("Pune, Maharashtra - 411001");
    expect(
      renderToStaticMarkup(<EwayBillPrint data={{ ...data, delivery: { to_place: null, to_pin: null, to_state_code: null } }} />),
    ).toContain("Pune, Maharashtra - 411001");
  });

  it("reads the place from the request sent", () => {
    // The state the goods go to, not the billing state; one-digit codes get their zero.
    expect(ewbDeliveryColumns({ toPlace: "Shimla", toPincode: 171001, actToStateCode: 2, toStateCode: 27 })).toEqual({
      to_place: "Shimla", to_pin: "171001", to_state_code: "02",
    });
    expect(ewbDeliveryColumns({ Irn: "x", ExpShipDtls: { Addr1: "Port", Loc: "Nhava Sheva", Pin: 400707, Stcd: "27" } })).toEqual({
      to_place: "Nhava Sheva", to_pin: "400707", to_state_code: "27",
    });
    expect(ewbDeliveryColumns({ Irn: "x", Distance: 10 })).toBe(null);
    expect(ewbDeliveryColumns(null)).toBe(null);
  });

  it("knows the error of a database without the columns", () => {
    expect(isMissingEwbDeliveryColumns("Could not find the 'to_pin' column of 'eway_bills' in the schema cache")).toBe(true);
    expect(isMissingEwbDeliveryColumns("column eway_bills.to_place does not exist")).toBe(true);
    expect(isMissingEwbDeliveryColumns("permission denied for table eway_bills")).toBe(false);
  });
});
