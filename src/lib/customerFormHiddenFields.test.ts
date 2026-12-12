import { describe, expect, it } from "vitest";
import { customerFormHiddenFieldLabels, parseCustomerFormHiddenFields } from "./customerFormHiddenFields";

describe("parseCustomerFormHiddenFields", () => {
  it("keeps known optional fields once", () => {
    expect(parseCustomerFormHiddenFields('["birthday","anniversary","birthday"]')).toEqual(["birthday", "anniversary"]);
  });

  it("never hides name or mobile and ignores junk", () => {
    expect(parseCustomerFormHiddenFields('["customer_name","phone",5,"fssai_number"]')).toEqual(["fssai_number"]);
    expect(parseCustomerFormHiddenFields("not json")).toEqual([]);
    expect(parseCustomerFormHiddenFields('{"a":1}')).toEqual([]);
    expect(parseCustomerFormHiddenFields(null)).toEqual([]);
  });

  it("lists hidden labels in form order", () => {
    expect(customerFormHiddenFieldLabels(["anniversary", "email"]).map((f) => f.label)).toEqual(["Email", "Anniversary"]);
  });
});
