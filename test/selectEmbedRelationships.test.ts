import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { describe, expect, it } from "vitest";

/**
 * A read like `.from("sale_returns").select("…, customers(gst_number)")` only works when the two
 * tables have a foreign key between them. Without one the database refuses the whole read
 * (PGRST200). The GST Sale/Purchase register asked sale_returns for customers(...) and every
 * export failed with "Failed to generate GST register" once its reads began to report errors
 * (Dec 2026). This test checks every embedded table in the app's selects against the
 * relationships in the generated types.
 */

const types = readFileSync("src/integrations/supabase/types.ts", "utf8");

/** table/view name -> tables it references (from the generated Relationships lists). */
const references = new Map<string, Set<string>>();
for (const m of types.matchAll(/\n {6}(\w+): \{\n {8}Row: \{/g)) {
  const start = m.index! + m[0].length;
  const relStart = types.indexOf("Relationships: [", start);
  const relEnd = types.indexOf("\n        ]", relStart);
  const block = relStart >= 0 && relEnd > relStart ? types.slice(relStart, relEnd) : "";
  references.set(m[1], new Set([...block.matchAll(/referencedRelation: "(\w+)"/g)].map((r) => r[1])));
}

const related = (a: string, b: string) => !!references.get(a)?.has(b) || !!references.get(b)?.has(a);

type Embed = { name: string; hint: boolean; children: Embed[] };

/** Embeds of a PostgREST select string, with their nested embeds. */
function parseEmbeds(select: string): Embed[] {
  const root: Embed[] = [];
  const stack: Embed[][] = [root];
  const re = /(?:\w+:)?(\w+)(!\w+)?\s*\(|\)/g;
  for (const m of select.matchAll(re)) {
    if (m[0] === ")") {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const embed: Embed = { name: m[1], hint: !!m[2] && m[2] !== "!inner" && m[2] !== "!left", children: [] };
    stack[stack.length - 1].push(embed);
    stack.push(embed.children);
  }
  return root;
}

function missingLinks(parent: string, embeds: Embed[], out: string[]) {
  for (const e of embeds) {
    // Aggregates, unknown names (functions, typos the compiler catches) and FK hints are skipped.
    if (!references.has(e.name) || !references.has(parent)) continue;
    if (!e.hint && !related(parent, e.name)) out.push(`${parent} -> ${e.name}`);
    missingLinks(e.name, e.children, out);
  }
}

describe("embedded tables in selects have a database relationship", () => {
  const files = execSync("git ls-files 'src/*.ts' 'src/*.tsx'", { encoding: "utf8" })
    .split("\n")
    .filter((f) => f && !/\.test\.tsx?$/.test(f) && f !== "src/integrations/supabase/types.ts");

  it("parses nested embeds", () => {
    expect(parseEmbeds("id, product_variants!inner(size, products!inner(product_name)), purchase_bills(supplier_name)")).toEqual([
      { name: "product_variants", hint: false, children: [{ name: "products", hint: false, children: [] }] },
      { name: "purchase_bills", hint: false, children: [] },
    ]);
  });

  it("finds a missing link (sale_returns has no foreign key to customers)", () => {
    const out: string[] = [];
    missingLinks("sale_returns", parseEmbeds("id, customer_id, customers(gst_number)"), out);
    expect(out).toEqual(["sale_returns -> customers"]);
  });

  it("every .from(table).select(...) in the app", () => {
    const problems: string[] = [];
    const selectRe = /\.from\(\s*["'](\w+)["']\s*\)((?:(?!\.from\()[\s\S]){0,400}?)\.select\(\s*(`[^`]*`|"[^"]*"|'[^']*')/g;
    for (const file of files) {
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(selectRe)) {
        const out: string[] = [];
        missingLinks(m[1], parseEmbeds(m[3].slice(1, -1)), out);
        const line = src.slice(0, m.index).split("\n").length;
        for (const o of out) problems.push(`${file}:${line} ${o}`);
      }
    }
    expect(problems).toEqual([]);
  });
});
