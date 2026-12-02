import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Search, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/data/fetchInIdBatches";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { buildArticleSizeStock, type ArticleSizeStockRow } from "@/utils/articleSizeStock";
import { cn } from "@/lib/utils";

/**
 * Stock Report → "Article sizes" (Dec 2026, wholesale footwear): each article by MRP and colour,
 * its sizes on one line ("6/4  7/6  8/6") and the colour's total, like the shops' old desktop
 * software. One paged read of the shop's size rows with their product and MRP; the filters run
 * in the database, grouping in the browser.
 */
type Applied = { article: string; brand: string; colour: string; mrpMin: string; mrpMax: string; hideZero: boolean };
type VariantRow = {
  id: string;
  size: string | null;
  color: string | null;
  mrp: number | null;
  stock_qty: number | null;
  products: { product_name: string | null; brand: string | null } | null;
};

const SHOW_ARTICLES = 300;
const num = (v: string) => (v.trim() === "" || Number.isNaN(Number(v)) ? null : Number(v));
const inr = (v: number) => (v ? v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—");

async function fetchArticleSizeRows(orgId: string, f: Applied): Promise<ArticleSizeStockRow[]> {
  const rows = await fetchAllRows<VariantRow>(() => {
    let q = supabase
      .from("product_variants")
      .select("id, size, color, mrp, stock_qty, products!inner(product_name, brand)")
      .eq("organization_id", orgId)
      .is("deleted_at", null)
      .is("products.deleted_at", null);
    if (f.article.trim()) q = q.ilike("products.product_name", `%${f.article.trim()}%`);
    if (f.brand !== "all") q = q.eq("products.brand", f.brand);
    if (f.colour.trim()) q = q.ilike("color", `%${f.colour.trim()}%`);
    const min = num(f.mrpMin);
    const max = num(f.mrpMax);
    if (min != null && min > 0) q = q.gte("mrp", min);
    if (max != null && max > 0) q = q.lte("mrp", max);
    if (f.hideZero) q = q.gt("stock_qty", 0);
    return q.order("id") as never;
  });
  return rows.map((r) => ({
    product_name: r.products?.product_name ?? null,
    brand: r.products?.brand ?? null,
    color: r.color,
    size: r.size,
    mrp: r.mrp,
    stock_qty: r.stock_qty,
  }));
}

export function ArticleSizeStockTab({ organizationId, brands }: { organizationId: string; brands: string[] }) {
  const [draft, setDraft] = useState<Applied>({ article: "", brand: "all", colour: "", mrpMin: "", mrpMax: "", hideZero: true });
  const [applied, setApplied] = useState<Applied>(draft);
  const [qtyMin, setQtyMin] = useState("");
  const [qtyMax, setQtyMax] = useState("");
  const [showAll, setShowAll] = useState(false);

  const query = useQuery({
    queryKey: ["stock-article-sizes", organizationId, applied],
    staleTime: 60_000,
    queryFn: () => fetchArticleSizeRows(organizationId, applied),
  });

  const data = useMemo(
    () => buildArticleSizeStock(query.data ?? [], { hideZero: applied.hideZero, qtyMin: num(qtyMin), qtyMax: num(qtyMax) }),
    [query.data, applied.hideZero, qtyMin, qtyMax],
  );
  const shown = showAll ? data.articles : data.articles.slice(0, SHOW_ARTICLES);
  const apply = () => {
    setShowAll(false);
    setApplied(draft);
  };
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") apply();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="article-size-stock">
      {/* Filters */}
      <div className="flex flex-wrap items-end gap-2 border-b border-slate-100 bg-slate-50/60 px-3 py-2">
        <label className="flex min-w-[12rem] flex-1 flex-col gap-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Article / product
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <Input
              value={draft.article}
              onChange={(e) => setDraft({ ...draft, article: e.target.value })}
              onKeyDown={onEnter}
              placeholder="e.g. 1990"
              className="h-9 pl-8 text-sm font-medium normal-case"
              data-testid="article-size-search"
            />
          </div>
        </label>
        <label className="flex w-40 flex-col gap-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Brand
          <Select value={draft.brand} onValueChange={(v) => setDraft({ ...draft, brand: v })}>
            <SelectTrigger className="h-9 text-sm normal-case">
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
        <label className="flex w-32 flex-col gap-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Colour
          <Input value={draft.colour} onChange={(e) => setDraft({ ...draft, colour: e.target.value })} onKeyDown={onEnter} className="h-9 text-sm normal-case" />
        </label>
        <label className="flex flex-col gap-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          MRP between
          <div className="flex items-center gap-1">
            <Input inputMode="decimal" value={draft.mrpMin} onChange={(e) => setDraft({ ...draft, mrpMin: e.target.value })} onKeyDown={onEnter} className="h-9 w-20 text-sm" placeholder="0" />
            <span className="text-slate-400">–</span>
            <Input inputMode="decimal" value={draft.mrpMax} onChange={(e) => setDraft({ ...draft, mrpMax: e.target.value })} onKeyDown={onEnter} className="h-9 w-20 text-sm" placeholder="any" />
          </div>
        </label>
        <label className="flex flex-col gap-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Qty between
          <div className="flex items-center gap-1">
            <Input inputMode="numeric" value={qtyMin} onChange={(e) => setQtyMin(e.target.value)} className="h-9 w-16 text-sm" placeholder="0" />
            <span className="text-slate-400">–</span>
            <Input inputMode="numeric" value={qtyMax} onChange={(e) => setQtyMax(e.target.value)} className="h-9 w-16 text-sm" placeholder="any" />
          </div>
        </label>
        <label className="flex h-9 items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-700">
          <Checkbox checked={draft.hideZero} onCheckedChange={(v) => setDraft({ ...draft, hideZero: v === true })} />
          Remove zero stock
        </label>
        <Button onClick={apply} className="h-9 bg-blue-600 hover:bg-blue-700" data-testid="article-size-show">
          Show
        </Button>
        {(applied.article || applied.brand !== "all" || applied.colour || applied.mrpMin || applied.mrpMax) && (
          <Button
            variant="ghost"
            className="h-9 text-slate-500"
            onClick={() => {
              const reset = { article: "", brand: "all", colour: "", mrpMin: "", mrpMax: "", hideZero: true };
              setDraft(reset);
              setApplied(reset);
              setQtyMin("");
              setQtyMax("");
            }}
          >
            <X className="mr-1 h-4 w-4" />
            Clear
          </Button>
        )}
      </div>

      {/* Summary */}
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs" data-testid="article-size-summary">
        <span className="rounded-full bg-slate-900 px-3 py-1 font-semibold text-white">{data.articles.length.toLocaleString("en-IN")} articles</span>
        <span className="rounded-full bg-slate-100 px-3 py-1 font-semibold text-slate-700">{data.colourLines.toLocaleString("en-IN")} colours</span>
        <span className="rounded-full bg-emerald-50 px-3 py-1 font-bold text-emerald-700 ring-1 ring-emerald-200">
          {data.totalQty.toLocaleString("en-IN")} pcs in stock
        </span>
        {query.isFetching ? (
          <span className="inline-flex items-center gap-1 text-slate-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
          </span>
        ) : null}
      </div>

      {/* Table */}
      <div className="min-h-0 flex-1 overflow-auto px-3 pb-3">
        {query.isError ? (
          <p className="py-6 text-center text-sm text-red-600">Could not load the stock. Press Show to try again.</p>
        ) : !query.isLoading && data.articles.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">No stock matches these filters.</p>
        ) : (
          <table className="w-full border-separate border-spacing-0 overflow-hidden rounded-lg border border-slate-200 text-sm" data-testid="article-size-table">
            <thead className="sticky top-0 z-10">
              <tr className="bg-slate-900 text-left text-[11px] font-semibold uppercase tracking-wider text-white">
                <th className="w-[22%] px-3 py-2.5">Article</th>
                <th className="w-[10%] px-3 py-2.5 text-right">MRP</th>
                <th className="w-[14%] px-3 py-2.5">Colour</th>
                <th className="px-3 py-2.5">Available sizes (size / qty)</th>
                <th className="w-[9%] px-3 py-2.5 text-right">Total qty</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((a, ai) =>
                a.mrps.flatMap((m, mi) =>
                  m.colours.map((c, ci) => {
                    const firstOfArticle = mi === 0 && ci === 0;
                    return (
                      <tr
                        key={`${a.article}|${m.mrp}|${c.colour}`}
                        className={cn("align-top", ai % 2 === 1 ? "bg-slate-50/70" : "bg-white")}
                        data-testid="article-size-row"
                      >
                        {firstOfArticle ? (
                          <td rowSpan={a.lines} className="border-t border-slate-200 px-3 py-2">
                            <div className="font-bold text-slate-900">{a.article}</div>
                            {a.brand ? <div className="text-[11px] font-medium uppercase text-slate-500">{a.brand}</div> : null}
                            <div className="mt-1 text-[11px] font-semibold text-emerald-700">{a.total.toLocaleString("en-IN")} pcs</div>
                          </td>
                        ) : null}
                        {ci === 0 ? (
                          <td rowSpan={m.colours.length} className={cn("px-3 py-2 text-right font-semibold tabular-nums text-slate-800", mi === 0 ? "border-t border-slate-200" : "border-t border-slate-100")}>
                            {inr(m.mrp)}
                          </td>
                        ) : null}
                        <td className={cn("px-3 py-2 font-semibold text-slate-700", firstOfArticle ? "border-t border-slate-200" : "border-t border-slate-100")}>{c.colour}</td>
                        <td className={cn("px-3 py-1.5", firstOfArticle ? "border-t border-slate-200" : "border-t border-slate-100")} data-testid="article-size-sizes">
                          {c.sizes.length === 0 ? (
                            <span className="text-slate-300">—</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {c.sizes.map((s) => (
                                <span key={s.size} className="inline-flex items-baseline rounded-md bg-blue-50 px-1.5 py-0.5 font-mono text-[13px] tabular-nums text-blue-900 ring-1 ring-blue-100">
                                  {s.size && s.size.toLowerCase() !== "none" ? (
                                    <>
                                      <span className="font-bold">{s.size}</span>
                                      <span className="text-blue-400">/</span>
                                      <span>{s.qty}</span>
                                    </>
                                  ) : (
                                    <span className="font-bold">{s.qty}</span>
                                  )}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className={cn("px-3 py-2 text-right font-bold tabular-nums", c.total > 0 ? "text-slate-900" : "text-slate-400", firstOfArticle ? "border-t border-slate-200" : "border-t border-slate-100")}>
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
          <div className="py-3 text-center">
            <Button variant="outline" size="sm" onClick={() => setShowAll(true)}>
              Show all {data.articles.length.toLocaleString("en-IN")} articles
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
