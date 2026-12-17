/**
 * Standard garment size ordering used across the entire application.
 * Any size not in this list sorts to the end, then alphabetically.
 *
 * Note: 2XL and XXL are both common — keep 2XL immediately after XXL so
 * size-wise stock columns stay in sequence when products mix naming styles.
 */
export const SIZE_ORDER: string[] = [
  'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', '3XL', '4XL', '5XL', '6XL',
  '26', '28', '30', '32', '34', '36', '38', '40', '42', '44',
  'Free',
];

/** Map alternate spellings to a canonical SIZE_ORDER token before index lookup. */
const SIZE_ALIASES: Record<string, string> = {
  '2XS': 'XS',
  'XXS': 'XS',
  '1XL': 'XL',
  'XXXL': '3XL',
  'XXXXL': '4XL',
  'XXXXXL': '5XL',
  'XXXXXXL': '6XL',
};

/** Returns the sort index for a size string (case-insensitive). */
const normalizeSize = (size: string): string => size.trim().toUpperCase();

const canonicalSize = (size: string): string => {
  const upper = normalizeSize(size);
  return SIZE_ALIASES[upper] ?? upper;
};

/**
 * Shared key for size-wise grids (pick list, stock reports).
 * Trims, uppercases, applies aliases, and collapses "06" → "6" so order lines
 * and variant stock land in the same column.
 */
export function sizeMatrixKey(size?: string | null): string {
  const upper = (size ?? "").trim().toUpperCase();
  if (!upper) return "—";
  const aliased = SIZE_ALIASES[upper] ?? upper;
  if (/^\d+$/.test(aliased)) return String(parseInt(aliased, 10));
  return aliased;
}

const isPureNumericSize = (size: string): boolean => /^\d+(\.\d+)?$/.test(normalizeSize(size));

const sizeIndex = (size: string): number => {
  const canonical = canonicalSize(size);
  const idx = SIZE_ORDER.findIndex((s) => normalizeSize(s) === canonical);
  return idx === -1 ? SIZE_ORDER.length + 1000 : idx;
};

/** Compare two size strings using the standard garment order. */
export const compareSizes = (a: string, b: string): number => {
  const normalizedA = normalizeSize(a);
  const normalizedB = normalizeSize(b);

  // If both are purely numeric sizes, always sort numerically in serial order.
  if (isPureNumericSize(normalizedA) && isPureNumericSize(normalizedB)) {
    return parseFloat(normalizedA) - parseFloat(normalizedB);
  }

  const ia = sizeIndex(normalizedA);
  const ib = sizeIndex(normalizedB);
  if (ia !== ib) return ia - ib;

  // For unknown mixed sizes, keep numeric-aware alphabetical fallback.
  return normalizedA.localeCompare(normalizedB, 'en', { numeric: true, sensitivity: 'base' });
};

/** Sort an array of size strings in-place (or return new array). */
export const sortSizes = (sizes: string[]): string[] =>
  [...sizes].sort(compareSizes);

/**
 * Comparator for sizes in a size group's order. A size the group does not list (e.g. 6 on an
 * article whose group is 7-10) goes where it belongs among the group's sizes by the standard
 * order (6 before 7), not to the end. Matching ignores case, spaces and leading zeros.
 */
export const sizeGroupOrderComparator = (order: readonly string[]) => {
  const keys = order.map((s) => sizeMatrixKey(s));
  const rank = (size: string): number => {
    const key = sizeMatrixKey(size);
    const idx = keys.indexOf(key);
    if (idx !== -1) return idx;
    // Not in the group: just before the first group size that sorts after it.
    const after = order.findIndex((s) => compareSizes(size, s) < 0);
    return (after === -1 ? order.length : after) - 0.5;
  };
  return (a: string, b: string): number => rank(a) - rank(b) || compareSizes(a, b);
};

/**
 * A size group's sizes in serial order (4, 5, 6 … / S, M, L …). A group named like "11X1"
 * (first number bigger than the last) wraps: kids 11, 12, 13 come before 1.
 */
export function orderSizeGroupSizes(groupName: string, sizes: readonly string[]): string[] {
  const sorted = [...sizes].sort(compareSizes);
  const m = /^\s*(\d+(?:\.\d+)?)\s*[X×-]\s*(\d+(?:\.\d+)?)\s*$/i.exec(groupName ?? "");
  if (!m) return sorted;
  const from = parseFloat(m[1]);
  const to = parseFloat(m[2]);
  if (!(from > to)) return sorted;
  const wraps = (s: string) => isPureNumericSize(s) && parseFloat(s) >= from;
  return [...sorted.filter(wraps), ...sorted.filter((s) => !wraps(s))];
}

/**
 * Sizes of a group after adding new ones (e.g. from an Excel import). A group whose sizes are
 * already in serial order stays in serial order; a group someone arranged by hand keeps its
 * order and each new size goes where it belongs among the others.
 */
export function addSizesToGroupOrder(groupName: string, current: readonly string[], added: readonly string[]): string[] {
  if (added.length === 0) return [...current];
  const inOrder = orderSizeGroupSizes(groupName, current).every((s, i) => s === current[i]);
  if (inOrder) return orderSizeGroupSizes(groupName, [...current, ...added]);
  const out = [...current];
  for (const size of added) {
    const cmp = sizeGroupOrderComparator(out);
    const at = out.findIndex((s) => cmp(size, s) < 0);
    out.splice(at === -1 ? out.length : at, 0, size);
  }
  return out;
}
