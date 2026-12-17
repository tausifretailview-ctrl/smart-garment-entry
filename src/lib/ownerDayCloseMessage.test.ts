import { describe, expect, it } from "vitest";
import type { ShopDayClose } from "@/lib/data/allShopsDayClose";
import { SLIP_WIDTH, buildOwnerDayCloseMessage, closedByLabel, slipRow, wrapSlip } from "./ownerDayCloseMessage";
import { ownerPhoneDigits, pickDayCloseSender, pickOwnerPhone } from "@/lib/data/ownerDayClose";

const close = (over: Partial<ShopDayClose> = {}): ShopDayClose => ({
  date: "2026-12-02",
  closed: true,
  closedAt: "2026-12-02T16:12:00.000Z", // 9:42 PM in India
  closedBy: "narayan@gmail.com",
  expected: 6400,
  counted: 6300,
  difference: -100,
  toOwner: 6000,
  toBank: 0,
  keptInDrawer: 300,
  sale: { cash: 6400, card: 0, upi: 39234, total: 45634 },
  shortReason: "change given wrong",
  ...over,
});

describe("day close to owner: WhatsApp slip", () => {
  it("one section per shop like the slip, then all shops' totals", () => {
    const msg = buildOwnerDayCloseMessage({
      date: "2026-12-02",
      shops: [
        { name: "PRCM", close: close(), sales: { total: 45634, bills: 11 } },
        { name: "PRCL", close: null, sales: { total: 9189, bills: 8 } },
      ],
    });
    const lines = msg.split("\n");
    expect(lines[0]).toBe("*Day close · all shops*");
    expect(lines[1]).toContain("1 of 2 closed");
    expect(lines[2]).toBe("```");
    expect(lines.at(-1)).toBe("```");
    expect(msg).toContain(slipRow("PRCM", "CLOSED 9:42 PM"));
    expect(msg).toContain(slipRow("Sales", "45,634 (11)"));
    expect(msg).toContain(slipRow(" UPI", "39,234"));
    expect(msg).not.toContain(" Card"); // no card sale: no line
    expect(msg).toContain(slipRow("SHORT", "-100"));
    expect(msg).toContain("Reason: change given wrong");
    expect(msg).toContain(slipRow("To owner", "6,000"));
    expect(msg).toContain(slipRow("Left in drawer", "300"));
    expect(msg).toContain("Closed by: narayan");
    expect(msg).not.toContain("@gmail.com");
    expect(msg).toContain(slipRow("PRCL", "NOT CLOSED"));
    expect(msg).toContain(slipRow("Sales so far", "9,189 (8)"));
    expect(msg).toContain(slipRow("Sales", "54,823 (19)"));
    expect(msg).toContain(slipRow("Cash to owner", "6,000"));
    expect(msg).toContain(slipRow("Short / excess", "-100 (1 shop)"));
    expect(msg).toContain("Not closed: PRCL");
    // The slip lines fit a phone screen; no ₹ inside the fixed-width block.
    const slip = lines.slice(3, -1);
    for (const l of slip) expect(l.length).toBeLessThanOrEqual(SLIP_WIDTH);
    expect(slip.join("\n")).not.toContain("₹");
  });

  it("a close of an earlier day is not this day's close; counted-only and excess read right", () => {
    const msg = buildOwnerDayCloseMessage({
      date: "2026-12-02",
      shops: [
        { name: "A", close: close({ date: "2026-12-01" }), sales: { total: 0, bills: 0 } },
        { name: "B", close: close({ closed: false, closedAt: null, difference: 50, shortReason: "" }), sales: null },
      ],
    });
    expect(msg).toContain(slipRow("A", "NOT CLOSED"));
    expect(msg).toContain(slipRow("B", "COUNTED, NOT CLOSED"));
    expect(msg).toContain(slipRow("Sales so far", "45,634")); // dashboard not read: the close's own total
    expect(msg).toContain(slipRow("EXCESS", "+50"));
    expect(msg).not.toContain(slipRow("To owner", "6,000")); // not closed: no handover lines
    expect(msg).toContain("without 1 shop not read");
    expect(msg).toContain("0 of 2 closed");
  });

  it("cash shown once when it tallies; points issued and redeemed (owner, 17 Dec 2026)", () => {
    const msg = buildOwnerDayCloseMessage({
      date: "2026-12-02",
      shops: [
        {
          name: "PRCAMEN",
          close: close({
            expected: 3598, counted: 3598, difference: 0, toOwner: 0, toBank: 0, keptInDrawer: 3598, shortReason: "",
            sale: { cash: 3598, card: 1138, upi: 14092, total: 18828 },
            saleReturn: { amount: 1200, count: 1 },
            points: { issued: 250, issuedBills: 3, redeemed: 1100, redeemedBills: 2, redeemedValue: 1100 },
          }),
          sales: { total: 18828, bills: 7 },
        },
      ],
    });
    expect(msg.split("3,598").length - 1).toBe(1);
    expect(msg).not.toContain("Expected cash");
    expect(msg).not.toContain("To owner");
    expect(msg).not.toContain("Bank deposit");
    expect(msg).toContain("Cash counted OK");
    expect(msg).toContain("All cash left in drawer");
    expect(msg).toContain(slipRow("Points issued", "250 (3)"));
    expect(msg).toContain(slipRow("Points redeemed", "1,100 (2)"));
    expect(msg).not.toContain("Redeem value");
    expect(msg).toContain(slipRow("Sale return", "1,200 (1)"));
  });

  it("one shop: no all-shops totals", () => {
    const msg = buildOwnerDayCloseMessage({ date: "2026-12-02", shops: [{ name: "PRCM", close: close(), sales: null }] });
    expect(msg).not.toContain("ALL SHOPS");
    expect(msg).not.toContain("Sale return"); // none that day: no line
  });

  it("slip helpers", () => {
    expect(slipRow("Sales", "1,000")).toHaveLength(SLIP_WIDTH);
    expect(slipRow("A very long shop name that will not fit", "CLOSED 10:05 PM")).toHaveLength(SLIP_WIDTH);
    const wrapped = wrapSlip("Reason: the cashier gave change twice to one customer by mistake");
    expect(wrapped.length).toBeGreaterThan(1);
    for (const l of wrapped) expect(l.length).toBeLessThanOrEqual(SLIP_WIDTH);
    expect(wrapped[1].startsWith(" ")).toBe(true);
    expect(closedByLabel("NARAYAN")).toBe("NARAYAN");
  });
});

describe("day close to owner: number and sending shop", () => {
  it("owner number: this shop's, else the next shop that has one", () => {
    expect(ownerPhoneDigits("+91 98200 11122")).toBe("919820011122");
    expect(ownerPhoneDigits("12345")).toBeNull();
    const rows = [
      { organization_id: "a", owner_phone: "" },
      { organization_id: "b", owner_phone: "98200 11122" },
    ];
    expect(pickOwnerPhone(rows, ["a", "b"])).toEqual({ phone: "9820011122", shopId: "b" });
    expect(pickOwnerPhone(rows, ["a"])).toBeNull();
  });

  it("sender: this shop on Ezzy ERP WhatsApp, else a linked shop, else any on it", () => {
    const row = (id: string, provider: string, active = true, status: string | null = "connected") => ({
      organization_id: id,
      send_provider: provider,
      is_active: active,
      builtin_status: status,
    });
    expect(pickDayCloseSender([row("a", "builtin", true, "disconnected"), row("b", "builtin")], ["a", "b"])).toBe("a");
    expect(pickDayCloseSender([row("a", "wappconnect"), row("b", "builtin", true, "disconnected"), row("c", "builtin")], ["a", "b", "c"])).toBe("c");
    expect(pickDayCloseSender([row("b", "builtin", true, "disconnected")], ["a", "b"])).toBe("b");
    expect(pickDayCloseSender([row("a", "builtin", false), row("b", "existing")], ["a", "b"])).toBeNull();
  });
});
