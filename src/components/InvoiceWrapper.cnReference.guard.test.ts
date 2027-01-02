import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const wrapper = readFileSync(resolve(process.cwd(), "src/components/InvoiceWrapper.tsx"), "utf8");

describe("Sale Return print: credit note reference on full-page formats", () => {
  it("puts the reference in the Note for formats that print a Note box", () => {
    expect(wrapper).toContain("TEMPLATES_CN_REFERENCE_IN_NOTE");
    expect(wrapper).toMatch(/TEMPLATES_CN_REFERENCE_IN_NOTE = new Set\(\[[^\]]*'modern-wholesale'/);
  });

  it("does not draw the strip above the sheet when the Note holds it (blank first page)", () => {
    expect(wrapper).toContain("!cnReferenceInNote && props.creditNoteReference?.trim()");
  });
});
