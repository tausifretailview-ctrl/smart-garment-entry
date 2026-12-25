import { memo } from "react";
import { Check, Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { purchaseBillDiscountFromPercent, purchaseBillDiscountPercent } from "@/utils/purchaseBillDiscount";

const inr2 = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export type PurchaseTotalsFooterProps = {
  /** Hidden while the Edit Product panel is open. */
  hidden: boolean;
  grossAmount: number;
  itemDiscount: number;
  taxableAmount: number;
  gstAmount: number;
  netAmount: number;
  discountAmount: number;
  otherCharges: number;
  /** Stable setters. */
  setDiscountAmount: (amount: number) => void;
  setOtherCharges: (amount: number) => void;
  /** Print Barcodes is offered while editing a saved bill's current lines. */
  showPrintBarcodes: boolean;
  lineCount: number;
  selectedForPrintCount: number;
  onPrintBarcodes: () => void;
  onSave: () => void;
  loading: boolean;
  excelImport: { current: number; total: number } | null;
  /** A large bill being saved in parts: lines saved so far. */
  saveProgress?: { saved: number; total: number } | null;
  isBillLocked: boolean;
};

/**
 * Purchase Entry footer, one dark row: Gross, Bill Disc % / ₹, Charges, the Disc / Taxable /
 * GST (+ Charges) breakdown, Net Payable, and Print Barcodes / Save. (The old
 * Cancel button had no action and was removed at the owner's request, Nov 2026.)
 * Moved out of PurchaseEntry.tsx unchanged (Plan Phase 4, S4).
 */
export const PurchaseTotalsFooter = memo(function PurchaseTotalsFooter({
  hidden,
  grossAmount,
  itemDiscount,
  taxableAmount,
  gstAmount,
  netAmount,
  discountAmount,
  otherCharges,
  setDiscountAmount,
  setOtherCharges,
  showPrintBarcodes,
  lineCount,
  selectedForPrintCount,
  onPrintBarcodes,
  onSave,
  loading,
  excelImport,
  saveProgress,
  isBillLocked,
}: PurchaseTotalsFooterProps) {
  const label = "purchase-footer-label text-[14px] font-extrabold uppercase tracking-wider text-slate-200 mr-2 whitespace-nowrap";
  const box = "h-10 text-[15px] text-right bg-white text-slate-800 font-bold font-mono border-0 rounded-sm";
  const sep = <div className="w-px h-8 bg-slate-600 mx-2.5 shrink-0" />;
  const totalDisc = itemDiscount + discountAmount;
  return (
    <footer className={cn("entry-page-footer purchase-footer-one-row shrink-0 relative z-40 shadow-[0_-10px_30px_rgba(0,0,0,0.4)]", hidden && "hidden")}>
      {/* One dark row (Dec 2026: totals bar and the Gross − Disc … = Net line were two rows). */}
      <div className="bg-gradient-to-r from-slate-800 to-slate-950 text-white overflow-x-auto border-t-2 border-green-600">
        <div className="flex items-center px-4 py-1.5 gap-0 min-w-max">
          <span className={label}>Gross Amt</span>
          <span className="bg-white/10 rounded-sm px-2.5 h-10 flex items-center text-[15px] font-bold font-mono tabular-nums min-w-[72px] justify-end">
            {Math.round(grossAmount).toLocaleString("en-IN")}
          </span>

          {sep}

          <span className={label}>Bill Disc %</span>
          <Input
            type="number"
            step="0.01"
            value={purchaseBillDiscountPercent(discountAmount, grossAmount)}
            onChange={(e) => {
              const pct = parseFloat(e.target.value) || 0;
              setDiscountAmount(purchaseBillDiscountFromPercent(pct, grossAmount));
            }}
            onWheel={(e) => (e.target as HTMLInputElement).blur()}
            placeholder="0"
            className={cn("w-[64px]", box)}
          />

          {sep}

          <span className={label}>Bill Disc ₹</span>
          <Input
            type="number"
            step="0.01"
            value={discountAmount || ""}
            onChange={(e) => setDiscountAmount(parseFloat(e.target.value) || 0)}
            onWheel={(e) => (e.target as HTMLInputElement).blur()}
            placeholder="0"
            className={cn("w-[72px]", box)}
          />

          {sep}

          <span className={label}>Charges</span>
          <Input
            type="number"
            step="0.01"
            value={otherCharges || ""}
            onChange={(e) => setOtherCharges(parseFloat(e.target.value) || 0)}
            onWheel={(e) => (e.target as HTMLInputElement).blur()}
            placeholder="0"
            className={cn("w-[72px]", box)}
          />

          {sep}

          {/* Taxable (+ Charges) / Disc · GST in two short lines, so Gross and Net are not shown twice. */}
          <div
            data-testid="purchase-footer-breakdown"
            className="purchase-footer-breakdown flex flex-col justify-center gap-0.5 font-mono text-[16px] font-bold leading-[1.15] text-slate-200 whitespace-nowrap"
          >
            <div className="flex items-center gap-2">
              <span>Taxable <span className="text-white font-bold">₹{inr2(taxableAmount)}</span></span>
              {otherCharges !== 0 && (
                <>
                  <span className="text-slate-500">{otherCharges > 0 ? "+" : "−"}</span>
                  <span>Charges <span className="text-white font-extrabold">₹{inr2(Math.abs(otherCharges))}</span></span>
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span>Disc <span className="text-red-300 font-extrabold">₹{totalDisc.toFixed(0)}</span></span>
              <span className="text-slate-500">·</span>
              <span>GST <span className="text-white font-extrabold">₹{inr2(gstAmount)}</span></span>
            </div>
          </div>

          <div className="ml-auto pl-4 flex items-center gap-3 shrink-0">
            <div className="pl-4 border-l-2 border-green-600/60 flex flex-col items-end">
              <span className="purchase-footer-net-label text-[12px] font-extrabold uppercase tracking-wider text-yellow-400 leading-none">Net Payable</span>
              <span className="purchase-footer-net text-[30px] font-black font-mono tabular-nums leading-none mt-1 text-green-400">₹{netAmount.toLocaleString("en-IN")}</span>
            </div>
            {showPrintBarcodes && (
              <Button
                onClick={onPrintBarcodes}
                disabled={lineCount === 0}
                size="sm"
                className="h-10 px-4 text-[13px] bg-purple-600 hover:bg-purple-500 text-white font-bold gap-1.5 border border-purple-400 shadow-sm"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Barcodes
                {selectedForPrintCount > 0 && ` (${selectedForPrintCount})`}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              onClick={onSave}
              disabled={loading || excelImport !== null || lineCount === 0 || isBillLocked}
              aria-busy={loading}
              className="h-10 px-5 text-[14px] bg-green-600 text-white hover:bg-green-500 font-extrabold gap-1.5 shadow-[0_0_15px_rgba(34,197,94,0.4)] disabled:pointer-events-none"
            >
              {excelImport ? (
                <><Loader2 className="h-3 w-3 animate-spin" /> Importing {excelImport.current.toLocaleString("en-IN")}/{excelImport.total.toLocaleString("en-IN")}...</>
              ) : loading && saveProgress ? (
                <span data-testid="purchase-save-progress" className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3 w-3 animate-spin" /> Saving {saveProgress.saved.toLocaleString("en-IN")}/{saveProgress.total.toLocaleString("en-IN")}...
                </span>
              ) : loading ? (
                <><Loader2 className="h-3 w-3 animate-spin" /> Saving...</>
              ) : (
                <><Check className="h-3 w-3" /> <span className="kbd-hint">Save Bill <kbd>Ctrl+S</kbd></span></>
              )}
            </Button>
          </div>
        </div>
      </div>
    </footer>
  );
});
