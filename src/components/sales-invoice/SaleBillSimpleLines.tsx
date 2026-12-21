import { memo, useMemo } from "react";
import { ListOrdered, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { buildSimpleBill, buildSizeGrid, sizeKeyOf, type SizeGridLine } from "@/lib/saleBillSizeGrid";
import { buildSizeGridOrderView, orderCellNote, type OrderTone } from "@/lib/saleBillSizeGridOrder";
import type { SaleOrderLineQty } from "@/lib/saleOrderInvoiceLink";
import type { SaleBillSizeGridActions } from "@/components/sales-invoice/SaleBillSizeGrid";

type Props = {
  /** Filled lines, newest first (as the barcode view shows them). */
  lines: SizeGridLine[];
  showMrp: boolean;
  showDiscPercent: boolean;
  showGst: boolean;
  /** Same handlers as the size wise view (stock checks included). */
  actions: SaleBillSizeGridActions;
  /**
   * The picked Sale Order No.'s lines: each size then shows the ordered quantity ("of 3"),
   * green when the bill matches it and red when not. Null / undefined when no order is picked.
   */
  orderLines?: readonly SaleOrderLineQty[] | null;
};

/** Order match colours (same as the Size wise view): green = as ordered, red = short / extra. */
const TONE_SIZE: Record<OrderTone, string> = {
  match: "border-emerald-500 ring-1 ring-emerald-400",
  short: "border-red-500 ring-1 ring-red-400",
  extra: "border-red-500 ring-1 ring-red-400",
};
const TONE_QTY: Record<OrderTone, string> = { match: "bg-emerald-50 text-emerald-800", short: "bg-red-50 text-red-700", extra: "bg-red-50 text-red-700" };
const TONE_TEXT: Record<OrderTone, string> = { match: "text-emerald-700", short: "text-red-600", extra: "text-red-600" };
const TONE_PILL: Record<OrderTone, string> = { match: "bg-emerald-600", short: "bg-red-600", extra: "bg-red-600" };

const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plain = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });
const fixed2 = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Size as the order typed it (for an ordered size no bill line has yet). */
function orderSizeLabel(key: string, orderLines?: readonly SaleOrderLineQty[] | null): string {
  const hit = orderLines?.find((o) => sizeKeyOf(String(o.size ?? "")) === key);
  return String(hit?.size ?? "").trim() || key;
}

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
export const SaleBillSimpleLines = memo(function SaleBillSimpleLines({ lines, showMrp, showDiscPercent, showGst, actions, orderLines }: Props) {
  const bill = useMemo(() => buildSimpleBill(lines), [lines]);
  // Simple rows' colour lines are the size wise rows, so the size wise order match is reused.
  const order = useMemo(() => (orderLines ? buildSizeGridOrderView(buildSizeGrid(lines), lines, orderLines) : null), [lines, orderLines]);
  const notOnBill =
    order && order.notOnBill.length > 0 ? (
      <p className="text-[13px] font-semibold text-red-700" data-testid="sale-simple-order-missing">
        Ordered, not on the bill yet:{" "}
        {order.notOnBill
          .map((g) => `${g.name}${g.color ? ` ${g.color}` : ""} (${g.sizes.map((x) => `${x.size || "—"}×${plain(x.required)}`).join(", ")})`)
          .join(" · ")}
      </p>
    ) : null;
  const colCount = 2 + (showMrp ? 1 : 0) + 3 + (showGst ? 1 : 0) + (showDiscPercent ? 1 : 0) + 2;

  if (bill.rows.length === 0) {
    return (
      <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 text-slate-400" data-testid="sale-simple-empty">
        <ListOrdered className="h-8 w-8" />
        <p className="text-sm font-medium">Type an item name or code to start the bill.</p>
        {notOnBill}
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
            {showMrp ? <td className={cn(TD, "text-right text-[16px] font-bold text-slate-900")}>{row.mrp ? fixed2(row.mrp) : "—"}</td> : null}
            <td className={TD}>
              <div className="flex flex-col gap-1 py-0.5">
                {row.colours.map((c) => {
                  const oc = order?.cells[c.key];
                  // Sizes the order has for this colour that are not on the bill yet.
                  const orderOnly = oc ? Object.entries(oc).filter(([, v]) => v.orderOnly) : [];
                  return (
                  <div key={c.key} className="flex flex-wrap items-center gap-1" data-testid="sale-simple-colour">
                    <span className="min-w-[4.5rem] rounded border border-violet-300 bg-violet-50 px-1.5 py-1 text-[13px] font-extrabold uppercase leading-none text-violet-800">
                      {c.color || "—"}
                    </span>
                    {c.sizes.map((s) => {
                      const one = s.cell.lineIds.length === 1;
                      const o = oc?.[s.key];
                      return (
                        <span
                          key={s.key}
                          className={cn(
                            "inline-flex items-stretch overflow-hidden rounded border text-[14px] leading-none",
                            o ? TONE_SIZE[o.tone] : "border-slate-300",
                          )}
                          title={o ? orderCellNote(o) : undefined}
                          data-order-tone={o?.tone}
                          data-testid={`sale-simple-size-${s.key}`}
                        >
                          <span className="flex items-center bg-slate-200 px-1.5 font-bold text-slate-800">{s.label}</span>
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
                              className={cn(
                                "h-[26px] w-9 px-1 text-center text-[15px] font-black outline-none focus:bg-amber-50 focus:ring-1 focus:ring-inset focus:ring-amber-400 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none",
                                o ? TONE_QTY[o.tone] : "bg-white text-blue-700",
                              )}
                            />
                          ) : (
                            <span
                              className={cn("flex items-center px-1.5 text-[15px] font-black", o ? TONE_QTY[o.tone] : "bg-white text-blue-700")}
                              title={`${s.cell.lineIds.length} lines of this size — change them in the Barcode wise view`}
                            >
                              {plain(s.cell.qty)}
                            </span>
                          )}
                          {o ? (
                            <span
                              className={cn("flex items-center border-l border-slate-200 bg-white px-1 text-[12px] font-bold", TONE_TEXT[o.tone])}
                              data-testid="sale-simple-order-note"
                            >
                              {o.notInOrder ? "no order" : `of ${plain(o.required)}`}
                            </span>
                          ) : null}
                        </span>
                      );
                    })}
                    {orderOnly.map(([key, o]) => (
                      <span
                        key={`order-${key}`}
                        className="inline-flex items-stretch overflow-hidden rounded border border-dashed border-red-500 text-[14px] leading-none"
                        title={orderCellNote(o)}
                        data-order-tone={o.tone}
                        data-testid={`sale-simple-order-only-${key}`}
                      >
                        <span className="flex items-center bg-slate-200 px-1.5 font-bold text-slate-800">{orderSizeLabel(key, orderLines)}</span>
                        <span className="flex items-center bg-red-50 px-1.5 text-[15px] font-black text-red-700">0</span>
                        <span className="flex items-center border-l border-slate-200 bg-white px-1 text-[12px] font-bold text-red-600">of {plain(o.required)}</span>
                      </span>
                    ))}
                  </div>
                  );
                })}
              </div>
            </td>
            <td className={cn(TD, "text-center")}>
              {(() => {
                const parts = order ? row.colours.map((c) => order.rows[c.key]).filter(Boolean) : [];
                if (parts.length === 0) {
                  return (
                    <span className="inline-block min-w-[2.25rem] rounded-full bg-blue-600 px-2 py-0.5 text-[14px] font-black text-white" data-testid="sale-simple-row-qty">
                      {plain(row.totalQty)}
                    </span>
                  );
                }
                const required = Math.round(parts.reduce((t, p) => t + p.required, 0) * 1000) / 1000;
                const tone: OrderTone = parts.every((p) => p.tone === "match") ? "match" : row.totalQty > required ? "extra" : "short";
                return (
                  <span
                    className={cn("inline-block min-w-[2.25rem] rounded-full px-2 py-0.5 text-[14px] font-black text-white", TONE_PILL[tone])}
                    title={`Billed ${plain(row.totalQty)} · ordered ${plain(required)}`}
                    data-testid="sale-simple-row-qty"
                  >
                    {plain(row.totalQty)}/{plain(required)}
                  </span>
                );
              })()}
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
              <td className={cn(TD, "text-center text-[15px] font-bold text-slate-800")}>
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
        {order ? (
          <tr className={notOnBill ? "bg-red-50" : "bg-slate-50"} data-testid="sale-simple-order-legend">
            <td colSpan={colCount} className="border-b border-slate-200 px-3 py-2">
              <div className="inline-flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] font-semibold text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3.5 w-3.5 rounded-sm border-2 border-emerald-500 bg-emerald-50" /> As ordered
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3.5 w-3.5 rounded-sm border-2 border-red-500 bg-red-50" /> Not matching the order (short / extra)
                </span>
                <span>“of N” = quantity in the sale order</span>
                {notOnBill}
              </div>
            </td>
          </tr>
        ) : null}
      </tbody>
      <tfoot className="sticky bottom-0 z-10">
        <tr className="bg-slate-900 text-white" data-testid="sale-simple-total">
          <td className="px-2 py-2" />
          <td className="px-2 py-2 text-[12px] font-bold uppercase tracking-wider text-slate-300" colSpan={showMrp ? 3 : 2}>
            Total · {bill.rows.length} item{bill.rows.length === 1 ? "" : "s"}
          </td>
          <td
            className={cn(
              "px-1 py-2 text-center text-[15px] font-black",
              order ? (order.totals.tone === "match" ? "text-emerald-300" : "text-red-300") : "text-amber-300",
            )}
            title={order ? `Billed ${plain(bill.totals.qty)} · ordered ${plain(order.totals.required)}` : undefined}
            data-testid="sale-simple-total-qty"
          >
            {order ? `${plain(bill.totals.qty)}/${plain(order.totals.required)}` : plain(bill.totals.qty)}
          </td>
          <td className="p-0" colSpan={1 + (showGst ? 1 : 0) + (showDiscPercent ? 1 : 0)} />
          <td className="bg-blue-700 px-2 py-2 text-right text-[15px] font-black">{money(bill.totals.amount)}</td>
          <td className="p-0" />
        </tr>
      </tfoot>
    </table>
  );
});
