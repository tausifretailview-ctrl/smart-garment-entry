import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { colorKey, findCardForGuess, importNameGuesses, normalizeName } from "./productColorImages";

const card = (product_name: string, color: string, style: string | null = null) => ({ product_name, color, style });

describe("colour photos: import names", () => {
  it("normalises file names", () => {
    expect(normalizeName("rc_5001-Brown (1).JPG")).toBe("RC 5001 BROWN 1");
    expect(colorKey("p1", " Navy Blue ")).toBe("p1|navy blue");
  });

  it("reads the last 1–3 words as the colour, then the whole name; drops a copy number", () => {
    expect(importNameGuesses("RC 5001 NAVY BLUE (2).jpg")).toEqual([
      { article: "RC 5001 NAVY", color: "BLUE" },
      { article: "RC 5001", color: "NAVY BLUE" },
      { article: "RC", color: "5001 NAVY BLUE" },
      { article: "RC 5001 NAVY BLUE", color: "" },
    ]);
  });

  it("matches article (name or style) and colour, spaces and case ignored", () => {
    const cards = [card("RC 5001", "BROWN"), card("RC 5001", "BLACK"), card("MR50", "TAN", "AW-50"), card("KURTI 9", "")];
    expect(findCardForGuess(cards, { article: "RC5001", color: "brown" })).toBe(cards[0]);
    expect(findCardForGuess(cards, { article: "AW 50", color: "TAN" })).toBe(cards[2]);
    expect(findCardForGuess(cards, { article: "RC 5001", color: "RED" })).toBeNull();
    // No colour in the file name: only an article with one colour.
    expect(findCardForGuess(cards, { article: "RC 5001", color: "" })).toBeNull();
    expect(findCardForGuess(cards, { article: "MR50", color: "" })).toBe(cards[2]);
    expect(findCardForGuess(cards, { article: "KURTI 9", color: "" })).toBe(cards[3]);
  });
});

describe("colour photo filters", () => {
  it("sends the filters; before SQL 78 retries without them", async () => {
    const calls: Array<Record<string, unknown>> = [];
    const { supabase } = await import("@/integrations/supabase/client");
    const { fetchColorCards, colorCardFiltersAvailable, resetColorCardFiltersForTests } = await import("./productColorImages");
    resetColorCardFiltersForTests();
    const spy = vi.spyOn(supabase, "rpc").mockImplementation(((_fn: string, args: Record<string, unknown>) => {
      calls.push(args);
      return Promise.resolve(
        "p_brand" in args
          ? { data: null, error: { code: "PGRST202", message: "Could not find the function" } }
          : { data: [{ product_id: "p1", product_name: "MR50", color: "TAN", total_count: 1, all_count: 1, with_photo_count: 0 }], error: null },
      );
    }) as never);
    const page = await fetchColorCards("o1", { brand: "A WALK", photo: "missing" });
    expect(calls[0]).toMatchObject({ p_brand: "A WALK", p_photo: "missing", p_only_missing: true });
    expect(calls[1]).not.toHaveProperty("p_brand");
    expect(page?.cards[0]).toMatchObject({ product_name: "MR50", color: "TAN" });
    expect(colorCardFiltersAvailable()).toBe(false);
    spy.mockRestore();
    resetColorCardFiltersForTests();
  });

  it("filter lists: most cards first", async () => {
    const { supabase } = await import("@/integrations/supabase/client");
    const { fetchColorFilterOptions } = await import("./productColorImages");
    const spy = vi.spyOn(supabase, "rpc").mockImplementation((() =>
      Promise.resolve({
        data: [
          { kind: "brand", value: "A WALK", cards: 2 },
          { kind: "brand", value: "RED CHEIF", cards: 9 },
          { kind: "color", value: "BK", cards: 4 },
        ],
        error: null,
      })) as never);
    expect(await fetchColorFilterOptions("o1")).toEqual({ brand: ["RED CHEIF", "A WALK"], category: [], color: ["BK"] });
    spy.mockRestore();
  });

  it("SQL 79 cards: every size product of the card is kept; older cards stand for their own product", async () => {
    const { supabase } = await import("@/integrations/supabase/client");
    const { fetchColorCards } = await import("./productColorImages");
    const spy = vi.spyOn(supabase, "rpc").mockImplementation((() =>
      Promise.resolve({
        data: [
          { product_id: "a6", product_name: "1490 (3095)", color: "BLACK", product_ids: ["a6", "a7"], photo_count: 1, image_url: "https://x/y.jpg", total_count: 2 },
          { product_id: "b1", product_name: "MR50", color: "TAN", image_url: "https://x/z.jpg", total_count: 2 },
        ],
        error: null,
      })) as never);
    const page = await fetchColorCards("o1");
    expect(page?.cards.map((c) => [c.product_ids, c.photo_count])).toEqual([
      [["a6", "a7"], 1],
      [["b1"], 1],
    ]);
    spy.mockRestore();
  });

  it("SQL 105 cards: one card for a name under several brands; the brand count is kept", async () => {
    const { supabase } = await import("@/integrations/supabase/client");
    const { fetchColorCards } = await import("./productColorImages");
    const spy = vi.spyOn(supabase, "rpc").mockImplementation((() =>
      Promise.resolve({
        data: [
          // BABA SUIT under LITTLE DUDE, PKIDS and TEENSY: one card, no single brand.
          { product_id: "b1", product_name: "BABA SUIT", color: "", brand: null, brand_count: 3, product_ids: ["b1", "b2", "b3", "b4"], photo_count: 2, total_count: 3 },
          { product_id: "s1", product_name: "SHOES", color: "WHITE", brand: "BATA", brand_count: 1, product_ids: ["s1"], total_count: 3 },
          // Before SQL 105: no brand_count column; a card is one brand (or none).
          { product_id: "m1", product_name: "MR50", color: "TAN", brand: "A WALK", total_count: 3 },
          { product_id: "a1", product_name: "ARKA YOKE", color: "", brand: " ", total_count: 3 },
        ],
        error: null,
      })) as never);
    const page = await fetchColorCards("o1");
    expect(page?.cards.map((c) => [c.product_name, c.brand, c.brand_count, c.product_ids.length])).toEqual([
      ["BABA SUIT", null, 3, 4],
      ["SHOES", "BATA", 1, 1],
      ["MR50", "A WALK", 1, 1],
      ["ARKA YOKE", " ", 0, 1],
    ]);
    spy.mockRestore();
  });

  it("import: a file named by article finds the card whose name carries the MRP in brackets", () => {
    const cards = [
      { product_name: "1490 (3095)", style: null, color: "BLACK" },
      { product_name: "1490 (3095)", style: null, color: "TAN" },
    ];
    expect(findCardForGuess(cards, { article: "1490", color: "TAN" })).toBe(cards[1]);
    expect(findCardForGuess(cards, { article: "1490 3095", color: "BLACK" })).toBe(cards[0]);
  });
});

/**
 * SQL 105 (Dec 2026): the Photos page gave "BABA SUIT" 48 cards, one per brand, though the product
 * and its photo are the same. The card key must not carry the brand again, and a filter must not
 * cut a card down to the products that match it (a photo saved under a brand filter would go to
 * that brand only).
 */
describe("SQL 105: one photo card per product name + colour", () => {
  const sql = readFileSync("supabase/migrations/20270720120000_product_color_cards_by_name.sql", "utf8");
  const cards = sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION public.get_product_color_cards("), sql.indexOf("CREATE OR REPLACE FUNCTION public.set_product_color_photo("));

  it("the card key is name + colour; the brand is not in it", () => {
    const gkey = cards.slice(cards.indexOf("lower(coalesce(nullif(btrim(a.art)"), cards.indexOf("AS gkey"));
    expect(gkey).toContain("lower(n.col)");
    expect(gkey).not.toMatch(/brand/i);
    expect(cards).toContain("GROUP BY k.gkey");
  });

  it("filters and search choose cards, they do not cut products out of a card", () => {
    const prod = cards.slice(cards.indexOf("WITH prod AS ("), cards.indexOf("vcol AS ("));
    // Every product of the shop is read; brand / category / search only set the `hit` mark.
    const where = prod.slice(prod.lastIndexOf("WHERE p.organization_id = p_org_id"));
    expect(where).not.toMatch(/v_brand|v_category|v_q/);
    expect(prod).toContain(") AS hit");
    expect(cards).toContain("HAVING bool_or(k.hit)");
  });

  it("returns the brand only when the card has one, and how many it has", () => {
    expect(cards).toContain("brand_count integer");
    expect(cards).toContain("CASE WHEN f.n_brand = 1 THEN f.brand END");
    expect(cards).toContain("count(DISTINCT lower(k.brand_set))");
  });

  it("keeps the membership check, and anon cannot run it", () => {
    expect(cards).toContain("SECURITY DEFINER");
    expect(cards).toContain("p_org_id IN (SELECT public.get_user_organization_ids(auth.uid()))");
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.get_product_color_cards\([^)]*\) FROM PUBLIC, anon;/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.set_product_color_photo\([^)]*\) FROM PUBLIC, anon;/);
  });

  it("a card of every brand, size and price may hold up to 5000 products", () => {
    expect(sql).toContain("cardinality(p_product_ids) > 5000");
    expect(sql).not.toContain("cardinality(p_product_ids) > 500 ");
  });
});

/**
 * SQL 167 (Dec 2026): the Photos search was one piece of text, so "PURE 814 BLACK" found nothing
 * (the colour is not in the product name). Each word must be found somewhere on the card.
 */
describe("SQL 167: Photos search by several words in any order", () => {
  const sql = readFileSync("supabase/migrations/20270820120000_product_color_cards_multi_word_search.sql", "utf8");

  it("splits the search into words and needs every word on the card", () => {
    expect(sql).toContain("regexp_split_to_array(lower(btrim(p_search)), '\\s+')");
    expect(sql).toContain("FROM unnest(v_words) AS q(w)");
  });

  it("looks in name, brand, style, category, HSN, colour, size and barcode", () => {
    expect(sql).toContain("concat_ws(' ', p.product_name, p.brand, p.style, p.category, p.hsn_code)");
    expect(sql).toContain("strpos(lower(n.col), q.w) > 0");
    expect(sql).toContain("q.w = ANY (n.bcodes)");
  });

  it("a whole barcode still finds its card", () => {
    expect(sql).toContain("lower(v_q) = ANY (n.bcodes)");
  });

  it("keeps the same columns, the membership check, and anon cannot run it", () => {
    expect(sql).not.toMatch(/DROP FUNCTION/i);
    expect(sql).toContain("brand_count integer");
    expect(sql).toContain("p_org_id IN (SELECT public.get_user_organization_ids(auth.uid()))");
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.get_product_color_cards\([^)]*\) FROM PUBLIC, anon;/);
    expect(sql).toContain("HAVING bool_or(k.hit)");
  });
});

/**
 * SQL 206 (Dec 2026): GO RIDE "4 STAR" and "7 STAR" were one "STAR" card, because the first word
 * looked like a size and was taken out of the article.
 */
describe("SQL 206: a number at the start of the name stays in the article", () => {
  const sql = readFileSync("supabase/migrations/20280101160000_product_color_cards_leading_number_article.sql", "utf8");

  it("never takes the first word out as a size", () => {
    expect(sql).toContain("(t.ord > 1\n            AND (lower(t.w) IN (SELECT size_words.w FROM size_words)");
  });

  it("keeps the same columns, the membership check, and anon cannot run it", () => {
    expect(sql).not.toMatch(/DROP FUNCTION/i);
    expect(sql).toContain("brand_count integer");
    expect(sql).toContain("p_org_id IN (SELECT public.get_user_organization_ids(auth.uid()))");
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.get_product_color_cards\([^)]*\) FROM PUBLIC, anon;/);
    expect(sql).toContain("lower(v_q) = ANY (n.bcodes)");
  });
});
