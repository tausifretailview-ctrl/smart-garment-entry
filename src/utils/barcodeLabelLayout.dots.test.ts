// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { applyJsBarcodeToElement, planBarcodeModules } from "./barcodeLabelLayout";

// Precision Pro 3-up small labels needed 5–6 scans (Dec 2026): no quiet zone and bars of
// fractional printer dots. 203 dpi: one dot = 0.125 mm.
describe("barcode bars in whole printer dots, with a quiet zone", () => {
  it("9-digit code (101 modules) on a 30 mm slot: 2-dot bars, 9 modules blank each side", () => {
    const p = planBarcodeModules({ modules: 101, slotWidthMm: 30, lineWidthPx: 1.5 });
    expect(p).toMatchObject({ dots: 2, quiet: 9, fits: true });
    expect(p.moduleMm).toBeCloseTo(0.25, 5);
    expect(p.widthMm).toBeCloseTo((101 + 18) * 0.25, 5);
    expect(p.widthMm).toBeLessThanOrEqual(30);
  });

  it("room for the chosen 3-dot bars: 3 dots, full 10-module quiet zone", () => {
    expect(planBarcodeModules({ modules: 101, slotWidthMm: 50, lineWidthPx: 1.5 })).toMatchObject({ dots: 3, quiet: 10 });
  });

  it("tight slot: 2-dot bars keep what quiet zone fits before going to 1 dot", () => {
    expect(planBarcodeModules({ modules: 101, slotWidthMm: 27, lineWidthPx: 1.5 })).toMatchObject({ dots: 2, quiet: 3 });
    expect(planBarcodeModules({ modules: 101, slotWidthMm: 20, lineWidthPx: 1.5 })).toMatchObject({ dots: 1, quiet: 10 });
    expect(planBarcodeModules({ modules: 101, slotWidthMm: 10, lineWidthPx: 1.5 }).fits).toBe(false);
  });

  it("300 dpi printer: whole 300-dpi dots", () => {
    const p = planBarcodeModules({ modules: 101, slotWidthMm: 30, lineWidthPx: 1.5, dpi: 300 });
    expect(Number.isInteger(p.dots)).toBe(true);
    expect(p.moduleMm).toBeCloseTo(p.dots / 12, 6);
    expect(p.widthMm).toBeLessThanOrEqual(30);
  });

  it("the label SVG: exact width in mm, quiet zone inside, crisp edges (420003514)", () => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    applyJsBarcodeToElement(svg, "420003514", 30, 6, 1.5);
    expect(svg.getAttribute("data-barcode-dots")).toBe("2");
    const quiet = Number(svg.getAttribute("data-barcode-quiet"));
    expect(quiet).toBeGreaterThanOrEqual(6);
    const [, , units, heightUnits] = (svg.getAttribute("viewBox") || "").split(" ").map(Number);
    // The viewBox has the label's real shape (print CSS may set height: auto): 6 mm / 0.25 mm.
    expect(heightUnits).toBeCloseTo(24, 3);
    expect(svg.style.height).toBe("6mm");
    // One viewBox unit per module: the code's modules plus both quiet zones.
    expect(units).toBe(101 + 2 * quiet);
    expect(parseFloat(svg.style.width)).toBeCloseTo(units * 0.25, 4);
    expect(svg.style.width.endsWith("mm")).toBe(true);
    expect(svg.getAttribute("shape-rendering")).toBe("crispEdges");
    // The first bar starts after the quiet zone, never at the label edge.
    const xs = Array.from(svg.querySelectorAll("g rect")).map(
      (r) => Number(r.getAttribute("x")) + Number(r.parentElement?.getAttribute("transform")?.match(/translate\(([\d.]+)/)?.[1] || 0),
    );
    expect(xs.length).toBeGreaterThan(0);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(quiet);
    expect(Math.max(...xs)).toBeLessThan(units - quiet);
  });
});
