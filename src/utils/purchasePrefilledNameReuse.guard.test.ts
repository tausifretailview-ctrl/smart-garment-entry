import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const dialog = readFileSync(join(here, "../components/ProductEntryDialog.tsx"), "utf8");

// JINDAL, 21 Dec 2026: Add New Product opened with the last name (TIGER) filled in.
// FLINT Beige sizes with own barcodes were saved and silently added to TIGER.
describe("Purchase Add New Product: carried-over name + new colour", () => {
  it("asks before adding a new colour to the pre-filled product", () => {
    const gate = dialog.slice(dialog.indexOf("const targetId = reuseId || pickPreferredSameNameProduct"));
    expect(gate).toContain("!productNameTouchedRef.current");
    expect(gate).toContain("coloursMissingOnProduct(targetId)");
    expect(gate.indexOf("setPrefilledNameReuse(")).toBeLessThan(gate.indexOf("useExistingProductForTypedSizes(targetId)"));
  });

  it("typing or picking a name marks it as the user's own", () => {
    expect(dialog).toMatch(/onChange=\{\(product_name\) => \{\s*productNameTouchedRef\.current = true;/);
    expect(dialog).toMatch(/onOptionPicked=\{\(picked\) => \{\s*productNameTouchedRef\.current = true;/);
  });

  it("selects the carried-over name on open so typing replaces it", () => {
    expect(dialog).toContain("if (!draft && input?.value) input.select();");
  });
});
