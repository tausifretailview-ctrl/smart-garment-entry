import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Loader2, Minus, Pencil, Plus, ScanBarcode, Search, Share2, X } from "lucide-react";
import { CameraBarcodeScannerDialog } from "@/components/CameraBarcodeScannerDialog";
import { QuotationPaper } from "@/components/QuotationPaper";
import type { Lead } from "@/lib/data/leads";
import { fetchLeadQuotations, fetchQuotationLines, fetchVariantByBarcode, saveLeadQuotation } from "@/lib/data/leadsApp";
import {
  dayAfter,
  discountChoices,
  quoteItemSub,
  quoteTotals,
  rupees,
  shortQuoteNumber,
  showMobile,
  type QuoteLine,
  type QuoteTax,
} from "@/lib/leadsApp";
import { buildProductDisplayName } from "@/lib/utils";
import { searchSaleOrderVariants, type SaleOrderVariantSearchResult } from "@/utils/saleOrderProductSearch";
import { BackBar, Chip, Empty, WaIcon } from "./bits";
import { useLeadsApp } from "./LeadsAppContext";
import { leadQuotationsKey, QuotationLine, useLeadQuotations } from "./LeadScreen";
import { shareQuotationPdf, useQuotationPaper, useQuotationPdf } from "./useQuotationPdf";

const VALID_DAYS = [7, 15, 30] as const;

type Remembered = { tax: QuoteTax; validDays: number; terms: string };
const rememberKey = (orgId: string) => `leads-app:quotation:${orgId}`;
function readRemembered(orgId: string): Remembered {
  try {
    const v = JSON.parse(localStorage.getItem(rememberKey(orgId)) ?? "null") as Partial<Remembered> | null;
    return {
      tax: v?.tax === "exclusive" ? "exclusive" : "inclusive",
      validDays: Number(v?.validDays) > 0 ? Number(v!.validDays) : 7,
      terms: typeof v?.terms === "string" ? v.terms : "",
    };
  } catch {
    return { tax: "inclusive", validDays: 7, terms: "" };
  }
}

const lineOf = (v: SaleOrderVariantSearchResult): QuoteLine => ({
  productId: v.product_id,
  variantId: v.id,
  name: buildProductDisplayName(v),
  size: v.size ?? "",
  color: v.color ?? "",
  barcode: v.barcode ?? "",
  hsn: v.hsn_code ?? "",
  rate: Number(v.sale_price) || Number(v.mrp) || 0,
  mrp: Number(v.mrp) || Number(v.sale_price) || 0,
  gst: Number(v.gst_per) || 0,
  qty: 1,
  stock: Number(v.stock_qty) || 0,
});

/** One product and colour in the search, with its sizes to tap. */
type Found = { key: string; name: string; color: string; variants: SaleOrderVariantSearchResult[] };
function groupFound(rows: readonly SaleOrderVariantSearchResult[]): Found[] {
  const groups = new Map<string, Found>();
  for (const v of rows) {
    const key = `${v.product_id}|${v.color ?? ""}|${v.sale_price}`;
    const g = groups.get(key) ?? { key, name: buildProductDisplayName(v), color: v.color ?? "", variants: [] };
    g.variants.push(v);
    groups.set(key, g);
  }
  return [...groups.values()];
}

/** Makes or changes the lead's quotation: items from Product Master, qty, discount, valid days. */
export function QuotationScreen({ lead }: { lead: Lead }) {
  const app = useLeadsApp();
  const { orgId, today, maxDiscount, back, go, say, openSheet, refresh, patchLead } = app;
  const queryClient = useQueryClient();
  const quotations = useLeadQuotations(lead.id);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [number, setNumber] = useState("");
  const [lines, setLines] = useState<QuoteLine[]>([]);
  const [discount, setDiscount] = useState(0);
  const [remembered] = useState(() => readRemembered(orgId));
  const [tax, setTax] = useState<QuoteTax>(remembered.tax);
  const [validUntil, setValidUntil] = useState(dayAfter(today, remembered.validDays));
  const [terms, setTerms] = useState(remembered.terms);
  const [more, setMore] = useState(false);
  const [opened, setOpened] = useState(false);
  const [saving, setSaving] = useState<"" | "preview" | "send">("");
  const savedAs = useRef("");

  // Opens the draft not sent yet; else a new quotation, with the last one's items to start from.
  useEffect(() => {
    if (opened || !quotations.isSuccess) return;
    setOpened(true);
    const draft = quotations.data.find((q) => q.status === "draft");
    const from = draft ?? quotations.data.find((q) => q.status !== "cancelled");
    if (!from) return;
    void fetchQuotationLines(from.id)
      .then((r) => {
        setLines(r.lines);
        setDiscount(maxDiscount == null ? r.discountPercent : Math.min(r.discountPercent, maxDiscount));
        if (from.tax_type === "exclusive" || from.tax_type === "inclusive") setTax(from.tax_type);
        if (!draft) return;
        setDraftId(draft.id);
        setNumber(draft.quotation_number);
        if (draft.valid_until && draft.valid_until >= today) setValidUntil(draft.valid_until);
      })
      .catch((e) => say(e instanceof Error ? e.message : "Could not open the quotation"));
  }, [opened, quotations.isSuccess, quotations.data, maxDiscount, today, say]);

  // ── Adding items ──────────────────────────────────────────────────────────────────────
  const [query, setQuery] = useState("");
  const [typed, setTyped] = useState("");
  const [camera, setCamera] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setTyped(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);
  const search = useQuery({
    queryKey: ["leads-app", "items", orgId, typed],
    enabled: typed.length >= 2,
    staleTime: 30_000,
    queryFn: () => searchSaleOrderVariants(orgId, typed),
  });
  const found = useMemo(() => (typed.length >= 2 ? groupFound(search.data ?? []).slice(0, 25) : []), [search.data, typed]);

  const add = useCallback(
    (v: SaleOrderVariantSearchResult) => {
      const line = lineOf(v);
      if (line.rate <= 0) return say("This item has no sale price in Product Master");
      setLines((old) =>
        old.some((l) => l.variantId === line.variantId) ? old.map((l) => (l.variantId === line.variantId ? { ...l, qty: l.qty + 1 } : l)) : [...old, line],
      );
      return undefined;
    },
    [say],
  );
  const addBarcode = async (code: string) => {
    const barcode = code.trim();
    if (!barcode) return;
    try {
      const v = await fetchVariantByBarcode(orgId, barcode);
      if (!v) return say(`No item with barcode ${barcode}`);
      add(v);
      setQuery("");
      say(`${v.product_name} added`);
    } catch {
      say("Could not find the item. Check the internet.");
    }
  };
  const setQty = (id: string, qty: number) =>
    setLines((old) => (qty <= 0 ? old.filter((l) => l.variantId !== id) : old.map((l) => (l.variantId === id ? { ...l, qty: Math.min(qty, 99999) } : l))));

  // ── Saving ────────────────────────────────────────────────────────────────────────────
  const totals = quoteTotals(lines, discount, tax);
  const validDays = VALID_DAYS.find((d) => dayAfter(today, d) === validUntil);
  const nothingChanged = JSON.stringify([lines.map((l) => [l.variantId, l.qty, l.rate]), discount, tax, validUntil, terms]);

  const save = async (then: "preview" | "send") => {
    if (lines.length === 0) return say("Add an item first");
    setSaving(then);
    try {
      let id = draftId;
      if (!id || savedAs.current !== nothingChanged) {
        const saved = await saveLeadQuotation(orgId, lead.id, { lines, discountPercent: discount, tax, validUntil, terms, draftId });
        id = saved.id;
        savedAs.current = nothingChanged;
        setDraftId(saved.id);
        setNumber(saved.number);
        if (!lead.expected_value) patchLead(lead.id, { expected_value: saved.net });
        try {
          localStorage.setItem(rememberKey(orgId), JSON.stringify({ tax, validDays: validDays ?? remembered.validDays, terms }));
        } catch {
          /* only a help for the next quotation */
        }
        // The WhatsApp sheet and the preview read the saved quotation.
        await queryClient.fetchQuery({ queryKey: leadQuotationsKey(lead.id), queryFn: () => fetchLeadQuotations(orgId, lead.id), staleTime: 0 });
        void queryClient.invalidateQueries({ queryKey: ["leads-app", "quotation-paper", id] });
        refresh();
      }
      if (then === "preview") go(`lead/${lead.id}/quotation/${id}`);
      else openSheet({ kind: "wa", leadId: lead.id, message: "quote", quotationId: id });
    } catch (e) {
      say(e instanceof Error ? e.message : "Not saved. Check the internet and try again.");
    } finally {
      setSaving("");
    }
  };

  return (
    <>
      <BackBar title={number ? `Quotation ${shortQuoteNumber(number)}` : "New quotation"} sub={[lead.name, showMobile(lead.mobile)].filter(Boolean).join(", ")} onBack={() => back(`lead/${lead.id}`)} />
      <main className="la-scroll" style={{ padding: "14px 16px 20px" }} data-testid="lead-quotation">
        <div className="la-search" style={{ paddingRight: 6 }}>
          <Search size={20} />
          <input
            type="search"
            className="no-uppercase"
            aria-label="Add item"
            placeholder="Add item by name or barcode"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && /^\S{4,}$/.test(query.trim()) && found.length === 0 && void addBarcode(query)}
          />
          {query ? (
            <button type="button" className="la-mini" aria-label="Clear" onClick={() => setQuery("")}>
              <X size={20} />
            </button>
          ) : (
            <button type="button" className="la-mini" aria-label="Scan barcode" style={{ height: 38, borderRadius: 11, background: "#F0E9FD", color: "#5A22BF" }} onClick={() => setCamera(true)}>
              <ScanBarcode size={21} />
            </button>
          )}
        </div>
        {camera && <CameraBarcodeScannerDialog open onOpenChange={setCamera} onBarcodeScanned={(code) => void addBarcode(code)} showSuccessToast={false} />}

        {typed.length >= 2 && (
          <section className="la-qlist" data-testid="lead-item-search">
            {search.isLoading && (
              <div className="la-muted" style={{ padding: 16, textAlign: "center" }}>
                <Loader2 size={20} className="la-spin" style={{ margin: "0 auto" }} />
              </div>
            )}
            {!search.isLoading && found.length === 0 && (
              <div className="la-muted" style={{ padding: 16, textAlign: "center" }}>
                {search.isError ? "Could not search. Check the internet." : "No item found in Product Master."}
              </div>
            )}
            {found.map((g) => (
              <div key={g.key} style={{ padding: "11px 14px 12px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 16, fontWeight: 650 }}>
                  <span style={{ overflowWrap: "anywhere" }}>{g.name}</span>
                  <span>{rupees(g.variants[0].sale_price || g.variants[0].mrp)}</span>
                </div>
                {g.color && (
                  <div className="la-muted" style={{ fontSize: 14 }}>
                    {g.color}
                  </div>
                )}
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                  {g.variants.map((v) => {
                    const have = lines.find((l) => l.variantId === v.id)?.qty ?? 0;
                    const size = v.size && !/^(none|na|n\/a|-)$/i.test(v.size) ? v.size : "Add";
                    return (
                      <button key={v.id} type="button" className="la-size" aria-pressed={have > 0} aria-label={`Add ${g.name} ${size}`} onClick={() => add(v)}>
                        <b>{size}</b>
                        <span>{have > 0 ? `${have} added` : `${Number(v.stock_qty) || 0} in stock`}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </section>
        )}

        {lines.length === 0 && typed.length < 2 ? (
          <Empty title="Add the items" text="Search the item, tap its size. Rates come from Product Master." />
        ) : lines.length > 0 ? (
          <section className="la-qlist" aria-label="Items in the quotation">
            {lines.map((l) => (
              <div key={l.variantId} style={{ padding: "13px 14px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 17 }}>
                  <span style={{ fontWeight: 650, overflowWrap: "anywhere" }}>{l.name}</span>
                  <span style={{ fontWeight: 700 }}>{rupees(l.rate * l.qty)}</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 6 }}>
                  <div style={{ fontSize: 14.5, lineHeight: 1.35 }}>
                    <span className="la-muted">{quoteItemSub(l)}</span>
                    <br />
                    <span className="la-muted">
                      {rupees(l.rate)} each{l.gst ? `, GST ${l.gst}%` : ""}
                    </span>
                    {l.stock != null && l.qty > l.stock && <span style={{ display: "block", color: "var(--la-red)", fontWeight: 650 }}>More than the stock</span>}
                  </div>
                  <div className="la-qty">
                    <button type="button" aria-label={`Less ${l.name}`} onClick={() => setQty(l.variantId, l.qty - 1)}>
                      <Minus size={18} />
                    </button>
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label={`Qty ${l.name}`}
                      value={String(l.qty)}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => setQty(l.variantId, Number(e.target.value.replace(/\D/g, "").slice(0, 5)) || 1)}
                    />
                    <button type="button" aria-label={`More ${l.name}`} onClick={() => setQty(l.variantId, l.qty + 1)}>
                      <Plus size={18} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </section>
        ) : null}

        <div className="la-label">Discount</div>
        <div className="la-flexchips" role="group" aria-label="Discount">
          {discountChoices(maxDiscount).map((d) => (
            <Chip key={d} on={discount === d} onClick={() => setDiscount(d)}>
              {d === 0 ? "None" : `${d}%`}
            </Chip>
          ))}
        </div>
        <div className="la-label">Valid for</div>
        <div className="la-flexchips" role="group" aria-label="Valid for">
          {VALID_DAYS.map((d) => (
            <Chip key={d} on={validDays === d} onClick={() => setValidUntil(dayAfter(today, d))}>
              {d} days
            </Chip>
          ))}
        </div>
        {!more ? (
          <button type="button" className="la-plain" style={{ display: "flex", alignItems: "center", gap: 6, height: 46, marginTop: 6, color: "var(--la-violet-ink)", fontWeight: 650 }} onClick={() => setMore(true)}>
            <Plus size={18} />
            GST and terms
          </button>
        ) : (
          <>
            <div className="la-label">Rates</div>
            <div className="la-flexchips" role="group" aria-label="Rates">
              <Chip on={tax === "inclusive"} onClick={() => setTax("inclusive")}>
                GST included
              </Chip>
              <Chip on={tax === "exclusive"} onClick={() => setTax("exclusive")}>
                GST extra
              </Chip>
            </div>
            <label className="la-label" htmlFor="q-terms">
              Terms on the quotation
            </label>
            <textarea id="q-terms" rows={2} className="la-field no-uppercase" placeholder="Delivery, payment (shop terms print too)" value={terms} onChange={(e) => setTerms(e.target.value)} />
          </>
        )}
      </main>
      <div className="la-foot la-foot-up" style={{ display: "block" }}>
        {lines.length > 0 && (
          <>
            {discount > 0 && (
              <>
                <div className="la-sum">
                  <span>Items</span>
                  <span>{rupees(totals.gross)}</span>
                </div>
                <div className="la-sum">
                  <span>Discount {discount}%</span>
                  <span>− {rupees(totals.discount)}</span>
                </div>
              </>
            )}
            <div className="la-sum">
              <span>{tax === "exclusive" ? "GST" : "GST inside the rates"}</span>
              <span>{rupees(tax === "exclusive" ? totals.gst : totals.gstInside)}</span>
            </div>
          </>
        )}
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", margin: "4px 0 12px" }}>
          <span style={{ fontSize: 17, fontWeight: 650 }}>
            Total{" "}
            <span className="la-muted" style={{ fontSize: 14.5, fontWeight: 500 }}>
              {totals.pcs} pcs
            </span>
          </span>
          <span style={{ fontSize: 28, lineHeight: 1.1, fontWeight: 750 }}>{rupees(totals.net)}</span>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button type="button" className="la-cta-2" disabled={!!saving} onClick={() => void save("preview")}>
            {saving === "preview" && <Loader2 size={19} className="la-spin" />}
            Preview
          </button>
          <button type="button" className="la-cta-wa la-grow" disabled={!!saving} onClick={() => void save("send")}>
            {saving === "send" ? <Loader2 size={20} className="la-spin" /> : <WaIcon size={20} />}
            Send on WhatsApp
          </button>
        </div>
      </div>
    </>
  );
}

const PAPER_WIDTH = { a4: 794, a5: 559, "a5-horizontal": 794, thermal: 302 } as const;

/** The quotation exactly as the customer gets it. */
export function QuotationPreview({ lead, quotationId }: { lead: Lead; quotationId: string }) {
  const { orgId, settings, back, go, say, openSheet, refresh } = useLeadsApp();
  const { quotation, failed, retry, format: paper, template } = useQuotationPaper(quotationId);
  const pdf = useQuotationPdf(quotationId);
  const box = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.45);
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el || !quotation) return;
    const fit = () => {
      const s = Math.min(1, el.clientWidth / (page.current?.scrollWidth || PAPER_WIDTH[paper]));
      setScale(s);
      setHeight((page.current?.scrollHeight ?? 0) * s);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    if (page.current) watch.observe(page.current);
    return () => watch.disconnect();
  }, [quotation, paper]);

  const q = quotation as { quotation_number: string; status: string; quotation_date: string } | null;
  const share = async () => {
    if (!pdf.pdf) return say(pdf.failed ? "The PDF was not made. Go back and try again." : "Making the PDF, one moment");
    try {
      const how = await shareQuotationPdf(pdf.pdf, `Quotation ${q?.quotation_number ?? ""}`);
      if (how === "saved") say("PDF saved in Downloads");
      refresh();
    } catch {
      say("Could not share the PDF");
    }
  };

  return (
    <>
      {pdf.paper}
      <BackBar title={q ? `Quotation ${shortQuoteNumber(q.quotation_number)}` : "Quotation"} sub={q ? `${lead.name}, ${format(new Date(q.quotation_date), "d MMM yyyy")}` : lead.name} onBack={() => back(`lead/${lead.id}`)}>
        {q && (
          <button type="button" className="la-ghost" onClick={() => go(`lead/${lead.id}/quotation`)}>
            <Pencil size={18} />
            {q.status === "draft" ? "Change" : "New"}
          </button>
        )}
      </BackBar>
      <main className="la-scroll" style={{ padding: 16 }} data-testid="lead-quotation-preview">
        {failed ? (
          <Empty title="Could not open the quotation" text="Check the internet and try again.">
            <button type="button" className="la-cta" style={{ marginTop: 16 }} onClick={retry}>
              Try again
            </button>
          </Empty>
        ) : !quotation ? (
          <Loader2 size={24} className="la-spin" style={{ margin: "60px auto", display: "block" }} />
        ) : (
          <div ref={box} style={{ position: "relative", height: height || undefined, minHeight: 240, overflow: "hidden", borderRadius: 6, background: "#fff", boxShadow: "0 12px 32px rgba(36,16,58,0.14)" }}>
            <div ref={page} style={{ position: "absolute", left: 0, top: 0, width: PAPER_WIDTH[paper], transform: `scale(${scale})`, transformOrigin: "0 0", color: "#000" }}>
              <QuotationPaper quotation={quotation} settings={settings} organizationId={orgId} format={paper} template={template} />
            </div>
          </div>
        )}
      </main>
      <div className="la-foot la-foot-up">
        <button type="button" className="la-cta-2" disabled={!quotation} onClick={() => void share()}>
          {quotation && !pdf.pdf && !pdf.failed ? <Loader2 size={19} className="la-spin" /> : <Share2 size={19} />}
          Share
        </button>
        <button type="button" className="la-cta-wa la-grow" disabled={!quotation} onClick={() => openSheet({ kind: "wa", leadId: lead.id, message: "quote", quotationId })}>
          <WaIcon size={20} />
          Send on WhatsApp
        </button>
      </div>
    </>
  );
}

/** Every quotation made from a lead. */
export function QuotationsScreen() {
  const { orgId, leads, back, go } = useLeadsApp();
  const all = useQuery({ queryKey: ["leads-app", "quotations", "all", orgId], staleTime: 15_000, queryFn: () => fetchLeadQuotations(orgId) });
  const names = useMemo(() => new Map(leads.map((l) => [l.id, l.name])), [leads]);
  // Only of the leads this login sees.
  const rows = (all.data ?? []).filter((q) => names.has(q.lead_id));
  return (
    <>
      <BackBar title="All quotations" onBack={() => back("settings")} />
      <main className="la-scroll" style={{ paddingBottom: 24 }}>
        {all.isLoading ? (
          <Loader2 size={24} className="la-spin" style={{ margin: "60px auto", display: "block" }} />
        ) : rows.length === 0 ? (
          <div style={{ padding: 16 }}>
            <Empty title={all.isError ? "Could not load" : "No quotation yet"} text={all.isError ? "Check the internet and open again." : "Open a lead and tap Quotation."} />
          </div>
        ) : (
          <section className="la-panel" style={{ paddingTop: 4, paddingBottom: 4 }}>
            {rows.map((q) => (
              <QuotationLine key={q.id} q={q} name={names.get(q.lead_id)} onOpen={() => go(`lead/${q.lead_id}/quotation/${q.id}`)} />
            ))}
          </section>
        )}
      </main>
    </>
  );
}
