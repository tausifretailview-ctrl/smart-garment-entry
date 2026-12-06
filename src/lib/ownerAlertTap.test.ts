import { describe, expect, it } from "vitest";
import { alertTapOrgId, alertTapPlace, chatTapUserId, ownerAlertTapPath } from "./ownerAlertTap";

const SALE = "3f2b6c1e-8a4d-4b7e-9c11-0d2e5f6a7b8c";

describe("ownerAlertTapPath", () => {
  it("opens just the bill for a bill alert", () => {
    expect(ownerAlertTapPath({ route: "/pos-dashboard", sale_id: SALE })).toBe(`/owner-alert/bill/${SALE}`);
    expect(ownerAlertTapPath({ route: `/owner-alert/bill/${SALE}`, sale_id: SALE })).toBe(`/owner-alert/bill/${SALE}`);
  });

  it("opens the colour report for cashier, day-end and test alerts", () => {
    expect(ownerAlertTapPath({ route: "/pos-dashboard" })).toBe("/owner-alert/report");
    expect(ownerAlertTapPath({ route: "/daily-cashier-report" })).toBe("/owner-alert/report");
    expect(ownerAlertTapPath({ route: "/owner-alert/report?date=2026-10-13" })).toBe("/owner-alert/report?date=2026-10-13");
  });

  it("keeps other screens", () => {
    expect(ownerAlertTapPath({ route: "/stock-report?status=low" })).toBe("/stock-report?status=low");
    expect(ownerAlertTapPath({ route: "/customer-reviews" })).toBe("/customer-reviews");
  });

  it("ignores bad data", () => {
    expect(ownerAlertTapPath(undefined)).toBeNull();
    expect(ownerAlertTapPath({ route: "https://evil.example" })).toBeNull();
    expect(ownerAlertTapPath({ route: "//evil.example" })).toBeNull();
    expect(ownerAlertTapPath({ route: "/pos-dashboard", sale_id: "x" })).toBe("/owner-alert/report");
  });
});

describe("chatTapUserId", () => {
  it("returns the sender for an in-shop chat push", () => {
    expect(chatTapUserId({ kind: "team_chat", chat_user_id: SALE, route: "/" })).toBe(SALE);
  });

  it("ignores other alerts and bad ids", () => {
    expect(chatTapUserId({ route: "/customer-reviews" })).toBeNull();
    expect(chatTapUserId({ kind: "team_chat", chat_user_id: "x" })).toBeNull();
    expect(chatTapUserId(undefined)).toBeNull();
  });
});

describe("an alert opens in its own shop", () => {
  const SHOP_A = "11111111-1111-4111-8111-111111111111";
  const SHOP_B = "22222222-2222-4222-8222-222222222222";
  const shops = [
    { id: SHOP_A, slug: "shop-a" },
    { id: SHOP_B, slug: "shop-b" },
  ];

  it("reads the shop of the alert; an older alert has none", () => {
    expect(alertTapOrgId({ route: "/owner-alert/report", org_id: SHOP_B })).toBe(SHOP_B);
    expect(alertTapOrgId({ route: "/owner-alert/report", org_id: SHOP_B.toUpperCase() })).toBe(SHOP_B);
    expect(alertTapOrgId({ route: "/owner-alert/report" })).toBeNull();
    expect(alertTapOrgId({ org_id: "shop-b" })).toBeNull();
    expect(alertTapOrgId(undefined)).toBeNull();
  });

  it("an alert of the shop that is open, or one that names no shop, opens here", () => {
    expect(alertTapPlace(SHOP_A, SHOP_A, shops, true)).toEqual({ kind: "here" });
    expect(alertTapPlace(null, SHOP_A, shops, true)).toEqual({ kind: "here" });
    expect(alertTapPlace(null, SHOP_A, [], false)).toEqual({ kind: "here" });
  });

  it("an alert of another shop of this login switches to that shop", () => {
    expect(alertTapPlace(SHOP_B, SHOP_A, shops, true)).toEqual({ kind: "switch", shop: shops[1] });
    // The list of shops can arrive before it is marked loaded.
    expect(alertTapPlace(SHOP_B, SHOP_A, shops, false)).toEqual({ kind: "switch", shop: shops[1] });
  });

  it("waits for the login's shops, and says so when the shop cannot be opened", () => {
    expect(alertTapPlace(SHOP_B, SHOP_A, [shops[0]], false)).toEqual({ kind: "wait" });
    expect(alertTapPlace(SHOP_B, SHOP_A, [shops[0]], true)).toEqual({ kind: "no-access" });
  });
});
