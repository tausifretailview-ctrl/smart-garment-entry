/**
 * Business type (Settings → Product). Supermarket go-live, Nov 2026.
 *
 * EzzyERP grew up on garment / footwear shops: sizes, colours, styles, own barcodes. A
 * supermarket needs the opposite: no sizes or colours, the company barcode (EAN) scanned at
 * purchase, MRP on every item, loose items by KG. "Supermarket setup" switches the existing
 * settings that do this in one go; the shop can still change each of them afterwards.
 */
export type BusinessType = "garment" | "supermarket" | "general" | "wholesale";

export const BUSINESS_TYPE_OPTIONS: ReadonlyArray<{ value: BusinessType; label: string }> = [
  { value: "garment", label: "Garment / footwear" },
  { value: "supermarket", label: "Supermarket / grocery" },
  { value: "general", label: "General retail" },
  { value: "wholesale", label: "Wholesale (no barcode)" },
];

type FieldConfig = { label?: string; enabled?: boolean };
/** The parts of the settings row the preset touches (the rest is passed through as is). */
export type BusinessTypeSettings = {
  product_settings?: {
    business_type?: BusinessType;
    default_size_group?: string;
    fields?: { color?: FieldConfig; style?: FieldConfig };
  } | null;
  purchase_settings?: {
    barcode_mode?: "auto" | "scan" | "none";
    show_mrp?: boolean;
    track_batch_expiry?: boolean;
  } | null;
  bill_barcode_settings?: { enable_barcode_prompt?: boolean } | null;
};

export function readBusinessType(settings: BusinessTypeSettings | null | undefined): BusinessType {
  const v = settings?.product_settings?.business_type;
  return v === "supermarket" || v === "general" || v === "wholesale" ? v : "garment";
}

export function isSupermarket(settings: BusinessTypeSettings | null | undefined): boolean {
  return readBusinessType(settings) === "supermarket";
}

/** What "Supermarket setup" changes, in words, for the confirmation list. */
export const SUPERMARKET_SETUP_ITEMS = [
  "Add Product starts with no sizes",
  "Colour and Style fields switched off (Category, Brand and HSN stay)",
  "Purchase: scan the company barcode (EAN) instead of printing our own",
  "Purchase: MRP column on",
  "Purchase: batch no and expiry date on each line (expired stock warns at billing)",
  "Item import: supermarket sample sheet (EAN, MRP, KG items)",
] as const;

/**
 * The settings with the supermarket setup applied. Pure: returns a new object, the input is
 * not changed. Field labels the shop renamed are kept.
 */
export function applySupermarketSetup<T extends BusinessTypeSettings>(settings: T): T {
  const product = settings.product_settings ?? {};
  const fields = product.fields ?? {};
  const purchase = settings.purchase_settings ?? {};
  return {
    ...settings,
    product_settings: {
      ...product,
      business_type: "supermarket",
      default_size_group: "none",
      fields: {
        ...fields,
        color: { ...(fields.color ?? {}), enabled: false },
        style: { ...(fields.style ?? {}), enabled: false },
      },
    },
    purchase_settings: {
      ...purchase,
      barcode_mode: "scan",
      show_mrp: true,
      track_batch_expiry: true,
    },
  };
}

/** What "Wholesale setup" changes, in words (src/lib/noBarcodeMode.ts). */
export const WHOLESALE_SETUP_ITEMS = [
  "No barcodes: products are a name, brand and colours; nothing asks for a barcode",
  "Add Product starts with no sizes (put a size in the name or style when needed)",
  "Each colour is one stock row: a purchase at a new rate updates its rate",
  "Purchase: no barcode printing after saving, no batch / expiry",
] as const;

/**
 * The settings with the wholesale (no barcode) setup applied. Pure; field labels the shop
 * renamed are kept, and Colour is switched on.
 */
export function applyWholesaleSetup<T extends BusinessTypeSettings>(settings: T): T {
  const product = settings.product_settings ?? {};
  const fields = product.fields ?? {};
  const purchase = settings.purchase_settings ?? {};
  return {
    ...settings,
    product_settings: {
      ...product,
      business_type: "wholesale",
      default_size_group: "none",
      fields: { ...fields, color: { ...(fields.color ?? {}), enabled: true } },
    },
    purchase_settings: { ...purchase, barcode_mode: "none", track_batch_expiry: false },
    bill_barcode_settings: { ...(settings.bill_barcode_settings ?? {}), enable_barcode_prompt: false },
  };
}

/**
 * The settings with the business type changed. Leaving "Wholesale (no barcode)" also undoes the
 * barcode part of the wholesale setup: Barcode Mode "No barcode" goes back to "Auto Generate" and
 * the barcode print prompt after a purchase comes back. A shop that switched Wholesale → Garment
 * kept Barcode Mode "No barcode", so Add Product showed no barcode (Dec 2026). Pure.
 */
export function changeBusinessType<T extends BusinessTypeSettings>(settings: T, value: BusinessType): T {
  const next: T = {
    ...settings,
    product_settings: { ...(settings.product_settings ?? {}), business_type: value },
  };
  if (value === "wholesale" || settings.purchase_settings?.barcode_mode !== "none") return next;
  return {
    ...next,
    purchase_settings: { ...(settings.purchase_settings ?? {}), barcode_mode: value === "supermarket" ? "scan" : "auto" },
    bill_barcode_settings: { ...(settings.bill_barcode_settings ?? {}), enable_barcode_prompt: true },
  };
}
