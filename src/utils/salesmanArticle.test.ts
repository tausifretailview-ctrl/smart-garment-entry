import { describe, expect, it } from "vitest";
import { articleKeyOf, articleNameOf, articleNamePrefixPattern } from "./salesmanArticle";

describe("Field Sales article of a product", () => {
  it("each size saved as its own product: the article is the name without size, colour and bracketed MRP", () => {
    expect(articleNameOf("1990 (2945) 8 BROWN", ["8"], ["BROWN"])).toBe("1990");
    expect(articleNameOf("1990 (2845) 10 TAN", ["10"], ["TAN"])).toBe("1990");
    expect(articleNameOf("1490 (3095) 6 DARK BROWN", ["6"], ["DARK BROWN", "BROWN"])).toBe("1490");
    expect(articleNameOf("RC-5001-RED-42", ["42"], ["RED"])).toBe("RC-5001");
  });

  it("names that carry no size stay as they are; only a colour word in the name drops out", () => {
    expect(articleNameOf("COTTON SHIRT", ["S", "M", "L"], ["BLUE"])).toBe("COTTON SHIRT");
    expect(articleNameOf("SHIRT BLUE", ["M"], ["BLUE"])).toBe("SHIRT");
    // A size or colour inside another word is not touched.
    expect(articleNameOf("FL2067 SLIM", ["7"], ["SL"])).toBe("FL2067 SLIM");
  });

  it("never empty: a name made only of size and colour stays whole", () => {
    expect(articleNameOf("8 BROWN", ["8"], ["BROWN"])).toBe("8 BROWN");
  });

  it("same brand, category and article (any case / spacing) is one key; another brand is not", () => {
    expect(articleKeyOf("1990", "RED CHIEF", "GENT'S SHOE MOC")).toBe(articleKeyOf("1990 ", "red  chief", "gent's shoe moc"));
    expect(articleKeyOf("1990", "RED CHIEF", "X")).not.toBe(articleKeyOf("1990", "BATA", "X"));
  });

  it("prefix search text escapes % and _", () => {
    expect(articleNamePrefixPattern("1990")).toBe("1990%");
    expect(articleNamePrefixPattern("50%_OFF")).toBe("50\\%\\_OFF%");
  });
});

describe("sameProductName", () => {
  it("ignores capitals and extra spaces", async () => {
    const { sameProductName } = await import("./salesmanArticle");
    expect([sameProductName("959 "), sameProductName(" 959"), sameProductName("Rc  851"), sameProductName(null)]).toEqual(["959", "959", "RC 851", ""]);
  });
});
