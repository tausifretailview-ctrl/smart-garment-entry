import { describe, expect, it } from "vitest";
import { filterDeliveryRowsByText } from "@/lib/deliveryDashboardSummary";

const rows = [
  { id: "1", sale_number: "INV/26-27/1029", customer_name: "Ramesh Patel", customer_phone: "9876543210", customer_address: "Andheri West" },
  { id: "2", sale_number: "INV/26-27/1030", customer_name: "Kiran", customer_phone: null, customer_address: "Mulund East, Mumbai" },
  { id: "3", sale_number: "INV/26-27/2001", customer_name: null, customer_phone: "9123400000", customer_address: null },
];

describe("filterDeliveryRowsByText", () => {
  it("returns every row for empty text", () => {
    expect(filterDeliveryRowsByText(rows, "  ").map((r) => r.id)).toEqual(["1", "2", "3"]);
  });
  it("matches bill number, name, phone and address, any case", () => {
    expect(filterDeliveryRowsByText(rows, "1029").map((r) => r.id)).toEqual(["1"]);
    expect(filterDeliveryRowsByText(rows, "RAMESH").map((r) => r.id)).toEqual(["1"]);
    expect(filterDeliveryRowsByText(rows, "91234").map((r) => r.id)).toEqual(["3"]);
    expect(filterDeliveryRowsByText(rows, "mulund").map((r) => r.id)).toEqual(["2"]);
  });
  it("treats * as any text, like the database filter", () => {
    expect(filterDeliveryRowsByText(rows, "mulund*mumbai").map((r) => r.id)).toEqual(["2"]);
    expect(filterDeliveryRowsByText(rows, "mumbai*mulund")).toEqual([]);
  });
  it("skips blank fields without failing", () => {
    expect(filterDeliveryRowsByText(rows, "zzz")).toEqual([]);
  });
});
