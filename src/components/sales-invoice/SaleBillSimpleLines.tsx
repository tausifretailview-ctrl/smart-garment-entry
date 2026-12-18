import { memo, useMemo } from "react";
import { ListOrdered, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { buildSimpleBill, type SizeGridLine } from "@/lib/saleBillSizeGrid";
import type { SaleBillSizeGridActions } from "@/components/sales-invoice/SaleBillSizeGrid";

type Props = {
  /** Filled lines, newest first (as the barcode view shows them). */
  lines: SizeGridLine[];
  showMrp: boolean;
  showDiscPercent: boolean;
  showGst: boolean;
  /** Same handlers as the size wise view (stock checks included). */
  actions: SaleBillSizeGridActions;
};

const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plain = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });
const fixed2 = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const TH = "h-10 border-r border-slate-600 px-2 text-[12px] font-bold uppercase tracking-[.06em] text-white";
const TD = "border-b border-r border-slate-200 px-2 py-1";
const NUM_BOX =
  "h-8 w-full text-right text-[14px] font-semibold tabular-nums bg-white border border-slate-200 shadow-none rounded-sm px-1.5 focus-visible:ring-1 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none";

/**
 * Sale Bill → Simple view (Dec 2026): the look of the offline Windows wholesale software some
 * shops are used to. One row per article (product at one rate); each colour on its own line in
 * the row with size | qty boxes. Qty, rate and Disc % change the bill's lines through the same
 * handlers as the other views. Turned on per shop in Settings → Sale → "Sale Bill lines view".
 */
export const SaleBillSimpleLines = memo(function SaleBillSimpleLines({ lines, showMrp, showDiscPercent, showGst, actions }: Props) {
  const bill = useMemo(() => buildSimpleBill(lines), [lines]);

  if (bill.rows.length === 0) {
    return (
      <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 text-slate-400" data-testid="sale-simple-empty">
        <ListOrdered className="h-8 w-8" />
        <p className="text-sm font-medium">Type an item name or code to start the bill.</p>
      </div>
    );
  }

  return (
    <table
      className="w-full min-w-[60rem] table-fixed border-separate border-spacing-0 tabular-nums"
      aria-label="Invoice lines, one row per item"
      data-testid="sale-simple-lines"
    >
      <colgroup>
        <col style={{ width: 48 }} />
        <col style={{ width: 240 }} />
        {showMrp ? <col style={{ width: 92 }} /> : null}
        <col />
        <col style={{ width: 76 }} />
        <col style={{ width: 108 }} />
        {showGst ? <col style={{ width: 80 }} /> : null}
        {showDiscPercent ? <col style={{ width: 80 }} /> : null}
        <col style={{ width: 128 }} />
        <col style={{ width: 40 }} />
      </colgroup>
      <thead className="sticky top-0 z-10">
        <tr className="bg-slate-800">
          <th className={cn(TH, "rounded-tl-lg text-center")}>No</th>
          <th className={cn(TH, "text-left")}>Item (code)</th>
          {showMrp ? <th className={cn(TH, "text-right")}>MRP</th> : null}
          <th className={cn(TH, "text-left")}>Colour &amp; size / qty</th>
          <th className={cn(TH, "text-center")}>Qty</th>
          <th className={cn(TH, "text-right")}>Rate</th>
          {showGst ? <th className={cn(TH, "text-center")}>GST</th> : null}
          {showDiscPercent ? <th className={cn(TH, "text-right")}>Disc %</th> : null}
          <th className={cn(TH, "bg-blue-700 text-right")}>Amount</th>
          <th className="rounded-tr-lg bg-slate-800 p-0" aria-hidden="true" />
        </tr>
      </thead>
      <tbody>
        {bill.rows.map((row, i) => (
          <tr
            key={row.reactKey}
            data-testid="sale-simple-row"
            className={cn("group transition-colors hover:bg-blue-50 focus-within:bg-blue-100/70", i % 2 === 0 ? "bg-white" : "bg-slate-50")}
          >
            <td className={cn(TD, "text-center text-[14px] font-semibold text-slate-500")}>{i + 1}</td>
            <td className={cn(TD, "text-[14px] font-bold leading-tight text-slate-900")}>{row.productName}</td>
            {showMrp ? <td className={cn(TD, "text-right text-[14px] font-semibold text-slate-500")}>{row.mrp ? fixed2(row.mrp) : "—"}</td> : null}
            <td className={TD}>
              <div className="flex flex-col gap-1 py-0.5">
                {row.colours.map((c) => (
                  <div key={c.key} className="flex flex-wrap items-center gap-1" data-testid="sale-simple-colour">
                    <span className="min-w-[4.5rem] rounded border border-slate-300 bg-slate-100 px-1.5 py-[3px] text-[12px] font-extrabold uppercase leading-none text-slate-800">
                      {c.color || "—"}
                    </span>
                    {c.sizes.map((s) => {
                      const one = s.cell.lineIds.length === 1;
                      return (
                        <span
                          key={s.key}
                          className="inline-flex items-stretch overflow-hidden rounded border border-slate-300 text-[12px] leading-none"
                          data-testid={`sale-simple-size-${s.key}`}
                        >
                          <span className="flex items-center bg-slate-200 px-1.5 font-semibold text-slate-700">{s.label}</span>
                          {one ? (
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              aria-label={`Qty ${row.productName}${c.color ? ` ${c.color}` : ""} size ${s.label}`}
                              value={s.cell.qty || ""}
                              onChange={(e) => actions.handleQtyInputChange(s.cell.lineIds[0], e.target.value)}
                              onBlur={() => actions.handleQtyInputBlur(s.cell.lineIds[0])}
                              onWheel={(e) => (e.target as HTMLInputElement).blur()}
                              className="h-[22px] w-8 bg-white px-1 text-center font-extrabold text-blue-700 outline-none focus:bg-amber-50 focus:ring-1 focus:ring-inset focus:ring-amber-400 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                            />
                          ) : (
                            <span
                              className="flex items-center bg-white px-1.5 font-extrabold text-blue-700"
                              title={`${s.cell.lineIds.length} lines of this size — change them in the Barcode wise view`}
                            >
                              {plain(s.cell.qty)}
                            </span>
                          )}
                        </span>
                      );
                    })}
                  </div>
                ))}
              </div>
            </td>
            <td className={cn(TD, "text-center")}>
              <span className="inline-block min-w-[2.25rem] rounded-full bg-blue-600 px-2 py-0.5 text-[13px] font-black text-white" data-testid="sale-simple-row-qty">
                {plain(row.totalQty)}
              </span>
            </td>
            <td className={TD}>
              <Input
                type="number"
                min="0"
                aria-label={`Rate ${row.productName}`}
                title="Rate for every colour and size in this row"
                value={row.salePrice || ""}
                onChange={(e) => {
                  const v = parseFloat(e.target.value) || 0;
                  for (const id of row.lineIds) actions.updateSalePrice(id, v);
                }}
                onWheel={(e) => (e.target as HTMLInputElement).blur()}
                className={NUM_BOX}
              />
            </td>
            {showGst ? (
              <td className={cn(TD, "text-center text-[12px] font-semibold text-slate-600")}>
                {row.gstPercent === null ? "mixed" : `GST ${row.gstPercent}%`}
              </td>
            ) : null}
            {showDiscPercent ? (
              <td className={TD}>
                <Input
                  type="number"
                  min="0"
                  max="100"
                  aria-label={`Disc % ${row.productName}`}
                  title={row.discountPercent === null ? "Sizes have different Disc %: typing sets one for all" : "Disc % for every size in this row"}
                  placeholder={row.discountPercent === null ? "mixed" : "0"}
                  value={row.discountPercent || ""}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value) || 0;
                    for (const id of row.lineIds) actions.updateDiscountPercent(id, v);
                  }}
                  onWheel={(e) => (e.target as HTMLInputElement).blur()}
                  className={NUM_BOX}
                />
              </td>
            ) : null}
            <td className={cn(TD, "text-right text-[14px] font-extrabold text-emerald-700")} data-testid="sale-simple-row-amount">
              {money(row.amount)}
            </td>
            <td className="border-b border-slate-200 px-1 py-0 text-center">
              <button
                type="button"
                aria-label={`Remove ${row.productName}`}
                title="Remove this item (all its colours and sizes)"
                onClick={() => {
                  if (row.lineIds.length > 1 && !window.confirm(`Remove ${row.productName} (${row.lineIds.length} sizes) from the bill?`)) return;
                  actions.removeItems(row.lineIds);
                }}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-300 transition hover:bg-red-50 hover:text-red-600 group-hover:text-slate-500"
              >
                <X className="h-4 w-4" />
              </button>
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot className="sticky bottom-0 z-10">
        <tr className="bg-slate-900 text-white" data-testid="sale-simple-total">
          <td className="px-2 py-2" />
          <td className="px-2 py-2 text-[12px] font-bold uppercase tracking-wider text-slate-300" colSpan={showMrp ? 3 : 2}>
            Total · {bill.rows.length} item{bill.rows.length === 1 ? "" : "s"}
          </td>
          <td className="px-1 py-2 text-center text-[15px] font-black text-amber-300" data-testid="sale-simple-total-qty">{plain(bill.totals.qty)}</td>
          <td className="p-0" colSpan={1 + (showGst ? 1 : 0) + (showDiscPercent ? 1 : 0)} />
          <td className="bg-blue-700 px-2 py-2 text-right text-[15px] font-black">{money(bill.totals.amount)}</td>
          <td className="p-0" />
        </tr>
      </tfoot>
    </table>
  );
});
