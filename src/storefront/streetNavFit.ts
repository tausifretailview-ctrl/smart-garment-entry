/**
 * Street theme desktop menu: how many menu links fit beside the logo.
 * Pure (widths in, a count out) so it is tested without a browser.
 */
export type StreetNavWidths = {
  /** Width the menu may use. */
  room: number;
  /** "Home" link. */
  home: number;
  /** The shop's menu links, in order. */
  items: number[];
  /** "More" link (shown when some links do not fit). */
  more: number;
  /** "All products" link (shown as its own link when every menu link fits). */
  all: number;
  /** Space between two links. */
  gap: number;
};

/**
 * How many of the shop's menu links are shown as links; the rest go under "More".
 * Every link fits → all of them, followed by "All products". Otherwise as many as fit
 * together with "Home" and "More".
 */
export function streetNavFit({ room, home, items, more, all, gap }: StreetNavWidths): number {
  const sum = (count: number) => items.slice(0, count).reduce((total, width) => total + width, 0);
  const n = items.length;
  if (home + sum(n) + all + gap * (n + 1) <= room) return n;
  for (let count = n - 1; count > 0; count -= 1) {
    if (home + sum(count) + more + gap * (count + 1) <= room) return count;
  }
  return 0;
}
