/**
 * Colours of the product search lists (POS, Purchase Bill and Sale Bill), readable on dull shop monitors:
 * dark text on white, and a dark navy picked row. Chips keep their own light background in the
 * picked row, so they read the same there.
 */
export const SEARCH_ROW_PICKED = "bg-blue-950 text-white";
export const SEARCH_ROW_IDLE = "text-slate-950 hover:bg-blue-50 dark:text-slate-100 dark:hover:bg-slate-800";

/** The same row on a CommandItem, where cmdk marks the picked row (data-selected). */
export const SEARCH_COMMAND_ROW =
  "group cursor-pointer rounded-none border-b border-slate-300 py-2 text-slate-950 last:border-0 data-[selected='true']:bg-blue-950 dark:border-slate-700 dark:text-slate-100";
export const SEARCH_COMMAND_PRICE =
  "text-blue-800 dark:text-blue-300 group-data-[selected=true]:text-yellow-300";

const CHIP = "rounded border px-1.5 py-0.5 text-[12px] font-bold leading-tight";

// The group-data twin keeps the chip dark inside a picked CommandItem, which turns all its text white.
export const SEARCH_CHIP = {
  matched: `${CHIP} border-blue-700 bg-white text-blue-900 group-data-[selected=true]:text-blue-900`,
  brand: `${CHIP} border-blue-300 bg-blue-100 text-blue-900 group-data-[selected=true]:text-blue-900`,
  category: `${CHIP} border-purple-300 bg-purple-100 text-purple-900 group-data-[selected=true]:text-purple-900`,
  style: `${CHIP} border-amber-300 bg-amber-100 text-amber-900 group-data-[selected=true]:text-amber-900`,
  color: `${CHIP} border-rose-300 bg-rose-100 text-rose-900 group-data-[selected=true]:text-rose-900`,
  size: `${CHIP} border-slate-400 bg-slate-200 text-slate-900 group-data-[selected=true]:text-slate-900`,
  sizeGroup: `${CHIP} border-emerald-300 bg-emerald-100 text-emerald-900 group-data-[selected=true]:text-emerald-900`,
  mrpCount: `${CHIP} border-amber-300 bg-amber-100 text-amber-900 group-data-[selected=true]:text-amber-900`,
  rateCount: `${CHIP} border-sky-300 bg-sky-100 text-sky-900 group-data-[selected=true]:text-sky-900`,
} as const;

/** Stock box: green when there is stock, red when not. */
export function searchStockChip(qty: number): string {
  return `rounded px-2 py-0.5 text-[13px] font-bold leading-tight text-white ${qty > 0 ? "bg-green-700" : "bg-red-700"}`;
}

/** MRP / Buy / Sale text for a row that is picked or not. */
export function searchRateColors(picked: boolean) {
  return picked
    ? { mrp: "text-yellow-300", buy: "text-white", sale: "text-green-300" }
    : {
        mrp: "text-orange-800 dark:text-orange-300",
        buy: "text-blue-800 dark:text-blue-300",
        sale: "text-green-800 dark:text-green-300",
      };
}
