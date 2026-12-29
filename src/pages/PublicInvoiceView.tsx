import { readCustomerPrintDetails, resolveBillParty } from "@/lib/customerPrintDetails";
import { useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Loader2, Printer, Download, FileX, Star, Share2 } from "lucide-react";
import { isNativeApp } from "@/lib/nativeFiles";
import { loadReviewForm } from "@/lib/productReviews";
import { format } from "date-fns";
import { useRef, useEffect, useState, useLayoutEffect } from "react";
import { useReactToPrint } from "@/hooks/useGuardedReactToPrint";
import { ProfessionalTemplate } from "@/components/invoice-templates/ProfessionalTemplate";
import { ClassicTemplate } from "@/components/invoice-templates/ClassicTemplate";
import { ModernTemplate } from "@/components/invoice-templates/ModernTemplate";
import { ModernWholesaleTemplate } from "@/components/invoice-templates/ModernWholesaleTemplate";
import { ArkWholesaleTemplate } from "@/components/invoice-templates/ArkWholesaleTemplate";
import { MinimalTemplate } from "@/components/invoice-templates/MinimalTemplate";
import { CompactTemplate } from "@/components/invoice-templates/CompactTemplate";
import { DetailedTemplate } from "@/components/invoice-templates/DetailedTemplate";
import { TaxInvoiceTemplate } from "@/components/invoice-templates/TaxInvoiceTemplate";
import { TallyTaxInvoiceTemplate } from "@/components/invoice-templates/TallyTaxInvoiceTemplate";
import { GiftTallyInvoiceTemplate } from "@/components/invoice-templates/GiftTallyInvoiceTemplate";
import { A4GstClassicInvoiceTemplate } from "@/components/invoice-templates/A4GstClassicInvoiceTemplate";
import { RetailTemplate } from "@/components/invoice-templates/RetailTemplate";
import { RetailERPTemplate } from "@/components/invoice-templates/RetailERPTemplate";
import { RetailTaxEzzyTemplate } from "@/components/invoice-templates/RetailTaxEzzyTemplate";
import { WholesaleA5Template } from "@/components/invoice-templates/WholesaleA5Template";
import { A4ElectronicTemplate } from "@/components/invoice-templates/A4ElectronicTemplate";
import { KrishnaMobileA5Template } from "@/components/invoice-templates/KrishnaMobileA5Template";
import { WholesaleGstA4Template } from "@/components/invoice-templates/WholesaleGstA4Template";
import { KlearA4Template } from "@/components/invoice-templates/KlearA4Template";
import { WholesaleSizeA4Template } from "@/components/invoice-templates/WholesaleSizeA4Template";
import { MotasA4Template } from "@/components/invoice-templates/MotasA4Template";
import { KrunalA4Template } from '@/components/invoice-templates/KrunalA4Template';
import { RajhansA4Template } from '@/components/invoice-templates/RajhansA4Template';
import { SoniA4Template } from '@/components/invoice-templates/SoniA4Template';
import { ThermalPrint80mm } from "@/components/ThermalPrint80mm";
import { ModernThermalReceipt80mm } from "@/components/ModernThermalReceipt80mm";
import { TvsThermalReceipt80mm } from "@/components/TvsThermalReceipt80mm";
import { NewDesignThermalReceipt80mm } from "@/components/NewDesignThermalReceipt80mm";
import { VastrakalaThermalReceipt80mm } from "@/components/VastrakalaThermalReceipt80mm";
import { getKrishnaA5HorizontalPrintPageStyle, isA5HorizontalInvoiceTemplate, isA5PortraitInvoiceTemplate } from "@/utils/invoicePrintFormat";

const updateMetaTags = (businessName: string, invoiceNumber: string, orgSlug?: string, logoUrl?: string) => {
  document.title = `Invoice ${invoiceNumber} - ${businessName}`;
  const ogTitle = document.querySelector('meta[property="og:title"]');
  const ogDesc = document.querySelector('meta[property="og:description"]');
  const ogUrl = document.querySelector('meta[property="og:url"]');
  const ogImage = document.querySelector('meta[property="og:image"]');
  const twitterImage = document.querySelector('meta[name="twitter:image"]');
  if (ogTitle) ogTitle.setAttribute('content', businessName);
  if (ogDesc) ogDesc.setAttribute('content', `Invoice ${invoiceNumber} - ${businessName}`);
  if (ogUrl && orgSlug) ogUrl.setAttribute('content', `https://app.inventoryshop.in/${orgSlug}/`);
  if (logoUrl && ogImage) ogImage.setAttribute('content', logoUrl);
  if (logoUrl && twitterImage) twitterImage.setAttribute('content', logoUrl);
};

export default function PublicInvoiceView() {
  const { saleId } = useParams<{ saleId: string }>();
  const [searchParams] = useSearchParams();
  // Short links (/i/:saleId?p=1) carry no format/template — resolved from shop settings below.
  const isPosShortLink = searchParams.get('p') === '1';
  const rawFormatParam = searchParams.get('format');
  const rawTemplateOverride = searchParams.get('template');
  const printRef = useRef<HTMLDivElement>(null);
  // Mobile auto-fit: scale the A4 invoice down to fit the phone screen width.
  const scaleWrapRef = useRef<HTMLDivElement>(null);
  const scaleInnerRef = useRef<HTMLDivElement>(null);
  const [fitScale, setFitScale] = useState(1);
  // Android app: window.print() does nothing in the WebView, so the bill is made into a PDF here.
  const [pdfBusy, setPdfBusy] = useState<null | "save" | "send">(null);
  const [scaledHeight, setScaledHeight] = useState<number | undefined>(undefined);

  const { data, isLoading, error } = useQuery({
    queryKey: ['public-invoice', saleId],
    queryFn: async () => {
      if (!saleId) return null;
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/get-public-invoice?saleId=${saleId}`,
        { headers: { 'apikey': import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY } },
      );
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to fetch invoice');
      }
      return response.json();
    },
    enabled: !!saleId,
    // Always re-fetch on mount so first WhatsApp open never paints
    // a partial/cached payload missing financer/GST data.
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    retry: 2,
  });

  // "Rate your products" shows only when the review form opens for this bill (products on it,
  // and the shop's database has reviews set up), so customers never land on an error page.
  const reviewFormQuery = useQuery({
    queryKey: ["public-review-form", saleId],
    enabled: !!saleId && !!data?.sale,
    retry: false,
    staleTime: 60_000,
    queryFn: () => loadReviewForm(saleId!),
  });
  const canReview = (reviewFormQuery.data?.items.length ?? 0) > 0;

  const sale = data?.sale;
  const settings = data?.settings;
  const organization = data?.organization;
  const financerDetails = data?.financerDetails;
  const customerExtra = data?.customerExtra;
  // Customer Master "Print on bill" name / address (blank fields fall back to the bill's own).
  const billParty = sale
    ? resolveBillParty(
        { customerName: sale.customer_name, customerAddress: sale.customer_address || "" },
        customerExtra ? readCustomerPrintDetails(customerExtra) : null,
      )
    : null;

  useEffect(() => {
    if (settings?.business_name && sale?.sale_number) {
      updateMetaTags(settings.business_name, sale.sale_number, organization?.slug, settings.invoiceLogo);
    }
  }, [settings, sale, organization]);

  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: sale?.sale_number || "Invoice",
  });

  // Recalculate scale on mount, resize, and whenever the invoice content changes.
  useLayoutEffect(() => {
    const s: any = (data as any)?.settings;
    const effThermal = rawFormatParam
      ? rawFormatParam === 'thermal'
      : !rawTemplateOverride && (isPosShortLink ? s?.pos_bill_format === 'thermal' : s?.invoice_paper_format === 'thermal');
    if (effThermal) {
      setFitScale(1);
      setScaledHeight(undefined);
      return;
    }
    const recalc = () => {
      const wrap = scaleWrapRef.current;
      const inner = scaleInnerRef.current;
      if (!wrap || !inner) return;
      const containerWidth = wrap.clientWidth;
      const contentWidth = inner.scrollWidth || inner.offsetWidth || containerWidth;
      if (!contentWidth) return;
      // Only downscale; never upscale on tablets/desktop.
      const next = Math.min(1, containerWidth / contentWidth);
      setFitScale(next);
      const contentHeight = inner.scrollHeight || inner.offsetHeight;
      setScaledHeight(contentHeight ? contentHeight * next : undefined);
    };
    recalc();
    const ro = new ResizeObserver(() => recalc());
    if (scaleWrapRef.current) ro.observe(scaleWrapRef.current);
    if (scaleInnerRef.current) ro.observe(scaleInnerRef.current);
    window.addEventListener('resize', recalc);
    // Re-run after templates render images/fonts.
    const t = setTimeout(recalc, 400);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', recalc);
      clearTimeout(t);
    };
  }, [data, rawFormatParam, isPosShortLink]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100 flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="h-12 w-12 animate-spin text-primary mx-auto mb-4" />
          <p className="text-muted-foreground">Loading invoice...</p>
        </div>
      </div>
    );
  }

  if (error || !sale) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100 flex items-center justify-center p-4">
        <Card className="p-8 max-w-md text-center">
          <FileX className="h-16 w-16 text-muted-foreground mx-auto mb-4" />
          <h1 className="text-2xl font-bold mb-2">Invoice Not Found</h1>
          <p className="text-muted-foreground">
            The invoice you're looking for doesn't exist or has been removed.
          </p>
        </Card>
      </div>
    );
  }

  const saleItems = sale.sale_items || [];
  const hasExplicitParams = !!(rawFormatParam || rawTemplateOverride);
  const formatParam = hasExplicitParams
    ? rawFormatParam
    : isPosShortLink
      ? (settings?.pos_bill_format === 'thermal' ? 'thermal' : null)
      : (settings?.invoice_paper_format === 'thermal' ? 'thermal' : null);
  const templateOverride = hasExplicitParams
    ? rawTemplateOverride
    : isPosShortLink
      ? (settings?.pos_invoice_template || settings?.invoice_template || null)
      : null;
  const template =
    (templateOverride && templateOverride.trim()) ||
    settings?.invoice_template ||
    'professional';
  const thermalStyle = settings?.thermal_receipt_style || 'classic';

  // Calculate GST from item-level data
  let totalCGST = 0, totalSGST = 0, totalIGST = 0;
  const customerGSTIN = customerExtra?.gst_number || '';
  const isInterState = customerGSTIN && settings?.gst_number
    ? customerGSTIN.substring(0, 2) !== settings.gst_number.substring(0, 2)
    : false;

  const invoiceTaxType =
    (sale as { tax_type?: string }).tax_type ||
    (settings?.default_tax_type as string) ||
    'inclusive';
  const isNoGstBill = invoiceTaxType === 'no_gst' || invoiceTaxType === 'without_gst';

  if (!isNoGstBill) {
    saleItems.forEach((item: any) => {
      const gstPercent = item.gst_percent || 0;
      if (gstPercent > 0) {
        const totalTaxOnItem = (item.line_total * gstPercent) / (100 + gstPercent);
        if (isInterState) {
          totalIGST += totalTaxOnItem;
        } else {
          totalCGST += totalTaxOnItem / 2;
          totalSGST += totalTaxOnItem / 2;
        }
      }
    });
  }

  const templateProps = {
    businessName: settings?.business_name || "Business",
    address: settings?.address || "",
    mobile: settings?.mobile_number || "",
    email: settings?.email_id || "",
    gstNumber: settings?.gst_number || "",
    logoUrl: settings?.invoiceLogo || "",
    logoPlacement: settings?.logo_placement || "left",
    invoiceNumber: sale.sale_number,
    invoiceDate: new Date(sale.sale_date),
    dueDate: sale.due_date || null,
    customerName: billParty?.customerName ?? sale.customer_name,
    customerAddress: billParty?.customerAddress ?? (sale.customer_address || ""),
    customerMobile: sale.customer_phone || "",
    customerGSTIN,
    customerTransportDetails: customerExtra?.transport_details || "",
    b2bDetails: sale.b2b_details ?? null,
    salesman: sale.salesman || "",
    taxType: invoiceTaxType,
    notes: sale.notes || "",
    items: saleItems.map((item: any, index: number) => ({
      sr: index + 1,
      barcode: item.barcode || "",
      particulars: item.product_name,
      size: item.size,
      hsn: item.hsn_code || "",
      sp: item.mrp,
      mrp: item.mrp,
      qty: item.quantity,
      rate: item.unit_price,
      total: item.line_total,
      brand: "",
      category: "",
      color: item.color || "",
      style: "",
      gstPercent: item.gst_percent || 0,
      discountPercent: item.discount_percent ?? 0,
      itemNotes: item.item_notes || "",
    })),
    subtotal: sale.gross_amount,
    discount: sale.discount_amount + sale.flat_discount_amount,
    taxableAmount: sale.gross_amount - sale.discount_amount - sale.flat_discount_amount,
    cgstAmount: Math.round(totalCGST * 100) / 100,
    sgstAmount: Math.round(totalSGST * 100) / 100,
    igstAmount: Math.round(totalIGST * 100) / 100,
    totalTax: Math.round((totalCGST + totalSGST + totalIGST) * 100) / 100,
    roundOff: sale.round_off,
    grandTotal: sale.net_amount,
    otherCharges: sale.other_charges || 0,
    paymentMethod: sale.payment_method,
    cashAmount: sale.cash_amount || 0,
    cardAmount: sale.card_amount || 0,
    upiAmount: sale.upi_amount || 0,
    paidAmount: sale.paid_amount || 0,
    creditAmount: sale.credit_amount || 0,
    saleReturnAdjust: sale.sale_return_adjust || 0,
    pointsRedeemedAmount: sale.points_redeemed_amount || 0,
    termsConditions: settings?.terms_list?.length > 0
      ? settings.terms_list.filter((t: string) => t && t.trim())
      : sale.terms_conditions ? [sale.terms_conditions] : [],
    showTotalQuantity: settings?.show_total_quantity ?? true,
    showHSN: settings?.show_hsn_column ?? true,
    showBarcode: settings?.show_barcode ?? true,
    showGSTBreakdown: settings?.show_gst_breakdown ?? true,
    showMRP: settings?.show_mrp_column ?? false,
    showBankDetails: settings?.show_bank_details ?? false,
    bankDetails: settings?.bank_details || null,
    colorScheme: settings?.invoice_color_scheme || "blue",
    customHeaderText: settings?.invoice_header_text || "",
    customFooterText: settings?.invoice_footer_text || "",
    documentTitle: settings?.invoice_document_title || "",
    declarationText: settings?.declaration_text || "",
    fontFamily: settings?.font_family || "inter",
    stampImageBase64: settings?.bill_barcode_settings?.stamp_show_sale !== false
      ? settings?.bill_barcode_settings?.stamp_image_base64 || undefined
      : undefined,
    stampPosition: settings?.bill_barcode_settings?.stamp_position || 'bottom-right',
    stampSize: settings?.bill_barcode_settings?.stamp_size || 'medium',
    qrCodeUrl: sale.einvoice_qr_code || "",
    financerDetails: financerDetails || undefined,
    instagramLink: settings?.bill_barcode_settings?.instagram_link || undefined,
  };

  const renderTemplate = () => {
    if (formatParam === 'thermal') {
      const thermalItems = saleItems.map((item: any, index: number) => ({
        sr: index + 1,
        particulars: item.product_name,
        barcode: item.barcode || '',
        hsn: item.hsn_code || item.hsn || '',
        qty: item.quantity,
        rate: item.unit_price,
        total: item.line_total,
      }));
      const thermalProps = {
        billNo: sale.sale_number,
        date: new Date(sale.sale_date),
        customerName: billParty?.customerName ?? sale.customer_name,
        items: thermalItems,
        subTotal: sale.gross_amount,
        discount: sale.discount_amount + sale.flat_discount_amount,
        roundOff: sale.round_off,
        grandTotal: sale.net_amount,
        paymentMethod: sale.payment_method,
        documentType: 'pos' as const,
        termsConditions:
          sale.terms_conditions ||
          (Array.isArray(settings?.terms_list)
            ? settings.terms_list.filter((t: string) => t && String(t).trim()).join("\n")
            : ""),
        settingsOverride: {
          business_name: settings?.business_name,
          address: settings?.address,
          mobile_number: settings?.mobile_number,
          email_id: settings?.email_id,
          gst_number: settings?.gst_number,
          sale_settings: { terms_list: settings?.terms_list || [] },
          bill_barcode_settings: settings?.bill_barcode_settings,
        },
      };
      if (templateOverride === 'vastrakala-80mm') {
        return (
          <VastrakalaThermalReceipt80mm
            ref={printRef as any}
            billNo={sale.sale_number}
            date={new Date(sale.sale_date)}
            customerName={billParty?.customerName ?? sale.customer_name}
            customerPhone={sale.customer_phone || undefined}
            items={saleItems.map((item: any, index: number) => ({
              sr: index + 1,
              particulars: item.product_name,
              barcode: item.barcode || undefined,
              itemNotes: item.item_notes || undefined,
              mrp: item.mrp ?? item.unit_price,
              qty: item.quantity,
              rate: item.unit_price,
              total: item.line_total,
            }))}
            subTotal={sale.gross_amount}
            discount={(sale.discount_amount || 0) + (sale.flat_discount_amount || 0)}
            saleReturnAdjust={sale.sale_return_adjust || 0}
            roundOff={sale.round_off}
            grandTotal={sale.net_amount}
            paymentMethod={sale.payment_method}
            cashPaid={sale.cash_amount}
            upiPaid={sale.upi_amount}
            cardPaid={sale.card_amount}
            paidAmount={sale.paid_amount}
            documentType="pos"
            salesman={sale.salesman || undefined}
            settingsOverride={thermalProps.settingsOverride as any}
            showMrp={settings?.show_mrp_column ?? true}
          />
        );
      }
      if (thermalStyle === 'modern') {
        return <ModernThermalReceipt80mm ref={printRef} {...thermalProps} />;
      }
      if (thermalStyle === 'tvs') {
        return <TvsThermalReceipt80mm ref={printRef} {...thermalProps} />;
      }
      if (thermalStyle === 'new-design') {
        return <NewDesignThermalReceipt80mm ref={printRef} {...thermalProps} />;
      }
      return <ThermalPrint80mm ref={printRef} {...thermalProps} />;
    }

    switch (template) {
      case 'classic': return <ClassicTemplate {...templateProps} />;
      case 'modern': return <ModernTemplate {...templateProps} />;
      case 'modern-wholesale': return <ModernWholesaleTemplate {...templateProps} />;
      case 'ark-wholesale': return <ArkWholesaleTemplate {...templateProps} />;
      case 'minimal': return <MinimalTemplate {...templateProps} />;
      case 'compact': return <CompactTemplate {...templateProps} />;
      case 'detailed': return <DetailedTemplate {...templateProps} />;
      case 'tax-invoice': return <TaxInvoiceTemplate {...templateProps} />;
      case 'tally-tax-invoice': return <TallyTaxInvoiceTemplate {...templateProps} />;
      case 'gift_tally': return <GiftTallyInvoiceTemplate {...templateProps} />;
      case 'a4-gst-classic': return <A4GstClassicInvoiceTemplate {...templateProps} />;
      case 'wholesale-gst-a4': return <WholesaleGstA4Template {...templateProps} />;
      case 'klear-a4': return <KlearA4Template {...templateProps} />;
      case 'wholesale-size-a4': return <WholesaleSizeA4Template {...templateProps} />;
      case 'wholesale-size-a4-landscape': return <WholesaleSizeA4Template {...templateProps} landscape />;
      case 'motas-a4': return <MotasA4Template {...templateProps} />;
      case 'krunal-a4': return <KrunalA4Template {...templateProps} copyLabels={['ORIGINAL FOR RECIPIENT']} />;
      case 'soni-a4': return <SoniA4Template {...templateProps} isCod={sale?.is_cod === true} paymentStatus={sale?.payment_status || ''} />;
      case 'rajhans-a4': return <RajhansA4Template {...templateProps} />;
      case 'a4-electronic': return <A4ElectronicTemplate {...templateProps} />;
      case 'krishna-mobile-a5': return <KrishnaMobileA5Template {...templateProps} />;
      case 'retail': return <RetailTemplate {...templateProps} />;
      case 'retail-erp': return <RetailERPTemplate {...templateProps} format="a5-vertical" />;
      case 'retail-erp-dc':
        return (
          <RetailERPTemplate
            {...templateProps}
            variant="dc"
            format="a5-vertical"
            showHSN={false}
            showGSTBreakdown={false}
            showTaxDetails={false}
            documentTitle={templateProps.documentTitle || 'BILL OF SUPPLY'}
          />
        );
      case 'zaika':
        return (
          <RetailERPTemplate
            {...templateProps}
            variant="zaika"
            format="a5-vertical"
            showBarcode={false}
          />
        );
      case 'gurukrupa':
        return (
          <RetailERPTemplate
            {...templateProps}
            variant="gurukrupa"
            format="a5-vertical"
          />
        );
      case 'retail-erp-preprinted': {
        const preprintedFormat =
          formatParam === 'a5' || formatParam === 'a5-vertical'
            ? 'a5-vertical'
            : formatParam === 'a5-horizontal'
              ? 'a5-horizontal'
              : 'a4';
        return (
          <RetailERPTemplate
            {...templateProps}
            variant="preprinted"
            format={preprintedFormat}
          />
        );
      }
      case 'real-tast':
        return (
          <RetailERPTemplate
            {...templateProps}
            variant="real-tast"
            format="a4"
            showBarcode={false}
            showDiscountOnRate={false}
          />
        );
      case 'retail-tax-ezzy': return <RetailTaxEzzyTemplate {...templateProps} />;
      case 'wholesale-a5': return <WholesaleA5Template {...templateProps} />;
      case 'professional':
      default: return <ProfessionalTemplate {...templateProps} />;
    }
  };

  const nativeApp = isNativeApp();
  const pdfPageFormat =
    formatParam === 'thermal'
      ? 'thermal'
      : formatParam === 'a5' || formatParam === 'a5-vertical' || isA5PortraitInvoiceTemplate(template)
        ? 'a5'
        : 'a4';

  /** The phone app: make the bill a PDF and save it (Documents/EzzyERP) or send it (share sheet). */
  const billPdf = async (mode: "save" | "send") => {
    const el = printRef.current;
    if (!el || pdfBusy) return;
    setPdfBusy(mode);
    // The bill is shrunk to fit the phone screen; the PDF is made at full size.
    const inner = formatParam === 'thermal' ? null : scaleInnerRef.current;
    const prevTransform = inner?.style.transform ?? "";
    const prevWidth = inner?.style.width ?? "";
    try {
      if (inner) {
        inner.style.transform = "none";
        inner.style.width = "100%";
      }
      const [{ captureElementToPdfBlob }, { deliverPdfBlob }] = await Promise.all([
        import("@/utils/invoiceElementToPdf"),
        import("@/utils/mobileDocumentDelivery"),
      ]);
      const blob = await captureElementToPdfBlob(el, { pageFormat: pdfPageFormat, mobileOptimized: true });
      if (inner) {
        inner.style.transform = prevTransform;
        inner.style.width = prevWidth;
      }
      const name = `Invoice-${String(sale.sale_number ?? "").replace(/[^\w-]+/g, "_")}.pdf`;
      await deliverPdfBlob(blob, name, { preferDownload: mode === "save" });
    } catch (error) {
      if ((error as Error)?.name !== "AbortError") {
        const { toast } = await import("sonner");
        toast.error("Could not make the invoice PDF");
      }
    } finally {
      if (inner) {
        inner.style.transform = prevTransform;
        inner.style.width = prevWidth;
      }
      setPdfBusy(null);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100 p-2 sm:p-4 md:p-8">
      <div className={formatParam === 'thermal' ? 'max-w-[80mm] mx-auto' : 'max-w-4xl mx-auto'}>
        <div className="flex flex-wrap justify-center gap-3 mb-6 print:hidden">
          {nativeApp ? (
            <>
              <Button onClick={() => void billPdf("send")} disabled={!!pdfBusy} className="gap-2" data-testid="invoice-send-pdf">
                {pdfBusy === "send" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
                Send PDF
              </Button>
              <Button variant="outline" onClick={() => void billPdf("save")} disabled={!!pdfBusy} className="gap-2" data-testid="invoice-save-pdf">
                {pdfBusy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                Download PDF
              </Button>
            </>
          ) : (
            <>
              <Button onClick={() => handlePrint()} className="gap-2">
                <Printer className="h-4 w-4" />
                Print Invoice
              </Button>
              <Button variant="outline" onClick={() => window.print()} className="gap-2">
                <Download className="h-4 w-4" />
                Download PDF
              </Button>
            </>
          )}
          {canReview ? (
            <Button asChild variant="outline" className="gap-2 border-amber-300 text-amber-700 hover:bg-amber-50">
              <a href={`/review/${saleId}`}>
                <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                Rate your products
              </a>
            </Button>
          ) : null}
        </div>

        <style>{`
          ${isA5HorizontalInvoiceTemplate(template) ? getKrishnaA5HorizontalPrintPageStyle() : ''}
          @media print {
            @page { size: ${formatParam === 'thermal' ? '80mm auto' : template === 'retail-erp-preprinted' ? (formatParam === 'a5-horizontal' ? 'A5 landscape' : formatParam === 'a5' || formatParam === 'a5-vertical' ? 'A5 portrait' : 'A4 portrait') : isA5HorizontalInvoiceTemplate(template) ? '210mm 148mm' : isA5PortraitInvoiceTemplate(template) ? 'A5 portrait' : 'A4 portrait'}; margin: ${formatParam === 'thermal' ? '3mm' : template === 'retail-erp-preprinted' ? (formatParam === 'a5' || formatParam === 'a5-vertical' || formatParam === 'a5-horizontal' ? '0 4mm 4mm 4mm' : '0 10mm 10mm 10mm') : isA5HorizontalInvoiceTemplate(template) ? '0' : isA5PortraitInvoiceTemplate(template) ? '4mm' : '5mm'}; }
            ${isA5HorizontalInvoiceTemplate(template) ? '@page :first { size: 210mm 148mm; margin: 0; }' : ''}
            body { margin: 0; padding: 0; }
            .public-invoice-print-wrap {
              box-shadow: none !important;
              border-radius: 0 !important;
              background: white !important;
              overflow: visible !important;
            }
            .public-invoice-scale-inner {
              transform: none !important;
              width: auto !important;
            }
            .public-invoice-scale-wrap {
              height: auto !important;
            }
          }
        `}</style>
        {formatParam === 'thermal' ? (
          <div className="public-invoice-print-wrap bg-white rounded-lg shadow-lg" style={{ overflow: 'visible' }}>
            {renderTemplate()}
          </div>
        ) : (
          <div
            ref={scaleWrapRef}
            className="public-invoice-scale-wrap public-invoice-print-wrap bg-white rounded-lg shadow-lg"
            style={{
              overflow: 'hidden',
              height: scaledHeight ? `${scaledHeight}px` : undefined,
            }}
          >
            <div
              ref={(el) => {
                scaleInnerRef.current = el;
                if (printRef && 'current' in printRef) {
                  (printRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
                }
              }}
              className="public-invoice-scale-inner"
              style={{
                transform: `scale(${fitScale})`,
                transformOrigin: 'top left',
                width: fitScale < 1 ? `${100 / fitScale}%` : '100%',
              }}
            >
              {renderTemplate()}
            </div>
          </div>
        )}

        <div className="text-center mt-6 text-sm text-muted-foreground print:hidden">
          <p>Invoice #{sale.sale_number} • Generated on {format(new Date(), 'dd MMM yyyy, hh:mm a')}</p>
        </div>
      </div>
    </div>
  );
}
