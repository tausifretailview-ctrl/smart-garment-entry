import { describe, expect, it } from "vitest";
import { buildPacketLines, guessLooseLine, packetLabelCount, packetsText, packPcsOf, readPacketBarcodesEnabled } from "./packetBarcodes";

describe("packet barcodes", () => {
  it("is off unless the purchase switch is on", () => {
    expect(readPacketBarcodesEnabled(null)).toBe(false);
    expect(readPacketBarcodesEnabled({ packet_barcodes: "true" })).toBe(false);
    expect(readPacketBarcodesEnabled({ packet_barcodes: true })).toBe(true);
  });

  it("reads pieces per packet; 1 or empty is a normal line", () => {
    expect(packPcsOf({ pack_pcs: 4 })).toBe(4);
    expect(packPcsOf({ pack_pcs: "6" })).toBe(6);
    expect(packPcsOf({ pack_pcs: 1 })).toBeNull();
    expect(packPcsOf({ pack_pcs: null })).toBeNull();
    expect(packPcsOf(undefined)).toBeNull();
  });

  it("shows stock as packets", () => {
    expect(packetsText(400, 4)).toBe("100 PKT");
    expect(packetsText(402, 4)).toBe("100 PKT + 2 PCS");
    expect(packetsText(7, null)).toBe("7 PCS");
  });

  it("builds lines and totals for the window", () => {
    const r = buildPacketLines([
      { variantId: "a", packPcs: "4", packets: "100" },
      { variantId: "b", packPcs: "3", packets: "" },
      { variantId: "c", packPcs: "", packets: "" },
    ]);
    expect(r.lines).toEqual([
      { variant_id: "a", pack_pcs: 4, packets: 100 },
      { variant_id: "b", pack_pcs: 3, packets: 0 },
    ]);
    expect(r.pieces).toBe(400);
    expect(r.packets).toBe(100);
  });

  it("refuses packets without pieces per packet, or broken numbers", () => {
    expect(() => buildPacketLines([{ variantId: "a", packPcs: "", packets: "5" }])).toThrow(/pieces per packet/);
    expect(() => buildPacketLines([{ variantId: "a", packPcs: "2.5", packets: "5" }])).toThrow(/pieces per packet/);
    expect(() => buildPacketLines([{ variantId: "a", packPcs: "4", packets: "1.5" }])).toThrow(/whole number/);
  });

  it("finds the loose line", () => {
    const rows = [
      { id: "1", size: "32-38", pack_pcs: 4, stock_qty: 0 },
      { id: "2", size: "LOOSE", pack_pcs: null, stock_qty: 3000 },
    ];
    expect(guessLooseLine(rows)?.id).toBe("2");
    expect(guessLooseLine([{ id: "x", size: "FREE", pack_pcs: null, stock_qty: 10 }, rows[0]])?.id).toBe("x");
    expect(guessLooseLine([rows[0]])).toBeNull();
  });
});

describe("packetLabelCount", () => {
  it("prints one label per packet", () => {
    expect(packetLabelCount(5, 5)).toBe(1);
    expect(packetLabelCount(10, 5)).toBe(2);
    expect(packetLabelCount(7, 5)).toBe(2);
  });
  it("leaves normal lines alone", () => {
    expect(packetLabelCount(7, 0)).toBe(7);
    expect(packetLabelCount(7, 1)).toBe(7);
    expect(packetLabelCount(0, 5)).toBe(0);
  });
});
