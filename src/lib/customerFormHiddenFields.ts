/**
 * Bill → "Add New Customer" (Dec 2026): a shop hides the optional fields it never fills
 * (Birthday, Anniversary, FSSAI …) with the × beside each one, and brings them back from
 * "Hidden fields" at the bottom of the form. Kept on this computer for this shop (every login
 * on it sees the same form). Customer Name and Mobile Number can never be hidden.
 */
export type CustomerFormOptionalField =
  | "email"
  | "gst_number"
  | "address"
  | "address_parts"
  | "birthday"
  | "anniversary"
  | "opening_balance"
  | "discount_percent"
  | "transporter"
  | "transport_details"
  | "fssai_number"
  | "points_balance"
  | "print_details"
  | "shipping_addresses"
  | "portal";

export const CUSTOMER_FORM_OPTIONAL_FIELDS: ReadonlyArray<{ key: CustomerFormOptionalField; label: string }> = [
  { key: "email", label: "Email" },
  { key: "gst_number", label: "GST Number" },
  { key: "address", label: "Address" },
  { key: "address_parts", label: "State / Pin / Country / Group" },
  { key: "birthday", label: "Birthday" },
  { key: "anniversary", label: "Anniversary" },
  { key: "opening_balance", label: "Opening Balance" },
  { key: "discount_percent", label: "Discount %" },
  { key: "transporter", label: "Transporter" },
  { key: "transport_details", label: "Transport (printed on bill)" },
  { key: "fssai_number", label: "FSSAI Number" },
  { key: "points_balance", label: "Reward Points" },
  { key: "print_details", label: "Print on bill" },
  { key: "shipping_addresses", label: "Shipping addresses" },
  { key: "portal", label: "Buyer Portal Access" },
];

const KEYS = new Set<string>(CUSTOMER_FORM_OPTIONAL_FIELDS.map((f) => f.key));

export const customerFormHiddenFieldsKey = (orgId: string) => `ezzy-customer-form-hidden:${orgId}`;

export function parseCustomerFormHiddenFields(raw: string | null | undefined): CustomerFormOptionalField[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return [];
    return [...new Set(v.filter((k): k is CustomerFormOptionalField => typeof k === "string" && KEYS.has(k)))];
  } catch {
    return [];
  }
}

export function readCustomerFormHiddenFields(orgId: string | undefined): CustomerFormOptionalField[] {
  if (!orgId) return [];
  try {
    return parseCustomerFormHiddenFields(localStorage.getItem(customerFormHiddenFieldsKey(orgId)));
  } catch {
    return [];
  }
}

export function writeCustomerFormHiddenFields(orgId: string | undefined, hidden: readonly CustomerFormOptionalField[]) {
  if (!orgId) return;
  try {
    localStorage.setItem(customerFormHiddenFieldsKey(orgId), JSON.stringify([...new Set(hidden)]));
  } catch {
    /* storage blocked: the choice lasts until the page closes */
  }
}

/** Label for the list of hidden fields, in the form's own order. */
export function customerFormHiddenFieldLabels(hidden: readonly CustomerFormOptionalField[]) {
  return CUSTOMER_FORM_OPTIONAL_FIELDS.filter((f) => hidden.includes(f.key));
}
