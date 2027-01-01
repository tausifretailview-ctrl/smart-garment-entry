import { memo, useMemo, type ReactNode } from "react";
import { Grid3x3, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useSaleLineRowSelect } from "@/hooks/useSaleLineRowSelect";
import { buildSizeGrid, SIZE_GRID_MOVABLE_COLS, type SizeGridLine, type SizeGridMovableCol } from "@/lib/saleBillSizeGrid";
import { buildSizeGridOrderView, orderCellNote, type OrderTone, type SizeGridOrderCell } from "@/lib/saleBillSizeGridOrder";
import type { SaleOrderLineQty } from "@/lib/saleOrderInvoiceLink";
import { sortSizes } from "@/utils/sizeSort";
import { BILL_COL_DRAG_CLASS, type BillColumnDragProps } from "@/hooks/useBillColumnOrder";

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
  /**
   * The picked Sale Order No.'s lines: each size then shows the ordered quantity, green when
   * the bill matches it and red when not. Null / undefined when no order is picked.
   */
  orderLines?: readonly SaleOrderLineQty[] | null;
  /** The user's column order (Settings → Sale "Drag to reorder bill columns"); app order when absent. */
  colOrder?: readonly SizeGridMovableCol[];
  /** Drag handlers for a heading; absent when dragging is off. */
  colDragProps?: (key: SizeGridMovableCol) => BillColumnDragProps;
};

/** Order match colours: green = as ordered, red = short or extra (or not in the order). */
const TONE_BOX: Record<OrderTone, string> = {
  match: "border-emerald-400 bg-emerald-50 text-emerald-800 focus-visible:ring-emerald-500",
  short: "border-red-400 bg-red-50 text-red-700 focus-visible:ring-red-500",
  extra: "border-red-400 bg-red-50 text-red-700 focus-visible:ring-red-500",
};
const TONE_TEXT: Record<OrderTone, string> = { match: "text-emerald-700", short: "text-red-600", extra: "text-red-600" };
const TONE_PILL: Record<OrderTone, string> = { match: "bg-emerald-600", short: "bg-red-600", extra: "bg-red-600" };

/** "of 3" under a size box; "no order" for a line the order does not have. */
function OrderNote({ cell }: { cell: SizeGridOrderCell }) {
  return (
    <span className={cn("mt-0.5 block text-[10px] font-bold leading-none", TONE_TEXT[cell.tone])} data-testid="sale-size-grid-order-note">
      {cell.notInOrder ? "no order" : `of ${plain(cell.required)}`}
    </span>
  );
}

const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plain = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });

const TH = "h-12 px-2 text-[13px] font-bold uppercase tracking-[.06em] text-white";

/**
 * Column widths (rem). A size column is only as wide as a 3-digit qty box, so a whole size group
 * fits; the product column takes whatever is left. Past the screen's width the lines area
 * scrolls sideways, with # and Product pinned on the left.
 */
const W = { idx: 2.5, product: 12, colour: 6, hsn: 5, size: 3.5, qty: 4.25, mrp: 5.5, rate: 7, disc: 5, gst: 4, amount: 8, action: 2.5 } as const;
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
export const SaleBillSizeGrid = memo(function SaleBillSizeGrid({
  lines,
  showMrp,
  showDiscPercent,
  showGst,
  showHsn,
  actions,
  orderLines,
  colOrder = SIZE_GRID_MOVABLE_COLS,
  colDragProps,
}: Props) {
  const grid = useMemo(() => buildSizeGrid(lines), [lines]);
  // Selected line: the whole row is shaded; click, typing or Up / Down arrow keys.
  const { tableRef, rowProps } = useSaleLineRowSelect(grid.rows.map((r) => r.reactKey));
  const order = useMemo(() => (orderLines ? buildSizeGridOrderView(grid, lines, orderLines) : null), [grid, lines, orderLines]);
  // Sizes the order needs that no bill line has yet get their own columns (in size order).
  const sizeCols = useMemo(() => {
    if (!order || order.extraColumns.length === 0) return grid.columns;
    const all = [...grid.columns, ...order.extraColumns];
    const labels = new Map(all.map((c) => [c.key, c.label]));
    const noSize = all.filter((c) => c.key === "—");
    return [...sortSizes(all.filter((c) => c.key !== "—").map((c) => c.key)).map((key) => ({ key, label: labels.get(key) ?? key })), ...noSize];
  }, [grid.columns, order]);
  const minWidthRem =
    W.idx + W.product + W.colour + (showHsn ? W.hsn : 0) + sizeCols.length * W.size + W.qty + (showMrp ? W.mrp : 0) + W.rate +
    (showDiscPercent ? W.disc : 0) + (showGst ? W.gst : 0) + W.amount + W.action;

  const notOnBill =
    order && order.notOnBill.length > 0 ? (
      <p className="text-[13px] font-semibold text-red-700" data-testid="sale-size-grid-order-missing">
        Ordered, not on the bill yet:{" "}
        {order.notOnBill
          .map((g) => `${g.name}${g.color ? ` ${g.color}` : ""} (${g.sizes.map((s) => `${s.size || "—"}×${plain(s.required)}`).join(", ")})`)
          .join(" · ")}
      </p>
    ) : null;
  // One cell across every column (an oversized colSpan makes the fixed-layout table squeeze them).
  const colCount =
    3 + (showHsn ? 1 : 0) + sizeCols.length + 1 + (showMrp ? 1 : 0) + 1 + (showDiscPercent ? 1 : 0) + (showGst ? 1 : 0) + 1 + 1;

  const shownCol: Record<SizeGridMovableCol, boolean> = {
    hsn: showHsn,
    sizes: sizeCols.length > 0,
    qty: true,
    mrp: showMrp,
    rate: true,
    disc: showDiscPercent,
    gst: showGst,
    amount: true,
  };
  const cols = colOrder.filter((k) => shownCol[k]);
  /** Fill each shown column in the user's order. */
  const inOrder = (cells: Record<SizeGridMovableCol, ReactNode>) => cols.map((k) => cells[k]);
  /** A heading that can be dragged (props + grab cursor + drop bar) when dragging is on. */
  const dragHead = (k: SizeGridMovableCol, className: string) =>
    colDragProps ? { ...colDragProps(k), className: cn(className, BILL_COL_DRAG_CLASS) } : { className };

  if (grid.rows.length === 0) {
    return (
      <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 text-slate-400" data-testid="sale-size-grid-empty">
        <Grid3x3 className="h-8 w-8" />
        <p className="text-sm font-medium">Scan or search a product to start the bill.</p>
        {notOnBill}
      </div>
    );
  }

  return (
    <table
      ref={tableRef}
      className="table-fixed border-separate border-spacing-0 erp-desktop-table erp-entry-lines-table"
      style={{ width: "100%", minWidth: `${minWidthRem}rem` }}
      aria-label="Invoice lines by size"
      data-testid="sale-size-grid"
    >
      <colgroup>
        <col style={{ width: `${W.idx}rem` }} />
        <col style={{ minWidth: `${W.product}rem` }} />
        <col style={{ width: `${W.colour}rem` }} />
        {inOrder({
          hsn: <col key="hsn" style={{ width: `${W.hsn}rem` }} />,
          sizes: sizeCols.map((c) => <col key={`size-${c.key}`} style={{ width: `${W.size}rem` }} data-testid="sale-size-grid-size-col" />),
          qty: <col key="qty" style={{ width: `${W.qty}rem` }} />,
          mrp: <col key="mrp" style={{ width: `${W.mrp}rem` }} />,
          rate: <col key="rate" style={{ width: `${W.rate}rem` }} />,
          disc: <col key="disc" style={{ width: `${W.disc}rem` }} />,
          gst: <col key="gst" style={{ width: `${W.gst}rem` }} />,
          amount: <col key="amount" style={{ width: `${W.amount}rem` }} />,
        })}
        <col style={{ width: `${W.action}rem` }} />
      </colgroup>
      <thead className="sticky top-0 z-10">
        <tr className="bg-slate-800">
          <th rowSpan={2} className={cn(TH, PIN_IDX, "rounded-tl-lg bg-slate-800 text-center")}>#</th>
          <th rowSpan={2} className={cn(TH, PIN_PRODUCT, "bg-slate-800 text-left shadow-[1px_0_0_#334155]")}>Product</th>
          <th rowSpan={2} className={cn(TH, "text-left")}>Colour</th>
          {inOrder({
            hsn: <th key="hsn" rowSpan={2} {...dragHead("hsn", cn(TH, "text-center"))}>HSN</th>,
            sizes: (
              <th
                key="sizes"
                colSpan={sizeCols.length}
                {...dragHead(
                  "sizes",
                  "h-6 border-b border-slate-600 bg-gradient-to-r from-indigo-700 to-blue-700 px-0 text-center text-[11px] font-bold uppercase tracking-[.18em] text-white/90",
                )}
              >
                {/* Stays in view next to the pinned product column while the sizes scroll. */}
                <span className="sticky inline-block px-2" style={{ left: `${W.idx + W.product + W.colour}rem` }}>
                  Size-wise qty
                </span>
              </th>
            ),
            qty: <th key="qty" rowSpan={2} {...dragHead("qty", cn(TH, "text-center"))}>Qty</th>,
            mrp: <th key="mrp" rowSpan={2} {...dragHead("mrp", cn(TH, "text-right"))}>MRP</th>,
            rate: <th key="rate" rowSpan={2} {...dragHead("rate", cn(TH, "text-right"))}>Rate</th>,
            disc: <th key="disc" rowSpan={2} {...dragHead("disc", cn(TH, "text-right"))}>Disc%</th>,
            gst: <th key="gst" rowSpan={2} {...dragHead("gst", cn(TH, "text-center"))}>GST%</th>,
            amount: <th key="amount" rowSpan={2} {...dragHead("amount", cn(TH, "bg-blue-700 text-right"))}>Amount</th>,
          })}
          <th rowSpan={2} className="rounded-tr-lg bg-slate-800" aria-hidden="true" />
        </tr>
        <tr className="bg-slate-700">
          {sizeCols.map((c) => (
            <th key={c.key} className="h-8 border-l border-slate-600/60 px-0.5 text-center" data-testid="sale-size-grid-size">
              <span className="inline-block max-w-full break-words rounded-md bg-white/15 px-1 py-0.5 text-[14px] font-black leading-tight text-white">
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
            data-row-line
            {...rowProps(row.reactKey)}
            className={cn("group transition-colors hover:bg-blue-50", i % 2 === 0 ? "bg-white" : "bg-slate-50")}
          >
            <td className={cn(PIN_IDX, "border-b border-slate-100 bg-inherit px-2 py-2 text-center text-[14px] text-slate-400")}>{i + 1}</td>
            <td className={cn(PIN_PRODUCT, "border-b border-slate-100 bg-inherit px-3 py-2")}>
              <div className="sale-grid-name text-[14px] font-semibold leading-tight text-slate-900">{row.productName}</div>
            </td>
            <td className="border-b border-l border-slate-100 px-2 py-2" data-testid="sale-size-grid-colour">
              {row.color ? (
                <span className="sale-grid-colour inline-block max-w-full break-words rounded-md bg-violet-50 px-2 py-0.5 text-[13px] font-bold uppercase leading-tight text-violet-800 ring-1 ring-violet-200">
                  {row.color}
                </span>
              ) : (
                <span className="text-slate-300">—</span>
              )}
            </td>
            {inOrder({
              hsn: <td key="hsn" className="border-b border-slate-100 px-2 text-center text-[15px] font-bold tabular-nums text-slate-800">{row.hsnCode || "—"}</td>,
              sizes: sizeCols.map((c) => {
              const cell = row.cells[c.key];
              const oc = order?.cells[row.key]?.[c.key];
              if (!cell && oc?.orderOnly) {
                // Ordered, not on the bill yet: nothing to type into until it is scanned.
                return (
                  <td
                    key={c.key}
                    className="border-b border-l border-slate-100 px-0.5 py-1.5 text-center"
                    title={orderCellNote(oc)}
                    data-testid={`sale-size-grid-cell-${c.key}`}
                    data-order-tone={oc.tone}
                  >
                    <span className="mx-auto block h-9 w-full max-w-[3rem] rounded-md border border-dashed border-red-400 bg-red-50 text-[17px] font-black leading-9 tabular-nums text-red-700">
                      0
                    </span>
                    <OrderNote cell={oc} />
                  </td>
                );
              }
              if (!cell) {
                return (
                  <td key={c.key} className="border-b border-l border-slate-100 px-0.5 text-center text-slate-200" aria-hidden="true">
                    ·
                  </td>
                );
              }
              const one = cell.lineIds.length === 1;
              return (
                <td
                  key={c.key}
                  className="border-b border-l border-slate-100 px-0.5 py-1.5 text-center"
                  data-testid={`sale-size-grid-cell-${c.key}`}
                  data-order-tone={oc?.tone}
                  title={oc ? orderCellNote(oc) : undefined}
                >
                  {one ? (
                    <Input
                      type="number"
                      inputMode="decimal"
                      data-row-field={`qty-${c.key}`}
                      min="0"
                      aria-label={`Qty ${row.productName}${row.color ? ` ${row.color}` : ""} size ${c.label}`}
                      value={cell.qty || ""}
                      onChange={(e) => actions.handleQtyInputChange(cell.lineIds[0], e.target.value)}
                      onBlur={() => actions.handleQtyInputBlur(cell.lineIds[0])}
                      onWheel={(e) => (e.target as HTMLInputElement).blur()}
                      className={cn(
                        "mx-auto h-9 w-full max-w-[3rem] rounded-md border px-1 text-center text-[17px] font-black tabular-nums text-slate-900 shadow-none focus-visible:bg-white focus-visible:ring-1 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none",
                        oc ? cn("border-2", TONE_BOX[oc.tone]) : "border-amber-200 bg-amber-50/60 focus-visible:ring-amber-400",
                      )}
                    />
                  ) : (
                    <span
                      className={cn(
                        "inline-block w-full max-w-[3rem] rounded-md py-1.5 text-[17px] font-black tabular-nums",
                        oc ? cn("border-2", TONE_BOX[oc.tone]) : "bg-slate-100 text-slate-700",
                      )}
                      title={`${cell.lineIds.length} lines of this size — change them in the Barcode wise view`}
                    >
                      {plain(cell.qty)}
                    </span>
                  )}
                  {oc ? <OrderNote cell={oc} /> : null}
                </td>
              );
            }),
              qty: (
              <td key="qty" className="border-b border-l border-slate-100 px-1 text-center">
              {order?.rows[row.key] ? (
                <span
                  className={cn(
                    "sale-grid-pill inline-block min-w-[2.5rem] rounded-full px-2 py-0.5 text-[13px] font-black tabular-nums text-white",
                    TONE_PILL[order.rows[row.key].tone],
                  )}
                  title={`Billed ${plain(row.totalQty)} · ordered ${plain(order.rows[row.key].required)}`}
                  data-testid="sale-size-grid-row-qty"
                >
                  {plain(row.totalQty)}/{plain(order.rows[row.key].required)}
                </span>
              ) : (
                <span className="sale-grid-pill inline-block min-w-[2.5rem] rounded-full bg-blue-600 px-2 py-0.5 text-[14px] font-black tabular-nums text-white" data-testid="sale-size-grid-row-qty">
                  {plain(row.totalQty)}
                </span>
              )}
            </td>
              ),
              mrp: <td key="mrp" className="border-b border-slate-100 px-2 text-right text-[16px] font-bold tabular-nums text-slate-900">{row.mrp ? plain(row.mrp) : "—"}</td>,
              rate: (
              <td key="rate" className="border-b border-slate-100 px-1.5 py-1">
              <Input
                type="number"
                min="0"
                data-row-field="rate"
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
              ),
              disc: (
              <td key="disc" className="border-b border-slate-100 px-1.5 py-1">
                <Input
                  type="number"
                  min="0"
                  max="100"
                  data-row-field="disc"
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
              ),
              gst: (
              <td key="gst" className="border-b border-slate-100 px-1 text-center text-[15px] font-bold text-slate-800">
                {row.gstPercent === null ? "mixed" : `${row.gstPercent}%`}
              </td>
              ),
              amount: (
              <td key="amount" className="border-b border-slate-100 bg-blue-50/50 px-2 text-right text-[15px] font-bold tabular-nums text-blue-700" data-testid="sale-size-grid-row-amount">
              {money(row.amount)}
            </td>
              ),
            })}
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
        {order ? (
          <tr className={notOnBill ? "bg-red-50" : "bg-slate-50"} data-testid="sale-size-grid-order-legend">
            <td colSpan={colCount} className="border-b border-slate-200 px-3 py-2">
              <div className="sticky left-3 inline-flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] font-semibold text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3.5 w-3.5 rounded-sm border-2 border-emerald-400 bg-emerald-50" /> As ordered
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3.5 w-3.5 rounded-sm border-2 border-red-400 bg-red-50" /> Not matching the order (short / extra)
                </span>
                <span>“of N” = quantity in the sale order</span>
                {notOnBill}
              </div>
            </td>
          </tr>
        ) : null}
      </tbody>
      <tfoot className="sticky bottom-0 z-10">
        <tr className="bg-slate-900 text-white" data-testid="sale-size-grid-total">
          <td className={cn(PIN_IDX, "bg-slate-900 px-2 py-2.5")} />
          <td className={cn(PIN_PRODUCT, "bg-slate-900 px-3 py-2.5 text-[13px] font-bold uppercase tracking-wider text-slate-300 shadow-[1px_0_0_#334155]")}>
            Total · {grid.rows.length} article{grid.rows.length === 1 ? "" : "s"}
          </td>
          <td className="bg-slate-900" />
          {inOrder({
            hsn: <td key="hsn" />,
            sizes: sizeCols.map((c) => (
              <td key={`size-${c.key}`} className="border-l border-slate-700 px-0.5 py-2.5 text-center text-[15px] font-bold tabular-nums">
                {grid.totals.bySize[c.key] ? plain(grid.totals.bySize[c.key]) : ""}
              </td>
            )),
            qty: (
          <td
            key="qty"
            className={cn(
              "border-l border-slate-700 px-1 text-center text-[16px] font-black tabular-nums",
              order ? (order.totals.tone === "match" ? "text-emerald-300" : "text-red-300") : "text-amber-300",
            )}
            title={order ? `Billed ${plain(grid.totals.qty)} · ordered ${plain(order.totals.required)}` : undefined}
            data-testid="sale-size-grid-total-qty"
          >
            {order ? `${plain(grid.totals.qty)}/${plain(order.totals.required)}` : plain(grid.totals.qty)}
          </td>
            ),
            mrp: <td key="mrp" />,
            rate: <td key="rate" />,
            disc: <td key="disc" />,
            gst: <td key="gst" />,
            amount: <td key="amount" className="bg-blue-700 px-2 text-right text-[15px] font-black tabular-nums">{money(grid.totals.amount)}</td>,
          })}
          <td className="bg-slate-900" />
        </tr>
      </tfoot>
    </table>
  );
});
