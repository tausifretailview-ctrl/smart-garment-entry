// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { installNativePrint, isNativePrintActive, mediaForPrint, paperFromPageCss, printFileName, rulesForPrint } from "./nativePrint";

const flush = async (ms = 20) => new Promise((r) => setTimeout(r, ms));

describe("Android app print → PDF", () => {
  let undo: (() => void) | undefined;
  afterEach(() => {
    undo?.();
    undo = undefined;
    document.body.innerHTML = "";
  });

  it("media conditions as they apply on paper", () => {
    expect(mediaForPrint("print")).toBe("all");
    expect(mediaForPrint("only print")).toBe("all");
    expect(mediaForPrint("screen")).toBeNull();
    expect(mediaForPrint("screen and (min-width: 768px)")).toBeNull();
    expect(mediaForPrint("print and (max-width: 80mm)")).toBe("(max-width: 80mm)");
    expect(mediaForPrint("(min-width: 768px)")).toBe("(min-width: 768px)");
    expect(mediaForPrint("screen, print")).toBe("all");
    expect(mediaForPrint("not print")).toBeNull();
    expect(mediaForPrint("not screen")).toBe("all");
    expect(mediaForPrint("all")).toBe("all");
  });

  it("print rules are unwrapped, screen rules dropped, other groups kept", () => {
    const rule = (cssText: string) => ({ cssText });
    const css = rulesForPrint([
      rule(".a { color: red; }"),
      { cssText: "@media print { .p { display: block; } }", media: { mediaText: "print" }, cssRules: [rule(".p { display: block; }")] },
      { cssText: "@media screen { .s { display: block; } }", media: { mediaText: "screen" }, cssRules: [rule(".s { display: block; }")] },
      { cssText: "@media (min-width: 640px) { .w { margin: 0; } }", media: { mediaText: "(min-width: 640px)" }, cssRules: [rule(".w { margin: 0; }")] },
      {
        cssText: "@layer utilities { @media print { .u { display: none; } } }",
        cssRules: [{ cssText: "@media print { .u { display: none; } }", media: { mediaText: "print" }, cssRules: [rule(".u { display: none; }")] }],
      },
      rule("@page { size: A4; margin: 8mm; }"),
    ]);
    expect(css).toContain(".a { color: red; }");
    expect(css).toContain(".p { display: block; }");
    expect(css).not.toContain("@media print");
    expect(css).not.toContain(".s {");
    expect(css).toContain("@media (min-width: 640px){.w { margin: 0; }");
    expect(css).toContain("@layer utilities {.u { display: none; }");
    expect(css).toContain("@page { size: A4; margin: 8mm; }");
  });

  it("paper from the @page rule", () => {
    expect(paperFromPageCss("@page { size: 80mm auto; margin: 0; }")).toMatchObject({ format: "thermal", thermalPaper: "80mm", widthPx: 302, margin: "0" });
    expect(paperFromPageCss("@page { size: 58mm 200mm; }")).toMatchObject({ format: "thermal", thermalPaper: "58mm" });
    expect(paperFromPageCss("@page { size: A5; margin: 5mm 8mm; }")).toMatchObject({ format: "a5", widthPx: 559, margin: "5mm 8mm" });
    expect(paperFromPageCss("@page { size: A4 landscape; }")).toMatchObject({ format: "a4", widthPx: 1123 });
    expect(paperFromPageCss("@page { size: 210mm 297mm; }")).toMatchObject({ format: "a4", widthPx: 794 });
    expect(paperFromPageCss("@page { size: 148mm 210mm; }")).toMatchObject({ format: "a5" });
    // The last @page rule wins.
    expect(paperFromPageCss("@page { size: A4; } @page { size: 80mm auto; }")).toMatchObject({ format: "thermal" });
    // No size: a receipt is a roll, anything else A4 with a normal margin.
    expect(paperFromPageCss("@page { margin: 0; }", true)).toMatchObject({ format: "thermal", thermalPaper: "80mm" });
    expect(paperFromPageCss("")).toMatchObject({ format: "a4", widthPx: 794, margin: "10mm" });
    // A margin that is not plain lengths is not trusted.
    expect(paperFromPageCss("@page { size: A4; margin: calc(1mm + 2px); }").margin).toBe("10mm");
  });

  it("file name from the print title", () => {
    expect(printFileName("Invoice INV/26-27/12")).toBe("Invoice INV 26-27 12.pdf");
    expect(printFileName("")).toBe("Print.pdf");
  });

  it("a pop-up that is written into and printed becomes a PDF, then closes", async () => {
    const deliver = vi.fn();
    const seen: string[] = [];
    const toPdf = vi.fn(async (doc: Document) => {
      seen.push(doc.body.textContent ?? "");
      await flush(5);
      return new Blob(["%PDF"], { type: "application/pdf" });
    });
    undo = installNativePrint(window, { deliver, toPdf });
    expect(isNativePrintActive()).toBe(true);

    const w = window.open("", "_blank")!;
    expect(w).toBeTruthy();
    w.document.write("<html><head><title>Stock Report</title></head><body><p>ROW ONE</p></body></html>");
    w.document.close();
    w.focus();
    w.print();
    w.close(); // pages close right away; the PDF must still be made
    expect(w.closed).toBe(false);
    await vi.waitFor(() => expect(deliver).toHaveBeenCalledTimes(1), { timeout: 5000 });
    expect(toPdf).toHaveBeenCalledTimes(1);
    expect(seen[0]).toContain("ROW ONE");
    await flush();
    expect(deliver.mock.calls[0][1]).toBe("Stock Report.pdf");
    expect(w.closed).toBe(true);
    expect(document.querySelector("iframe[data-native-print]")).toBeNull();
  });

  it("window.print() prints a copy of the page without the app's bars and scripts", async () => {
    const deliver = vi.fn();
    const seen: string[] = [];
    const toPdf = vi.fn(async (doc: Document) => {
      seen.push(doc.body.innerHTML);
      return new Blob(["%PDF"], { type: "application/pdf" });
    });
    undo = installNativePrint(window, { deliver, toPdf });
    document.title = "Ledger";
    document.body.innerHTML = `<nav>BOTTOM BAR</nav><main><h1>Ledger of Asha</h1><input id="q" /></main><script>window.__ran = true</script>`;
    (document.getElementById("q") as HTMLInputElement).value = "typed";
    window.print();
    await vi.waitFor(() => expect(deliver).toHaveBeenCalledTimes(1), { timeout: 5000 });
    await flush();
    expect(toPdf).toHaveBeenCalledTimes(1);
    expect(seen[0]).toContain("Ledger of Asha");
    expect(seen[0]).toContain('value="typed"');
    expect(seen[0]).not.toContain("BOTTOM BAR");
    expect(seen[0]).not.toContain("__ran");
    expect(deliver.mock.calls[0][1]).toBe("Ledger.pdf");
    expect(document.querySelector("iframe[data-native-print]")).toBeNull();
  });

  it("an ordinary link still opens the usual way; uninstall puts everything back", () => {
    const original = vi.fn(() => null);
    window.open = original as unknown as typeof window.open;
    const print = window.print;
    undo = installNativePrint(window, { deliver: vi.fn(), toPdf: vi.fn() });
    window.open("https://wa.me/919999999999", "_blank");
    expect(original).toHaveBeenCalledWith("https://wa.me/919999999999", "_blank", undefined);
    undo();
    undo = undefined;
    expect(window.open).toBe(original);
    expect(window.print).toBe(print);
    expect(isNativePrintActive()).toBe(false);
  });
});
