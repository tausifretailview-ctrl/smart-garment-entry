import { memo, useMemo } from "react";
import { ListOrdered, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useSaleLineRowSelect } from "@/hooks/useSaleLineRowSelect";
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

/** Order match colours: green = as ordered, red = short / extra. */
const QTY_TONE: Record<OrderTone, string> = { match: "text-emerald-700", short: "text-red-700", extra: "text-red-700" };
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
 * the row with its sizes as "6/1, 7/2" text. Qty, rate and Disc % change the bill's lines through the same
 * handlers as the other views. Turned on per shop in Settings → Sale → "Sale Bill lines view".
 */
export const SaleBillSimpleLines = memo(function SaleBillSimpleLines({ lines, showMrp, showDiscPercent, showGst, actions, orderLines }: Props) {
  const bill = useMemo(() => buildSimpleBill(lines), [lines]);
  // Selected line: the whole row is shaded; click, typing or Up / Down arrow keys.
  const { tableRef, rowProps } = useSaleLineRowSelect(bill.rows.map((r) => r.reactKey));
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
  const colCount = 2 + (showMrp ? 2 : 0) + 3 + (showGst ? 1 : 0) + (showDiscPercent ? 1 : 0) + 2;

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
      ref={tableRef}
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
        {showMrp ? <col style={{ width: 96 }} /> : null}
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
          {showMrp ? (
            <th className={cn(TH, "text-right")} title="Markdown to customer: how much % the Rate is below MRP">
              MRP Diff
            </th>
          ) : null}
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
            {...rowProps(row.reactKey)}
            className={cn("group transition-colors hover:bg-blue-50", i % 2 === 0 ? "bg-white" : "bg-slate-50")}
          >
            <td className={cn(TD, "text-center text-[14px] font-semibold text-slate-500")}>{i + 1}</td>
            <td className={cn(TD, "text-[14px] font-bold leading-tight text-slate-900")}>{row.productName}</td>
            {showMrp ? <td className={cn(TD, "text-right text-[16px] font-bold text-slate-900")}>{row.mrp ? fixed2(row.mrp) : "—"}</td> : null}
            <td className={TD}>
              <div className="flex flex-col gap-1 py-0.5">
                {row.colours.map((c) => {
                  // Order cells of every size wise row joined into this colour line (first one wins per size).
                  const oc = order ? Object.assign({}, ...[...c.gridKeys].reverse().map((k) => order.cells[k] ?? {})) as (typeof order.cells)[string] : undefined;
                  // Sizes the order has for this colour that are not on the bill yet.
                  const orderOnly = oc ? Object.entries(oc).filter(([, v]) => v.orderOnly) : [];
                  return (
                  <div key={c.key} className="flex items-stretch" data-row-line data-testid="sale-simple-colour">
                    {/* Same width on every line, so the dividing lines stand under each other. */}
                    <span className="w-[6rem] shrink-0 break-words pr-2 text-[17px] font-extrabold uppercase leading-7 text-violet-800 min-[1500px]:w-[8.5rem]">
                      {/* A long "N.NAVY/RED" goes to the next line after the slash, not inside a word. */}
                      {c.color ? c.color.replace(/\//g, "/\u200b") : "—"}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-y-0.5 border-l-2 border-slate-400 pl-3" data-testid="sale-simple-sizes">
                    {c.sizes.map((s, si) => {
                      const one = s.cell.lineIds.length === 1;
                      const o = oc?.[s.key];
                      const qtyText = s.cell.qty ? plain(s.cell.qty) : "";
                      // Old Windows software look (Tausif, 1 Jan 2027): plain "6/1, 7/2" text,
                      // no boxes. The qty after "/" is still typed into; order match = text colour.
                      const qtyTone = o ? QTY_TONE[o.tone] : "text-blue-700";
                      return (
                        <span
                          key={s.key}
                          className={cn(
                            "inline-flex items-baseline whitespace-nowrap text-[18px] leading-7",
                            o && o.tone !== "match" && "rounded-sm bg-red-50 px-0.5",
                          )}
                          title={o ? orderCellNote(o) : undefined}
                          data-order-tone={o?.tone}
                          data-testid={`sale-simple-size-${s.key}`}
                        >
                          <span className="font-bold text-slate-800">{s.label}</span>
                          <span className="px-px font-bold text-slate-400">/</span>
                          {one ? (
                            <input
                              type="number"
                              inputMode="decimal"
                              data-row-field={`qty-${s.key}`}
                              min="0"
                              aria-label={`Qty ${row.productName}${c.color ? ` ${c.color}` : ""} size ${s.label}`}
                              value={s.cell.qty || ""}
                              onChange={(e) => actions.handleQtyInputChange(s.cell.lineIds[0], e.target.value)}
                              onBlur={() => actions.handleQtyInputBlur(s.cell.lineIds[0])}
                              onWheel={(e) => (e.target as HTMLInputElement).blur()}
                              style={{ width: `calc(${Math.max(1, qtyText.length)}ch + 2px)` }}
                              className={cn(
                                "sale-simple-qty h-7 rounded-sm border-0 border-b border-dashed border-transparent bg-transparent px-0 text-left text-[18px] font-black outline-none hover:border-slate-400 focus:border-amber-500 focus:bg-amber-50 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none",
                                qtyTone,
                              )}
                            />
                          ) : (
                            <span
                              className={cn("font-black", qtyTone)}
                              title={`${s.cell.lineIds.length} lines of this size — change them in the Barcode wise view`}
                            >
                              {plain(s.cell.qty)}
                            </span>
                          )}
                          {o && o.tone !== "match" ? (
                            <span className="ml-1 text-[13px] font-bold text-red-600" data-testid="sale-simple-order-note">
                              {o.notInOrder ? "no order" : `of ${plain(o.required)}`}
                            </span>
                          ) : null}
                          {si < c.sizes.length - 1 || orderOnly.length > 0 ? <span className="pr-2 font-bold text-slate-400">,</span> : null}
                        </span>
                      );
                    })}
                    {orderOnly.map(([key, o], oi) => (
                      <span
                        key={`order-${key}`}
                        className="inline-flex items-baseline whitespace-nowrap rounded-sm border border-dashed border-red-400 bg-red-50 px-0.5 text-[18px] leading-7"
                        title={orderCellNote(o)}
                        data-order-tone={o.tone}
                        data-testid={`sale-simple-order-only-${key}`}
                      >
                        <span className="font-bold text-slate-800">{orderSizeLabel(key, orderLines)}</span>
                        <span className="px-px font-bold text-slate-400">/</span>
                        <span className="font-black text-red-700">0</span>
                        <span className="ml-1 text-[13px] font-bold text-red-600">of {plain(o.required)}</span>
                        {oi < orderOnly.length - 1 ? <span className="pr-1 font-bold text-slate-400">,</span> : null}
                      </span>
                    ))}
                    </div>
                  </div>
                  );
                })}
              </div>
            </td>
            <td className={cn(TD, "text-center")}>
              {(() => {
                const parts = order ? row.colours.flatMap((c) => c.gridKeys.map((k) => order.rows[k])).filter(Boolean) : [];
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
                data-row-field="rate"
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
            {showMrp ? (
              <td className={cn(TD, "text-right")} data-testid="sale-simple-row-mrp-diff">
                {(() => {
                  if (!row.mrp || !row.salePrice) return <span className="text-slate-300">—</span>;
                  const diff = Math.round((row.mrp - row.salePrice) * 100) / 100;
                  const pct = Math.round((diff / row.mrp) * 1000) / 10;
                  return (
                    <span
                      className={cn("text-[15px] font-extrabold", diff < 0 ? "text-red-600" : "text-fuchsia-700")}
                      title={`MRP ${fixed2(row.mrp)} − Rate ${fixed2(row.salePrice)} = ${fixed2(diff)} per pc`}
                    >
                      {pct}%
                    </span>
                  );
                })()}
              </td>
            ) : null}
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
                  data-row-field="disc"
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
                  <span className="font-black text-emerald-700">6/2</span> As ordered
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="rounded-sm bg-red-50 px-0.5 font-black text-red-700">6/1</span> Not matching the order (short / extra)
                </span>
                <span>“of N” = sale order qty (shown when the bill does not match)</span>
                <span
                  className={cn("font-bold", order.totals.tone === "match" ? "text-emerald-700" : "text-red-700")}
                  data-testid="sale-simple-total-qty"
                >
                  Billed {plain(bill.totals.qty)} of {plain(order.totals.required)} ordered
                </span>
                {notOnBill}
              </div>
            </td>
          </tr>
        ) : null}
      </tbody>
    </table>
  );
});
