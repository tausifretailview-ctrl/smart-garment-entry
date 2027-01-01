import { describe, expect, it } from "vitest";
import {
  BarcodeLetterSeriesSqlMissing,
  cleanBarcodeLetter,
  fetchBarcodeLetterSeries,
  isValidBarcodeLetter,
  parseLetterStart,
  saveBarcodeLetterSeries,
  toBarcodeLetterSeries,
} from "./barcodeLetterSeries";

describe("barcode letter series", () => {
  it("cleans and checks the letter", () => {
    expect(cleanBarcodeLetter(" j ")).toBe("J");
    expect(isValidBarcodeLetter("j")).toBe(true);
    expect(isValidBarcodeLetter("")).toBe(true);
    expect(isValidBarcodeLetter("JT1")).toBe(true);
    expect(isValidBarcodeLetter("1J")).toBe(false);
    expect(isValidBarcodeLetter("JINDA")).toBe(false);
    expect(isValidBarcodeLetter("J-")).toBe(false);
  });

  it("reads the start number", () => {
    expect(parseLetterStart("25,744")).toBe(25744);
    expect(parseLetterStart("")).toBeNull();
    expect(parseLetterStart("0")).toBeNull();
    expect(parseLetterStart("12a")).toBeNull();
  });

  it("maps the server answer", () => {
    const r = toBarcodeLetterSeries({
      saved_prefix: "J",
      prefix: "J",
      highest_used: "J25743",
      highest_number: 25743,
      used_count: 4,
      next_number: 25744,
      next_barcode: "J25744",
      in_common_group: false,
      can_change: true,
    });
    expect(r?.next_barcode).toBe("J25744");
    expect(r?.highest_number).toBe(25743);
    expect(toBarcodeLetterSeries(null)).toBeNull();
  });

  it("sends the letter upper case and reports missing SQL", async () => {
    const calls: Array<[string, Record<string, unknown> | undefined]> = [];
    const db = {
      rpc: async (fn: string, args?: Record<string, unknown>) => {
        calls.push([fn, args]);
        return { data: { saved_prefix: "J", next_barcode: "J30000" }, error: null };
      },
    };
    const saved = await saveBarcodeLetterSeries(db, "org", "j", 30000);
    expect(saved?.next_barcode).toBe("J30000");
    expect(calls[0]).toEqual(["set_barcode_letter_series", { p_organization_id: "org", p_prefix: "J", p_start: 30000 }]);

    const missing = { rpc: async () => ({ data: null, error: { code: "PGRST202", message: "x" } }) };
    await expect(fetchBarcodeLetterSeries(missing, "org")).rejects.toBeInstanceOf(BarcodeLetterSeriesSqlMissing);
  });
});
