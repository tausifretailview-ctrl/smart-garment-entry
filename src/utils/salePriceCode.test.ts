import { describe, expect, it } from "vitest";
import {
  encodeSalePriceCode,
  labelSalePriceText,
  resolveSalePriceCodeAlphabet,
  resolveSalePriceCodeEnabled,
  withSalePriceCode,
} from "./salePriceCode";
import { getLabelFieldRawContent, isLabelFieldDataEmpty } from "./labelDesignerPlaceholders";
import { mergePRNTemplate } from "./prnTemplateParser";
import type { LabelItem } from "@/types/labelTypes";

describe("sale price code on labels", () => {
  it("is off unless the shop turns it on", () => {
    expect(resolveSalePriceCodeEnabled(undefined)).toBe(false);
    expect(resolveSalePriceCodeEnabled({ sale_price_code_on_labels: true })).toBe(true);
  });

  it("uses own letters, else the purchase code letters", () => {
    expect(resolveSalePriceCodeAlphabet({ sale_price_code_alphabet: "SONIBRPXDT" })).toBe("SONIBRPXDT");
    expect(
      resolveSalePriceCodeAlphabet({ sale_price_code_alphabet: "", purchase_code_alphabet: "MAKEPROFIT" }),
    ).toBe("MAKEPROFIT");
    // Repeated letter is not valid: falls back.
    expect(
      resolveSalePriceCodeAlphabet({ sale_price_code_alphabet: "SONIBRPRDT", purchase_code_alphabet: "MAKEPROFIT" }),
    ).toBe("MAKEPROFIT");
  });

  it("encodes letters only, no month / year", () => {
    expect(encodeSalePriceCode(350, "SONIBRPXDT")).toBe("IRS");
    expect(encodeSalePriceCode(1299.5, "SONIBRPXDT")).toBe("ONTT");
    expect(encodeSalePriceCode(0, "SONIBRPXDT")).toBe("");
  });

  it("adds and removes the code on label rows", () => {
    const rows = [{ sale_price: 350 }, { sale_price: 0 }];
    const on = withSalePriceCode(rows, { enabled: true, alphabet: "SONIBRPXDT" });
    expect(on.map((r) => r.sale_price_code)).toEqual(["IRS", ""]);
    expect(labelSalePriceText(on[0])).toBe("IRS");
    expect(labelSalePriceText(on[1])).toBe("");
    const off = withSalePriceCode(on, { enabled: false, alphabet: "SONIBRPXDT" });
    expect(off[0]).not.toHaveProperty("sale_price_code");
    expect(labelSalePriceText(off[0])).toBe("Rs.350");
  });

  it("label designer and PRN print the code, never the rate", () => {
    const item = { product_name: "TEE", brand: "", category: "", color: "", style: "", size: "M", sale_price: 350, sale_price_code: "IRS", barcode: "1", bill_number: "" } as LabelItem;
    expect(getLabelFieldRawContent("price", item)).toBe("IRS");
    expect(isLabelFieldDataEmpty("price", item)).toBe(false);
    expect(mergePRNTemplate("P={PRICE} S={SALEPRICE}", { salePrice: 350, salePriceCode: "IRS" })).toBe("P=IRS S=IRS");
  });
});

describe("Sale Code label field", () => {
  it("prints the letters, blank when the setting is off", () => {
    const base = { product_name: "TEE", brand: "", category: "", color: "", style: "", size: "M", sale_price: 350, barcode: "1", bill_number: "" } as LabelItem;
    expect(getLabelFieldRawContent("saleCode", { ...base, sale_price_code: "IRS" })).toBe("IRS");
    expect(getLabelFieldRawContent("saleCode", base)).toBe("");
    expect(isLabelFieldDataEmpty("saleCode", base)).toBe(true);
    expect(mergePRNTemplate("C={SALECODE}", { salePriceCode: "IRS" })).toBe("C=IRS");
  });
});
