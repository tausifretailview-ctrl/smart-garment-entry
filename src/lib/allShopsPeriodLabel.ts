const dm = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;

/** "today", "yesterday", "this month", "last month", "01/11 – 15/11" (header and cards). */
export function allShopsPeriodLabel(pick: { period: string; from: string; to: string }): string {
  switch (pick.period) {
    case "today":
      return "today";
    case "yesterday":
      return "yesterday";
    case "month":
      return "this month";
    case "last_month":
      return "last month";
    default:
      return pick.from === pick.to ? dm(pick.from) : `${dm(pick.from)} – ${dm(pick.to)}`;
  }
}
