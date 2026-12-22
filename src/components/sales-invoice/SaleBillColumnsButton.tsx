import { Columns3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  DEFAULT_SALE_BILL_VIEW_PREFS,
  SALE_BILL_CHOOSABLE_COLS,
  SALE_BILL_OPT_IN_COLS,
  isSaleBillColOn,
  setSaleBillColOn,
  type SaleBillChoosableCol,
  type SaleBillViewPrefs,
} from "@/lib/saleBillViewPrefs";

/**
 * Sale Bill → Columns: show / hide line columns and choose where new products go. Saved for
 * this user on this computer. Only the columns User Rights allow are listed.
 */
export function SaleBillColumnsButton({
  prefs,
  onChange,
  available,
  labels,
  defaultOn,
}: {
  prefs: SaleBillViewPrefs;
  onChange: (next: SaleBillViewPrefs) => void;
  /** Columns this user may see at all (User Rights, product settings). */
  available: ReadonlySet<SaleBillChoosableCol>;
  /** Opt-in columns the shop turned on (Settings → Sale → Margin column on Sale Bill). */
  defaultOn?: ReadonlySet<SaleBillChoosableCol>;
  /** Shop's own names (e.g. HSN code, Colour). */
  labels?: Partial<Record<SaleBillChoosableCol, string>>;
}) {
  const cols = SALE_BILL_CHOOSABLE_COLS.filter((c) => available.has(c.key));
  // Off-by-default columns (Margin) are not counted as hidden.
  const hiddenCount = prefs.hidden.filter(
    (k) => available.has(k) && (!SALE_BILL_OPT_IN_COLS.has(k) || !!defaultOn?.has(k)),
  ).length;
  const toggle = (key: SaleBillChoosableCol, on: boolean) => onChange(setSaleBillColOn(prefs, key, on, defaultOn));
  const order = (newestFirst: boolean) => onChange({ ...prefs, newestFirst });

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" className="h-10 shrink-0 gap-1.5 px-2.5 2xl:px-3 text-[13px] font-semibold" data-testid="sale-columns-button" title="Columns" aria-label="Columns">
          <Columns3 className="h-4 w-4" />
          {/* Word hidden under 1536px so the Sale Bill toolbar stays one row on 1366px screens. */}
          <span className="hidden 2xl:inline">Columns</span>
          {hiddenCount > 0 ? (
            <span className="rounded-full bg-amber-100 px-1.5 text-[11px] font-bold text-amber-800">{hiddenCount} hidden</span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-3" data-testid="sale-columns-panel">
        <p className="text-[13px] font-bold text-slate-800">Columns on the bill</p>
        <p className="mb-2 text-[11px] text-slate-500">Product, Qty, Price and Total always show. Saved for you on this computer.</p>
        {available.has("margin") ? (
          <p className="mb-2 text-[11px] text-slate-500" data-testid="sale-columns-margin-note">
            Margin (after Total): line total less the purchase cost with GST, in ₹ and %.
          </p>
        ) : null}
        <p className="mb-2 text-[11px] text-slate-500" data-testid="sale-columns-mrp-margin-note">
          MRP margin: MRP × qty less the line total, in ₹ and % of MRP. Settings → Sale can turn margins on for everyone.
        </p>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
          {cols.map((c) => {
            const on = isSaleBillColOn(prefs, c.key, defaultOn);
            const id = `sale-col-toggle-${c.key}`;
            return (
              <label key={c.key} htmlFor={id} className="flex cursor-pointer items-center gap-2 text-[13px] text-slate-700">
                <Checkbox id={id} checked={on} onCheckedChange={(v) => toggle(c.key, v === true)} aria-label={`Show ${labels?.[c.key] ?? c.label}`} />
                {labels?.[c.key] ?? c.label}
              </label>
            );
          })}
        </div>

        <p className="mb-1.5 mt-3 border-t border-slate-100 pt-2 text-[13px] font-bold text-slate-800">New products go</p>
        <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Line order">
          {(
            [
              [true, "On top", "Newest first"],
              [false, "At the bottom", "In the order added"],
            ] as const
          ).map(([value, title, sub]) => (
            <button
              key={String(value)}
              type="button"
              role="radio"
              aria-checked={prefs.newestFirst === value}
              onClick={() => order(value)}
              className={cn(
                "rounded-md border px-2 py-1.5 text-left",
                prefs.newestFirst === value ? "border-blue-500 bg-blue-50 text-blue-800" : "border-slate-200 text-slate-600 hover:bg-slate-50",
              )}
              data-testid={value ? "sale-order-newest-first" : "sale-order-oldest-first"}
            >
              <span className="block text-[13px] font-semibold">{title}</span>
              <span className="block text-[11px] opacity-80">{sub}</span>
            </button>
          ))}
        </div>

        {hiddenCount > 0 || !prefs.newestFirst ? (
          <button
            type="button"
            className="mt-2 text-[12px] font-semibold text-blue-700 hover:underline"
            onClick={() => onChange({ ...DEFAULT_SALE_BILL_VIEW_PREFS, shown: prefs.shown })}
          >
            Show all columns, newest on top
          </button>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
