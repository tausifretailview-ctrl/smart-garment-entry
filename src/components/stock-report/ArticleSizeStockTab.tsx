import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { FileDown, Loader2, Search, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { SERVER_MAX_ROWS } from "@/lib/data/fetchInIdBatches";
import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { articleNameOrFilter, buildArticleSizeStock, type ArticlePick, type ArticleSizeStockRow } from "@/utils/articleSizeStock";
import { cn } from "@/lib/utils";
import { useOrganization } from "@/contexts/OrganizationContext";

/**
 * Stock Report → "Article sizes" (Dec 2026, wholesale footwear): each article by MRP and colour,
 * its sizes on one line ("6/4  7/6  8/6") and the colour's total, like the shops' old desktop
 * software. One paged read of the shop's size rows with their product and MRP; the filters run
 * in the database, grouping in the browser.
 *
 * Several articles can be picked (25 Dec 2026): type, pick from the list or press Enter, then type
 * the next one. Each pick is a chip; the report shows all picked articles together.
 */
type Applied = { articles: ArticlePick[]; brand: string; colour: string; mrpMin: string; mrpMax: string; hideZero: boolean };
type VariantRow = {
  id: string;
  size: string | null;
  color: string | null;
  mrp: number | null;
  stock_qty: number | null;
  products: { product_name: string | null; brand: string | null } | null;
};

const SHOW_ARTICLES = 300;
/** Pages read at the same time (the whole shop is ~15 pages of 1,000 rows; one after another was slow). */
const PARALLEL_PAGES = 4;
const EMPTY: Applied = { articles: [], brand: "all", colour: "", mrpMin: "", mrpMax: "", hideZero: true };
const num = (v: string) => (v.trim() === "" || Number.isNaN(Number(v)) ? null : Number(v));
const inr = (v: number) => (v ? v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—");
const samePick = (a: ArticlePick, b: ArticlePick) => a.exact === b.exact && a.text.toLowerCase() === b.text.toLowerCase();

async function fetchArticleSizeRows(orgId: string, f: Applied): Promise<ArticleSizeStockRow[]> {
  const build = () => {
    let q = supabase
      .from("product_variants")
      .select("id, size, color, mrp, stock_qty, products!inner(product_name, brand)")
      .eq("organization_id", orgId)
      .is("deleted_at", null)
      .is("products.deleted_at", null);
    const names = articleNameOrFilter(f.articles);
    if (names) q = q.or(names, { referencedTable: "products" });
    if (f.brand !== "all") q = q.eq("products.brand", f.brand);
    if (f.colour.trim()) q = q.ilike("color", `%${f.colour.trim()}%`);
    const min = num(f.mrpMin);
    const max = num(f.mrpMax);
    if (min != null && min > 0) q = q.gte("mrp", min);
    if (max != null && max > 0) q = q.lte("mrp", max);
    if (f.hideZero) q = q.gt("stock_qty", 0);
    return q.order("id");
  };
  // Pages in waves of PARALLEL_PAGES until a short page (picked articles: one request).
  const rows: VariantRow[] = [];
  for (let wave = 0; ; wave += PARALLEL_PAGES) {
    const pages = await Promise.all(
      Array.from({ length: PARALLEL_PAGES }, async (_, i) => {
        const from = (wave + i) * SERVER_MAX_ROWS;
        const { data, error } = await build().range(from, from + SERVER_MAX_ROWS - 1);
        if (error) throw error;
        return (data ?? []) as unknown as VariantRow[];
      }),
    );
    let done = false;
    for (const page of pages) {
      if (done) break;
      rows.push(...page);
      if (page.length < SERVER_MAX_ROWS) done = true;
    }
    if (done) break;
  }
  return rows.map((r) => ({
    product_name: r.products?.product_name ?? null,
    brand: r.products?.brand ?? null,
    color: r.color,
    size: r.size,
    mrp: r.mrp,
    stock_qty: r.stock_qty,
  }));
}

/** Article names for the pick list (distinct, up to 12). */
async function fetchArticleSuggestions(orgId: string, text: string): Promise<string[]> {
  const t = text.trim();
  const { data, error } = await supabase
    .from("products")
    .select("product_name")
    .eq("organization_id", orgId)
    .is("deleted_at", null)
    .or(`product_name.ilike.${pgFilterValue(`${t}%`)},product_name.ilike.${pgFilterValue(`%${t}%`)}`)
    .order("product_name")
    .limit(60);
  if (error) throw error;
  const seen = new Map<string, string>();
  for (const r of (data ?? []) as { product_name: string | null }[]) {
    const name = (r.product_name || "").trim();
    if (name && !seen.has(name.toUpperCase())) seen.set(name.toUpperCase(), name);
  }
  const upper = t.toUpperCase();
  // Names starting with the typed text first.
  return [...seen.values()]
    .sort((a, b) => Number(!a.toUpperCase().startsWith(upper)) - Number(!b.toUpperCase().startsWith(upper)) || a.localeCompare(b))
    .slice(0, 12);
}

export function ArticleSizeStockTab({ organizationId, brands }: { organizationId: string; brands: string[] }) {
  const [draft, setDraft] = useState<Applied>(EMPTY);
  const [applied, setApplied] = useState<Applied>(draft);
  const [typed, setTyped] = useState("");
  const [debounced, setDebounced] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const [hi, setHi] = useState(-1);
  const [qtyMin, setQtyMin] = useState("");
  const [qtyMax, setQtyMax] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const { currentOrganization } = useOrganization();

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(typed.trim()), 200);
    return () => window.clearTimeout(t);
  }, [typed]);

  const query = useQuery({
    queryKey: ["stock-article-sizes", organizationId, applied],
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    queryFn: () => fetchArticleSizeRows(organizationId, applied),
  });

  const suggest = useQuery({
    queryKey: ["stock-article-size-suggest", organizationId, debounced],
    enabled: debounced.length >= 2,
    staleTime: 5 * 60_000,
    queryFn: () => fetchArticleSuggestions(organizationId, debounced),
  });
  const suggestions = useMemo(
    () => (debounced.length >= 2 && typed.trim() ? (suggest.data ?? []).filter((n) => !draft.articles.some((p) => p.exact && p.text.toUpperCase() === n.toUpperCase())) : []),
    [suggest.data, debounced, typed, draft.articles],
  );
  useEffect(() => setHi(-1), [debounced]);

  const data = useMemo(
    () => buildArticleSizeStock(query.data ?? [], { hideZero: applied.hideZero, qtyMin: num(qtyMin), qtyMax: num(qtyMax) }),
    [query.data, applied.hideZero, qtyMin, qtyMax],
  );
  const shown = showAll ? data.articles : data.articles.slice(0, SHOW_ARTICLES);
  // Colourful A4 PDF of every article the filters show (not only the first SHOW_ARTICLES).
  const downloadPdf = async () => {
    if (!data.articles.length || pdfBusy) return;
    setPdfBusy(true);
    try {
      const { exportArticleSizeStockPdf } = await import("@/lib/articleSizeStockPdf");
      const filterText = [
        applied.brand !== "all" ? `Brand: ${applied.brand}` : "",
        applied.articles.length ? `Article: ${applied.articles.map((p) => p.text).join(", ")}` : "",
        applied.colour ? `Colour: ${applied.colour}` : "",
        applied.mrpMin || applied.mrpMax ? `MRP ${applied.mrpMin || "0"}–${applied.mrpMax || "any"}` : "",
        qtyMin || qtyMax ? `Qty ${qtyMin || "0"}–${qtyMax || "any"}` : "",
      ]
        .filter(Boolean)
        .join("  ·  ");
      await exportArticleSizeStockPdf({ ...data, shopName: currentOrganization?.name || "", filterText });
    } catch (err) {
      toast.error((err as Error)?.message || "Could not make the PDF");
    } finally {
      setPdfBusy(false);
    }
  };
  const run = (next: Applied) => {
    setShowAll(false);
    setDraft(next);
    setApplied(next);
  };
  /** Adds a pick (typed text or a name from the list), clears the box for the next article and shows the report. */
  const addPick = (pick: ArticlePick) => {
    const text = pick.text.trim();
    setTyped("");
    setDebounced("");
    setListOpen(false);
    if (!text) return;
    const p = { text, exact: pick.exact };
    run(draft.articles.some((x) => samePick(x, p)) ? draft : { ...draft, articles: [...draft.articles, p] });
    inputRef.current?.focus();
  };
  const removePick = (i: number) => run({ ...draft, articles: draft.articles.filter((_, j) => j !== i) });
  const apply = () => {
    if (typed.trim()) addPick({ text: typed, exact: false });
    else run(draft);
  };
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") apply();
  };
  const onArticleKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" && suggestions.length) {
      e.preventDefault();
      setListOpen(true);
      setHi((h) => Math.min(h + 1, suggestions.length - 1));
    } else if (e.key === "ArrowUp" && suggestions.length) {
      e.preventDefault();
      setHi((h) => Math.max(h - 1, -1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (listOpen && hi >= 0 && suggestions[hi]) addPick({ text: suggestions[hi], exact: true });
      else apply();
    } else if (e.key === "Escape") {
      setListOpen(false);
    } else if (e.key === "Backspace" && !typed && draft.articles.length) {
      removePick(draft.articles.length - 1);
    }
  };
  const anyFilter =
    applied.articles.length > 0 || applied.brand !== "all" || !!applied.colour || !!applied.mrpMin || !!applied.mrpMax || !!qtyMin || !!qtyMax || !!typed;

  const label = "flex flex-col gap-1 text-xs font-bold uppercase tracking-wide text-slate-600";
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white" data-testid="article-size-stock">
      {/* Filters: row 1 what to show, row 2 limits and the buttons */}
      <div className="flex flex-col gap-2.5 border-b border-slate-200 bg-slate-50 px-4 py-3" data-testid="article-size-filters">
        <div className="flex items-start gap-3">
          <div className={cn(label, "min-w-0 flex-1")}>
            <span>Article / product <span className="font-semibold normal-case tracking-normal text-slate-400">· pick one, press Enter, then type the next</span></span>
            <div className="relative">
              <div
                className="flex min-h-10 cursor-text flex-wrap items-center gap-1.5 rounded-md border border-input bg-white py-1 pl-9 pr-2 focus-within:ring-2 focus-within:ring-blue-500"
                onClick={() => inputRef.current?.focus()}
              >
                <Search className="absolute left-3 top-[1.25rem] h-4 w-4 -translate-y-1/2 text-slate-400" />
                {draft.articles.map((p, i) => (
                  <span
                    key={`${p.text}|${p.exact}`}
                    className="inline-flex items-center gap-1 rounded-md bg-blue-600 py-0.5 pl-2 pr-1 text-[14px] font-bold normal-case tracking-normal text-white"
                    data-testid="article-size-chip"
                    title={p.exact ? "This article" : `Every article with "${p.text}" in the name`}
                  >
                    {p.exact ? p.text : `${p.text}…`}
                    <button
                      type="button"
                      className="rounded p-0.5 hover:bg-blue-500"
                      onClick={(e) => {
                        e.stopPropagation();
                        removePick(i);
                      }}
                      aria-label={`Remove ${p.text}`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ))}
                <input
                  ref={inputRef}
                  value={typed}
                  onChange={(e) => {
                    setTyped(e.target.value);
                    setListOpen(true);
                  }}
                  onKeyDown={onArticleKey}
                  onFocus={() => setListOpen(true)}
                  onBlur={() => window.setTimeout(() => setListOpen(false), 150)}
                  placeholder={draft.articles.length ? "Add another article…" : "e.g. 1990"}
                  className="h-8 min-w-[8rem] flex-1 bg-transparent text-[15px] font-semibold normal-case tracking-normal text-slate-900 outline-none placeholder:font-normal placeholder:text-slate-400"
                  data-testid="article-size-search"
                />
              </div>
              {listOpen && suggestions.length > 0 ? (
                <ul className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-auto rounded-md border border-slate-200 bg-white py-1 shadow-lg" data-testid="article-size-suggestions">
                  {suggestions.map((n, i) => (
                    <li
                      key={n}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        addPick({ text: n, exact: true });
                      }}
                      onMouseEnter={() => setHi(i)}
                      className={cn("cursor-pointer px-3 py-1.5 text-[15px] font-semibold normal-case tracking-normal text-slate-800", i === hi ? "bg-blue-600 text-white" : "hover:bg-blue-50")}
                    >
                      {n}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </div>
          <label className={cn(label, "w-52 shrink-0")}>
            Brand
            <Select value={draft.brand} onValueChange={(v) => run({ ...draft, brand: v })}>
              <SelectTrigger className="h-10 bg-white text-[15px] font-semibold normal-case tracking-normal" data-testid="article-size-brand">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All brands</SelectItem>
                {brands.map((b) => (
                  <SelectItem key={b} value={b}>
                    {b}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className={cn(label, "w-40 shrink-0")}>
            Colour
            <Input value={draft.colour} onChange={(e) => setDraft({ ...draft, colour: e.target.value })} onKeyDown={onEnter} placeholder="Any" className="h-10 bg-white text-[15px] font-semibold normal-case tracking-normal" />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-600">MRP</span>
            <Input inputMode="decimal" value={draft.mrpMin} onChange={(e) => setDraft({ ...draft, mrpMin: e.target.value })} onKeyDown={onEnter} className="h-10 w-24 bg-white text-[15px] font-semibold" placeholder="From" />
            <span className="text-slate-400">–</span>
            <Input inputMode="decimal" value={draft.mrpMax} onChange={(e) => setDraft({ ...draft, mrpMax: e.target.value })} onKeyDown={onEnter} className="h-10 w-24 bg-white text-[15px] font-semibold" placeholder="To" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-600">Qty</span>
            <Input inputMode="numeric" value={qtyMin} onChange={(e) => setQtyMin(e.target.value)} className="h-10 w-20 bg-white text-[15px] font-semibold" placeholder="From" />
            <span className="text-slate-400">–</span>
            <Input inputMode="numeric" value={qtyMax} onChange={(e) => setQtyMax(e.target.value)} className="h-10 w-20 bg-white text-[15px] font-semibold" placeholder="To" />
          </div>
          <label className="flex h-10 cursor-pointer items-center gap-2 rounded-md border border-slate-300 bg-white px-3 text-[15px] font-semibold text-slate-700">
            <Checkbox checked={draft.hideZero} onCheckedChange={(v) => run({ ...draft, hideZero: v === true })} />
            Remove zero stock
          </label>
          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="outline"
              disabled={!anyFilter}
              className="h-10 bg-white px-4 text-[15px] font-semibold text-slate-700"
              onClick={() => {
                setTyped("");
                setQtyMin("");
                setQtyMax("");
                run(EMPTY);
              }}
              data-testid="article-size-clear"
            >
              <X className="mr-1 h-4 w-4" />
              Clear
            </Button>
            <Button onClick={apply} className="h-10 w-28 bg-blue-600 text-[15px] font-bold hover:bg-blue-700" data-testid="article-size-show">
              Show
            </Button>
          </div>
        </div>
      </div>

      {/* Summary */}
      <div className="flex flex-wrap items-center gap-2.5 px-4 py-2.5" data-testid="article-size-summary">
        <span className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-sm font-bold text-white">
          {data.articles.length.toLocaleString("en-IN")} articles
        </span>
        <span className="rounded-lg bg-slate-100 px-3.5 py-1.5 text-sm font-bold text-slate-800 ring-1 ring-slate-200">
          {data.colourLines.toLocaleString("en-IN")} colours
        </span>
        <span className="rounded-lg bg-emerald-50 px-3.5 py-1.5 text-sm font-extrabold text-emerald-800 ring-1 ring-emerald-200">
          {data.totalQty.toLocaleString("en-IN")} pcs in stock
        </span>
        {applied.brand !== "all" ? (
          <span className="rounded-lg bg-blue-50 px-3.5 py-1.5 text-sm font-bold text-blue-800 ring-1 ring-blue-200">Brand: {applied.brand}</span>
        ) : null}
        {query.isFetching ? (
          <span className="inline-flex items-center gap-1.5 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </span>
        ) : null}
        <Button
          variant="outline"
          onClick={() => void downloadPdf()}
          disabled={!data.articles.length || pdfBusy}
          className="ml-auto h-9 border-rose-200 bg-gradient-to-r from-rose-50 to-violet-50 text-sm font-bold text-rose-700 hover:from-rose-100 hover:to-violet-100"
          data-testid="article-size-pdf"
        >
          {pdfBusy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <FileDown className="mr-1.5 h-4 w-4" />}
          PDF
        </Button>
      </div>

      {/* Table */}
      <div className="min-h-0 flex-1 overflow-auto px-4 pb-4">
        {query.isError ? (
          <p className="py-8 text-center text-[15px] text-red-600">Could not load the stock. Press Show to try again.</p>
        ) : !query.isLoading && data.articles.length === 0 ? (
          <p className="py-8 text-center text-[15px] text-slate-500">No stock matches these filters.</p>
        ) : (
          <table className="w-full border-separate border-spacing-0 overflow-hidden rounded-xl border border-slate-300 text-[15px] shadow-sm" data-testid="article-size-table">
            <thead className="sticky top-0 z-10">
              <tr className="bg-slate-900 text-left text-[13px] font-bold uppercase tracking-wider text-white">
                <th className="w-[17%] px-4 py-3">Article</th>
                <th className="w-[12%] px-4 py-3">Brand</th>
                <th className="w-[9%] px-4 py-3 text-right">MRP</th>
                <th className="w-[11%] px-4 py-3">Colour</th>
                <th className="px-4 py-3">Available sizes (size / qty)</th>
                <th className="w-[9%] whitespace-nowrap px-4 py-3 text-right">Total qty</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((a, ai) =>
                a.mrps.flatMap((m, mi) =>
                  m.colours.map((c, ci) => {
                    const firstOfArticle = mi === 0 && ci === 0;
                    const rowLine = firstOfArticle ? "border-t-2 border-slate-300" : "border-t border-slate-200";
                    return (
                      <tr
                        key={`${a.article}|${m.mrp}|${c.colour}`}
                        className={cn("align-middle", ai % 2 === 1 ? "bg-slate-50" : "bg-white")}
                        data-testid="article-size-row"
                      >
                        {firstOfArticle ? (
                          <td rowSpan={a.lines} className="border-t-2 border-slate-300 px-4 py-2.5 align-top">
                            <div className="text-base font-extrabold text-slate-900" data-testid="article-size-article">{a.article}</div>
                            <div className="mt-1 inline-flex rounded-md bg-emerald-50 px-2 py-0.5 text-[13px] font-bold text-emerald-800 ring-1 ring-emerald-200">
                              {a.total.toLocaleString("en-IN")} pcs
                            </div>
                          </td>
                        ) : null}
                        {firstOfArticle ? (
                          <td rowSpan={a.lines} className="border-t-2 border-slate-300 px-4 py-2.5 align-top text-[15px] font-semibold uppercase text-slate-700" data-testid="article-size-brand-cell">
                            {a.brand || "—"}
                          </td>
                        ) : null}
                        {ci === 0 ? (
                          <td rowSpan={m.colours.length} className={cn("px-4 py-2.5 text-right text-[15px] font-bold tabular-nums text-slate-900", mi === 0 ? "border-t-2 border-slate-300" : "border-t border-slate-200")}>
                            {inr(m.mrp)}
                          </td>
                        ) : null}
                        <td className={cn("px-4 py-2.5 text-[15px] font-bold uppercase text-slate-800", rowLine)}>{c.colour}</td>
                        <td className={cn("px-4 py-2", rowLine)} data-testid="article-size-sizes">
                          {c.sizes.length === 0 ? (
                            <span className="text-slate-300">—</span>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {c.sizes.map((s) => (
                                <span key={s.size} className="inline-flex items-baseline rounded-md bg-blue-50 px-2 py-1 text-[15px] tabular-nums text-blue-950 ring-1 ring-blue-200">
                                  {s.size && s.size.toLowerCase() !== "none" ? (
                                    <>
                                      <span className="font-extrabold">{s.size}</span>
                                      <span className="px-0.5 text-blue-400">/</span>
                                      <span className="font-semibold">{s.qty}</span>
                                    </>
                                  ) : (
                                    <span className="font-extrabold">{s.qty}</span>
                                  )}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className={cn("px-4 py-2.5 text-right text-base font-extrabold tabular-nums", c.total > 0 ? "text-slate-900" : "text-slate-400", rowLine)}>
                          {c.total.toLocaleString("en-IN")}
                        </td>
                      </tr>
                    );
                  }),
                ),
              )}
            </tbody>
          </table>
        )}
        {!showAll && data.articles.length > SHOW_ARTICLES ? (
          <div className="py-4 text-center">
            <Button variant="outline" onClick={() => setShowAll(true)} className="text-[15px] font-semibold">
              Show all {data.articles.length.toLocaleString("en-IN")} articles
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
