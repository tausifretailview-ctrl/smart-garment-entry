/**
 * Sale price printed as secret letters on barcode labels (Settings → Purchase).
 * Wholesale / distributor shops (e.g. SONI BROTHERS) do not want the sale rate
 * readable on the tag: the label's Price field prints the code instead.
 * Same digit → letter idea as the purchase code (1st letter = 0 … 10th = 9),
 * letters only (no bill month/year). MRP is left as it is.
 */
import {
  encodePurchasePrice,
  normalizePurchaseCodeAlphabet,
  resolvePurchaseCodeAlphabet,
  validatePurchaseCodeAlphabet,
} from "./purchaseCodeEncoder";

export type SalePriceCodeSettings = {
  sale_price_code_on_labels?: boolean | null;
  sale_price_code_alphabet?: string | null;
  purchase_code_alphabet?: string | null;
};

/** Default off: labels print the sale price in numbers unless the shop opts in. */
export function resolveSalePriceCodeEnabled(settings?: SalePriceCodeSettings | null): boolean {
  return settings?.sale_price_code_on_labels === true;
}

/** Own letters when valid, else the shop's purchase code letters (else the default ABCDEFGHIK). */
export function resolveSalePriceCodeAlphabet(settings?: SalePriceCodeSettings | null): string {
  const own = normalizePurchaseCodeAlphabet(settings?.sale_price_code_alphabet);
  if (own && validatePurchaseCodeAlphabet(own)) return own;
  return resolvePurchaseCodeAlphabet(settings?.purchase_code_alphabet);
}

/** ₹350 with SONIBRPXDT → IRS. Empty for 0 / missing price. */
export function encodeSalePriceCode(price: number | null | undefined, alphabet?: string | null): string {
  const value = Number(price) || 0;
  if (value <= 0) return "";
  return encodePurchasePrice(value, alphabet ?? undefined, undefined, { includeDate: false });
}

type PricedItem = { sale_price?: number | null; sale_price_code?: string };

/**
 * Adds `sale_price_code` to each label row when the setting is on (and clears it
 * when off), so every label renderer prints the code in the Price field.
 */
export function withSalePriceCode<T extends PricedItem>(
  items: T[],
  settings: { enabled: boolean; alphabet: string },
): T[] {
  if (!settings.enabled) {
    return items.some((item) => item.sale_price_code != null)
      ? items.map((item) => {
          if (item.sale_price_code == null) return item;
          const { sale_price_code: _drop, ...rest } = item;
          return rest as T;
        })
      : items;
  }
  return items.map((item) => {
    const code = encodeSalePriceCode(item.sale_price, settings.alphabet);
    return item.sale_price_code === code ? item : { ...item, sale_price_code: code };
  });
}

/** Text for a label's Price field: the code when set (blank for a 0 price), else `Rs.` + price. */
export function labelSalePriceText(
  item: { sale_price?: number | null; sale_price_code?: string | null },
  prefix = "Rs.",
): string {
  if (item.sale_price_code != null) return item.sale_price_code;
  return `${prefix}${item.sale_price}`;
}
