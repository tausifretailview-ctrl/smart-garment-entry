import { cn } from "@/lib/utils";
import type { WebsiteHeldPiece } from "@/lib/websiteHeldStock";

/**
 * "ONLINE" tag on a product size booked on the website (open order, piece held until the bill).
 * POS / Sale Bill product search and bill lines (Tausif, 20 Dec 2026: easy to find the product and
 * check it at billing time).
 */
export function WebsiteOnlineTag({
  held,
  className,
}: {
  held: WebsiteHeldPiece | null | undefined;
  className?: string;
}) {
  if (!held || held.qty <= 0) return null;
  const who = held.customers.join(", ");
  return (
    <span
      data-testid="website-online-tag"
      title={`${held.qty} booked on the website${who ? ` (${who})` : ""}. Website → Order Book.`}
      className={cn(
        "inline-flex shrink-0 items-center rounded border border-sky-300 bg-sky-100 px-1 py-0.5 align-middle text-[9px] font-bold uppercase leading-none text-sky-800",
        "dark:border-sky-700 dark:bg-sky-950 dark:text-sky-200",
        className,
      )}
    >
      Online{held.qty > 1 ? ` ${held.qty}` : ""}
    </span>
  );
}

/** Same tag inside a search list row that turns blue when picked. */
export const ONLINE_TAG_IN_PICKED_ROW =
  "group-data-[selected=true]:border-white/40 group-data-[selected=true]:bg-white/20 group-data-[selected=true]:text-white";
