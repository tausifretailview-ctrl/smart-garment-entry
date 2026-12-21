import { describe, expect, it } from "vitest";
import { missingSettingsFallback } from "./invoiceMissingSettings";

describe("missingSettingsFallback", () => {
  it("prints the shop's own name when the shop has no settings row", () => {
    expect(missingSettingsFallback(" SALEEM BRIDAL ").business_name).toBe("SALEEM BRIDAL");
  });

  it("is never empty-handed so the bill leaves the Loading state", () => {
    const s = missingSettingsFallback(undefined);
    expect(s).toBeTruthy();
    expect(s.sale_settings).toEqual({});
  });
});
