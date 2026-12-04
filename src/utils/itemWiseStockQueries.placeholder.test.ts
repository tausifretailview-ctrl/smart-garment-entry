import { describe, expect, it } from "vitest";
import { sameOrgPlaceholder } from "./itemWiseStockQueries";

describe("Item Stock: rows kept while a new page / filter loads", () => {
  const prev = { rows: [{ key: "ART-A" }], totalCount: 1 };

  it("keeps the same shop's last result", () => {
    expect(sameOrgPlaceholder("org-1")(prev, { queryKey: ["item-wise-stock", "org-1", {}, 2] })).toBe(prev);
  });

  it("never shows another shop's numbers, or anything before a shop is known", () => {
    expect(sameOrgPlaceholder("org-2")(prev, { queryKey: ["item-wise-stock", "org-1", {}, 1] })).toBeUndefined();
    expect(sameOrgPlaceholder(undefined)(prev, { queryKey: ["item-wise-stock", undefined, {}, 1] })).toBeUndefined();
    expect(sameOrgPlaceholder("org-1")(undefined, undefined)).toBeUndefined();
  });
});
