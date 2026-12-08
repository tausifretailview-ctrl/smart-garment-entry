import { describe, expect, it } from "vitest";
import { isNoSizeWord, labelSizeText } from "./labelSizeText";
import type { LabelItem } from "@/types/labelTypes";
import { getLabelFieldRawContent, isLabelFieldDataEmpty } from "@/utils/labelDesignerPlaceholders";
import { generatePrecisionProTSCLabel } from "@/utils/labels/precisionProTSPL";

describe("labelSizeText: None / Free size are not printed on labels", () => {
  it("hides None and Free size in any case", () => {
    for (const s of ["None", "NONE", " none ", "Free Size", "FREE SIZE", "free  size", "FreeSize", "FREE", "free-size", "Free_Size"]) {
      expect(labelSizeText(s), s).toBe("");
      expect(isNoSizeWord(s), s).toBe(true);
    }
  });
  it("keeps real sizes", () => {
    for (const s of ["M", "XL", "32", "6/4", "FS 2", "Freedom"]) expect(labelSizeText(s)).toBe(s);
  });
  it("blank stays blank", () => {
    expect(labelSizeText(undefined)).toBe("");
    expect(labelSizeText(null)).toBe("");
    expect(labelSizeText("")).toBe("");
  });
});

describe("labels: a size of None / Free size is not printed", () => {
  const item = (size: string) => ({ product_name: "NUTRI CHOP PEARL", size, sale_price: 1760, mrp: 2200, barcode: "760001333", qty: 1 }) as unknown as LabelItem;
  it("designer field is blank and counts as empty (hidden)", () => {
    expect(getLabelFieldRawContent("size", item("None"))).toBe("");
    expect(isLabelFieldDataEmpty("size", item("None"))).toBe(true);
    expect(isLabelFieldDataEmpty("size", item("Free Size"))).toBe(true);
    expect(getLabelFieldRawContent("size", item("XL"))).toBe("XL");
  });
  it("thermal TSPL label leaves the word out", () => {
    const base = { businessName: "SHREEJI", barcode: "760001333", productName: "NUTRI CHOP", style: "", brand: "WONDERCHEF", color: "", salePrice: 1760, mrp: 2200 };
    expect(generatePrecisionProTSCLabel({ ...base, size: "None" }).toUpperCase()).not.toContain("NONE");
    expect(generatePrecisionProTSCLabel({ ...base, size: "FREE SIZE" })).not.toContain("FREE SIZE");
    expect(generatePrecisionProTSCLabel({ ...base, size: "XL" })).toContain("XL");
  });
});
