import { describe, expect, it } from "vitest";
import {
  ZARI_DEFAULT_ACCENT,
  chosenAccent,
  storeAccentToSave,
  storeBrandColor,
  streetBrandPalette,
  zariAccent,
  zariBandWords,
  zariMapsUrl,
  zariMix,
  zariOnAccent,
  zariPalette,
  zariShade,
  zariTagline,
  zariTrustItems,
  zariWordmark,
} from "./zariTheme";

describe("Zari theme colours", () => {
  it("uses the shop's accent colour once the shop has chosen one", () => {
    expect(zariAccent("#0F766E")).toBe("#0f766e");
    expect(zariAccent(" #7C3AED ")).toBe("#7c3aed");
  });

  it("falls back to the theme's rose for no colour, a bad value, or a colour nobody chose", () => {
    expect(zariAccent(null)).toBe(ZARI_DEFAULT_ACCENT);
    expect(zariAccent("")).toBe(ZARI_DEFAULT_ACCENT);
    expect(zariAccent("red")).toBe(ZARI_DEFAULT_ACCENT);
    expect(zariAccent("#abc")).toBe(ZARI_DEFAULT_ACCENT);
    // Starting value of the colour box in Website → Shop profile, and the store's fallback gold.
    expect(zariAccent("#2563EB")).toBe(ZARI_DEFAULT_ACCENT);
    expect(zariAccent("#E2A33B")).toBe(ZARI_DEFAULT_ACCENT);
  });

  it("darkens a colour towards black", () => {
    expect(zariShade("#ffffff", 0.5)).toBe("#808080");
    expect(zariShade("#b3124f", 0)).toBe("#b3124f");
    expect(zariShade("#b3124f", 1)).toBe("#000000");
    expect(zariShade("nope", 0.5)).toBe("nope");
  });

  it("puts white text on a dark accent and dark text on a light one", () => {
    expect(zariOnAccent("#b3124f")).toBe("#ffffff");
    expect(zariOnAccent("#111827")).toBe("#ffffff");
    expect(zariOnAccent("#fde047")).toBe("#2b1a20");
    expect(zariOnAccent("#f9a8d4")).toBe("#2b1a20");
  });

  it("blends two colours by share", () => {
    expect(zariMix("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(zariMix("#b3124f", "#ffffff", 1)).toBe("#b3124f");
    expect(zariMix("#b3124f", "#ffffff", 0)).toBe("#ffffff");
    expect(zariMix("bad", "#ffffff", 0.5)).toBe("bad");
  });

  it("derives a pale wash and a dark band colour from the accent", () => {
    const p = zariPalette("#0f766e");
    const sum = (hex: string) => [1, 3, 5].reduce((n, i) => n + parseInt(hex.slice(i, i + 2), 16), 0);
    expect(sum(p.tint)).toBeGreaterThan(700);
    expect(sum(p.night)).toBeLessThan(200);
  });

  it("gives a darker accent that can be read as text on white", () => {
    const rose = zariPalette(null);
    expect(rose.accent).toBe(ZARI_DEFAULT_ACCENT);
    expect(rose.onAccent).toBe("#ffffff");
    expect(rose.deep).not.toBe(rose.accent);
    // A pale yellow accent: its text shade must still be dark.
    const yellow = zariPalette("#fde047");
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(yellow.deep.slice(i, i + 2), 16));
    expect(r + g + b).toBeLessThan(330);
  });
});

describe("Zari theme wording", () => {
  it("shows a name typed in capitals in title case, keeping short initials", () => {
    expect(zariWordmark("QASANI")).toBe("Qasani");
    expect(zariWordmark("KS FOOTWEAR")).toBe("KS Footwear");
    expect(zariWordmark("THE ROYAL HUB")).toBe("The Royal Hub");
    expect(zariWordmark("A.K. TEXTILES")).toBe("A.K. Textiles");
    expect(zariWordmark("WHATSINLICHIS DESIGNER STUDIO LLP")).toBe("Whatsinlichis Designer Studio LLP");
    expect(zariWordmark("RK FASHION PVT. LTD.")).toBe("RK Fashion PVT. LTD.");
  });

  it("leaves a mixed-case name as the shop typed it", () => {
    expect(zariWordmark("Ella'Noor")).toBe("Ella'Noor");
    expect(zariWordmark("  Meera   Boutique ")).toBe("Meera Boutique");
    expect(zariWordmark("")).toBe("");
    expect(zariWordmark(null)).toBe("");
  });

  it("leaves the PIN code out of the town line under the shop name", () => {
    expect(zariTagline("Surat · Gujarat 395002")).toBe("Surat · Gujarat");
    expect(zariTagline("Dera Bassi · Punjab - 140201")).toBe("Dera Bassi · Punjab");
    expect(zariTagline("395002")).toBeNull();
    expect(zariTagline(null)).toBeNull();
  });

  it("promises only what the shop has set up, four at most", () => {
    expect(zariTrustItems({ upi: false, whatsapp: false, location: null }).map((i) => i.icon)).toEqual(["live", "spark"]);
    expect(zariTrustItems({ upi: true, whatsapp: true, location: "Surat · Gujarat" }).map((i) => i.icon)).toEqual([
      "live",
      "upi",
      "chat",
      "pin",
    ]);
    expect(zariTrustItems({ upi: true, whatsapp: false, location: "Surat" })[2]).toMatchObject({ icon: "pin", sub: "Surat" });
  });

  it("builds a map link from the address", () => {
    expect(zariMapsUrl("12 MG Road,\n Surat")).toBe("https://www.google.com/maps/search/?api=1&query=12%20MG%20Road%2C%20Surat");
    expect(zariMapsUrl("  ")).toBeNull();
    expect(zariMapsUrl(null)).toBeNull();
  });

  it("fills the running band from the menu, or from the shop name when the menu is short", () => {
    expect(zariBandWords(["Sarees", "Kurtis", "sarees", " Lehengas "], "Meera")).toEqual(["Sarees", "Kurtis", "Lehengas"]);
    expect(zariBandWords(["Sarees"], "Meera")).toEqual(["Meera", "New arrivals", "Sarees", "Shop the collection"]);
    expect(zariBandWords([], "")).toEqual([]);
  });
});

describe("store colour from the accent or the logo", () => {
  it("uses the accent the shop picked before the logo colour", () => {
    expect(storeBrandColor("#0F766E", "#d6246e")).toBe("#0f766e");
  });

  it("uses the logo colour when no accent was picked", () => {
    expect(storeBrandColor(null, "#D6246E")).toBe("#d6246e");
    expect(storeBrandColor("#2563EB", "#d6246e")).toBe("#d6246e");
    expect(storeBrandColor("#e2a33b", "#d6246e")).toBe("#d6246e");
  });

  it("is nothing without an accent or a usable logo colour", () => {
    expect(storeBrandColor(null, null)).toBeNull();
    expect(storeBrandColor("", "pink")).toBeNull();
    expect(chosenAccent("#2563eb")).toBeNull();
    expect(chosenAccent("#111111")).toBe("#111111");
  });

  it("gives Zari the logo colour instead of its rose", () => {
    expect(zariPalette(null, "#1e50c8").accent).toBe("#1e50c8");
    expect(zariPalette(null, null).accent).toBe(ZARI_DEFAULT_ACCENT);
  });

  it("leaves Street black and white for a shop with no colour", () => {
    expect(streetBrandPalette(null, null)).toBeNull();
    expect(streetBrandPalette("#2563eb", undefined)).toBeNull();
  });

  it("gives Street readable colours from a logo", () => {
    const pink = streetBrandPalette(null, "#d6246e");
    expect(pink?.accent).toBe("#d6246e");
    expect(pink?.onAccent).toBe("#ffffff");
    // A pale gold logo: the bar colour is darkened until white text can be read on it.
    const gold = streetBrandPalette(null, "#e8c860");
    expect(gold?.deep).not.toBe("#e8c860");
    expect(gold?.onAccent).toBe("#2b1a20");
  });
});

describe("accent colour saved from Website → Store profile", () => {
  it("saves the colour picked by hand", () => {
    expect(storeAccentToSave(false, "#0F766E", null)).toBe("#0F766E");
  });

  it("clears a picked colour when the shop switches to the logo colour", () => {
    expect(storeAccentToSave(true, "#0f766e", "#0f766e")).toBeNull();
    expect(storeAccentToSave(true, "#0f766e", null)).toBeNull();
  });

  it("leaves an untouched starting colour alone, so a Classic store keeps its look", () => {
    expect(storeAccentToSave(true, "#2563EB", "#2563EB")).toBe("#2563EB");
  });

  it("makes a hand-picked starting blue count as picked", () => {
    const saved = storeAccentToSave(false, "#2563EB", null);
    expect(saved).toBe("#2563ec");
    expect(chosenAccent(saved)).toBe("#2563ec");
  });

  it("keeps what was stored when the typed colour is not a colour", () => {
    expect(storeAccentToSave(false, "blue", "#0f766e")).toBe("#0f766e");
    expect(storeAccentToSave(false, "", null)).toBeNull();
  });
});
