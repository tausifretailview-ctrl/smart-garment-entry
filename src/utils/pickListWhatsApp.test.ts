import { describe, expect, it } from "vitest";
import { buildPickListWhatsAppMessage, cleanPickListPhone } from "./pickListWhatsApp";

/** Sale Order → Print Available Stock → Send on WhatsApp (to staff or any number), Dec 2026. */
describe("pick list WhatsApp send", () => {
  it("accepts 10-digit, 0-prefixed and +country numbers, refuses short ones", () => {
    expect(cleanPickListPhone("98765 43210")).toBe("9876543210");
    expect(cleanPickListPhone("09876543210")).toBe("9876543210");
    expect(cleanPickListPhone("+971 50 123 4567")).toBe("+971501234567");
    expect(cleanPickListPhone("12345")).toBe("");
  });

  it("names the order, party and pieces in the message", () => {
    const m = buildPickListWhatsAppMessage({
      businessName: "JINDAL TRADING COMPANY",
      orderNumber: "SO/26-27/24",
      customerName: "NEW POTE FOOTWEAR",
      orderedPcs: 34,
    });
    expect(m).toContain("Order No: SO/26-27/24");
    expect(m).toContain("Party: NEW POTE FOOTWEAR");
    expect(m).toContain("Ordered: 34 pcs");
    expect(m).toContain("- JINDAL TRADING COMPANY");
    expect(m).not.toContain("Party: \n");
    expect(buildPickListWhatsAppMessage({ businessName: "", orderNumber: "X", orderedPcs: 1 })).not.toContain("Party");
  });
});
