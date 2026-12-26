import { useMemo, useRef, useState } from "react";
import { Download, Loader2, MessageCircle, Printer, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useReactToPrint } from "@/hooks/useGuardedReactToPrint";
import { useSettings } from "@/hooks/useSettings";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useWhatsAppAPI } from "@/hooks/useWhatsAppAPI";
import { useWhatsAppSend } from "@/hooks/useWhatsAppSend";
import { isWappConnectSendProvider } from "@/constants/whatsappSendProvider";
import { invokeSendWhatsAppMessage } from "@/utils/invokeSendWhatsAppMessage";
import { INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS } from "@/utils/thermalReceiptPrintDocument";
import { waitForPrintReady } from "@/utils/printReady";
import { downloadJsPdf } from "@/utils/mobileDocumentDelivery";
import { cleanPickListPhone } from "@/utils/pickListWhatsApp";
import { cn } from "@/lib/utils";
import { purchaseOrderTotals } from "@/lib/purchaseOrderTotals";
import {
  PurchaseOrderPrint,
  type PurchaseOrderPrintLine,
  type PurchaseOrderPrintStyle,
} from "./PurchaseOrderPrint";

/** A purchase_orders row with its purchase_order_items, as the dashboard loads it. */
export type PurchaseOrderForPrint = {
  id?: string | null;
  organization_id?: string | null;
  order_number: string;
  order_date: string;
  expected_delivery_date?: string | null;
  tax_type?: string | null;
  supplier_name: string;
  supplier_phone?: string | null;
  supplier_address?: string | null;
  supplier_gst?: string | null;
  supplier_email?: string | null;
  discount_amount?: number | null;
  other_charges?: number | null;
  notes?: string | null;
  terms_conditions?: string | null;
  purchase_order_items?: Array<{
    product_name: string;
    color?: string | null;
    size?: string | null;
    barcode?: string | null;
    hsn_code?: string | null;
    order_qty: number;
    unit_price: number;
    discount_percent?: number | null;
    gst_percent: number;
    line_total: number;
    deleted_at?: string | null;
  }>;
};

const STYLE_KEY = "ezzy.purchaseOrderPrintStyle";
const RATES_KEY = "ezzy.purchaseOrderPrintRates";
function readPref(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function savePref(key: string, v: string) {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* private window: not remembered */
  }
}

function logoFrom(raw: unknown): string | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const url = (raw as { logo_url?: unknown }).logo_url;
  return typeof url === "string" && url ? url : undefined;
}

async function buildPdf(el: HTMLElement) {
  const { default: html2canvas } = await import("html2canvas");
  const { default: jsPDF } = await import("jspdf");
  const canvas = await html2canvas(el, { scale: 2, useCORS: true, backgroundColor: "#ffffff" });
  const pageW = 210;
  const pageH = 297;
  const margin = 8;
  const contentW = pageW - margin * 2;
  const pageHeightPx = ((pageH - margin * 2) / contentW) * canvas.width;
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  let y = 0;
  let page = 0;
  while (y < canvas.height) {
    if (page > 0) pdf.addPage();
    const sliceH = Math.min(pageHeightPx, canvas.height - y);
    const slice = document.createElement("canvas");
    slice.width = canvas.width;
    slice.height = sliceH;
    const ctx = slice.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, slice.width, sliceH);
      ctx.drawImage(canvas, 0, y, canvas.width, sliceH, 0, 0, canvas.width, sliceH);
      pdf.addImage(slice.toDataURL("image/png"), "PNG", margin, margin, contentW, (sliceH / canvas.width) * contentW, undefined, "FAST");
    }
    y += pageHeightPx;
    page += 1;
  }
  return pdf;
}

/**
 * Purchase Order print / PDF / WhatsApp to the supplier. Opened from the Purchase Orders
 * dashboard and after Save &amp; Print on the entry page.
 */
export function PrintPurchaseOrderDialog({ order, onClose }: { order: PurchaseOrderForPrint; onClose: () => void }) {
  const printRef = useRef<HTMLDivElement>(null);
  const { data: settings } = useSettings();
  const { currentOrganization } = useOrganization();
  const { settings: waSettings } = useWhatsAppAPI();
  const { sendWhatsApp } = useWhatsAppSend();
  const [printStyle, setPrintStyle] = useState<PurchaseOrderPrintStyle>(
    readPref(STYLE_KEY) === "size-wise" ? "size-wise" : "line",
  );
  const [showRates, setShowRates] = useState(readPref(RATES_KEY) !== "0");
  const [busy, setBusy] = useState<null | "pdf" | "wa">(null);
  const [waOpen, setWaOpen] = useState(false);
  const [phone, setPhone] = useState(order.supplier_phone || "");

  const taxType = order.tax_type === "inclusive" ? "inclusive" : "exclusive";
  const lines: PurchaseOrderPrintLine[] = useMemo(
    () =>
      (order.purchase_order_items || [])
        .filter((i) => !i.deleted_at)
        .map((i) => ({
          productName: i.product_name,
          color: i.color,
          size: i.size,
          barcode: i.barcode,
          hsnCode: i.hsn_code,
          qty: Number(i.order_qty) || 0,
          rate: Number(i.unit_price) || 0,
          discountPercent: Number(i.discount_percent) || 0,
          gstPercent: Number(i.gst_percent) || 0,
          amount: Number(i.line_total) || 0,
        })),
    [order],
  );
  const lineDisc = useMemo(
    () => lines.reduce((s, l) => s + l.qty * l.rate * ((l.discountPercent || 0) / 100), 0),
    [lines],
  );
  const totals = useMemo(
    () =>
      purchaseOrderTotals(
        lines.map((l) => ({ qty: l.qty, rate: l.rate, discountPercent: l.discountPercent, gstPercent: l.gstPercent })),
        taxType,
        Math.max(0, (Number(order.discount_amount) || 0) - lineDisc),
        Number(order.other_charges) || 0,
      ),
    [lines, taxType, order.discount_amount, order.other_charges, lineDisc],
  );

  const businessName = settings?.business_name || currentOrganization?.name || "";
  const fileName = `PurchaseOrder-${String(order.order_number).replace(/[^\w-]+/g, "_")}.pdf`;

  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: fileName.replace(/\.pdf$/, ""),
    pageStyle: `@page { size: A4 portrait; margin: 8mm; }
      ${INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS}
      @media print {
        body .purchase-order-print, body .purchase-order-print * { visibility: visible !important; opacity: 1 !important; }
      }`,
    onBeforePrint: () => new Promise<void>((resolve) => waitForPrintReady(printRef, resolve, { maxWait: 8000 })),
  });

  const ready = () => new Promise<void>((resolve) => waitForPrintReady(printRef, resolve, { maxWait: 8000 }));

  const downloadPdf = async () => {
    if (!printRef.current) return;
    setBusy("pdf");
    try {
      await ready();
      await downloadJsPdf(await buildPdf(printRef.current), fileName);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not make the PDF");
    } finally {
      setBusy(null);
    }
  };

  const viaShopWhatsApp = !!waSettings?.is_active && isWappConnectSendProvider(waSettings?.send_provider);
  const cleaned = cleanPickListPhone(phone);
  const message = [
    `Dear ${order.supplier_name || "Sir"},`,
    `Please find our Purchase Order *${order.order_number}* (${lines.length} items, ${totals.totalQty} pcs${
      order.expected_delivery_date ? `, delivery by ${order.expected_delivery_date.split("-").reverse().join("-")}` : ""
    }).`,
    `Kindly confirm.`,
    ``,
    `- ${businessName}`,
  ].join("\n");

  const sendWa = async () => {
    if (!cleaned || !printRef.current) return;
    setBusy("wa");
    try {
      const orgId = order.organization_id || currentOrganization?.id;
      if (viaShopWhatsApp && orgId) {
        await ready();
        const uri = (await buildPdf(printRef.current)).output("datauristring");
        await invokeSendWhatsAppMessage(orgId, waSettings?.send_provider, {
          phone: cleaned,
          message,
          templateType: "purchase_order",
          referenceId: order.id || undefined,
          referenceType: "purchase_order",
          pdfBlob: uri.slice(uri.indexOf(",") + 1),
          documentFilename: fileName,
          documentCaption: `Purchase Order ${order.order_number}`,
          manualResend: true,
        });
        toast.success(`Purchase Order sent on WhatsApp to ${cleaned}`);
      } else {
        await downloadPdf();
        await sendWhatsApp(cleaned, `${message}\n\n(PDF downloaded: attach ${fileName})`);
      }
      setWaOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not send on WhatsApp");
    } finally {
      setBusy(null);
    }
  };

  const seg = (active: boolean) =>
    cn(
      "h-8 px-3 text-[13px] font-bold rounded-md border transition-colors",
      active ? "bg-teal-700 text-white border-teal-700" : "bg-white text-slate-700 border-slate-300 hover:border-teal-500",
    );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="print-dialog max-w-4xl max-h-[92vh] flex flex-col gap-3" data-testid="po-print-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-teal-900">
            <Printer className="h-5 w-5" /> Print Purchase Order {order.order_number}
          </DialogTitle>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-md border border-teal-200 bg-teal-50/60 px-3 py-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[12px] font-extrabold uppercase tracking-wide text-teal-800 mr-1">Layout</span>
            <button type="button" className={seg(printStyle === "line")} onClick={() => { setPrintStyle("line"); savePref(STYLE_KEY, "line"); }}>
              Line wise
            </button>
            <button
              type="button"
              className={seg(printStyle === "size-wise")}
              onClick={() => { setPrintStyle("size-wise"); savePref(STYLE_KEY, "size-wise"); }}
              data-testid="po-print-size-wise"
            >
              Size wise
            </button>
          </div>
          <div className="flex items-center gap-2">
            <Switch
              id="po-print-rates"
              checked={showRates}
              onCheckedChange={(v) => { setShowRates(v); savePref(RATES_KEY, v ? "1" : "0"); }}
            />
            <Label htmlFor="po-print-rates" className="text-[13px] font-bold text-slate-800">Show rates &amp; amounts</Label>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-auto rounded-md border bg-slate-100 p-3">
          <div className="mx-auto w-fit bg-white shadow">
            <PurchaseOrderPrint
              ref={printRef}
              businessName={businessName}
              address={settings?.address || ""}
              mobile={settings?.mobile_number || ""}
              email={settings?.email_id || ""}
              gstNumber={settings?.gst_number || ""}
              logoUrl={logoFrom(settings?.bill_barcode_settings)}
              orderNumber={order.order_number}
              orderDate={new Date(order.order_date)}
              expectedDelivery={order.expected_delivery_date ? new Date(order.expected_delivery_date) : null}
              taxType={taxType}
              supplierName={order.supplier_name}
              supplierAddress={order.supplier_address}
              supplierPhone={order.supplier_phone}
              supplierGst={order.supplier_gst}
              supplierEmail={order.supplier_email}
              lines={lines}
              grossAmount={totals.grossAmount}
              discountAmount={totals.discountAmount}
              taxableAmount={totals.taxableAmount}
              gstAmount={totals.gstAmount}
              otherCharges={totals.otherCharges}
              roundOff={totals.roundOff}
              netAmount={totals.netAmount}
              notes={order.notes}
              termsConditions={order.terms_conditions}
              showRates={showRates}
              printStyle={printStyle}
            />
          </div>
        </div>

        {waOpen && (
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2" data-testid="po-wa-panel">
            <span className="text-[13px] font-bold text-emerald-900">Supplier WhatsApp</span>
            <Input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Mobile number"
              className="h-9 w-[200px] bg-white"
              inputMode="tel"
            />
            <Button size="sm" className="h-9 bg-emerald-600 hover:bg-emerald-500 gap-1.5" disabled={!cleaned || busy !== null} onClick={sendWa}>
              {busy === "wa" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send PDF
            </Button>
            {!viaShopWhatsApp && (
              <span className="text-[12px] text-emerald-800">The PDF downloads and WhatsApp opens; attach the file in the chat.</span>
            )}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Close</Button>
          <Button
            variant="outline"
            className="border-emerald-300 text-emerald-800 hover:bg-emerald-50 gap-1.5"
            onClick={() => setWaOpen((v) => !v)}
            disabled={lines.length === 0}
          >
            <MessageCircle className="h-4 w-4" /> WhatsApp to Supplier
          </Button>
          <Button variant="outline" className="gap-1.5" onClick={downloadPdf} disabled={busy !== null || lines.length === 0}>
            {busy === "pdf" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Download PDF
          </Button>
          <Button className="bg-teal-700 hover:bg-teal-600 gap-1.5" onClick={() => handlePrint()} disabled={lines.length === 0} data-testid="po-print-button">
            <Printer className="h-4 w-4" /> Print
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
