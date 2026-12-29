import {
  isA4LandscapeInvoiceTemplate,
  resolveSaleBillFormat,
  resolveSaleInvoiceTemplate,
} from "@/utils/invoicePrintFormat";

/**
 * Settings → Sale → Print format → "Choose format when printing".
 * Off by default; when on, the Sales Invoices print button asks which of two layouts to use
 * (the shop's Sale Invoice Template, or the second format chosen beside the switch).
 */
export type PrintFormatChoiceSettings = {
  invoice_template?: string | null;
  ask_print_format?: boolean | null;
  alt_invoice_template?: string | null;
  sales_bill_format?: string | null;
  invoice_paper_format?: string | null;
  [key: string]: unknown;
};

export type PrintFormatChoice = {
  template: string;
  /** "Landscape (sideways)" / "Portrait (standing)" etc. */
  orientation: string;
  name: string;
  isDefault: boolean;
};

const TEMPLATE_NAMES: Record<string, string> = {
  "wholesale-size-a4": "Wholesale Size-wise A4",
  "wholesale-size-a4-landscape": "Wholesale Size-wise A4 Landscape",
  "wholesale-gst-a4": "Wholesale GST A4",
  "modern-wholesale": "Modern Wholesale",
  "ark-wholesale": "ARK Wholesale",
  "a4-gst-classic": "A4 GST Classic",
  "klear-a4": "Klear A4",
  "motas-a4": "Motas A4",
  "krunal-a4": "Krunal A4",
  "soni-a4": "Soni A4",
  "rajhans-a4": "Rajhans A4",
  "gift_tally": "Gift Tally A4",
  "tally-tax-invoice": "Tally Tax Invoice",
  modern: "Modern A4",
  "a4-electronic": "A4 Electronic",
};

export function invoiceTemplateName(template: string): string {
  return (
    TEMPLATE_NAMES[template] ||
    template
      .split(/[-_]/)
      .filter(Boolean)
      .map((w) => (/^a[45]$|^\d/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
      .join(" ")
  );
}

/** The matching other-way layout, used as the second format until the shop picks one. */
export function suggestedAltInvoiceTemplate(mainTemplate: string): string {
  if (mainTemplate === "wholesale-size-a4-landscape") return "wholesale-size-a4";
  return "wholesale-size-a4-landscape";
}

function orientationLabel(template: string, saleSettings: PrintFormatChoiceSettings): string {
  if (isA4LandscapeInvoiceTemplate(template)) return "Landscape (sideways)";
  const fmt = resolveSaleBillFormat(
    template,
    (saleSettings.sales_bill_format || saleSettings.invoice_paper_format || "a4") as string,
    (saleSettings.invoice_paper_format ?? undefined) as string | undefined,
  );
  if (fmt === "thermal") return "Thermal roll";
  if (fmt === "a5-horizontal") return "A5 Landscape (sideways)";
  if (fmt === "a5") return "A5 Portrait (standing)";
  return "Portrait (standing)";
}

/** Two choices when the switch is on and the formats differ; otherwise null (print as before). */
export function getPrintFormatChoices(
  saleSettings: PrintFormatChoiceSettings | null | undefined,
): PrintFormatChoice[] | null {
  if (!saleSettings || saleSettings.ask_print_format !== true) return null;
  const main = resolveSaleInvoiceTemplate(saleSettings as never);
  const alt = (saleSettings.alt_invoice_template || suggestedAltInvoiceTemplate(main)) as string;
  if (!alt || alt === main) return null;
  return [main, alt].map((template, i) => ({
    template,
    orientation: orientationLabel(template, saleSettings),
    name: invoiceTemplateName(template),
    isDefault: i === 0,
  }));
}
