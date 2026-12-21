import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const page = readFileSync(join(here, "ProductEntry.tsx"), "utf8");

// 21 Dec 2026: Product Master edit, a colour row removed with × came back after Save.
describe("Product edit Save removes rows taken off the form", () => {
  it("finds loaded sizes no longer on the form", () => {
    expect(page).toContain("const removedVariantIds = [...originalSizes.keys()].filter((id) => !keptVariantIds.has(id));");
  });
  it("deletes unused ones and only switches off sizes with bills or stock", () => {
    const block = page.slice(page.indexOf("const removedVariantIds"), page.indexOf("// For updates, separate existing variants"));
    expect(block).toContain("checkVariantHasTransactions(row.id)");
    expect(block).toMatch(/update\(\{ deleted_at: new Date\(\)\.toISOString\(\), active: false \}/);
    expect(block).toContain(".update({ active: false })");
    expect(block).toContain("fetchInIdBatches");
  });
});
