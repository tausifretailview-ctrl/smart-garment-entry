import { forwardRef } from "react";
import { QuotationPrint } from "@/components/QuotationPrint";
import { QuotationPrintITCompany } from "@/components/QuotationPrintITCompany";
import { ThermalPrint80mm } from "@/components/ThermalPrint80mm";
import { useOrganizationBankAccounts } from "@/hooks/useOrganizationBankAccounts";
import { resolveCompanyUpiId } from "@/utils/companyUpi";
import { quotationPrintProps } from "@/utils/quotationPrintProps";
import type { QuotationPrintTemplateId } from "@/utils/quotationPrintTemplate";
import { organizationBankAccountToInvoiceDetails, pickDefaultReceivingBankAccount } from "@/utils/organizationBankAccounts";

export type QuotationPaperFormat = "a4" | "a5" | "a5-horizontal" | "thermal";

/**
 * A saved quotation as it is printed, in the shop's own format. The office print window
 * (Sales → Quotation) and the Leads app's preview and PDF draw this same paper.
 * The ref is the printed page itself.
 */
export const QuotationPaper = forwardRef<
  HTMLDivElement,
  {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows of select("*, quotation_items(*)")
    quotation: any;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the shop's settings row
    settings: any;
    organizationId?: string;
    format: QuotationPaperFormat;
    template: QuotationPrintTemplateId;
  }
>(({ quotation, settings, organizationId, format, template }, ref) => {
  const { accounts } = useOrganizationBankAccounts(organizationId);
  const props = quotationPrintProps(quotation, settings, format === "a5" ? "a5-vertical" : format === "a5-horizontal" ? "a5-horizontal" : "a4");

  if (format === "thermal") {
    return (
      <ThermalPrint80mm
        ref={ref}
        billNo={props.quotationNumber}
        date={props.quotationDate}
        customerName={quotation.customer_name}
        customerPhone={quotation.customer_phone}
        customerAddress={quotation.customer_address}
        items={props.items.map((item) => ({
          sr: item.sr,
          particulars: item.particulars,
          qty: item.qty,
          rate: item.rate,
          total: item.total,
        }))}
        subTotal={quotation.gross_amount}
        discount={props.discountAmount}
        grandTotal={quotation.net_amount}
        gstBreakdown={{ cgst: quotation.gst_amount / 2, sgst: quotation.gst_amount / 2 }}
        documentType="quotation"
        termsConditions={props.termsConditions}
      />
    );
  }
  if (template === "it-company") {
    const bank = organizationBankAccountToInvoiceDetails(pickDefaultReceivingBankAccount(accounts));
    return (
      <QuotationPrintITCompany
        ref={ref}
        {...props}
        showBankDetails
        bankDetails={bank || settings?.sale_settings?.bank_details || null}
        upiId={resolveCompanyUpiId(settings?.bill_barcode_settings)}
      />
    );
  }
  return <QuotationPrint ref={ref} {...props} showBarcode={settings?.sale_settings?.show_barcode !== false} />;
});
QuotationPaper.displayName = "QuotationPaper";
