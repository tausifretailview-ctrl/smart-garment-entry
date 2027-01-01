/**
 * Purchase entry on the phone (Tausif, 1 Jan 2027): supplier from a drop-down, product search or
 * barcode scan, a size-wise qty window for each product, totals, Save. One screen for the Field
 * Sales app (salesmen with the right) and the owner app.
 *
 * The bill is kept on the phone while it is typed. Save is one call (save_phone_purchase,
 * SQL 247): new products, sizes, barcodes and the bill are saved together, and 2-3 users can save
 * at the same moment. See src/lib/phonePurchase.ts.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ChevronDown,
  Loader2,
  PackagePlus,
  PackageSearch,
  Pencil,
  Printer,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { DateInput } from "@/components/ui/date-input";
import { ErrorDialog } from "@/components/ui/error-dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { CameraBarcodeScannerDialog } from "@/components/CameraBarcodeScannerDialog";
import { useBlockBackWhile } from "@/hooks/useBlockBackWhile";
import { useDcVisibility } from "@/hooks/useDcVisibility";
import { useProductFieldSettings, useSettings } from "@/hooks/useSettings";
import { useSupplierBrandDiscounts } from "@/hooks/useSupplierBrandDiscounts";
import { STALE_LIVE } from "@/lib/queryStaleTimes";
import { cn } from "@/lib/utils";
import {
  articleLines,
  articleQty,
  billHasWork,
  buildPhonePurchasePayload,
  emptyBill,
  emptyForm,
  findArticleByBarcode,
  formOfArticle,
  isSameInvoiceError,
  norm,
  NO_SIZE,
  phoneBillTotals,
  phoneDraftKey,
  readPhoneDraft,
  readPhonePurchaseSettings,
  savePhonePurchase,
  searchPurchaseArticles,
  validateBill,
  writePhoneDraft,
  type ArticleRow,
  type BillArticle,
  type PhoneBill,
  type SavedPurchase,
} from "@/lib/phonePurchase";
import { PurchaseArticleSheet, type ArticleSheetInput, type FieldConfig } from "./PurchaseArticleSheet";
import { PurchaseSupplierField, rememberSupplier } from "./PurchaseSupplierField";
import { cleanMoney, inr, PURCHASE_ACCENTS, type PurchaseAccent, type PurchaseAccentName } from "./purchaseAccent";

const newKey = () =>
  typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
const today = () => format(new Date(), "yyyy-MM-dd");

const isNoSignal = (e: unknown) =>
  /failed to fetch|networkerror|network request failed|load failed|timed? ?out/i.test(String((e as { message?: string } | null)?.message ?? e ?? ""));

export function PhonePurchaseEntry({
  organizationId,
  userId,
  accent: accentName,
  safeTop,
  onBack,
}: {
  organizationId: string;
  userId: string;
  accent: PurchaseAccentName;
  safeTop: string;
  onBack: () => void;
}) {
  const accent = PURCHASE_ACCENTS[accentName];
  const queryClient = useQueryClient();
  const { data: orgSettings } = useSettings();
  const settings = useMemo(() => readPhonePurchaseSettings(orgSettings as never), [orgSettings]);
  const fields = useProductFieldSettings() as FieldConfig;
  const dc = useDcVisibility();
  const draftKey = phoneDraftKey(organizationId, userId);

  const [startDraft] = useState(() => readPhoneDraft(localStorage, draftKey));
  const [bill, setBill] = useState<PhoneBill>(() => startDraft?.bill ?? emptyBill(today()));
  const [draftTime, setDraftTime] = useState<number | null>(startDraft?.savedAt ?? null);
  /** Sent with every Save of this bill; see PhoneDraft. */
  const entryAt = useRef<string | null>(startDraft?.entryAt ?? null);

  const [term, setTerm] = useState("");
  const [debounced, setDebounced] = useState("");
  const [sheet, setSheet] = useState<ArticleSheetInput | null>(null);
  const [scanOpen, setScanOpen] = useState(false);
  const [scanBusy, setScanBusy] = useState(false);
  const [notFound, setNotFound] = useState<string | null>(null);
  const [extrasOpen, setExtrasOpen] = useState(!!(startDraft?.bill.discount || startDraft?.bill.otherCharges));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<{ title: string; message: string } | null>(null);
  const [sameInvoice, setSameInvoice] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [saved, setSaved] = useState<{ bill: SavedPurchase; differs: boolean } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useBlockBackWhile(saving);
  const { getBrandDiscountForProduct } = useSupplierBrandDiscounts(bill.supplierId);

  const patch = useCallback((p: Partial<PhoneBill>) => setBill((b) => ({ ...b, ...p })), []);

  // DC User login: every purchase is a DC purchase, as on the computer.
  useEffect(() => {
    if (dc.isDcUser && !bill.isDc) patch({ isDc: true });
  }, [dc.isDcUser, bill.isDc, patch]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(term.trim()), 280);
    return () => window.clearTimeout(t);
  }, [term]);

  // The bill stays on the phone: after each change, and when the app goes to the back.
  const billRef = useRef(bill);
  billRef.current = bill;
  const savedRef = useRef(false);
  const keepDraft = useCallback(() => {
    if (savedRef.current) return;
    writePhoneDraft(localStorage, draftKey, { bill: billRef.current, entryAt: entryAt.current, savedAt: Date.now() });
  }, [draftKey]);
  useEffect(() => {
    const t = window.setTimeout(keepDraft, 500);
    return () => window.clearTimeout(t);
  }, [bill, keepDraft]);
  useEffect(() => {
    const hide = () => document.visibilityState === "hidden" && keepDraft();
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      keepDraft();
    };
  }, [keepDraft]);

  const search = useQuery({
    queryKey: ["phone-purchase-search", organizationId, debounced],
    queryFn: () => searchPurchaseArticles(organizationId, debounced),
    enabled: debounced.length >= 2,
    staleTime: STALE_LIVE,
  });
  const rows = search.data ?? [];

  const totals = phoneBillTotals(bill, settings);

  const openRow = (row: ArticleRow, focus?: { color: string; size: string } | null) => {
    if (settings.imeiShop && row.product.requires_imei !== false) {
      setProblem({
        title: "Add this one on the computer",
        message: `${row.product.product_name} needs an IMEI number for each piece. Purchase it from the computer's Purchase Bill.`,
      });
      return;
    }
    const on = bill.articles.find((a) => a.identity === row.identity && a.rates && a.rates.pur === row.rates.pur && a.rates.sale === row.rates.sale && a.rates.mrp === row.rates.mrp);
    if (on) {
      setSheet({ article: on, editing: true, focus });
      return;
    }
    const brandDisc = getBrandDiscountForProduct(row.product.brand, row.product.product_name);
    setSheet({
      article: {
        key: newKey(),
        product: row.product,
        identity: row.identity,
        rates: row.rates,
        form: formOfArticle(row.product, row.rates, settings, brandDisc),
        groupIds: [],
        colors: row.colors,
        extraSizes: [],
        sizeRates: false,
        companyBarcode: false,
        cells: [],
      },
      editing: false,
      focus,
    });
  };

  const openNew = (name: string, barcode = "") => {
    const asBarcode = !!barcode && settings.barcodeMode !== "none";
    setNotFound(null);
    setSheet({
      article: {
        key: newKey(),
        product: null,
        identity: null,
        rates: null,
        form: { ...emptyForm(settings), productName: name.toUpperCase() },
        groupIds: [],
        colors: [],
        extraSizes: [],
        sizeRates: false,
        companyBarcode: asBarcode,
        cells: asBarcode
          ? [{ color: "", size: NO_SIZE, qty: 1, barcode, variantId: null, existingBarcode: "", stock: 0 }]
          : [],
      },
      editing: false,
    });
  };

  const onScanned = async (code: string) => {
    const clean = code.trim();
    if (!clean) return;
    setScanBusy(true);
    setNotFound(null);
    try {
      const hit = await findArticleByBarcode(organizationId, clean);
      if (hit) {
        setTerm("");
        openRow(hit.row, { color: hit.color, size: hit.size });
      } else {
        setNotFound(clean);
      }
    } catch (e) {
      setProblem({ title: "Scan did not work", message: isNoSignal(e) ? "No internet. Check the signal and scan again." : String((e as Error).message) });
    } finally {
      setScanBusy(false);
    }
  };

  const putArticle = (a: BillArticle) => {
    setBill((b) => {
      const i = b.articles.findIndex((x) => x.key === a.key);
      const articles = i >= 0 ? b.articles.map((x) => (x.key === a.key ? a : x)) : [...b.articles, a];
      return { ...b, articles };
    });
    setSheet(null);
    setTerm("");
    setDebounced("");
  };

  const startNew = () => {
    savedRef.current = false;
    entryAt.current = null;
    writePhoneDraft(localStorage, draftKey, { bill: emptyBill(today()), entryAt: null, savedAt: Date.now() });
    setBill(emptyBill(today()));
    setDraftTime(null);
    setSaved(null);
    setExtrasOpen(false);
    setNotFound(null);
  };

  const save = async (allowSameInvoice = false) => {
    if (saving) return;
    const invalid = validateBill(bill);
    if (invalid) {
      setProblem({ title: invalid, message: "The bill is not complete yet." });
      return;
    }
    if (navigator.onLine === false) {
      setProblem({ title: "No internet", message: "The bill is kept on this phone. Press Save again when the signal is back." });
      return;
    }
    setSaving(true);
    try {
      entryAt.current ??= new Date().toISOString();
      keepDraft();
      const result = await savePhonePurchase(
        organizationId,
        buildPhonePurchasePayload(bill, settings, entryAt.current, { allowSameInvoice }),
      );
      // The answer of an earlier Save was lost and the bill was changed since: say so.
      const differs =
        result.already_saved &&
        (Number(result.total_qty) !== totals.qty || Math.abs(Number(result.net_amount) - totals.netAmount) >= 1);
      savedRef.current = true;
      localStorage.removeItem(draftKey);
      rememberSupplier(organizationId, result ? bill.supplierId : null);
      setSaved({ bill: result, differs });
      for (const key of ["phone-purchase-search", "phone-purchase-article", "phone-purchase-mine", "phone-purchase-suppliers", "owner-purchase-dash", "owner-purchase-items"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    } catch (e) {
      const message = String((e as { message?: string } | null)?.message ?? e);
      if (isSameInvoiceError(e)) setSameInvoice(message);
      else if (isNoSignal(e)) {
        setProblem({
          title: "No answer from the shop",
          message: "The signal dropped. The bill is kept on this phone. Press Save again: it will not be saved twice.",
        });
      } else {
        setProblem({ title: "Bill not saved", message: `${message.replace(/^Error:\s*/, "")} Nothing was saved. The bill is kept on this phone.` });
      }
    } finally {
      setSaving(false);
    }
  };

  if (saved) {
    return <SavedView saved={saved} accent={accent} safeTop={safeTop} onNew={startNew} onBack={onBack} />;
  }

  const showResults = debounced.length >= 2 && term.trim().length >= 2;

  return (
    <div className="flex h-[100dvh] max-h-full flex-col bg-slate-100 text-slate-900" data-testid="pp-entry">
      <header className={cn("shrink-0 text-white shadow-sm", accent.header)} style={{ paddingTop: safeTop }}>
        <div className="flex h-14 items-center gap-1 px-1.5">
          <button
            type="button"
            onClick={onBack}
            disabled={saving}
            aria-label="Back"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:bg-white/20"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <h1 className="min-w-0 flex-1 truncate text-[18px] font-bold">New purchase bill</h1>
          {billHasWork(bill) ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => setConfirmClear(true)}
              className="h-10 shrink-0 rounded-full px-3 text-[13.5px] font-semibold active:bg-white/20"
            >
              Clear
            </button>
          ) : null}
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 pb-6 pt-3">
        {draftTime && billHasWork(bill) ? (
          <p className="flex items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[13px] font-medium text-amber-900">
            Unsaved bill from {format(draftTime, "dd MMM, h:mm a")}
            <button type="button" aria-label="Hide" onClick={() => setDraftTime(null)} className="-mr-1 flex h-8 w-8 items-center justify-center">
              <X className="h-4 w-4" />
            </button>
          </p>
        ) : null}

        {/* supplier, bill no., date */}
        <section className="rounded-2xl bg-white p-3 shadow-sm">
          <PurchaseSupplierField organizationId={organizationId} accent={accent} bill={bill} onChange={patch} disabled={saving} />
          <div className="mt-2.5 grid grid-cols-2 gap-2.5">
            <label className="block min-w-0">
              <span className="mb-1 block text-[12.5px] font-semibold text-slate-600">Supplier bill no.</span>
              <input
                value={bill.supplierInvoiceNo}
                disabled={saving}
                onChange={(e) => patch({ supplierInvoiceNo: e.target.value.toUpperCase() })}
                placeholder="Auto if blank"
                autoComplete="off"
                data-testid="pp-invoice-no"
                className={cn(accent.input, "h-11")}
              />
            </label>
            <label className="block min-w-0">
              <span className="mb-1 block text-[12.5px] font-semibold text-slate-600">Bill date</span>
              <DateInput
                value={bill.billDate}
                max={today()}
                disabled={saving}
                onChange={(e) => patch({ billDate: e.target.value })}
                aria-label="Bill date"
                className={cn(accent.input, "h-11")}
              />
            </label>
          </div>
        </section>

        {/* products */}
        <section className="rounded-2xl bg-white p-3 shadow-sm">
          <div className="flex gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-500" />
              <input
                ref={searchRef}
                value={term}
                disabled={saving}
                onChange={(e) => {
                  setTerm(e.target.value);
                  setNotFound(null);
                }}
                onKeyDown={(e) => {
                  // A Bluetooth / USB scanner types the code and presses Enter.
                  if (e.key === "Enter" && /^[A-Za-z]{0,4}\d{4,}$/.test(term.trim())) {
                    e.preventDefault();
                    void onScanned(term);
                  }
                }}
                placeholder="Product or barcode"
                enterKeyHint="search"
                autoComplete="off"
                data-testid="pp-search"
                className={cn(accent.input, "h-12 pl-10 pr-10")}
              />
              {term ? (
                <button type="button" aria-label="Clear search" onClick={() => setTerm("")} className="absolute right-0.5 top-0.5 flex h-11 w-10 items-center justify-center text-slate-500">
                  <X className="h-5 w-5" />
                </button>
              ) : null}
            </div>
            <button
              type="button"
              aria-label="Scan barcode"
              disabled={saving || scanBusy}
              onClick={() => setScanOpen(true)}
              className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-xl", accent.solid)}
            >
              {scanBusy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}
            </button>
          </div>

          {notFound ? (
            <div className="mt-2.5 rounded-xl bg-amber-50 p-3">
              <p className="text-[13.5px] font-semibold text-amber-900">Barcode {notFound} is not in the shop.</p>
              <button type="button" onClick={() => openNew("", notFound)} className={cn("mt-2 h-10 rounded-xl px-4 text-[14px] font-bold", accent.solid)}>
                Add as new product
              </button>
            </div>
          ) : null}

          {showResults ? (
            <div className="-mx-3 mt-2.5 border-t border-slate-100" data-testid="pp-results">
              {search.isFetching && rows.length === 0 ? (
                <p className="flex items-center gap-2 px-4 py-4 text-[14px] text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin" /> Searching…
                </p>
              ) : search.error && rows.length === 0 ? (
                <button type="button" onClick={() => void search.refetch()} className="block w-full px-4 py-4 text-left text-[14px] font-semibold text-red-600">
                  Search did not work. Tap to try again.
                </button>
              ) : rows.length === 0 ? (
                <p className="px-4 pb-1 pt-3 text-[14px] text-slate-600">No product named “{term.trim()}”.</p>
              ) : null}
              {rows.slice(0, 40).map((row) => (
                <ResultRow key={row.key} row={row} accent={accent} onClick={() => openRow(row)} />
              ))}
            </div>
          ) : null}
          <button
            type="button"
            disabled={saving}
            onClick={() => openNew(showResults && rows.length === 0 ? term.trim() : "")}
            data-testid="pp-new-product"
            className={cn("mt-2.5 flex h-11 w-full items-center justify-center gap-2 rounded-xl text-[14.5px] font-bold", accent.soft)}
          >
            <PackagePlus className="h-5 w-5" />
            {showResults && rows.length === 0 ? `Add “${term.trim().toUpperCase()}” as new product` : "New product"}
          </button>
        </section>

        {/* the bill */}
        {bill.articles.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-8 text-center">
            <PackageSearch className="h-10 w-10 text-slate-400" strokeWidth={1.6} />
            <p className="mt-2 text-[14.5px] font-semibold text-slate-700">No products yet</p>
            <p className="mt-0.5 text-[13px] text-slate-500">Search or scan a product, then type the qty of each size.</p>
          </div>
        ) : (
          <section className="space-y-2.5" data-testid="pp-articles">
            {bill.articles.map((a) => (
              <ArticleCard
                key={a.key}
                article={a}
                accent={accent}
                disabled={saving}
                onEdit={() => setSheet({ article: a, editing: true })}
                onRemove={() => setBill((b) => ({ ...b, articles: b.articles.filter((x) => x.key !== a.key) }))}
              />
            ))}
          </section>
        )}

        {bill.articles.length > 0 ? (
          <section className="rounded-2xl bg-white shadow-sm">
            <button
              type="button"
              onClick={() => setExtrasOpen((o) => !o)}
              aria-expanded={extrasOpen}
              className="flex h-12 w-full items-center justify-between px-3.5 text-[14px] font-semibold text-slate-800"
            >
              Discount, other charges
              <ChevronDown className={cn("h-5 w-5 text-slate-500 transition-transform", extrasOpen && "rotate-180")} />
            </button>
            {extrasOpen ? (
              <div className="space-y-3 px-3 pb-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <AmountField accent={accent} label="Bill discount ₹" value={bill.discount} onChange={(n) => patch({ discount: n })} disabled={saving} />
                  <AmountField accent={accent} label="Other charges ₹" value={bill.otherCharges} onChange={(n) => patch({ otherCharges: n })} disabled={saving} />
                </div>
                {!dc.hideDc && accentName === "blue" ? (
                  <label className="flex h-11 items-center gap-2.5 text-[14px] font-semibold text-slate-800">
                    <input
                      type="checkbox"
                      checked={bill.isDc}
                      disabled={saving || dc.isDcUser}
                      onChange={(e) => patch({ isDc: e.target.checked })}
                      className={cn("h-5 w-5", accent.check)}
                    />
                    DC purchase (no GST)
                  </label>
                ) : null}
              </div>
            ) : null}
            <dl className="space-y-1.5 border-t border-slate-100 px-3.5 py-3 text-[13.5px] text-slate-700">
              <TotalRow label={`Goods (${totals.qty} pcs)`} value={inr(totals.grossBeforeDiscount)} />
              {totals.itemDiscount + bill.discount > 0 ? <TotalRow label="Discount" value={`- ${inr(totals.itemDiscount + bill.discount)}`} /> : null}
              {totals.gstAmount > 0 ? <TotalRow label="GST" value={inr(totals.gstAmount)} /> : null}
              {bill.otherCharges > 0 ? <TotalRow label="Other charges" value={inr(bill.otherCharges)} /> : null}
              {Math.abs(totals.roundOff) >= 0.005 ? <TotalRow label="Round off" value={totals.roundOff.toFixed(2)} /> : null}
            </dl>
          </section>
        ) : null}
      </div>

      <footer
        className="shrink-0 border-t border-slate-200 bg-white px-3 pt-2.5 shadow-[0_-6px_16px_rgba(15,23,42,0.06)]"
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 0.7rem)" }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[12.5px] font-semibold text-slate-600" data-testid="pp-total-qty">
              {totals.qty} pcs{totals.gstAmount > 0 ? " · with GST" : ""}
            </p>
            <p className="truncate text-[23px] font-extrabold leading-tight tabular-nums" data-testid="pp-net">
              {inr(totals.netAmount, 0)}
            </p>
          </div>
          <button
            type="button"
            disabled={saving || totals.qty === 0}
            onClick={() => void save()}
            data-testid="pp-save"
            className={cn("flex h-[54px] min-w-[10rem] shrink-0 items-center justify-center gap-2 rounded-2xl px-6 text-[17px] font-bold disabled:bg-slate-200 disabled:text-slate-500", accent.solid)}
          >
            {saving ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" /> Saving…
              </>
            ) : (
              "Save bill"
            )}
          </button>
        </div>
      </footer>

      <PurchaseArticleSheet
        input={sheet}
        organizationId={organizationId}
        settings={settings}
        fields={fields}
        accent={accent}
        onClose={() => setSheet(null)}
        onDone={putArticle}
        onPickArticle={(row) => openRow(row)}
      />
      <CameraBarcodeScannerDialog
        open={scanOpen}
        onOpenChange={setScanOpen}
        onBarcodeScanned={(code) => {
          setScanOpen(false);
          void onScanned(code);
        }}
        showSuccessToast={false}
      />
      <ErrorDialog
        open={!!problem}
        onOpenChange={(o) => !o && setProblem(null)}
        title={problem?.title}
        message={problem?.message ?? ""}
        severity="warning"
      />
      <AlertDialog open={!!sameInvoice} onOpenChange={(o) => !o && setSameInvoice(null)}>
        <AlertDialogContent className="max-w-[340px] rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>This supplier bill is already saved</AlertDialogTitle>
            <AlertDialogDescription>{sameInvoice} Someone may have added it already. Check before saving it again.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Do not save</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setSameInvoice(null);
                void save(true);
              }}
            >
              Save again
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent className="max-w-[320px] rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Clear this bill?</AlertDialogTitle>
            <AlertDialogDescription>The supplier and all products typed here are removed. Nothing was saved yet.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep bill</AlertDialogCancel>
            <AlertDialogAction className="bg-red-600 hover:bg-red-700" onClick={startNew}>
              Clear bill
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function sizeRange(sizes: string[]): string {
  if (sizes.length === 0) return "";
  return sizes.length <= 4 ? sizes.join(", ") : `${sizes[0]} to ${sizes[sizes.length - 1]}`;
}

function ResultRow({ row, accent, onClick }: { row: ArticleRow; accent: PurchaseAccent; onClick: () => void }) {
  const p = row.product;
  const details = [p.brand, p.category, p.style].filter(Boolean).join(" · ");
  const line2 = [sizeRange(row.sizes), row.colors.length > 2 ? `${row.colors.length} colours` : row.colors.join(", ")].filter(Boolean).join(" · ");
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="pp-result"
      className="flex w-full items-center gap-3 border-b border-slate-100 px-4 py-2.5 text-left last:border-0 active:bg-slate-50"
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15.5px] font-bold text-slate-900">{p.product_name}</span>
        {details ? <span className="block truncate text-[12.5px] text-slate-600">{details}</span> : null}
        {line2 ? <span className="block truncate text-[12.5px] text-slate-600">{line2}</span> : null}
      </span>
      <span className="shrink-0 text-right">
        <span className={cn("block text-[15px] font-bold tabular-nums", accent.text)}>{inr(row.rates.pur, 0)}</span>
        {row.rates.mrp > 0 ? <span className="block text-[12px] tabular-nums text-slate-600">MRP {inr(row.rates.mrp, 0)}</span> : null}
        <span className={cn("block text-[12px] font-semibold tabular-nums", row.stock > 0 ? "text-slate-700" : "text-red-600")}>Stock {row.stock}</span>
      </span>
    </button>
  );
}

function ArticleCard({
  article,
  accent,
  disabled,
  onEdit,
  onRemove,
}: {
  article: BillArticle;
  accent: PurchaseAccent;
  disabled: boolean;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const lines = articleLines(article);
  const amount = lines.reduce((s, l) => s + l.lineTotal, 0);
  const f = article.form;
  const colours = [...new Set(lines.map((l) => l.cell.color))];
  return (
    <article className="overflow-hidden rounded-2xl bg-white shadow-sm" data-testid="pp-article">
      <button type="button" disabled={disabled} onClick={onEdit} className="block w-full px-3.5 pb-2.5 pt-3 text-left active:bg-slate-50">
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0">
            <span className="block truncate text-[16px] font-bold text-slate-900">
              {f.productName}
              {article.product ? null : <span className="ml-1.5 rounded-full bg-emerald-50 px-1.5 py-0.5 align-middle text-[11px] font-bold text-emerald-700">New</span>}
            </span>
            <span className="block truncate text-[12.5px] text-slate-600">
              {[f.brand, article.sizeRates ? "" : `Rate ${inr(Number(f.pur), 0)}`, Number(f.disc) > 0 ? `Disc ${f.disc}%` : "", `GST ${f.gst}%`].filter(Boolean).join(" · ")}
            </span>
          </span>
          <span className="shrink-0 text-right">
            <span className="block text-[16px] font-extrabold tabular-nums text-slate-900">{inr(amount)}</span>
            <span className="block text-[12.5px] font-semibold text-slate-600">{articleQty(article)} pcs</span>
          </span>
        </span>
        <span className="mt-2 block space-y-1.5">
          {colours.map((c) => (
            <span key={c || "-"} className="flex flex-wrap items-center gap-1.5">
              {c ? <span className="text-[12.5px] font-bold text-slate-700">{c}</span> : null}
              {lines
                .filter((l) => l.cell.color === c)
                .map((l) => (
                  <span key={l.cell.size} className={cn("rounded-lg px-2 py-0.5 text-[13px] font-bold tabular-nums", accent.soft)}>
                    {norm(l.cell.size) === norm(NO_SIZE) ? `${l.qty} pcs` : `${l.cell.size} × ${l.qty}`}
                  </span>
                ))}
            </span>
          ))}
        </span>
      </button>
      <div className="flex border-t border-slate-100">
        <button type="button" disabled={disabled} onClick={onEdit} className="flex h-11 flex-1 items-center justify-center gap-1.5 text-[13.5px] font-semibold text-slate-700 active:bg-slate-50">
          <Pencil className="h-4 w-4" /> Change
        </button>
        <span className="w-px bg-slate-100" />
        <button
          type="button"
          disabled={disabled}
          onClick={onRemove}
          aria-label={`Remove ${f.productName}`}
          className="flex h-11 flex-1 items-center justify-center gap-1.5 text-[13.5px] font-semibold text-red-600 active:bg-red-50"
        >
          <Trash2 className="h-4 w-4" /> Remove
        </button>
      </div>
    </article>
  );
}

function TotalRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt>{label}</dt>
      <dd className="font-semibold tabular-nums text-slate-900">{value}</dd>
    </div>
  );
}

function AmountField({
  accent,
  label,
  value,
  onChange,
  disabled,
}: {
  accent: PurchaseAccent;
  label: string;
  value: number;
  onChange: (n: number) => void;
  disabled: boolean;
}) {
  const [text, setText] = useState(value ? String(value) : "");
  useEffect(() => {
    setText((t) => ((Number(t) || 0) === value ? t : value ? String(value) : ""));
  }, [value]);
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-[12.5px] font-semibold text-slate-600">{label}</span>
      <input
        inputMode="decimal"
        value={text}
        placeholder="0"
        disabled={disabled}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const t = cleanMoney(e.target.value);
          setText(t);
          onChange(Number(t) || 0);
        }}
        className={cn(accent.input, "h-11 tabular-nums")}
      />
    </label>
  );
}

/** Lines of a saved bill with the barcode each size got. */
export function SavedLines({ items }: { items: SavedPurchase["items"] }) {
  return (
    <ul className="divide-y divide-slate-100 rounded-2xl bg-white px-3.5 shadow-sm" data-testid="pp-saved-lines">
      {items.map((i, n) => (
        <li key={n} className="flex items-center justify-between gap-3 py-2.5">
          <span className="min-w-0">
            <span className="block truncate text-[14.5px] font-semibold text-slate-900">
              {[i.product_name, i.color, norm(i.size) === norm(NO_SIZE) ? "" : i.size].filter(Boolean).join(" · ")}
            </span>
            <span className="block truncate text-[13px] tabular-nums text-slate-600">{i.barcode || "No barcode"}</span>
          </span>
          <span className="shrink-0 text-[15px] font-bold tabular-nums">{Number(i.qty)} pcs</span>
        </li>
      ))}
    </ul>
  );
}

export function PrintOnComputerNote({ billNo }: { billNo: string }) {
  return (
    <p className="flex items-start gap-2.5 rounded-2xl bg-white p-3.5 text-[13.5px] leading-snug text-slate-700 shadow-sm">
      <Printer className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" />
      <span>
        Barcode labels: on the computer open <b>Purchase Bills</b>, find <b>{billNo}</b> and press <b>Print Barcodes</b>.
      </span>
    </p>
  );
}

function SavedView({
  saved,
  accent,
  safeTop,
  onNew,
  onBack,
}: {
  saved: { bill: SavedPurchase; differs: boolean };
  accent: PurchaseAccent;
  safeTop: CSSProperties["paddingTop"];
  onNew: () => void;
  onBack: () => void;
}) {
  const b = saved.bill;
  const hasBarcodes = b.items.some((i) => i.barcode);
  return (
    <div className="flex h-[100dvh] max-h-full flex-col bg-slate-100 text-slate-900" data-testid="pp-saved">
      <div className={cn("shrink-0 px-5 pb-6 text-center text-white", accent.header)} style={{ paddingTop: `calc(${safeTop} + 1.75rem)` }}>
        <CheckCircle2 className="mx-auto h-12 w-12" strokeWidth={2} />
        <h1 className="mt-2 text-[20px] font-bold">Purchase bill saved</h1>
        <p className="mt-0.5 text-[28px] font-extrabold leading-tight tabular-nums" data-testid="pp-saved-no">
          {b.software_bill_no}
        </p>
        <p className="mt-1 text-[14px] font-medium text-white/90">
          {b.supplier_name} · {Number(b.total_qty) || 0} pcs · {inr(Number(b.net_amount), 0)}
        </p>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-6 pt-3">
        {saved.differs ? (
          <p className="rounded-2xl bg-amber-50 p-3.5 text-[13.5px] font-medium leading-snug text-amber-900">
            This bill was already saved by your first press of Save, before your last change. Correct it on the computer in Purchase Bills.
          </p>
        ) : null}
        {hasBarcodes ? <PrintOnComputerNote billNo={b.software_bill_no} /> : null}
        <SavedLines items={b.items} />
      </div>
      <div className="grid shrink-0 grid-cols-2 gap-2.5 border-t border-slate-200 bg-white px-3 pt-2.5" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 0.7rem)" }}>
        <button type="button" onClick={onBack} className="h-[52px] rounded-2xl border border-slate-300 bg-white text-[15.5px] font-bold text-slate-800 active:bg-slate-50">
          Done
        </button>
        <button type="button" onClick={onNew} data-testid="pp-new-bill" className={cn("h-[52px] rounded-2xl text-[15.5px] font-bold", accent.solid)}>
          New bill
        </button>
      </div>
    </div>
  );
}
