/**
 * Field Sales: one search result and one size sheet per article when a shop saves every size as
 * its own product (Excel import: "1990 (2945) 8 BROWN", "1990 (2945) 9 BROWN", "1990 (2845) 6 TAN").
 * The Windows Sale Order search already shows such an article once; Field Sales listed every
 * size. Same idea as Product Master → Photos (SQL 79): the article is the product name without
 * its own size and colour words and without a bracketed MRP, here "1990".
 *
 * Shops that keep the sizes inside one product are not affected: their names carry no size, so
 * the article is the name itself (only a colour word in the name, e.g. "SHIRT BLUE", is left out,
 * which puts that article's colours on one sheet).
 */

const SEP = "[\\s\\-_/.,]";
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Remove `word` where it stands as a whole word (between separators or at either end). */
function dropWord(text: string, word: string): string {
  const w = word.trim();
  if (!w) return text;
  return text.replace(new RegExp(`(^|${SEP})${escapeRe(w)}(?=$|${SEP})`, "gi"), "$1");
}

/** The article of a product: its name without its sizes, colours and a bracketed MRP. */
export function articleNameOf(productName: string, sizes: ReadonlyArray<string | null | undefined>, colors: ReadonlyArray<string | null | undefined>): string {
  const original = String(productName ?? "").trim();
  let s = original.replace(/\(\s*[\d.,\s]+\)/g, " ");
  // Longer colours first ("DARK BROWN" before "BROWN").
  const colorWords = [...new Set(colors.map((c) => String(c ?? "").trim()).filter((c) => c.length >= 2))].sort((a, b) => b.length - a.length);
  for (const c of colorWords) s = dropWord(s, c);
  for (const size of new Set(sizes.map((z) => String(z ?? "").trim()).filter(Boolean))) s = dropWord(s, size);
  s = s
    .replace(new RegExp(`${SEP}{2,}`, "g"), (m) => (m.includes(" ") ? " " : m[0]))
    .replace(new RegExp(`^${SEP}+|${SEP}+$`, "g"), "")
    .trim();
  return s || original;
}

/** Brand + category + article (spaces and case ignored): products with the same key are one article. */
export function articleKeyOf(article: string, brand: string | null | undefined, category: string | null | undefined): string {
  const norm = (v: string | null | undefined) => String(v ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  return `${norm(brand)}|${norm(category)}|${norm(article)}`;
}

/** Text for a `product_name ilike` search that finds the article's products ("1990" → "1990%"). */
export function articleNamePrefixPattern(article: string): string {
  return `${article.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** A product name compared without capitals or extra spaces ("959 " and "959" are one article). */
export function sameProductName(name: string | null | undefined): string {
  return String(name ?? "").replace(/\s+/g, " ").trim().toUpperCase();
}
