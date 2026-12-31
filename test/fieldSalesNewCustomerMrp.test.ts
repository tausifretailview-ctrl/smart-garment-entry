import { describe, expect, it } from "vitest";
import { fieldSalesMrpLabel, readFieldSalesSearchShowMrp } from "@/utils/salesmanOrderSizeGrid";
import { splitCustomerSearchText } from "@/utils/fieldSalesNewCustomer";

describe("Field Sales search MRP", () => {
  it("is off unless the setting is on", () => {
    expect(readFieldSalesSearchShowMrp(null)).toBe(false);
    expect(readFieldSalesSearchShowMrp({ field_sales_search_show_mrp: true })).toBe(true);
  });
  it("shows one MRP or a range, none when blank", () => {
    expect(fieldSalesMrpLabel([{ mrp: 1299 }, { mrp: 1299 }])).toBe("MRP ₹1,299");
    expect(fieldSalesMrpLabel([{ mrp: 1299 }, { mrp: 999 }, { mrp: 0 }])).toBe("MRP ₹999–1,299");
    expect(fieldSalesMrpLabel([{ mrp: 0 }, { mrp: null }])).toBeNull();
  });
});

describe("Field Sales new customer prefill", () => {
  it("puts digits in Mobile and words in Name", () => {
    expect(splitCustomerSearchText("98526 31478")).toEqual({ name: "", phone: "98526 31478" });
    expect(splitCustomerSearchText("aaman shoes")).toEqual({ name: "aaman shoes", phone: "" });
    expect(splitCustomerSearchText("  ")).toEqual({ name: "", phone: "" });
  });
});
