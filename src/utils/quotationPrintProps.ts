import { mergeQuotationTerms } from "@/utils/quotationPrintTemplate";
import { quotationDisplayNumber } from "@/utils/industrialMode";

type Row = Record<string, unknown>;
type SettingsRow = {
  business_name?: string | null;
  address?: string | null;
  mobile_number?: string | null;
  email_id?: string | null;
  gst_number?: string | null;
  sale_settings?: Record<string, unknown> | null;
  bill_barcode_settings?: Record<string, unknown> | null;
} | null | undefined;

/**
 * A saved quotation (header + quotation_items) and the shop's settings as the props of
 * QuotationPrint / QuotationPrintITCompany. One place, so the PDF sent from the Leads app and
 * the one from Sales → Quotation are the same paper.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows of select("*, quotation_items(*)")
export function quotationPrintProps(quotation: any, settings: SettingsRow, format: "a4" | "a5-vertical" | "a5-horizontal") {
  const sale = (settings?.sale_settings ?? {}) as Row;
  const barcodeSettings = (settings?.bill_barcode_settings ?? {}) as Row;
  const items = ((quotation.quotation_items || []) as Row[]).map((item, index) => ({
    sr: index + 1,
    particulars: item.product_name as string,
    size: item.size as string,
    barcode: (item.barcode as string) || "",
    hsn: (item.hsn_code as string) || (item.hsn as string) || "",
    qty: item.quantity as number,
    rate: item.unit_price as number,
    mrp: item.mrp as number,
    discountPercent: item.discount_percent as number,
    total: item.line_total as number,
  }));
  return {
    businessName: settings?.business_name || "Business Name",
    address: settings?.address || "",
    mobile: settings?.mobile_number || "",
    email: settings?.email_id ?? undefined,
    gstNumber: settings?.gst_number ?? undefined,
    logoUrl: barcodeSettings.logo_url as string | undefined,
    // revision_no is only ever written in Industrial mode, so retail prints are unchanged.
    quotationNumber: quotationDisplayNumber(quotation.quotation_number, quotation.revision_no),
    quotationDate: new Date(quotation.quotation_date),
    validUntil: quotation.valid_until ? new Date(quotation.valid_until) : undefined,
    customerName: quotation.customer_name as string,
    customerAddress: quotation.customer_address as string,
    customerMobile: quotation.customer_phone as string,
    customerEmail: quotation.customer_email as string,
    items,
    grossAmount: quotation.gross_amount as number,
    discountAmount: (quotation.discount_amount + quotation.flat_discount_amount) as number,
    taxableAmount: (quotation.gross_amount - quotation.discount_amount - quotation.flat_discount_amount) as number,
    gstAmount: quotation.gst_amount as number,
    roundOff: quotation.round_off as number,
    netAmount: quotation.net_amount as number,
    termsConditions: mergeQuotationTerms(quotation.terms_conditions, settings?.sale_settings as never),
    notes: quotation.notes as string,
    showHSN: sale.show_hsn_code !== false,
    taxType: quotation.tax_type as string,
    format,
    colorScheme: (sale.invoice_color_scheme as string) || "blue",
    brandColor: barcodeSettings.brand_color as string | undefined,
    salesman: (quotation.salesman || quotation.salesman_name || undefined) as string | undefined,
    customerGSTIN: (quotation.customer_gstin || quotation.customer_gst_number || undefined) as string | undefined,
    footerText: (sale.invoice_footer_text as string) || "",
    showBankDetails: (sale.show_bank_details as boolean) ?? false,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- shape checked by the print component
    bankDetails: (sale.bank_details as any) || null,
  };
}
