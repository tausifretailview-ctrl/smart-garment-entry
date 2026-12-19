import { describe, expect, it } from "vitest";
import { buildPickListWhatsAppMessage, cleanPickListPhone, sortPickListGroups } from "./pickListWhatsApp";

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

  it("shows the last used group first, then admin groups, then by name", () => {
    const g = sortPickListGroups(
      [
        { id: "1@g.us", name: "Zeta", isAdmin: false },
        { id: "2@g.us", name: "Beta", isAdmin: true },
        { id: "3@g.us", name: "Alpha", isAdmin: false },
        { id: "4@g.us", name: "Godown staff", isAdmin: false },
      ],
      "4@g.us",
    );
    expect(g.map((x) => x.name)).toEqual(["Godown staff", "Beta", "Alpha", "Zeta"]);
  });
});
