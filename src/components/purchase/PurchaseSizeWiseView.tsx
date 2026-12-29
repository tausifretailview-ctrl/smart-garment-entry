import { memo, useMemo } from "react";
import { Grid3x3, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { compareSizes } from "@/utils/sizeSort";
import { CalculatorInput } from "@/components/ui/calculator-input";

/**
 * Purchase bill "Size wise" view (Settings → Purchase "Wholesale: Size wise view"): one row (Sr no)
 * per entry, like the old software: each time a product is added from the size window it gets its
 * own row, even when the same product was added before. Each colour is on its own line with
 * size | qty boxes. Lines stay as they are on the bill; this only shows them grouped. Qty and
 * rates typed here change the lines.
 */

export type SizeWiseLine = {
  temp_id: string;
  product_id: string;
  product_name: string;
  size: string;
  color?: string;
  qty: number;
  pur_price: number;
  sale_price: number;
  mrp?: number;
  gst_per: number;
  discount_percent: number;
  line_total: number;
  hsn_code?: string;
  /** Same value on every line added together from one size window (one entry). */
  entry_key?: string;
};

export type SizeWiseColour = {
  color: string;
  cells: Array<{ temp_id: string; size: string; qty: number }>;
};

export type SizeWiseRow = {
  /** Product + rates (rows of one product at one rate share it). */
  key: string;
  /** Unique per row (first line's id). */
  rowKey: string;
  product_name: string;
  hsn_code: string;
  colours: SizeWiseColour[];
  lineIds: string[];
  qty: number;
  pur_price: number;
  sale_price: number;
  mrp: number;
  gst_per: number;
  discount_percent: number;
  total: number;
};

/**
 * Lines grouped into rows, one row per entry, in the bill's order. A line joins the row above it
 * only when it is the same product at the same rates and:
 *  - both came in the same entry (same entry_key), or
 *  - neither has an entry_key (bill opened for edit, scanned lines) and the row does not already
 *    have this colour + size — a size that repeats means a new entry started.
 */
export function buildSizeWiseRows(lines: SizeWiseLine[]): SizeWiseRow[] {
  type Building = SizeWiseRow & { byColour: Map<string, SizeWiseColour>; entryKey: string; seen: Set<string> };
  const rows: Building[] = [];
  for (const l of lines) {
    const key = [
      l.product_id || l.product_name,
      Number(l.pur_price) || 0,
      Number(l.sale_price) || 0,
      Number(l.mrp) || 0,
      Number(l.gst_per) || 0,
      Number(l.discount_percent) || 0,
    ].join("|");
    const colour = (l.color || "").trim();
    const sizeKey = `${colour.toLowerCase()}\u0000${String(l.size || "").trim().toLowerCase()}`;
    const entryKey = l.entry_key || "";
    const last = rows[rows.length - 1];
    const joins =
      !!last &&
      last.key === key &&
      last.entryKey === entryKey &&
      (entryKey !== "" || !last.seen.has(sizeKey));
    let row = joins ? last : undefined;
    if (!row) {
      row = {
        key,
        rowKey: l.temp_id,
        entryKey,
        seen: new Set(),
        product_name: l.product_name,
        hsn_code: l.hsn_code || "",
        colours: [],
        byColour: new Map(),
        lineIds: [],
        qty: 0,
        pur_price: Number(l.pur_price) || 0,
        sale_price: Number(l.sale_price) || 0,
        mrp: Number(l.mrp) || 0,
        gst_per: Number(l.gst_per) || 0,
        discount_percent: Number(l.discount_percent) || 0,
        total: 0,
      };
      rows.push(row);
    }
    row.seen.add(sizeKey);
    let c = row.byColour.get(colour);
    if (!c) {
      c = { color: colour, cells: [] };
      row.byColour.set(colour, c);
      row.colours.push(c);
    }
    c.cells.push({ temp_id: l.temp_id, size: l.size || "", qty: Number(l.qty) || 0 });
    row.lineIds.push(l.temp_id);
    row.qty += Number(l.qty) || 0;
    row.total += Number(l.line_total) || 0;
  }
  return rows.map(({ byColour: _b, entryKey: _e, seen: _s, ...r }) => ({
    ...r,
    colours: r.colours.map((c) => ({ ...c, cells: [...c.cells].sort((a, b) => compareSizes(a.size, b.size)) })),
  }));
}

type Props = {
  lines: SizeWiseLine[];
  showMrp: boolean;
  showGst: boolean;
  showDiscPercent: boolean;
  disabled?: boolean;
  onUpdate: (tempId: string, field: "qty" | "pur_price" | "sale_price" | "mrp" | "discount_percent", value: number) => void;
  onRemove: (tempId: string) => void;
};

const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const TH = "sticky top-0 z-10 bg-slate-800 px-2 py-2.5 text-[13px] font-bold uppercase text-white border-r border-slate-700";

function PurchaseSizeWiseViewImpl({ lines, showMrp, showGst, showDiscPercent, disabled, onUpdate, onRemove }: Props) {
  const rows = useMemo(() => buildSizeWiseRows(lines), [lines]);

  if (rows.length === 0) {
    return (
      <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 text-slate-400" data-testid="purchase-size-wise-empty">
        <Grid3x3 className="h-8 w-8" />
        <p className="text-sm font-medium">Search a product to start the bill.</p>
      </div>
    );
  }

  const setAll = (row: SizeWiseRow, field: "pur_price" | "sale_price" | "mrp" | "discount_percent", value: number) => {
    for (const id of row.lineIds) onUpdate(id, field, value);
  };

  return (
    <table className="w-full min-w-[1100px] border-separate border-spacing-0 bg-white" data-testid="purchase-size-wise-table">
      <thead>
        <tr>
          <th className={cn(TH, "w-12 text-center")}>SR</th>
          <th className={cn(TH, "w-[17rem] text-left")}>Item name</th>
          <th className={cn(TH, "text-left")}>Colour &amp; size × qty</th>
          <th className={cn(TH, "w-20 text-center")}>Qty</th>
          <th className={cn(TH, "w-28 text-right")}>Pur.rate</th>
          <th className={cn(TH, "w-28 text-right")}>Sale.rate</th>
          {showMrp && <th className={cn(TH, "w-28 text-right")}>MRP</th>}
          {showDiscPercent && <th className={cn(TH, "w-20 text-right")}>Disc %</th>}
          {showGst && <th className={cn(TH, "w-16 text-center")}>GST</th>}
          <th className={cn(TH, "w-32 text-right")}>Total</th>
          <th className={cn(TH, "w-12")} aria-label="Remove" />
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={row.rowKey} className={cn("align-middle hover:bg-blue-50/40", i % 2 ? "bg-slate-50/70" : "bg-white")} data-testid="purchase-size-wise-row">
            <td className="border-b border-slate-200 px-2 py-2 text-center text-[14px] text-slate-500">{i + 1}</td>
            <td className="border-b border-slate-200 px-3 py-2">
              <div className="text-[15px] font-bold leading-tight text-slate-900">{row.product_name}</div>
              {row.hsn_code ? <div className="text-[11px] text-slate-500">HSN {row.hsn_code}</div> : null}
            </td>
            <td className="border-b border-l border-slate-200 px-2 py-1.5">
              {row.colours.map((c) => (
                <div key={c.color || "-"} className="my-1 flex flex-wrap items-center gap-1.5">
                  <span className="min-w-[7.5rem] rounded-md border border-slate-300 bg-slate-100 px-2 py-1 text-[13px] font-extrabold text-slate-800">
                    {c.color || "—"}
                  </span>
                  {c.cells.map((cell) => (
                    <span
                      key={cell.temp_id}
                      className="inline-flex items-stretch overflow-hidden rounded-md border border-slate-300 text-[14px]"
                    >
                      <span className="bg-slate-200 px-2 py-1 font-bold text-slate-700">{cell.size || "—"}</span>
                      <input
                        type="number"
                        min={0}
                        disabled={disabled}
                        aria-label={`${row.product_name} ${c.color} size ${cell.size} qty`}
                        className="w-12 bg-white px-1 text-center font-extrabold text-blue-700 outline-none focus:bg-blue-50"
                        value={cell.qty}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => {
                          const n = Number(e.target.value);
                          if (Number.isFinite(n) && n > 0) onUpdate(cell.temp_id, "qty", n);
                        }}
                      />
                    </span>
                  ))}
                </div>
              ))}
            </td>
            <td className="border-b border-l border-slate-200 text-center">
              <span className="inline-block min-w-[2.5rem] rounded-full bg-blue-600 px-2 py-0.5 text-[14px] font-black text-white">
                {row.qty}
              </span>
            </td>
            <td className="border-b border-l border-slate-200 px-1.5">
              <CalculatorInput
                value={row.pur_price}
                onChange={(v) => setAll(row, "pur_price", v)}
                className="h-9 w-full border-green-200 bg-green-50 text-right text-[15px] font-bold text-green-800"
              />
            </td>
            <td className="border-b border-l border-slate-200 px-1.5">
              <CalculatorInput
                value={row.sale_price}
                onChange={(v) => setAll(row, "sale_price", v)}
                className="h-9 w-full border-blue-200 bg-blue-50 text-right text-[15px] font-bold text-blue-800"
              />
            </td>
            {showMrp && (
              <td className="border-b border-l border-slate-200 px-1.5">
                <CalculatorInput
                  value={row.mrp}
                  onChange={(v) => setAll(row, "mrp", v)}
                  className="h-9 w-full text-right text-[15px]"
                />
              </td>
            )}
            {showDiscPercent && (
              <td className="border-b border-l border-slate-200 px-1.5">
                <CalculatorInput
                  value={row.discount_percent}
                  onChange={(v) => setAll(row, "discount_percent", v)}
                  className="h-9 w-full text-right text-[15px]"
                />
              </td>
            )}
            {showGst && (
              <td className="border-b border-l border-slate-200 text-center text-[14px] font-semibold text-slate-600">{row.gst_per}%</td>
            )}
            <td className="border-b border-l border-slate-200 px-2 text-right text-[15px] font-bold tabular-nums text-green-700">
              {money(row.total)}
            </td>
            <td className="border-b border-l border-slate-200 text-center">
              <button
                type="button"
                disabled={disabled}
                title="Remove this entry (all its sizes)"
                className="rounded p-1 text-red-600 hover:bg-red-50"
                onClick={() => {
                  for (const id of row.lineIds) onRemove(id);
                }}
              >
                <X className="h-4 w-4" />
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export const PurchaseSizeWiseView = memo(PurchaseSizeWiseViewImpl);
