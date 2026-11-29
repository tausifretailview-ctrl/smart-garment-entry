import { memo, useMemo } from "react";
import { Grid3x3, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { buildSizeGrid, type SizeGridLine } from "@/lib/saleBillSizeGrid";

export type SaleBillSizeGridActions = {
  handleQtyInputChange: (id: string, raw: string) => void;
  handleQtyInputBlur: (id: string) => void;
  updateSalePrice: (id: string, salePrice: number) => void;
  updateDiscountPercent: (id: string, discountPercent: number) => void;
  /** Remove several lines at once (one row = all its sizes). */
  removeItems: (ids: string[]) => void;
};

type Props = {
  /** Filled lines, newest first (as the barcode view shows them). */
  lines: SizeGridLine[];
  showMrp: boolean;
  showDiscPercent: boolean;
  showGst: boolean;
  showHsn: boolean;
  /** Page handlers behind one object that never changes (see SaleBillRowActions). */
  actions: SaleBillSizeGridActions;
};

const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plain = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });

const TH = "h-12 px-2 text-[13px] font-bold uppercase tracking-[.06em] text-white";

/**
 * Column widths (rem). A size column is only as wide as a 3-digit qty box, so a whole size group
 * fits; the product column takes whatever is left. Past the screen's width the lines area
 * scrolls sideways, with # and Product pinned on the left.
 */
const W = { idx: 2.5, product: 13, hsn: 5, size: 3.5, qty: 4.25, mrp: 5.5, rate: 7, disc: 5, gst: 4, amount: 8, action: 2.5 } as const;
/** Pinned columns: solid backgrounds so the sizes scroll underneath them. */
const PIN_IDX = "sticky left-0 z-[2]";
const PIN_PRODUCT = "sticky left-[2.5rem] z-[2] shadow-[1px_0_0_#e2e8f0]";
const NUM_BOX =
  "h-9 w-full text-right text-[15px] font-semibold tabular-nums bg-white border border-slate-200 shadow-none rounded-sm focus-visible:ring-1 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none";

/**
 * Sale Bill → Size wise view: one row per article (product, colour, rate) with a quantity box
 * under each size, totals per size at the bottom. Quantities, rate and Disc % change the bill's
 * lines through the same handlers as the barcode view (stock checks included). A size the
 * article is not on the bill in yet is added by scanning or searching, as always.
 */
export const SaleBillSizeGrid = memo(function SaleBillSizeGrid({ lines, showMrp, showDiscPercent, showGst, showHsn, actions }: Props) {
  const grid = useMemo(() => buildSizeGrid(lines), [lines]);
  const sizeCols = grid.columns;
  const minWidthRem =
    W.idx + W.product + (showHsn ? W.hsn : 0) + sizeCols.length * W.size + W.qty + (showMrp ? W.mrp : 0) + W.rate +
    (showDiscPercent ? W.disc : 0) + (showGst ? W.gst : 0) + W.amount + W.action;

  if (grid.rows.length === 0) {
    return (
      <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 text-slate-400" data-testid="sale-size-grid-empty">
        <Grid3x3 className="h-8 w-8" />
        <p className="text-sm font-medium">Scan or search a product to start the bill.</p>
      </div>
    );
  }

  return (
    <table
      className="table-fixed border-separate border-spacing-0 erp-desktop-table erp-entry-lines-table"
      style={{ width: "100%", minWidth: `${minWidthRem}rem` }}
      aria-label="Invoice lines by size"
      data-testid="sale-size-grid"
    >
      <colgroup>
        <col style={{ width: `${W.idx}rem` }} />
        <col style={{ minWidth: `${W.product}rem` }} />
        {showHsn && <col style={{ width: `${W.hsn}rem` }} />}
        {sizeCols.map((c) => (
          <col key={c.key} style={{ width: `${W.size}rem` }} data-testid="sale-size-grid-size-col" />
        ))}
        <col style={{ width: `${W.qty}rem` }} />
        {showMrp && <col style={{ width: `${W.mrp}rem` }} />}
        <col style={{ width: `${W.rate}rem` }} />
        {showDiscPercent && <col style={{ width: `${W.disc}rem` }} />}
        {showGst && <col style={{ width: `${W.gst}rem` }} />}
        <col style={{ width: `${W.amount}rem` }} />
        <col style={{ width: `${W.action}rem` }} />
      </colgroup>
      <thead className="sticky top-0 z-10">
        <tr className="bg-slate-800">
          <th rowSpan={2} className={cn(TH, PIN_IDX, "rounded-tl-lg bg-slate-800 text-center")}>#</th>
          <th rowSpan={2} className={cn(TH, PIN_PRODUCT, "bg-slate-800 text-left shadow-[1px_0_0_#334155]")}>Product</th>
          {showHsn && <th rowSpan={2} className={cn(TH, "text-center")}>HSN</th>}
          <th colSpan={sizeCols.length} className="h-6 border-b border-slate-600 bg-gradient-to-r from-indigo-700 to-blue-700 px-0 text-center text-[11px] font-bold uppercase tracking-[.18em] text-white/90">
            {/* Stays in view next to the pinned product column while the sizes scroll. */}
            <span className="sticky inline-block px-2" style={{ left: `${W.idx + W.product}rem` }}>
              Size-wise qty
            </span>
          </th>
          <th rowSpan={2} className={cn(TH, "text-center")}>Qty</th>
          {showMrp && <th rowSpan={2} className={cn(TH, "text-right")}>MRP</th>}
          <th rowSpan={2} className={cn(TH, "text-right")}>Rate</th>
          {showDiscPercent && <th rowSpan={2} className={cn(TH, "text-right")}>Disc%</th>}
          {showGst && <th rowSpan={2} className={cn(TH, "text-center")}>GST%</th>}
          <th rowSpan={2} className={cn(TH, "bg-blue-700 text-right")}>Amount</th>
          <th rowSpan={2} className="rounded-tr-lg bg-slate-800" aria-hidden="true" />
        </tr>
        <tr className="bg-slate-700">
          {sizeCols.map((c) => (
            <th key={c.key} className="h-8 border-l border-slate-600/60 px-0.5 text-center" data-testid="sale-size-grid-size">
              <span className="inline-block max-w-full break-words rounded-md bg-white/15 px-1 py-0.5 text-[12px] font-extrabold leading-tight text-white">
                {c.label}
              </span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {grid.rows.map((row, i) => (
          <tr
            key={row.reactKey}
            data-testid="sale-size-grid-row"
            className={cn("group transition-colors hover:bg-blue-50", i % 2 === 0 ? "bg-white" : "bg-slate-50")}
          >
            <td className={cn(PIN_IDX, "border-b border-slate-100 bg-inherit px-2 py-2 text-center text-[14px] text-slate-400")}>{i + 1}</td>
            <td className={cn(PIN_PRODUCT, "border-b border-slate-100 bg-inherit px-3 py-2")}>
              <div className="text-[14px] font-semibold leading-tight text-slate-900">{row.productName}</div>
              {row.color ? (
                <span className="mt-1 inline-block rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700 ring-1 ring-violet-200">
                  {row.color}
                </span>
              ) : null}
            </td>
            {showHsn && <td className="border-b border-slate-100 px-2 text-center text-[13px] text-slate-600">{row.hsnCode || "—"}</td>}
            {sizeCols.map((c) => {
              const cell = row.cells[c.key];
              if (!cell) {
                return (
                  <td key={c.key} className="border-b border-l border-slate-100 px-0.5 text-center text-slate-200" aria-hidden="true">
                    ·
                  </td>
                );
              }
              const one = cell.lineIds.length === 1;
              return (
                <td key={c.key} className="border-b border-l border-slate-100 px-0.5 py-1.5 text-center" data-testid={`sale-size-grid-cell-${c.key}`}>
                  {one ? (
                    <Input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      aria-label={`Qty ${row.productName}${row.color ? ` ${row.color}` : ""} size ${c.label}`}
                      value={cell.qty || ""}
                      onChange={(e) => actions.handleQtyInputChange(cell.lineIds[0], e.target.value)}
                      onBlur={() => actions.handleQtyInputBlur(cell.lineIds[0])}
                      onWheel={(e) => (e.target as HTMLInputElement).blur()}
                      className="mx-auto h-9 w-full max-w-[3rem] rounded-md border border-amber-200 bg-amber-50/60 px-1 text-center text-[16px] font-bold tabular-nums shadow-none focus-visible:bg-white focus-visible:ring-1 focus-visible:ring-amber-400 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                  ) : (
                    <span
                      className="inline-block w-full max-w-[3rem] rounded-md bg-slate-100 py-1.5 text-[16px] font-bold tabular-nums text-slate-700"
                      title={`${cell.lineIds.length} lines of this size — change them in the Barcode wise view`}
                    >
                      {plain(cell.qty)}
                    </span>
                  )}
                </td>
              );
            })}
            <td className="border-b border-l border-slate-100 px-1 text-center">
              <span className="inline-block min-w-[2.5rem] rounded-full bg-blue-600 px-2 py-0.5 text-[14px] font-black tabular-nums text-white" data-testid="sale-size-grid-row-qty">
                {plain(row.totalQty)}
              </span>
            </td>
            {showMrp && <td className="border-b border-slate-100 px-2 text-right text-[15px] tabular-nums text-slate-700">{row.mrp ? plain(row.mrp) : "—"}</td>}
            <td className="border-b border-slate-100 px-1.5 py-1">
              <Input
                type="number"
                min="0"
                aria-label={`Rate ${row.productName}${row.color ? ` ${row.color}` : ""}`}
                title="Rate for every size in this row"
                value={row.salePrice || ""}
                onChange={(e) => {
                  const v = parseFloat(e.target.value) || 0;
                  for (const id of row.lineIds) actions.updateSalePrice(id, v);
                }}
                onWheel={(e) => (e.target as HTMLInputElement).blur()}
                className={NUM_BOX}
              />
            </td>
            {showDiscPercent && (
              <td className="border-b border-slate-100 px-1.5 py-1">
                <Input
                  type="number"
                  min="0"
                  max="100"
                  aria-label={`Disc % ${row.productName}${row.color ? ` ${row.color}` : ""}`}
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
            )}
            {showGst && (
              <td className="border-b border-slate-100 px-1 text-center text-[14px] font-semibold text-slate-600">
                {row.gstPercent === null ? "mixed" : `${row.gstPercent}%`}
              </td>
            )}
            <td className="border-b border-slate-100 bg-blue-50/50 px-2 text-right text-[15px] font-bold tabular-nums text-blue-700" data-testid="sale-size-grid-row-amount">
              {money(row.amount)}
            </td>
            <td className="border-b border-slate-100 px-1 text-center">
              <button
                type="button"
                aria-label={`Remove ${row.productName}${row.color ? ` ${row.color}` : ""}`}
                title="Remove this row (all its sizes)"
                onClick={() => {
                  if (row.lineIds.length > 1 && !window.confirm(`Remove ${row.productName}${row.color ? ` ${row.color}` : ""} (${row.lineIds.length} sizes) from the bill?`)) return;
                  actions.removeItems(row.lineIds);
                }}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-300 opacity-60 transition hover:bg-red-50 hover:text-red-600 group-hover:opacity-100"
              >
                <X className="h-4 w-4" />
              </button>
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot className="sticky bottom-0 z-10">
        <tr className="bg-slate-900 text-white" data-testid="sale-size-grid-total">
          <td className={cn(PIN_IDX, "bg-slate-900 px-2 py-2.5")} />
          <td className={cn(PIN_PRODUCT, "bg-slate-900 px-3 py-2.5 text-[13px] font-bold uppercase tracking-wider text-slate-300 shadow-[1px_0_0_#334155]")}>
            Total · {grid.rows.length} article{grid.rows.length === 1 ? "" : "s"}
          </td>
          {showHsn && <td />}
          {sizeCols.map((c) => (
            <td key={c.key} className="border-l border-slate-700 px-0.5 py-2.5 text-center text-[15px] font-bold tabular-nums">
              {grid.totals.bySize[c.key] ? plain(grid.totals.bySize[c.key]) : ""}
            </td>
          ))}
          <td className="border-l border-slate-700 px-1 text-center text-[16px] font-black tabular-nums text-amber-300">{plain(grid.totals.qty)}</td>
          {showMrp && <td />}
          <td />
          {showDiscPercent && <td />}
          {showGst && <td />}
          <td className="bg-blue-700 px-2 text-right text-[15px] font-black tabular-nums">{money(grid.totals.amount)}</td>
          <td className="bg-slate-900" />
        </tr>
      </tfoot>
    </table>
  );
});
