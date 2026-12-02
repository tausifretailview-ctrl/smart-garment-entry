import { describe, expect, it } from "vitest";
import { checkBarcodeScan, code128ModuleCount, minBarcodeHeightMm, planBarcodeModules } from "./barcodeModulePlan";
import { generateTSPLLabelFromTemplate, type TSPLTemplateConfig } from "./tsplGenerator";

describe("Code 128 width and the designer's scan check (Dec 2026, small labels)", () => {
  it("counts the real modules: digits go in pairs", () => {
    expect(code128ModuleCount("420003514")).toBe(101);
    expect(code128ModuleCount("8901234567890")).toBeGreaterThan(101);
    expect(code128ModuleCount("")).toBe(0);
  });

  it("a chosen 1-dot bar stays 1 dot", () => {
    expect(planBarcodeModules({ modules: 101, slotWidthMm: 30, desiredDots: 1 })).toMatchObject({ dots: 1, quiet: 10 });
    expect(planBarcodeModules({ modules: 101, slotWidthMm: 46, desiredDots: 3 })).toMatchObject({ dots: 3, quiet: 10 });
  });

  it("minimum height: 4 mm, or 15% of the barcode's width", () => {
    expect(minBarcodeHeightMm(20)).toBe(4);
    expect(minBarcodeHeightMm(40)).toBe(6);
  });

  it("fine slot: no problems", () => {
    const c = checkBarcodeScan({ code: "420003514", slotWidthMm: 34, slotHeightMm: 7 });
    expect(c.problems).toEqual([]);
    expect(c.plan).toMatchObject({ dots: 2, fits: true });
  });

  it("narrow, short or too long: says what is wrong", () => {
    expect(checkBarcodeScan({ code: "420003514", slotWidthMm: 26, slotHeightMm: 7 }).problems.join(" ")).toMatch(/blank space/);
    expect(checkBarcodeScan({ code: "420003514", slotWidthMm: 20, slotHeightMm: 7 }).problems.join(" ")).toMatch(/1 printer dot/);
    expect(checkBarcodeScan({ code: "420003514", slotWidthMm: 34, slotHeightMm: 3 }).problems.join(" ")).toMatch(/3\.0 mm tall/);
    expect(checkBarcodeScan({ code: "420003514", slotWidthMm: 10, slotHeightMm: 7 }).problems.join(" ")).toMatch(/too long/);
  });
});

describe("TSPL direct print: real width, whole dots, quiet zone", () => {
  const field = (extra: Partial<TSPLTemplateConfig["barcode"]> = {}) => ({ show: false, fontSize: 8, bold: false, ...extra });
  const template = (barcode: TSPLTemplateConfig["barcode"]): TSPLTemplateConfig => ({
    brand: field(), productName: field(), color: field(), style: field(), size: field(), price: field(), mrp: field(),
    barcode, barcodeText: field(), billNumber: field(), supplierCode: field(), purchaseCode: field(),
    fieldOrder: ["barcode"], barcodeHeight: 30, barcodeWidth: 2,
  });
  const barcodeLine = (tspl: string) => {
    const m = tspl.split("\n").find((l) => l.startsWith("BARCODE "))!.match(/^BARCODE (\d+),\d+,"128",\d+,\d,0,(\d+),(\d+),/)!;
    return { x: Number(m[1]), narrow: Number(m[2]) };
  };

  it("centred on a 38 mm label: centred on the real 101-module width (was ~5 mm left)", () => {
    const tspl = generateTSPLLabelFromTemplate({ width: 38, height: 25, gap: 2 }, template(field({ show: true, x: 0, y: 8 })), { barcode: "420003514" });
    const { x, narrow } = barcodeLine(tspl);
    expect(narrow).toBe(2);
    const labelDots = Math.round(38 * 203 / 25.4);
    expect(Math.abs(x + (101 * narrow) / 2 - labelDots / 2)).toBeLessThanOrEqual(1);
  });

  it("left-aligned in a 30 mm space: starts after the quiet zone, ends inside the space", () => {
    const tspl = generateTSPLLabelFromTemplate(
      { width: 38, height: 25, gap: 2 },
      template(field({ show: true, x: 4, y: 8, width: 30, textAlign: "left" })),
      { barcode: "420003514" },
    );
    const { x, narrow } = barcodeLine(tspl);
    const start = Math.round(4 * 203 / 25.4);
    expect(narrow).toBe(2);
    expect(x - start).toBeGreaterThanOrEqual(6 * narrow);
    expect(x + 101 * narrow).toBeLessThanOrEqual(start + Math.round(30 * 203 / 25.4));
  });

  it("a space too narrow for the chosen 3-dot bars: thinner bars that fit", () => {
    const t = template(field({ show: true, x: 4, y: 8, width: 30, textAlign: "left" }));
    t.barcodeWidth = 3;
    const { narrow } = barcodeLine(generateTSPLLabelFromTemplate({ width: 38, height: 25, gap: 2 }, t, { barcode: "420003514" }));
    expect(narrow).toBe(2);
  });
});
