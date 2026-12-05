import { describe, expect, it } from "vitest";
import {
  fieldSalesHomePath,
  fieldSalesShopChoices,
  otherShopSalesmanForMobile,
  otherShopSalesmanLogins,
} from "./fieldSalesShops";

const jindal = { id: "o1", name: "JINDAL TRADING COMPANY", slug: "jindal-trading", organization_number: 89 };
const deejay = { id: "o2", name: "DEEJAY & SONS", slug: "deejay-sons", organization_number: 93 };
const third = { id: "o3", name: "THIRD SHOP", slug: "third", organization_number: 94 };

describe("fieldSalesShopChoices", () => {
  it("lists only the shops with Field Sales access, in the login's shop order", () => {
    expect(fieldSalesShopChoices([jindal, deejay, third], ["o3", "o1"]).map((s) => s.id)).toEqual(["o1", "o3"]);
  });

  it("leaves out suspended shops and the old copy of a moved shop", () => {
    const moved = { ...jindal, id: "o9", slug: "jindal-old", is_suspended: true, settings: { moved_to_slug: "jindal-trading" } };
    expect(fieldSalesShopChoices([jindal, deejay, moved], ["o1", "o2", "o9"]).map((s) => s.id)).toEqual(["o1", "o2"]);
  });

  it("opens a shop's Field Sales home", () => {
    expect(fieldSalesHomePath("deejay-sons")).toBe("/deejay-sons/salesman");
  });
});

describe("otherShopSalesmanLogins", () => {
  const employees = [
    { id: "e1", employee_name: "NARAYAN", phone: "7385990258", user_id: "u1", organization_id: "o1" },
    { id: "e2", employee_name: "NARAYAN", phone: "7385990258", user_id: "u1", organization_id: "o3" }, // same login, third shop
    { id: "e3", employee_name: "AMIT", phone: "9822000000", user_id: "u2", organization_id: "o1" },
    { id: "e4", employee_name: "HERE ALREADY", phone: "9000000000", user_id: "u3", organization_id: "o1" },
    { id: "e5", employee_name: "THIS SHOP", phone: "9111111111", user_id: "u4", organization_id: "o2" },
    { id: "e6", employee_name: "NO EMAIL", phone: "9222222222", user_id: "u5", organization_id: "o1" },
  ];
  const logins = [
    { id: "u1", email: "7385990258.jindal-trading@fieldsales.ezzy.shop" },
    { id: "u2", email: "amit@example.com" },
    { id: "u3", email: "here@example.com" },
    { id: "u4", email: "this@example.com" },
  ];
  const list = otherShopSalesmanLogins({
    employees,
    currentShopId: "o2",
    shops: [jindal, deejay, third],
    logins,
    currentShopUserIds: ["u3"],
  });

  it("lists other shops' salesman logins once, not this shop's or ones already here", () => {
    expect(list.map((s) => [s.employeeName, s.shopName, s.email])).toEqual([
      ["AMIT", "JINDAL TRADING COMPANY", "amit@example.com"],
      ["NARAYAN", "JINDAL TRADING COMPANY", "7385990258.jindal-trading@fieldsales.ezzy.shop"],
    ]);
  });

  it("finds the same man by mobile number", () => {
    expect(otherShopSalesmanForMobile(list, "+91 73859 90258")?.userId).toBe("u1");
    expect(otherShopSalesmanForMobile(list, "9999999999")).toBeUndefined();
    expect(otherShopSalesmanForMobile(list, "")).toBeUndefined();
  });
});
