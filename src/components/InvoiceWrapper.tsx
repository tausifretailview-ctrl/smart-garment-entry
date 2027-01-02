import { CUSTOMER_PRINT_COLUMNS, readCustomerPrintDetails, resolveBillParty } from "@/lib/customerPrintDetails";
import React, { useState, useEffect } from 'react';
import { formatSaleTransportLine, type SaleB2BDetails } from "@/utils/industrialMode";
import { useQuery } from '@tanstack/react-query';
import { missingSettingsFallback } from '@/utils/invoiceMissingSettings';
import { supabase } from '@/integrations/supabase/client';
import { useOrganization } from '@/contexts/OrganizationContext';
import { STALE_SETTINGS } from '@/lib/queryStaleTimes';
import { ProfessionalTemplate } from './invoice-templates/ProfessionalTemplate';
import { ClassicTemplate } from './invoice-templates/ClassicTemplate';
import { ModernTemplate } from './invoice-templates/ModernTemplate';
import { ModernWholesaleTemplate } from './invoice-templates/ModernWholesaleTemplate';
import { ArkWholesaleTemplate } from './invoice-templates/ArkWholesaleTemplate';
import { WholesaleSizeA4Template } from './invoice-templates/WholesaleSizeA4Template';
import { fetchInvoiceOrderExtras } from '@/lib/data/saleDispatchDetails';
import { MinimalTemplate } from './invoice-templates/MinimalTemplate';
import { CompactTemplate } from './invoice-templates/CompactTemplate';
import { DetailedTemplate } from './invoice-templates/DetailedTemplate';
import { TaxInvoiceTemplate } from './invoice-templates/TaxInvoiceTemplate';
import { TallyTaxInvoiceTemplate } from './invoice-templates/TallyTaxInvoiceTemplate';
import { GiftTallyInvoiceTemplate } from './invoice-templates/GiftTallyInvoiceTemplate';
import { A4GstClassicInvoiceTemplate } from './invoice-templates/A4GstClassicInvoiceTemplate';
import { RetailTemplate } from './invoice-templates/RetailTemplate';
import { RetailERPTemplate } from './invoice-templates/RetailERPTemplate';
import { RetailTaxEzzyTemplate } from './invoice-templates/RetailTaxEzzyTemplate';
import { WholesaleA5Template } from './invoice-templates/WholesaleA5Template';
import { A4ElectronicTemplate } from './invoice-templates/A4ElectronicTemplate';
import { KrishnaMobileA5Template } from './invoice-templates/KrishnaMobileA5Template';
import { WholesaleGstA4Template } from './invoice-templates/WholesaleGstA4Template';
import { KlearA4Template } from './invoice-templates/KlearA4Template';
import { MotasA4Template } from './invoice-templates/MotasA4Template';
import { KrunalA4Template } from './invoice-templates/KrunalA4Template';
import { RajhansA4Template } from './invoice-templates/RajhansA4Template';
import { SoniA4Template } from './invoice-templates/SoniA4Template';
import { fetchSoniSavedPayment } from '@/utils/soniA4Invoice';
import { A5HorizontalBillFormat } from './A5HorizontalBillFormat';
import { ThermalPrint80mm } from './ThermalPrint80mm';
import { ThermalReceiptCompact } from './ThermalReceiptCompact';
import { ModernThermalReceipt80mm } from './ModernThermalReceipt80mm';
import { TvsThermalReceipt80mm } from './TvsThermalReceipt80mm';
import {
  formatCnAdjustBillNote,
  mergeInvoiceNotesWithCnAdjust,
} from '@/utils/cnAdjustBillNote';
import { NewDesignThermalReceipt80mm } from './NewDesignThermalReceipt80mm';
import { KidsThermalReceipt80mm } from './KidsThermalReceipt80mm';
import { KidsCampThermalReceipt80mm } from './KidsCampThermalReceipt80mm';
import { RetailPosThermalReceipt80mm } from './RetailPosThermalReceipt80mm';
import { TrendzoPosThermalReceipt80mm } from './TrendzoPosThermalReceipt80mm';
import { normalizeThermalReceiptMoney } from '@/utils/thermalReceiptSettlement';
import { VastrakalaThermalReceipt80mm } from './VastrakalaThermalReceipt80mm';
import { buildKidsCampGstRateBreakdown } from '@/utils/kidsCampThermalReceipt';
import { resolveInvoiceLineTaxMode } from '@/utils/invoiceGstRateSlabs';
import { applyShopFssaiToSettings } from '@/utils/fssai';
import QRCode from 'qrcode';
import { resolveCompanyUpiId, resolveInvoiceUpiId } from '@/utils/companyUpi';
import {
  calculateGSTBreakup,
  getGstEmbeddedExclusiveNetBase,
  getGstInclusiveNetBase,
  normalizeGstTaxType,
  resolvePosDefaultTaxType,
  resolveSaleDefaultTaxType,
  type GstTaxType,
} from '@/utils/gstRegisterUtils';
import {
  isA5HorizontalInvoiceTemplate,
  isA5PortraitInvoiceTemplate,
  isThermal80mmInvoiceTemplate,
  isWholesaleSizeA4Template,
  resolvePosThermalPaper,
  resolvePrintLogoOnPreprintedLetterhead,
  type PosThermalPaper,
} from '@/utils/invoicePrintFormat';
import {
  organizationBankAccountToInvoiceDetails,
  pickDefaultReceivingBankAccount,
} from '@/utils/organizationBankAccounts';
import { organizationBankAccountsQueryKey } from '@/hooks/useOrganizationBankAccounts';
import {
  formatInvoiceProductDescription,
  readInvoiceDescriptionFields,
  type InvoiceDescriptionSequence,
} from '@/utils/invoiceProductDescription';
import { applyPrintFirmToSettings, type PrintFirm } from '@/utils/secondFirm';
import {
  needsInvoiceCustomerAddressLookup,
  normalizeInvoicePhone,
  pickInvoiceCustomerAddress,
} from '@/utils/invoiceCustomerAddressFallback';
import { useSizeGroups } from "@/lib/data/sizeGroups";

interface InvoiceItem {
  sr: number;
  particulars: string;
  /** Short product name — Retail ERP WhatsApp PDF only. */
  productNameOnly?: string;
  productId?: string;
  /** Master product name, without category / brand joined on. */
  productName?: string;
  size: string;
  barcode: string;
  hsn: string;
  sp: number;
  mrp?: number;
  qty: number;
  rate: number;
  total: number;
  brand?: string;
  category?: string;
  color?: string;
  style?: string;
  /**
   * The line carries the product master's own name, brand, category and style (POS cart lines):
   * a description built from its parts needs no product lookup.
   */
  descriptionPartsKnown?: boolean;
  /** With descriptionPartsKnown: the colour as the description shows it. */
  descriptionColor?: string;
  gstPercent?: number;
  discountPercent?: number;
  itemNotes?: string;
}

interface InvoiceWrapperProps {
  // Invoice Details
  billNo: string;
  date: Date;
  /** Sale due date — Wholesale GST A4 (and similar) invoice header. */
  dueDate?: Date | string | null;
  
  // Customer Details
  customerName: string;
  /** Bill's customer: lets the bill print the customer's "Print on bill" name and address. */
  customerId?: string | null;
  customerAddress?: string;
  /** Ship-to branch picked on Sale Bill (sales.shipping_address). Blank = main address. */
  shippingAddress?: string;
  customerMobile?: string;
  customerGSTIN?: string;
  customerTransportDetails?: string;
  /** Industrial mode: customer PO + dispatch details saved on the bill (sales.b2b_details). */
  b2bDetails?: SaleB2BDetails | null;
  
  // Items
  items: InvoiceItem[];
  
  // Amounts
  subTotal: number;
  discount: number;
  saleReturnAdjust?: number;
  grandTotal: number;
  /** Full bill. When set, grandTotal is already the payable. */
  billNetAmount?: number | null;
  
  // Payment
  tenderAmount?: number;
  cashPaid?: number;
  refundCash?: number;
  /** Advance / gift voucher adjusted on the bill (thermal payment line). */
  advanceAdjusted?: number;
  upiPaid?: number;
  /** Mode split when the columns are empty but the method still tells us where the money went. */
  cardPaid?: number;
  creditPaid?: number;
  paymentMethod?: string;
  cashAmount?: number;
  cardAmount?: number;
  upiAmount?: number;
  creditAmount?: number;
  /** Finance tender from Mix Payment (included in cardAmount); lets bills show Finance apart from Card. */
  financeAmount?: number;
  paidAmount?: number;
  previousBalance?: number;
  unusedAdvance?: number;
  
  // Points
  pointsRedeemed?: number;
  pointsRedemptionValue?: number;
  pointsBalance?: number;
  
  // Round-off (pass directly from POS for accuracy)
  roundOff?: number;
  
  // Optional overrides
  template?: string;
  colorScheme?: string;
  format?: string;
  /** POS thermal roll width (58mm / 80mm) — used by kids-80mm and other thermal templates. */
  thermalPaper?: PosThermalPaper;
  
  // Display option overrides (for live preview)
  showHSN?: boolean;
  showBarcode?: boolean;
  showGSTBreakdown?: boolean;
  showBankDetails?: boolean;
  showMRP?: boolean;
  /** When false, hides -X% under Rate on invoice print (sale_settings.show_discount_on_rate). */
  showDiscountOnRate?: boolean;
  minItemRows?: number;
  showTotalQuantity?: boolean;
  amountWithDecimal?: boolean;
  showReceivedAmount?: boolean;
  showBalanceAmount?: boolean;
  showPartyBalance?: boolean;
  showTaxDetails?: boolean;
  showYouSaved?: boolean;
  amountWithGrouping?: boolean;
  
  // Wholesale mode overrides
  enableWholesaleMode?: boolean;
  sizeDisplayFormat?: 'size/qty' | 'size×qty';
  showProductColor?: boolean;
  showProductBrand?: boolean;
  hideBrandOnInvoice?: boolean;
  showProductStyle?: boolean;
  
  // Customization overrides (for live preview)
  customHeaderText?: string;
  customFooterText?: string;
  logoPlacement?: string;
  fontFamily?: string;
  declarationText?: string;
  termsConditions?: string[];
  /** Invoice heading below business header — e.g. BILL OF SUPPLY, CATERING SERVICE. */
  documentTitle?: string;
  salesman?: string;
  /** Cash on Delivery bill (sales.is_cod): Soni A4 prints the balance as COD to collect. */
  isCod?: boolean;
  /** GST inclusive = prices include tax; exclusive = taxable amounts with GST added at bottom (Tally tax invoice). */
  taxType?: GstTaxType | string;
  notes?: string;
  /** Freight / alteration / other charges added on top of line items (sale invoice). */
  otherCharges?: number;
  /**
   * Date CN / S/R was adjusted onto this bill (yyyy-MM-dd). Used only for a print Note line
   * when saleReturnAdjust > 0 — e.g. "CN Adjust: ₹1,474 (adj. 03/07/2026)".
   */
  cnAdjustDate?: string | Date | null;
  isDcInvoice?: boolean;
  /**
   * 'credit-note': a Sale Return printed in the shop's Sale Invoice format. The invoice
   * title is replaced by `documentTitle` (default CREDIT NOTE) and no UPI pay QR is shown.
   */
  documentType?: 'invoice' | 'quotation' | 'sale-order' | 'pos' | 'credit-note';
  /** Credit note only: line printed above the invoice (CN no., original bill, CN status). */
  creditNoteReference?: string;
  financerDetails?: {
    financer_name: string;
    loan_number?: string;
    emi_amount?: number;
    tenure?: number;
    down_payment?: number;
  } | null;
  /** When provided (e.g. Settings preview), skips org-settings fetch. */
  orgSettings?: Record<string, unknown> | null;
  /** 'second' prints the 2nd firm header (Settings > Reports > 2nd billing details). */
  printFirm?: PrintFirm;
}

/**
 * Invoice formats that print their own document title (and show `creditNoteTitle` /
 * `documentTitle` there). Others get a CREDIT NOTE strip on top for a Sale Return print.
 */
const TEMPLATES_WITH_OWN_TITLE = new Set([
  'classic', 'modern', 'modern-wholesale', 'ark-wholesale', 'minimal', 'detailed', 'tax-invoice',
  'tally-tax-invoice', 'gift_tally', 'a4-gst-classic', 'wholesale-gst-a4', 'wholesale-size-a4',
  'wholesale-size-a4-landscape', 'klear-a4', 'motas-a4', 'krunal-a4', 'soni-a4', 'rajhans-a4', 'a4-electronic',
  'krishna-mobile-a5', 'retail', 'retail-erp', 'retail-erp-dc', 'zaika', 'gurukrupa',
  'retail-erp-preprinted', 'real-tast', 'retail-tax-ezzy', 'professional',
]);

/**
 * Own-title formats that print the Note box. On a Sale Return their credit-note
 * reference (CN no, against invoice, CN status) goes in the Note, not in a strip
 * above the sheet: these sheets are a full page tall, so a strip on top pushed the
 * whole sheet to page 2 and printed a blank first page (KS FOOTWEAR, 2 Jan 2027).
 */
const TEMPLATES_CN_REFERENCE_IN_NOTE = new Set([
  'classic', 'modern', 'modern-wholesale', 'ark-wholesale', 'minimal', 'tally-tax-invoice',
  'a4-gst-classic', 'wholesale-size-a4', 'wholesale-size-a4-landscape', 'motas-a4', 'krunal-a4',
  'soni-a4', 'rajhans-a4', 'retail', 'retail-erp', 'retail-erp-dc', 'zaika', 'gurukrupa',
  'retail-erp-preprinted', 'real-tast', 'retail-tax-ezzy', 'professional',
]);

/** Own-title full-page formats with no Note box: the reference prints under their title. */
const TEMPLATES_CN_REFERENCE_IN_TITLE = new Set([
  'klear-a4', 'detailed', 'tax-invoice', 'a4-electronic', 'gift_tally', 'wholesale-gst-a4',
  'krishna-mobile-a5',
]);

/** Invoice formats with a separate "Shipped To" box next to Billed To. */
const SHIP_TO_BOX_TEMPLATES = new Set(['a4-gst-classic', 'a4-electronic', 'gift_tally', 'modern-wholesale', 'ark-wholesale', 'wholesale-size-a4', 'wholesale-size-a4-landscape', 'krunal-a4', 'soni-a4', 'rajhans-a4']);

export const InvoiceWrapper = React.forwardRef<HTMLDivElement, InvoiceWrapperProps>(
  (props, ref) => {
    const { currentOrganization } = useOrganization();
    const [settings, setSettings] = useState<any>(null);
    const [qrCodeUrl, setQrCodeUrl] = useState<string>('');

    const useParentOrgSettings = props.orgSettings !== undefined;
    const orgId = currentOrganization?.id;

    const { data: fetchedOrgSettings, isSuccess: orgSettingsRead, isError: orgSettingsFailed } = useQuery({
      queryKey: ['org-settings', orgId],
      queryFn: async () => {
        if (!orgId) return null;
        const { data, error } = await supabase
          .from('settings')
          .select('*')
          .eq('organization_id', orgId)
          .maybeSingle();
        if (error) throw error;
        return data;
      },
      staleTime: STALE_SETTINGS,
      refetchOnWindowFocus: false,
      enabled: !!orgId && !useParentOrgSettings,
    });

    const { data: orgBankAccounts = [] } = useQuery({
      queryKey: organizationBankAccountsQueryKey(orgId),
      queryFn: async () => {
        if (!orgId) return [];
        const { data, error } = await supabase
          .from('organization_bank_accounts')
          .select(
            'id, organization_id, bank_name, account_holder, account_number, ifsc_code, branch, is_default, created_at, updated_at, deleted_at',
          )
          .eq('organization_id', orgId)
          .is('deleted_at', null)
          .order('is_default', { ascending: false })
          .order('created_at', { ascending: true });
        if (error) throw error;
        return data || [];
      },
      staleTime: STALE_SETTINGS,
      refetchOnWindowFocus: false,
      enabled: !!orgId,
    });

    const { data: orgSizeGroups = [] } = useSizeGroups(orgId || undefined);

    // A shop with no settings row yet (new shops: create_organization does not add one) or a
    // failed read used to leave the bill on "Loading..." for ever, and POS printed that page.
    // Print with the shop's own name instead; the real row replaces it once it is there.
    const orgSettingsMissing =
      !useParentOrgSettings && !fetchedOrgSettings && (orgSettingsRead || orgSettingsFailed);
    useEffect(() => {
      const source = useParentOrgSettings
        ? props.orgSettings
        : fetchedOrgSettings ||
          (orgSettingsMissing ? missingSettingsFallback(currentOrganization?.name) : null);
      if (source) setSettings(applyShopFssaiToSettings(applyPrintFirmToSettings(source as Record<string, any>, props.printFirm)));
    }, [useParentOrgSettings, props.orgSettings, fetchedOrgSettings, orgSettingsMissing, currentOrganization?.name, props.printFirm]);

    useEffect(() => {
      if (resolveInvoiceUpiId(settings?.bill_barcode_settings, props.isDcInvoice)) {
        void generateUpiQrCode();
      }
    }, [settings, props.grandTotal, props.isDcInvoice]);


    const generateUpiQrCode = async () => {
      try {
        const upiId = resolveInvoiceUpiId(settings?.bill_barcode_settings, props.isDcInvoice);
        if (!upiId) return;
        const businessName = settings?.business_name || 'Store';
        
        const upiString = `upi://pay?pa=${upiId}&pn=${encodeURIComponent(businessName)}&am=${props.grandTotal.toFixed(2)}&cu=INR`;
        
        const qrUrl = await QRCode.toDataURL(upiString, {
          width: 200,
          margin: 1,
          errorCorrectionLevel: 'M',
          color: {
            dark: '#000000',
            light: '#FFFFFF'
          }
        });
        
        setQrCodeUrl(qrUrl);
      } catch (error) {
        console.error('Error generating UPI QR code:', error);
      }
    };

    const saleSettingsForDescription = (settings?.sale_settings ?? {}) as {
      invoice_description_sequence_enabled?: boolean;
      invoice_description_sequence?: string;
      invoice_description_fields?: unknown;
      invoice_template?: string;
    };
    const descriptionSequenceEnabled = saleSettingsForDescription.invoice_description_sequence_enabled === true;
    const descriptionSequence: InvoiceDescriptionSequence =
      saleSettingsForDescription.invoice_description_sequence === "product_first" ? "product_first" : "brand_first";
    const descriptionFields = readInvoiceDescriptionFields(saleSettingsForDescription.invoice_description_fields);
    const descriptionTemplate = props.template || saleSettingsForDescription.invoice_template || "";
    // Product Style printed beside the IMEI/Barcode (electronics shops keep warranty in Style).
    // Settings > Product > Warranty row; off unless the shop ticks it.
    const warrantyField = settings?.product_settings?.fields?.warranty as
      | { enabled?: boolean; label?: string }
      | undefined;
    const tallyStyleLineEnabled = descriptionTemplate === "tally-tax-invoice" && warrantyField?.enabled === true;
    const tallyStyleLabel = warrantyField?.label?.trim() || "Warranty";
    // Trendzo 80mm thermal bill (POS): the same choice of details. Lines scanned in POS carry
    // their parts, so billing asks the database nothing; a reprint of a saved bill looks them up.
    const thermalDescriptionOn = descriptionSequenceEnabled && descriptionTemplate === "trendzo-pos-80mm";
    const descriptionProductIds = [
      ...new Set(
        (props.items || [])
          .filter((item) => !(thermalDescriptionOn && item.descriptionPartsKnown))
          .map((item) => item.productId)
          .filter((id): id is string => typeof id === "string" && id.length > 0),
      ),
    ].sort();
    // Wholesale Size-wise A4 groups rows under the product's brand (not on the print items).
    const brandLookupTemplate = isWholesaleSizeA4Template(descriptionTemplate);
    // Rajhans A4 prints the product's Style as the ART No. (a saved bill's lines do not carry it).
    const styleLookupTemplate = descriptionTemplate === "rajhans-a4";
    const descriptionQueryEnabled =
      !!settings &&
      (((descriptionSequenceEnabled || tallyStyleLineEnabled) && descriptionTemplate === "tally-tax-invoice") ||
        brandLookupTemplate ||
        styleLookupTemplate ||
        thermalDescriptionOn) &&
      !!orgId &&
      descriptionProductIds.length > 0;
    const { data: descriptionProducts, isLoading: descriptionPartsLoading } = useQuery({
      queryKey: ["invoice-description-parts", orgId, descriptionProductIds.join(",")],
      enabled: descriptionQueryEnabled,
      staleTime: STALE_SETTINGS,
      queryFn: async () => {
        const { data, error } = await supabase
          .from("products")
          .select("id, product_name, brand, category, style, color")
          .eq("organization_id", orgId!)
          .in("id", descriptionProductIds);
        if (error) throw error;
        return data ?? [];
      },
    });

    // Old bills (and bills of customers quick-added on Sale Bill) carry no address copy;
    // print the address saved later in Customer Master. Laser formats only, not thermal.
    const addressLookupTemplate = props.template || settings?.sale_settings?.invoice_template || '';
    const addressLookupPaper = props.format || settings?.sale_settings?.invoice_paper_format || '';
    const addressLookupMobile = normalizeInvoicePhone(props.customerMobile);
    const addressLookupEnabled =
      !!settings &&
      !!orgId &&
      addressLookupPaper !== 'thermal' &&
      addressLookupPaper !== 'thermal-receipt' &&
      !isThermal80mmInvoiceTemplate(addressLookupTemplate) &&
      needsInvoiceCustomerAddressLookup(props.customerName, props.customerAddress);
    const { data: masterCustomerAddress = '', isLoading: masterAddressLoading } = useQuery({
      queryKey: ['invoice-customer-address', orgId, addressLookupMobile, (props.customerName || '').trim().toUpperCase()],
      enabled: addressLookupEnabled,
      staleTime: 60_000,
      queryFn: async () => {
        let query = supabase
          .from('customers')
          .select('customer_name, phone, address')
          .eq('organization_id', orgId!)
          .is('deleted_at', null)
          .limit(10);
        query = addressLookupMobile
          ? query.ilike('phone', `%${addressLookupMobile}`)
          : query.ilike('customer_name', (props.customerName || '').trim());
        const { data, error } = await query;
        if (error) throw error;
        return pickInvoiceCustomerAddress(data ?? [], props.customerName, props.customerMobile);
      },
    });
    const baseCustomerAddress = (props.customerAddress || '').trim()
      ? props.customerAddress
      : masterCustomerAddress || props.customerAddress;

    // Customer Master → "Print on bill": a different name / address for bills. Any failure
    // (including the columns not existing yet) prints the bill's own name and address.
    const printDetailsEnabled = !!orgId && !!props.customerId;
    const { data: customerPrintDetails = null, isLoading: printDetailsLoading } = useQuery({
      queryKey: ['invoice-customer-print', orgId, props.customerId],
      enabled: printDetailsEnabled,
      staleTime: 60_000,
      queryFn: async () => {
        try {
          const { data, error } = await supabase
            .from('customers')
            .select(CUSTOMER_PRINT_COLUMNS as any)
            .eq('id', props.customerId!)
            .eq('organization_id', orgId!)
            .maybeSingle();
          if (error || !data) return null;
          return readCustomerPrintDetails(data);
        } catch {
          return null;
        }
      },
    });
    const billParty = resolveBillParty(
      { customerName: props.customerName, customerAddress: baseCustomerAddress },
      customerPrintDetails,
    );
    const customerAddress = billParty.customerAddress;
    const printedCustomerName = billParty.customerName;

    // Wholesale Size-wise A4: sale order no. and Sales → Dispatch details (cartons, rolls,
    // vehicle) are read from the saved bill, so every print of it shows them.
    const extrasTemplate = props.template || settings?.sale_settings?.invoice_template || '';
    const orderExtrasEnabled =
      !!settings &&
      !!orgId &&
      isWholesaleSizeA4Template(extrasTemplate) &&
      (props.documentType ?? 'invoice') === 'invoice' &&
      !!(props.billNo || '').trim();
    const { data: orderExtras, isLoading: orderExtrasLoading } = useQuery({
      queryKey: ['invoice-order-extras', orgId, (props.billNo || '').trim()],
      enabled: orderExtrasEnabled,
      staleTime: 30_000,
      queryFn: () => fetchInvoiceOrderExtras(supabase, orgId!, (props.billNo || '').trim()),
    });

    // Soni A4: payment split (cash / UPI / card), COD and salesman from the saved bill.
    const soniPaymentEnabled =
      !!settings &&
      !!orgId &&
      extrasTemplate === 'soni-a4' &&
      (props.documentType ?? 'invoice') !== 'credit-note' &&
      (props.documentType ?? 'invoice') !== 'quotation' &&
      (props.documentType ?? 'invoice') !== 'sale-order' &&
      !!(props.billNo || '').trim();
    const { data: soniPayment, isLoading: soniPaymentLoading } = useQuery({
      queryKey: ['invoice-soni-payment', orgId, (props.billNo || '').trim(), props.grandTotal, props.paymentMethod ?? ''],
      enabled: soniPaymentEnabled,
      staleTime: 0,
      queryFn: () => fetchSoniSavedPayment(supabase, orgId!, (props.billNo || '').trim()),
    });

    if (
      !settings ||
      (orderExtrasEnabled && orderExtrasLoading) ||
      (soniPaymentEnabled && soniPaymentLoading) ||
      (descriptionQueryEnabled && descriptionPartsLoading) ||
      (addressLookupEnabled && masterAddressLoading) ||
      (printDetailsEnabled && printDetailsLoading)
    ) {
      return (
        <div ref={ref} data-invoice-loading="true" style={{ padding: '20px', textAlign: 'center' }}>
          Loading...
        </div>
      );
    }

    // Get settings - use prop overrides if provided, otherwise use database settings
    const template = props.template || settings?.sale_settings?.invoice_template || 'professional';
    const colorScheme = props.colorScheme || settings?.sale_settings?.invoice_color_scheme || 'blue';
    const rawFormat = props.format || settings?.sale_settings?.invoice_paper_format || 
      (() => {
        // Fallback: derive from sales_bill_format if invoice_paper_format not set
        const sbf = (settings?.sale_settings as any)?.sales_bill_format;
        if (sbf === 'a5') return 'a5-vertical';
        if (sbf === 'a5-horizontal') return 'a5-horizontal';
        return undefined;
      })() || 'a4';
    const templateForFormat = props.template || settings?.sale_settings?.invoice_template || 'professional';
    let format = rawFormat === 'a5' ? 'a5-vertical' : rawFormat;
    const isThermalFormat = format === 'thermal' || format === 'thermal-receipt';
    // A5-only templates use A5 when printing laser — not when caller requests thermal receipt.
    if (!isThermalFormat && isA5HorizontalInvoiceTemplate(templateForFormat)) {
      format = 'a5-horizontal';
    } else if (!isThermalFormat && isA5PortraitInvoiceTemplate(templateForFormat)) {
      format = 'a5-vertical';
    }
    // Dedicated 80mm templates always use roll receipt layout.
    if (isThermal80mmInvoiceTemplate(templateForFormat)) {
      format = 'thermal';
    }
    // Real Tast is A4 Bill of Supply only.
    if (!isThermalFormat && templateForFormat === 'real-tast') {
      format = 'a4';
    }
    // Preprinted letterhead — follow Settings paper size (A4 / A5); never thermal.
    if (templateForFormat === 'retail-erp-preprinted') {
      if (format === 'a5' || format === 'a5-vertical') {
        format = 'a5-vertical';
      } else if (format === 'a5-horizontal') {
        format = 'a5-horizontal';
      } else {
        format = 'a4';
      }
    }
    // Gift Tally / classic A4 GST / Wholesale GST A4 — A4 only.
    if (
      !isThermalFormat &&
      (templateForFormat === 'gift_tally' ||
        templateForFormat === 'a4-gst-classic' ||
        templateForFormat === 'wholesale-gst-a4' ||
        templateForFormat === 'klear-a4' ||
        isWholesaleSizeA4Template(templateForFormat) ||
        templateForFormat === 'motas-a4' ||
        templateForFormat === 'krunal-a4' ||
        templateForFormat === 'soni-a4' ||
        templateForFormat === 'rajhans-a4' ||
        templateForFormat === 'ark-wholesale')
    ) {
      format = 'a4';
    }
    
    // Get display settings - use prop overrides if provided for live preview
    const showHSN = props.showHSN ?? settings?.sale_settings?.show_hsn_code ?? true;
    const showBarcode = props.showBarcode ?? settings?.sale_settings?.show_barcode ?? true;
    const showGSTBreakdown = props.showGSTBreakdown ?? settings?.sale_settings?.show_gst_breakdown ?? true;
    const showBankDetails = props.showBankDetails ?? settings?.sale_settings?.show_bank_details ?? false;
    const showMRP = props.showMRP ?? (settings?.sale_settings as any)?.show_mrp_column ?? false;
    const showDiscountOnRate =
      props.showDiscountOnRate ?? (settings?.sale_settings as any)?.show_discount_on_rate !== false;
    const minItemRows = props.minItemRows ?? (settings?.sale_settings as any)?.min_item_rows ?? 12;
    const showTotalQuantity = props.showTotalQuantity ?? (settings?.sale_settings as any)?.show_total_quantity ?? true;
    const amountWithDecimal = props.amountWithDecimal ?? (settings?.sale_settings as any)?.amount_with_decimal ?? true;
    const showReceivedAmount = props.showReceivedAmount ?? (settings?.sale_settings as any)?.show_received_amount ?? false;
    const showBalanceAmount = props.showBalanceAmount ?? (settings?.sale_settings as any)?.show_balance_amount ?? false;
    const showPartyBalance = props.showPartyBalance ?? (settings?.sale_settings as any)?.show_party_balance ?? false;
    const showTaxDetails = props.showTaxDetails ?? (settings?.sale_settings as any)?.show_tax_details ?? true;
    const showYouSaved = props.showYouSaved ?? (settings?.sale_settings as any)?.show_you_saved ?? false;
    const amountWithGrouping = props.amountWithGrouping ?? (settings?.sale_settings as any)?.amount_with_grouping ?? true;
    
    // Get wholesale mode settings - use prop overrides if provided for live preview
    // Auto-enable wholesale mode when using modern-wholesale template
    const enableWholesaleMode = props.enableWholesaleMode ?? (settings?.sale_settings as any)?.enable_wholesale_mode ?? (template === 'modern-wholesale');
    const sizeDisplayFormat = props.sizeDisplayFormat ?? (settings?.sale_settings as any)?.size_display_format ?? 'size/qty';
    const showProductColor = props.showProductColor ?? (settings?.sale_settings as any)?.show_product_color ?? true;
    const showProductBrand = props.showProductBrand ?? (settings?.sale_settings as any)?.show_product_brand ?? false;
    const hideBrandOnInvoice = props.hideBrandOnInvoice ?? (settings?.sale_settings as any)?.hide_brand_on_invoice ?? false;
    const showProductStyle = props.showProductStyle ?? (settings?.sale_settings as any)?.show_product_style ?? false;
    
    // Get customization settings - use prop overrides if provided for live preview
    const customHeaderText = props.customHeaderText ?? settings?.sale_settings?.invoice_header_text;
    const customFooterText = props.customFooterText ?? settings?.sale_settings?.invoice_footer_text;
    const documentTitle = props.documentTitle ?? settings?.sale_settings?.invoice_document_title;
    const logoPlacement = props.logoPlacement ?? settings?.sale_settings?.logo_placement ?? 'left';
    const fontFamily = props.fontFamily ?? settings?.sale_settings?.font_family ?? 'inter';
    const declarationText = props.declarationText ?? settings?.sale_settings?.declaration_text ?? 'Certified that the particulars given above are true and correct';
    const rawTerms = props.termsConditions ?? settings?.sale_settings?.terms_list ?? [
      'Goods once sold will not be taken back',
      'No exchange without bill',
      'Subject to jurisdiction'
    ];
    // Filter blank terms so empty slots don't render as blank lines/bullets
    const filteredTerms = rawTerms?.filter((t: string) => t && t.trim()) ?? [];
    
    const taxType = normalizeGstTaxType(
      props.taxType ??
        (props.documentType === "pos"
          ? resolvePosDefaultTaxType(settings?.sale_settings)
          : resolveSaleDefaultTaxType(settings?.sale_settings)),
    );
    const thermalPaper =
      props.thermalPaper ??
      resolvePosThermalPaper((settings?.bill_barcode_settings as { direct_print_pos_paper?: string })?.direct_print_pos_paper);
    const isCreditNote = props.documentType === 'credit-note';
    // Thermal / A5 helpers know invoice, quotation, sale order and POS only.
    const childDocumentType = props.documentType === 'credit-note' ? 'invoice' : props.documentType;
    const creditNoteTitle = isCreditNote ? props.documentTitle?.trim() || 'CREDIT NOTE' : undefined;
    // Nothing to pay on a credit note: no UPI QR asking for the amount.
    const upiId = isCreditNote ? '' : resolveInvoiceUpiId(settings?.bill_barcode_settings, props.isDcInvoice);
    const isThermalReceipt = format === 'thermal' || format === 'thermal-receipt';
    const templateUsesPaymentQr =
      !isThermalReceipt && templateForFormat !== 'real-tast' && templateForFormat !== 'gift_tally';
    const qrPending = Boolean(upiId && templateUsesPaymentQr && !qrCodeUrl);
    const sellerGstin = settings?.gst_number || '';
    const buyerGstin = props.customerGSTIN || '';
    const isInterState =
      !!sellerGstin &&
      !!buyerGstin &&
      sellerGstin.substring(0, 2) !== buyerGstin.substring(0, 2);

    const linesTotal = props.items.reduce((s, item) => s + item.total, 0);
    // Sale exclusive stores line_total = taxable + GST (net ≈ Σ lines). POS exclusive
    // stores taxable line_total (net ≈ Σ lines + GST). Use inclusive extract when embedded.
    // Picks the reading closer to the bill total: a "within ₹1" test failed when discount
    // and round off together passed ₹1, and GST was then added on top a second time.
    const lineTotalsEmbedGst =
      taxType === "exclusive" &&
      resolveInvoiceLineTaxMode({
        taxType,
        items: props.items.map((item) => ({ total: item.total, gstPercent: item.gstPercent })),
        grandTotal: Number(props.grandTotal || 0),
        saleReturnAdjust: props.saleReturnAdjust || 0,
        discount: props.discount,
      }) === "inclusive";
    const breakupTaxType =
      taxType === "exclusive" && !lineTotalsEmbedGst ? "exclusive" : taxType === "no_gst" ? "no_gst" : "inclusive";
    // Exclusive lines that hold GST: the discount is pre-GST, so it is grossed up by GST and
    // judged against each line's taxable value (₹1,000 + 5%, 5% off printed taxable 952.38 /
    // GST 47.62 instead of 950 / 47.50).
    const gstNetBase = lineTotalsEmbedGst
      ? getGstEmbeddedExclusiveNetBase(props.items, props.discount, props.saleReturnAdjust || 0)
      : getGstInclusiveNetBase(props.items, props.discount, props.saleReturnAdjust || 0);
    const gstNetMultiplier = linesTotal > 0 ? gstNetBase / linesTotal : 0;

    const gstBreakup = calculateGSTBreakup(
      props.items.map((item) => ({
        gst_percent: item.gstPercent || 0,
        line_total: item.total * gstNetMultiplier,
      })),
      breakupTaxType,
      isInterState
    );

    const taxableAmount =
      gstBreakup.taxable_0 +
      gstBreakup.taxable_5 +
      gstBreakup.taxable_12 +
      gstBreakup.taxable_18 +
      gstBreakup.taxable_28 +
      gstBreakup.taxable_40;
    const totalTax =
      gstBreakup.cgst_2_5 +
      gstBreakup.sgst_2_5 +
      gstBreakup.igst_5 +
      gstBreakup.cgst_6 +
      gstBreakup.sgst_6 +
      gstBreakup.igst_12 +
      gstBreakup.cgst_9 +
      gstBreakup.sgst_9 +
      gstBreakup.igst_18 +
      gstBreakup.cgst_14 +
      gstBreakup.sgst_14 +
      gstBreakup.igst_28 +
      gstBreakup.cgst_20 +
      gstBreakup.sgst_20 +
      gstBreakup.igst_40;

    const cgstAmount =
      gstBreakup.cgst_2_5 + gstBreakup.cgst_6 + gstBreakup.cgst_9 + gstBreakup.cgst_14 + gstBreakup.cgst_20;
    const sgstAmount =
      gstBreakup.sgst_2_5 + gstBreakup.sgst_6 + gstBreakup.sgst_9 + gstBreakup.sgst_14 + gstBreakup.sgst_20;
    const igstAmount =
      gstBreakup.igst_5 + gstBreakup.igst_12 + gstBreakup.igst_18 + gstBreakup.igst_28 + gstBreakup.igst_40;
    // Use direct prop if available, otherwise calculate as fallback
    // Fallback accounts for discount, sale return, and points redemption to avoid double-counting
    const roundOff = props.roundOff ?? 
      (props.grandTotal - (props.subTotal - props.discount - (props.saleReturnAdjust || 0) + totalTax - (props.pointsRedemptionValue || 0)));

    const defaultReceivingBank = pickDefaultReceivingBankAccount(orgBankAccounts);
    const receivingBankDetails = organizationBankAccountToInvoiceDetails(defaultReceivingBank);
    const resolvedBankDetails =
      templateForFormat === 'gift_tally' ||
      templateForFormat === 'wholesale-gst-a4' ||
      templateForFormat === 'klear-a4' ||
      isWholesaleSizeA4Template(templateForFormat) ||
      templateForFormat === 'motas-a4' ||
      templateForFormat === 'krunal-a4' ||
      templateForFormat === 'rajhans-a4'
        ? receivingBankDetails || settings?.sale_settings?.bank_details
        : settings?.sale_settings?.bank_details;
    const resolvedShowBankDetails =
      templateForFormat === 'gift_tally' ||
      templateForFormat === 'wholesale-gst-a4' ||
      templateForFormat === 'klear-a4' ||
      isWholesaleSizeA4Template(templateForFormat) ||
      templateForFormat === 'motas-a4' ||
      templateForFormat === 'krunal-a4' ||
      templateForFormat === 'rajhans-a4'
        ? !!(receivingBankDetails || settings?.sale_settings?.bank_details)
        : showBankDetails;

    // CN / S/R adjust from Sales dashboard → print as Note only (amount + adj. date when known).
    const cnReferenceInNote =
      isCreditNote &&
      !isThermalReceipt &&
      format !== 'a5-horizontal' &&
      !!props.creditNoteReference?.trim() &&
      TEMPLATES_CN_REFERENCE_IN_NOTE.has(template);
    const cnReferenceInTitle =
      isCreditNote &&
      !isThermalReceipt &&
      (format !== 'a5-horizontal' || template === 'krishna-mobile-a5') &&
      !!props.creditNoteReference?.trim() &&
      TEMPLATES_CN_REFERENCE_IN_TITLE.has(template);
    const mergedNotes = mergeInvoiceNotesWithCnAdjust(
      cnReferenceInNote
        ? [props.creditNoteReference!.trim(), props.notes?.trim()].filter(Boolean).join(' | ')
        : props.notes,
      formatCnAdjustBillNote({
        saleReturnAdjust: props.saleReturnAdjust,
        cnAdjustDate: props.cnAdjustDate,
      }),
    );

    const defaultSizeGroupId = String(
      (settings?.product_settings as { default_size_group?: string } | undefined)?.default_size_group || "",
    );
    const defaultSizeGroup = (orgSizeGroups as Array<{ id: string; sizes?: unknown }>).find(
      (g) => g.id === defaultSizeGroupId,
    );
    const sizeColumnHints = Array.isArray(defaultSizeGroup?.sizes)
      ? (defaultSizeGroup!.sizes as unknown[]).map((s) => String(s))
      : undefined;
    // Every size group of the shop: the wholesale size-wise invoice picks each brand's own sizes.
    const sizeGroupHints = (orgSizeGroups as Array<{ sizes?: unknown }>)
      .filter((g) => Array.isArray(g.sizes) && (g.sizes as unknown[]).length > 0)
      .map((g) => (g.sizes as unknown[]).map((s) => String(s)));

    // A picked ship-to branch prints in the existing address area. Formats that already
    // have their own "Shipped To" box keep the main address as Billed To.
    const shipToAddress = (props.shippingAddress || '').trim();
    const hasShipToBox = SHIP_TO_BOX_TEMPLATES.has(templateForFormat);
    const printedCustomerAddress = shipToAddress && !hasShipToBox ? shipToAddress : customerAddress;

    // Common props for all templates
    const commonProps = {
      businessName: settings?.business_name || '',
      address: settings?.address || '',
      mobile: settings?.mobile_number || '',
      email: settings?.email_id,
      gstNumber: settings?.gst_number,
      logoUrl: settings?.bill_barcode_settings?.logo_url,
      
      invoiceNumber: props.billNo,
      invoiceDate: props.date,
      dueDate: props.dueDate,
      invoiceTime:
        templateForFormat === 'real-tast'
          ? undefined
          : props.date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      
      customerName: printedCustomerName,
      customerAddress: printedCustomerAddress,
      shippingAddress: shipToAddress || undefined,
      customerMobile: props.customerMobile,
      customerGSTIN: props.customerGSTIN,
      // Bills with dispatch details print them in the Transport slot (falls back to the party's text).
      customerTransportDetails: props.b2bDetails
        ? formatSaleTransportLine(props.b2bDetails, props.customerTransportDetails || "")
        : props.customerTransportDetails,
      b2bDetails: props.b2bDetails ?? null,
      ...(isWholesaleSizeA4Template(templateForFormat)
        ? {
            saleOrderNumber: orderExtras?.saleOrderNumbers.join(', ') || '',
            dispatchDetails: orderExtras?.dispatch ?? props.b2bDetails ?? null,
            orderSalesman: orderExtras?.salesman || '',
          }
        : {}),
      
      items: props.items.map((item) => {
        if (isWholesaleSizeA4Template(templateForFormat)) {
          const product = item.productId
            ? (descriptionProducts ?? []).find((row) => row.id === item.productId)
            : undefined;
          const brand = item.brand || product?.brand || undefined;
          if (!descriptionSequenceEnabled || !product) return { ...item, brand };
          // Colour prints on its own after the description, so it is never part of it here.
          return {
            ...item,
            brand,
            particulars: formatInvoiceProductDescription(
              {
                particulars: item.particulars,
                productName: product.product_name || item.productName,
                brand: product.brand || item.brand,
                category: product.category || item.category,
                style: product.style || item.style,
              },
              { enabled: true, sequence: descriptionSequence, fields: { ...descriptionFields, color: false } },
            ),
          };
        }
        if (templateForFormat === "rajhans-a4") {
          const product = item.productId
            ? (descriptionProducts ?? []).find((row) => row.id === item.productId)
            : undefined;
          return { ...item, style: product?.style || item.style };
        }
        if (templateForFormat !== "tally-tax-invoice") return item;
        if (!descriptionSequenceEnabled && !tallyStyleLineEnabled) return item;
        const product = item.productId
          ? (descriptionProducts ?? []).find((row) => row.id === item.productId)
          : undefined;
        const styleLine = tallyStyleLineEnabled ? (product?.style || item.style || "").trim() : "";
        if (!descriptionSequenceEnabled) return { ...item, styleLine };
        return {
          ...item,
          styleLine,
          particulars: formatInvoiceProductDescription(
            {
              particulars: item.particulars,
              productName: product?.product_name || item.productName,
              brand: product?.brand || item.brand,
              category: product?.category || item.category,
              // Already printed on its own line, so keep it out of the description.
              style: styleLine ? undefined : product?.style || item.style,
              color: item.color || product?.color,
            },
            { enabled: true, sequence: descriptionSequence, fields: descriptionFields },
          ),
        };
      }),
      
      subtotal: props.subTotal,
      discount: props.discount,
      saleReturnAdjust: props.saleReturnAdjust || 0,
      taxableAmount,
      cgstAmount,
      sgstAmount,
      igstAmount,
      totalTax,
      taxType,
      roundOff,
      grandTotal: props.grandTotal,
      billNetAmount: props.billNetAmount,
      
      paymentMethod: props.paymentMethod,
      amountPaid: props.paidAmount || props.cashPaid || props.upiPaid,
      balanceDue:
        (props.billNetAmount != null ? props.grandTotal : props.grandTotal - (props.saleReturnAdjust || 0)) -
        (props.paidAmount || props.cashPaid || 0) -
        (props.upiPaid || 0),
      cashAmount: props.cashAmount,
      cardAmount: props.cardAmount,
      upiAmount: props.upiAmount,
      creditAmount: props.creditAmount,
      financeAmount: props.financeAmount,
      paidAmount: props.paidAmount,
      previousBalance: props.previousBalance ?? 0,
      unusedAdvance: props.unusedAdvance ?? 0,
      
      qrCodeUrl: isCreditNote ? '' : qrCodeUrl,
      upiId: upiId || undefined,
      bankDetails: resolvedBankDetails,
      declarationText,
      termsConditions: filteredTerms,
      
      showHSN,
      showBarcode,
      showGSTBreakdown,
      showBankDetails: resolvedShowBankDetails,
      showMRP,
      showDiscountOnRate,
      minItemRows,
      showTotalQuantity,
      amountWithDecimal,
      showReceivedAmount,
      showBalanceAmount,
      showPartyBalance,
      showTaxDetails,
      showYouSaved,
      amountWithGrouping,
      format: format as 'a5-vertical' | 'a5-horizontal' | 'a4',
      colorScheme,
      
      // Customization settings
      customHeaderText,
      customFooterText,
      documentTitle,
      creditNoteTitle,
      creditNoteReference: cnReferenceInTitle ? props.creditNoteReference!.trim() : undefined,
      logoPlacement,
      fontFamily,
      
      // Salesman and Notes
      salesman: props.salesman,
      notes: mergedNotes,
      otherCharges: props.otherCharges ?? 0,
      
      // Wholesale mode settings
      enableWholesaleGrouping: enableWholesaleMode,
      sizeDisplayFormat,
      showProductColor,
      showProductBrand,
      showProductStyle,
      hideBrandOnInvoice,
      
      // Points information
      pointsRedeemed: props.pointsRedeemed || 0,
      pointsRedemptionValue: props.pointsRedemptionValue || 0,
      pointsBalance: props.pointsBalance || 0,
      crmPointsEnabled: Boolean(
        (settings?.sale_settings as { enable_points_system?: boolean } | null)?.enable_points_system,
      ),
      crmPointsBalance: typeof props.pointsBalance === "number" ? props.pointsBalance : undefined,
      
      // Financer details
      financerDetails: props.financerDetails || null,
      
      // Stamp / Signature
      stampImageBase64: (settings?.bill_barcode_settings as any)?.stamp_show_sale !== false
        ? (settings?.bill_barcode_settings as any)?.stamp_image_base64 || undefined
        : undefined,
      stampPosition: (settings?.bill_barcode_settings as any)?.stamp_position || 'bottom-right',
      stampSize: (settings?.bill_barcode_settings as any)?.stamp_size || 'medium',
      instagramLink: (settings?.bill_barcode_settings as any)?.instagram_link || undefined,
      printLogoOnPreprintedLetterhead: resolvePrintLogoOnPreprintedLetterhead(
        settings?.sale_settings,
      ),
      sizeColumnHints,
      sizeGroupHints,
    };

    // Same rupees on every thermal (POS screen, POS dashboard, WhatsApp PDF).
    const thermalMoney = normalizeThermalReceiptMoney({
      grandTotal: props.grandTotal,
      saleReturnAdjust: props.saleReturnAdjust,
      paidAmount: props.paidAmount,
      cashPaid: props.cashPaid || props.cashAmount,
      upiPaid: props.upiPaid || props.upiAmount,
      cardPaid: props.cardPaid || props.cardAmount,
      creditPaid: props.creditPaid || props.creditAmount,
      refundCash: props.refundCash,
      advanceAdjusted: props.advanceAdjusted,
    });

    // Select template component based on settings
    // Thermal receipts that load org settings themselves need the 2nd firm header passed in.
    const secondFirmSettings = props.printFirm === 'second' && settings ? settings : undefined;

    /** Trendzo thermal line with the details the shop chose (Settings → Sale → Invoice description sequence). */
    const thermalParticulars = (item: InvoiceItem): string => {
      const product =
        !item.descriptionPartsKnown && item.productId
          ? (descriptionProducts ?? []).find((row) => row.id === item.productId)
          : undefined;
      // A saved line whose product is gone keeps the text it was billed with.
      if (!item.descriptionPartsKnown && !product) return item.particulars;
      return formatInvoiceProductDescription(
        {
          particulars: item.particulars,
          productName: product?.product_name || item.productName,
          brand: product?.brand || item.brand,
          category: product?.category || item.category,
          style: product?.style || item.style,
          color: item.descriptionPartsKnown ? item.descriptionColor : item.color || product?.color,
        },
        { enabled: true, sequence: descriptionSequence, fields: descriptionFields },
      );
    };

    const renderTemplate = () => {
      // Use thermal format (handles both 'thermal' and 'thermal-receipt')
      if (format === 'thermal-receipt' || format === 'thermal') {
        if (templateForFormat === 'retail-pos-80mm') {
          return (
            <RetailPosThermalReceipt80mm
              billNo={props.billNo}
              date={props.date}
              customerPhone={props.customerMobile}
              items={props.items.map((item) => ({
                particulars: item.particulars,
                size: item.size,
                barcode: item.barcode,
                qty: item.qty,
                rate: item.rate,
                total: item.total,
              }))}
              subTotal={props.subTotal}
              discount={props.discount}
              saleReturnAdjust={props.saleReturnAdjust}
              roundOff={props.roundOff}
              grandTotal={thermalMoney.grandTotal}
              paymentMethod={props.paymentMethod}
              cashPaid={thermalMoney.cashPaid}
              upiPaid={thermalMoney.upiPaid}
              cardPaid={thermalMoney.cardPaid}
              creditPaid={thermalMoney.creditPaid}
              paidAmount={thermalMoney.paidAmount}
              refundCash={thermalMoney.refundCash}
              advanceAdjusted={props.advanceAdjusted || 0}
              previousBalance={props.previousBalance ?? 0}
              unusedAdvance={props.unusedAdvance ?? 0}
              documentType={childDocumentType || 'pos'}
              salesman={props.salesman}
              thermalPaper={thermalPaper}
              settingsOverride={secondFirmSettings}
            />
          );
        }
        if (templateForFormat === 'trendzo-pos-80mm') {
          const rateMap = new Map<number, { taxable: number; tax: number }>();
          props.items.forEach((item) => {
            const gstPct = item.gstPercent || 0;
            if (gstPct <= 0) return;
            const gstAmt = (item.total * gstPct) / (100 + gstPct);
            const taxable = item.total - gstAmt;
            const existing = rateMap.get(gstPct) || { taxable: 0, tax: 0 };
            rateMap.set(gstPct, { taxable: existing.taxable + taxable, tax: existing.tax + gstAmt });
          });
          const gstRateBreakdown = Array.from(rateMap.entries())
            .sort((a, b) => a[0] - b[0])
            .map(([rate, { taxable, tax }]) => ({
              rate,
              taxableAmount: taxable,
              cgst: tax / 2,
              sgst: tax / 2,
              totalTax: tax,
            }));

          return (
            <TrendzoPosThermalReceipt80mm
              billNo={props.billNo}
              date={props.date}
              customerName={printedCustomerName}
              customerPhone={props.customerMobile}
              items={props.items.map((item, idx) => ({
                sr: idx + 1,
                particulars: thermalDescriptionOn ? thermalParticulars(item) : item.particulars,
                barcode: item.barcode,
                hsn: item.hsn,
                qty: item.qty,
                rate: item.rate,
                total: item.total,
                mrp: item.mrp ?? item.sp,
                listMrp: item.mrp ?? null,
              }))}
              subTotal={props.subTotal}
              discount={props.discount}
              saleReturnAdjust={props.saleReturnAdjust}
              roundOff={props.roundOff}
              grandTotal={thermalMoney.grandTotal}
              gstBreakdown={{
                cgst: cgstAmount,
                sgst: sgstAmount,
                igst: igstAmount,
              }}
              gstRateBreakdown={gstRateBreakdown.length > 0 ? gstRateBreakdown : undefined}
              taxableAmount={taxableAmount}
              paymentMethod={props.paymentMethod}
              cashPaid={thermalMoney.cashPaid}
              upiPaid={thermalMoney.upiPaid}
              cardPaid={thermalMoney.cardPaid}
              creditPaid={thermalMoney.creditPaid}
              paidAmount={thermalMoney.paidAmount}
              previousBalance={props.previousBalance ?? 0}
              unusedAdvance={props.unusedAdvance ?? 0}
              refundCash={thermalMoney.refundCash}
              advanceAdjusted={props.advanceAdjusted || 0}
              documentType={childDocumentType || 'pos'}
              salesman={props.salesman}
              thermalPaper={thermalPaper}
              showYouSaved={showYouSaved}
              documentTitle={documentTitle}
              settingsOverride={settings}
              pointsRedeemed={props.pointsRedeemed}
              pointsRedemptionValue={props.pointsRedemptionValue}
              pointsBalance={props.pointsBalance}
            />
          );
        }
        if (templateForFormat === 'kids-camp-80mm') {
          return (
            <KidsCampThermalReceipt80mm
              billNo={props.billNo}
              date={props.date}
              customerName={printedCustomerName}
              customerPhone={props.customerMobile}
              items={props.items.map((item, idx) => ({
                sr: idx + 1,
                particulars: item.particulars,
                barcode: item.barcode,
                hsn: item.hsn,
                qty: item.qty,
                rate: item.rate,
                total: item.total,
                discountPercent: item.discountPercent,
                gstPercent: item.gstPercent,
              }))}
              subTotal={props.subTotal}
              discount={props.discount}
              saleReturnAdjust={props.saleReturnAdjust}
              roundOff={props.roundOff}
              grandTotal={thermalMoney.grandTotal}
              gstRateBreakdown={buildKidsCampGstRateBreakdown(props.items)}
              paymentMethod={props.paymentMethod}
              cashPaid={thermalMoney.cashPaid}
              upiPaid={thermalMoney.upiPaid}
              cardPaid={thermalMoney.cardPaid}
              creditPaid={thermalMoney.creditPaid}
              paidAmount={thermalMoney.paidAmount}
              refundCash={thermalMoney.refundCash}
              previousBalance={props.previousBalance ?? 0}
              unusedAdvance={props.unusedAdvance ?? 0}
              documentType={childDocumentType || 'pos'}
              salesman={props.salesman}
              thermalPaper={thermalPaper}
              settingsOverride={settings}
            />
          );
        }
        if (templateForFormat === 'vastrakala-80mm') {
          return (
            <VastrakalaThermalReceipt80mm
              billNo={props.billNo}
              date={props.date}
              customerName={printedCustomerName}
              customerPhone={props.customerMobile}
              items={props.items.map((item, idx) => ({
                sr: idx + 1,
                particulars: item.particulars,
                barcode: item.barcode,
                itemNotes: item.itemNotes,
                mrp: item.mrp ?? item.sp,
                qty: item.qty,
                rate: item.rate,
                total: item.total,
              }))}
              subTotal={props.subTotal}
              discount={props.discount}
              saleReturnAdjust={props.saleReturnAdjust}
              roundOff={props.roundOff}
              grandTotal={thermalMoney.grandTotal}
              paymentMethod={props.paymentMethod}
              cashPaid={thermalMoney.cashPaid}
              upiPaid={thermalMoney.upiPaid}
              cardPaid={thermalMoney.cardPaid}
              creditPaid={thermalMoney.creditPaid}
              paidAmount={thermalMoney.paidAmount}
              refundCash={thermalMoney.refundCash}
              advanceAdjusted={props.advanceAdjusted || 0}
              previousBalance={props.previousBalance ?? 0}
              unusedAdvance={props.unusedAdvance ?? 0}
              documentType={childDocumentType || 'pos'}
              salesman={props.salesman}
              thermalPaper={thermalPaper}
              showMrp={props.showMRP ?? true}
              showLineDiscount={showDiscountOnRate}
              qrCodeUrl={qrCodeUrl}
              upiId={upiId}
              settingsOverride={settings as Record<string, unknown>}
            />
          );
        }
        if (templateForFormat === 'kids-80mm') {
          return (
            <KidsThermalReceipt80mm
              billNo={props.billNo}
              date={props.date}
              customerName={printedCustomerName}
              customerPhone={props.customerMobile}
              items={props.items.map((item, idx) => ({
                sr: idx + 1,
                particulars: item.particulars,
                size: item.size,
                mrp: item.mrp ?? item.sp,
                qty: item.qty,
                rate: item.rate,
                total: item.total,
              }))}
              subTotal={props.subTotal}
              discount={props.discount}
              saleReturnAdjust={props.saleReturnAdjust}
              roundOff={props.roundOff}
              grandTotal={thermalMoney.grandTotal}
              paymentMethod={props.paymentMethod}
              cashPaid={thermalMoney.cashPaid}
              upiPaid={thermalMoney.upiPaid}
              cardPaid={thermalMoney.cardPaid}
              creditPaid={thermalMoney.creditPaid}
              paidAmount={thermalMoney.paidAmount}
              refundCash={thermalMoney.refundCash}
              previousBalance={props.previousBalance ?? 0}
              unusedAdvance={props.unusedAdvance ?? 0}
              documentType={childDocumentType || 'pos'}
              salesman={props.salesman}
              thermalPaper={thermalPaper}
              showMrp={props.showMRP ?? true}
              settingsOverride={secondFirmSettings}
            />
          );
        }
        const thermalStyle = (settings?.sale_settings as any)?.thermal_receipt_style || 'classic';
        const ThermalComponent =
          thermalStyle === 'modern' ? ModernThermalReceipt80mm
          : thermalStyle === 'compact' ? ThermalReceiptCompact
          : thermalStyle === 'tvs' ? TvsThermalReceipt80mm
          : thermalStyle === 'new-design' ? NewDesignThermalReceipt80mm
          : ThermalPrint80mm;
        // Compute rate-wise GST breakdown for thermal receipt
        const rateMap = new Map<number, { taxable: number; tax: number }>();
        props.items.forEach(item => {
          const gstPct = item.gstPercent || 0;
          if (gstPct <= 0) return;
          const gstAmt = (item.total * gstPct) / (100 + gstPct);
          const taxable = item.total - gstAmt;
          const existing = rateMap.get(gstPct) || { taxable: 0, tax: 0 };
          rateMap.set(gstPct, { taxable: existing.taxable + taxable, tax: existing.tax + gstAmt });
        });
        const gstRateBreakdown = Array.from(rateMap.entries())
          .sort((a, b) => a[0] - b[0])
          .map(([rate, { taxable, tax }]) => ({
            rate,
            taxableAmount: taxable,
            cgst: tax / 2,
            sgst: tax / 2,
            totalTax: tax,
          }));

        return (
          <ThermalComponent
            billNo={props.billNo}
            date={props.date}
            customerName={printedCustomerName}
            customerPhone={props.customerMobile}
            customerAddress={printedCustomerAddress}
            items={props.items.map((item, idx) => ({
              sr: idx + 1,
              particulars: item.particulars,
              itemNotes: item.itemNotes,
              barcode: item.barcode,
              hsn: item.hsn,
              qty: item.qty,
              rate: item.rate,
              total: item.total,
            }))}
            subTotal={props.subTotal}
            discount={props.discount}
            saleReturnAdjust={props.saleReturnAdjust}
            roundOff={props.roundOff}
            grandTotal={thermalMoney.grandTotal}
            gstBreakdown={{
              cgst: cgstAmount,
              sgst: sgstAmount,
              igst: igstAmount,
            }}
            {...(ThermalComponent !== NewDesignThermalReceipt80mm
              ? { gstRateBreakdown: gstRateBreakdown.length > 0 ? gstRateBreakdown : undefined }
              : {})}
            paymentMethod={props.paymentMethod}
            cashPaid={thermalMoney.cashPaid}
            upiPaid={thermalMoney.upiPaid}
            cardPaid={thermalMoney.cardPaid}
            creditPaid={thermalMoney.creditPaid}
            paidAmount={thermalMoney.paidAmount}
            refundCash={thermalMoney.refundCash}
            previousBalance={props.previousBalance ?? 0}
            unusedAdvance={props.unusedAdvance ?? 0}
            documentType={childDocumentType || 'invoice'}
            termsConditions={filteredTerms.join('\n')}
            notes={mergedNotes}
            pointsRedeemed={props.pointsRedeemed}
            pointsRedemptionValue={props.pointsRedemptionValue}
            pointsBalance={props.pointsBalance}
            salesman={props.salesman}
            isDcInvoice={props.isDcInvoice}
            showYouSaved={showYouSaved}
            {...(ThermalComponent === ThermalPrint80mm
              ? { documentTitle, showHSN, showBarcode }
              : {})}
            settingsOverride={secondFirmSettings}
          />
        );
      }
      
      // Generic A5 landscape bill — dedicated templates (Krishna mobile) use their own layout below.
      if (format === 'a5-horizontal' && templateForFormat !== 'krishna-mobile-a5') {
        const paymentMethodLabel = (() => {
          if (props.paymentMethod === 'refund_cash') return 'Refund (Cash)';
          if (props.paymentMethod === 'refund_upi') return 'Refund (UPI)';
          if (props.paymentMethod === 'refund_bank_transfer') return 'Refund (Bank)';
          return props.paymentMethod;
        })();
        const a5HorizontalData = {
          invoiceNo: props.billNo,
          date: props.date.toLocaleDateString('en-IN'),
          customerName: printedCustomerName || 'Walk-in Customer',
          customerPhone: props.customerMobile,
          items: props.items.map(item => ({
            name: item.particulars,
            variant: item.size,
            barcode: item.barcode,
            quantity: item.qty,
            price: item.rate,
            total: item.total,
          })),
          subtotal: props.subTotal,
          tax: totalTax,
          discount: props.discount,
          saleReturnAdjust: props.saleReturnAdjust || 0,
          grandTotal: props.grandTotal,
          paymentMethod: paymentMethodLabel,
          cashAmount: props.cashAmount,
          cardAmount: props.cardAmount,
          upiAmount: props.upiAmount,
          creditAmount: props.creditAmount,
          paidAmount: props.paidAmount,
          refundCash: props.refundCash,
          organization: {
            name: settings?.business_name || '',
            address: settings?.address || '',
            phone: settings?.mobile_number || '',
            email: settings?.email_id,
            upiId: resolveCompanyUpiId(settings?.bill_barcode_settings),
            terms: settings?.sale_settings?.declaration_text,
            logo: settings?.bill_barcode_settings?.logo_url,
          },
        };
        return <A5HorizontalBillFormat data={a5HorizontalData} />;
      }
      
      // Select template based on settings
      switch (template) {
        case 'classic':
          return <ClassicTemplate {...commonProps} />;
        case 'modern':
          return <ModernTemplate {...commonProps} />;
        case 'modern-wholesale':
          return <ModernWholesaleTemplate {...commonProps} />;
        case 'ark-wholesale':
          return <ArkWholesaleTemplate {...commonProps} />;
        case 'minimal':
          return <MinimalTemplate {...commonProps} />;
        case 'compact':
          return <CompactTemplate {...commonProps} />;
        case 'detailed':
          return <DetailedTemplate {...commonProps} />;
        case 'tax-invoice':
          return <TaxInvoiceTemplate {...commonProps} />;
        case 'tally-tax-invoice':
          return (
            <TallyTaxInvoiceTemplate
              {...commonProps}
              mobileErp={settings?.product_settings?.mobile_erp?.enabled === true}
              styleLineLabel={tallyStyleLabel}
            />
          );
        case 'gift_tally':
          return <GiftTallyInvoiceTemplate {...commonProps} />;
        case 'a4-gst-classic':
          return <A4GstClassicInvoiceTemplate {...commonProps} />;
        case 'wholesale-gst-a4':
          return <WholesaleGstA4Template {...commonProps} />;
        case 'wholesale-size-a4':
          return <WholesaleSizeA4Template {...commonProps} />;
        case 'wholesale-size-a4-landscape':
          return <WholesaleSizeA4Template {...commonProps} landscape />;
        case 'klear-a4':
          return <KlearA4Template {...commonProps} />;
        case 'motas-a4':
          return <MotasA4Template {...commonProps} />;
        case 'krunal-a4':
          return <KrunalA4Template {...commonProps} />;
        case 'soni-a4':
          return (
            <SoniA4Template
              {...commonProps}
              salesman={props.salesman || soniPayment?.salesman || ''}
              isCod={Boolean(props.isCod || soniPayment?.isCod)}
              paymentStatus={soniPayment?.paymentStatus}
              {...(soniPayment
                ? {
                    // The saved bill is the truth for its payment (Sale Bill, POS, dashboards print the same).
                    paymentMethod: soniPayment.paymentMethod || props.paymentMethod,
                    cashAmount: soniPayment.cashAmount,
                    upiAmount: soniPayment.upiAmount,
                    cardAmount: soniPayment.cardAmount,
                    financeAmount: 0,
                    paidAmount: soniPayment.paidAmount,
                  }
                : {})}
            />
          );
        case 'rajhans-a4':
          return <RajhansA4Template {...commonProps} />;
        case 'a4-electronic':
          return <A4ElectronicTemplate {...commonProps} />;
        case 'krishna-mobile-a5':
          return <KrishnaMobileA5Template {...commonProps} />;
        case 'retail':
          return <RetailTemplate {...commonProps} />;
        case 'retail-erp':
          return <RetailERPTemplate {...commonProps} />;
        case 'retail-erp-dc':
          return (
            <RetailERPTemplate
              {...commonProps}
              variant="dc"
              showHSN={false}
              showGSTBreakdown={false}
              showTaxDetails={false}
              documentTitle={commonProps.documentTitle || 'BILL OF SUPPLY'}
            />
          );
        case 'zaika':
          return (
            <RetailERPTemplate
              {...commonProps}
              variant="zaika"
              showBarcode={false}
            />
          );
        case 'gurukrupa':
          return (
            <RetailERPTemplate
              {...commonProps}
              variant="gurukrupa"
            />
          );
        case 'retail-erp-preprinted':
          return (
            <RetailERPTemplate
              {...commonProps}
              variant="preprinted"
            />
          );
        case 'real-tast':
          return (
            <RetailERPTemplate
              {...commonProps}
              variant="real-tast"
              format="a4"
              showBarcode={false}
              showDiscountOnRate={false}
            />
          );
        case 'retail-tax-ezzy':
          return <RetailTaxEzzyTemplate {...commonProps} />;
        case 'wholesale-a5':
          return <WholesaleA5Template {...commonProps} />;
        case 'professional':
        default:
          return <ProfessionalTemplate {...commonProps} />;
      }
    };

    return (
      <div ref={ref} className="invoice-print-root" data-qr-pending={qrPending ? 'true' : 'false'}>
        {creditNoteTitle && !isThermalReceipt && !TEMPLATES_WITH_OWN_TITLE.has(template) ? (
          <div
            className="credit-note-title-strip"
            style={{
              textAlign: 'center',
              fontWeight: 800,
              fontSize: '14px',
              letterSpacing: '2px',
              padding: '4px 0',
              border: '1px solid #000',
              marginBottom: '4px',
            }}
          >
            {creditNoteTitle}
          </div>
        ) : null}
        {creditNoteTitle && !isThermalReceipt && !cnReferenceInNote && !cnReferenceInTitle && props.creditNoteReference?.trim() ? (
          <div
            className="credit-note-reference-strip"
            style={{
              fontSize: '11px',
              fontWeight: 600,
              padding: '3px 6px',
              border: '1px solid #000',
              marginBottom: '4px',
              lineHeight: 1.35,
            }}
          >
            {props.creditNoteReference}
          </div>
        ) : null}
        {renderTemplate()}
      </div>
    );
  }
);

InvoiceWrapper.displayName = 'InvoiceWrapper';
