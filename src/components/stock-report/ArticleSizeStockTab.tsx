import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileDown, Loader2, Search, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/data/fetchInIdBatches";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { buildArticleSizeStock, type ArticleSizeStockRow } from "@/utils/articleSizeStock";
import { cn } from "@/lib/utils";
import { useOrganization } from "@/contexts/OrganizationContext";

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
  const [pdfBusy, setPdfBusy] = useState(false);
  const { currentOrganization } = useOrganization();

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
  // Colourful A4 PDF of every article the filters show (not only the first SHOW_ARTICLES).
  const downloadPdf = async () => {
    if (!data.articles.length || pdfBusy) return;
    setPdfBusy(true);
    try {
      const { exportArticleSizeStockPdf } = await import("@/lib/articleSizeStockPdf");
      const filterText = [
        applied.brand !== "all" ? `Brand: ${applied.brand}` : "",
        applied.article ? `Article: ${applied.article}` : "",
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
  const apply = () => {
    setShowAll(false);
    setApplied(draft);
  };
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") apply();
  };

  const label = "flex flex-col gap-1 text-xs font-bold uppercase tracking-wide text-slate-600";
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white" data-testid="article-size-stock">
      {/* Filters */}
      <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
        <label className={cn(label, "min-w-[14rem] flex-1")}>
          Article / product
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={draft.article}
              onChange={(e) => setDraft({ ...draft, article: e.target.value })}
              onKeyDown={onEnter}
              placeholder="e.g. 1990"
              className="h-10 pl-9 text-[15px] font-semibold normal-case"
              data-testid="article-size-search"
            />
          </div>
        </label>
        <label className={cn(label, "w-48")}>
          Brand
          <Select
            value={draft.brand}
            onValueChange={(v) => {
              // A brand picked is applied at once (it looked chosen while the list still showed every brand).
              const next = { ...draft, brand: v };
              setDraft(next);
              setShowAll(false);
              setApplied(next);
            }}
          >
            <SelectTrigger className="h-10 text-[15px] font-semibold normal-case" data-testid="article-size-brand">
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
        <label className={cn(label, "w-36")}>
          Colour
          <Input value={draft.colour} onChange={(e) => setDraft({ ...draft, colour: e.target.value })} onKeyDown={onEnter} className="h-10 text-[15px] font-semibold normal-case" />
        </label>
        <label className={label}>
          MRP between
          <div className="flex items-center gap-1.5">
            <Input inputMode="decimal" value={draft.mrpMin} onChange={(e) => setDraft({ ...draft, mrpMin: e.target.value })} onKeyDown={onEnter} className="h-10 w-24 text-[15px] font-semibold" placeholder="0" />
            <span className="text-slate-400">–</span>
            <Input inputMode="decimal" value={draft.mrpMax} onChange={(e) => setDraft({ ...draft, mrpMax: e.target.value })} onKeyDown={onEnter} className="h-10 w-24 text-[15px] font-semibold" placeholder="any" />
          </div>
        </label>
        <label className={label}>
          Qty between
          <div className="flex items-center gap-1.5">
            <Input inputMode="numeric" value={qtyMin} onChange={(e) => setQtyMin(e.target.value)} className="h-10 w-20 text-[15px] font-semibold" placeholder="0" />
            <span className="text-slate-400">–</span>
            <Input inputMode="numeric" value={qtyMax} onChange={(e) => setQtyMax(e.target.value)} className="h-10 w-20 text-[15px] font-semibold" placeholder="any" />
          </div>
        </label>
        <label className="flex h-10 items-center gap-2 rounded-md border border-slate-300 bg-white px-3 text-[15px] font-semibold text-slate-700">
          <Checkbox checked={draft.hideZero} onCheckedChange={(v) => setDraft({ ...draft, hideZero: v === true })} />
          Remove zero stock
        </label>
        <Button onClick={apply} className="h-10 bg-blue-600 px-6 text-[15px] font-bold hover:bg-blue-700" data-testid="article-size-show">
          Show
        </Button>
        {(applied.article || applied.brand !== "all" || applied.colour || applied.mrpMin || applied.mrpMax) && (
          <Button
            variant="ghost"
            className="h-10 text-[15px] text-slate-600"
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
