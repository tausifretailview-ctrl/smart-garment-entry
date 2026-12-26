import React, { useEffect, useMemo, useRef, useState } from "react";
import { format } from "date-fns";
import JsBarcode from "jsbarcode";
import QRCode from "qrcode";
import { useSettings } from "@/hooks/useSettings";
import { buildUpiPayLink } from "@/lib/upiPayLink";
import { resolveCompanyUpiId } from "@/utils/companyUpi";
import type { PosThermalPaper } from "@/utils/invoicePrintFormat";
import { trendzoDocumentTitle } from "@/utils/trendzoDocumentTitle";
import { formatTrendzoThermalItemLine } from "@/utils/trendzoThermalItemLine";
import {
  buildTrendzoPaymentLines,
  formatTrendzoMoney,
  formatTrendzoPaymentModeLabel,
  trendzoDisplayedSettlement,
  trendzoGstSummary,
  trendzoMixAmountPair,
  trendzoPartyAccountPair,
} from "@/utils/trendzoThermalPayment";
import { useOrganization } from "@/contexts/OrganizationContext";
import { supabase } from "@/integrations/supabase/client";
import {
  billSaleReturnsTotal,
  fetchBillSaleReturns,
  type BillSaleReturn,
} from "@/utils/billSaleReturnLines";
import "@/styles/trendzo-pos-thermal-receipt.css";

/** Longest wait for the sale return lines before the bill prints without them. */
const SALE_RETURN_LINES_WAIT_MS = 4000;

export interface TrendzoPosThermalItem {
  sr: number;
  particulars: string;
  barcode?: string;
  hsn?: string;
  qty: number;
  rate: number;
  total: number;
  /** MRP or, when the item has none, its sale price (for "You Saved"). */
  mrp?: number;
  /** The item's own MRP for the MRP column (blank when it has none). */
  listMrp?: number | null;
}

interface GSTRateEntry {
  rate: number;
  taxableAmount: number;
  cgst: number;
  sgst: number;
  igst?: number;
  totalTax: number;
}

interface TrendzoPosThermalReceipt80mmProps {
  billNo: string;
  date: Date;
  customerName?: string;
  customerPhone?: string;
  items: TrendzoPosThermalItem[];
  subTotal: number;
  discount?: number;
  saleReturnAdjust?: number;
  roundOff?: number;
  grandTotal: number;
  gstBreakdown?: {
    cgst: number;
    sgst: number;
    igst?: number;
  };
  gstRateBreakdown?: GSTRateEntry[];
  /** Bill taxable value (after discount) for the one-row GST summary. */
  taxableAmount?: number;
  paymentMethod?: string;
  cashPaid?: number;
  upiPaid?: number;
  cardPaid?: number;
  creditPaid?: number;
  paidAmount?: number;
  previousBalance?: number;
  unusedAdvance?: number;
  refundCash?: number;
  /** Advance / gift voucher adjusted on this bill: prints as its own payment line. */
  advanceAdjusted?: number;
  documentType?: "invoice" | "quotation" | "sale-order" | "pos";
  salesman?: string;
  cashier?: string;
  settingsOverride?: Record<string, unknown>;
  thermalPaper?: PosThermalPaper;
  showYouSaved?: boolean;
  /** Sale settings invoice document title. Blank prints ESTIMATE. */
  documentTitle?: string;
  /** MRP column before Rate; default: Settings → Product "Enable MRP field" (purchase_settings.show_mrp). */
  showMrp?: boolean;
  /** Customer points redeemed on this bill (count) and their rupee value. */
  pointsRedeemed?: number;
  pointsRedemptionValue?: number;
  /** Customer's points after this bill (Trendzo, Dec 2026: points were not printed). */
  pointsBalance?: number;
  /**
   * Sale returns adjusted on this bill, for the SALE RETURN DETAILS section. Left out, they are
   * read by bill number when the bill has an S/R Adjust (VELVET, 26 Dec 2026).
   */
  saleReturns?: BillSaleReturn[];
}

const TRENDZO_DEFAULT_TERMS = [
  "GST charged as applicable.",
  "Final amount is inclusive of applicable taxes.",
  "No return; exchange only within the permitted period.",
];

const fmtDec = (n: number): string => (Number.isFinite(n) ? n.toFixed(2) : "0.00");
const fmtMoney = formatTrendzoMoney;
const formatReturnDate = (d: string): string => {
  const parsed = new Date(d.length === 10 ? `${d}T00:00:00` : d);
  return Number.isNaN(parsed.getTime()) ? d : format(parsed, "dd/MM/yyyy");
};
const fmtPoints = (n: number): string =>
  Number.isFinite(n) ? n.toLocaleString("en-IN", { maximumFractionDigits: 2 }) : "0";

function PairRow({ left, right }: { left?: React.ReactNode; right?: React.ReactNode }) {
  if (!left && !right) return null;
  return (
    <div className="tz-pair-row">
      <span className="tz-pair-left">{left}</span>
      {right ? <span className="tz-pair-right">{right}</span> : null}
    </div>
  );
}

function AmountRow({
  label,
  amount,
  show = true,
  minus = false,
  className,
}: {
  label: string;
  amount: number;
  show?: boolean;
  /** Printed as "- ₹x" (an amount taken off the bill). */
  minus?: boolean;
  className?: string;
}) {
  if (!show || !Number.isFinite(amount) || Math.abs(amount) < 0.005) return null;
  return (
    <div className={className ? `tz-row-between ${className}` : "tz-row-between"}>
      <span>{label}</span>
      <span>
        {minus ? "- " : ""}
        {fmtMoney(amount)}
      </span>
    </div>
  );
}

export const TrendzoPosThermalReceipt80mm = React.forwardRef<
  HTMLDivElement,
  TrendzoPosThermalReceipt80mmProps
>((props, ref) => {
  const {
    billNo,
    date,
    customerName,
    customerPhone,
    items,
    subTotal,
    discount = 0,
    saleReturnAdjust = 0,
    roundOff = 0,
    grandTotal,
    gstBreakdown,
    gstRateBreakdown,
    taxableAmount,
    paymentMethod,
    cashPaid = 0,
    upiPaid = 0,
    cardPaid = 0,
    creditPaid = 0,
    paidAmount = 0,
    unusedAdvance = 0,
    refundCash = 0,
    advanceAdjusted = 0,
    documentType = "pos",
    salesman,
    cashier,
    thermalPaper = "80mm",
    showYouSaved = true,
    pointsRedeemed = 0,
    pointsRedemptionValue = 0,
    pointsBalance = 0,
  } = props;
  const isBill = documentType === "pos" || documentType === "invoice";
  const pointsUsed = isBill && pointsRedeemed > 0 && pointsRedemptionValue > 0;
  const showPointsBalance = isBill && (pointsBalance > 0 || pointsRedeemed > 0);

  const { data: orgSettings } = useSettings();
  const { currentOrganization } = useOrganization();
  const [settings, setSettings] = useState<Record<string, unknown> | null>(props.settingsOverride ?? null);
  const [qrCodeUrl, setQrCodeUrl] = useState("");
  const invoiceBarcodeRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (props.settingsOverride) {
      setSettings(props.settingsOverride);
      return;
    }
    if (orgSettings) setSettings(orgSettings as Record<string, unknown>);
  }, [orgSettings, props.settingsOverride]);

  // Returned products for the SALE RETURN DETAILS section. While they load the receipt is marked
  // loading so print waits; a slow or failed read prints the bill without them.
  const wantSaleReturns = isBill && !props.saleReturns && Number(saleReturnAdjust) > 0.005;
  const orgIdForReturns =
    String((settings?.organization_id as string | undefined) || currentOrganization?.id || "").trim();
  const [fetchedSaleReturns, setFetchedSaleReturns] = useState<BillSaleReturn[]>([]);
  const [saleReturnsLoading, setSaleReturnsLoading] = useState(wantSaleReturns);
  useEffect(() => {
    if (!wantSaleReturns || !orgIdForReturns || !billNo?.trim()) {
      setFetchedSaleReturns([]);
      setSaleReturnsLoading(false);
      return;
    }
    let cancelled = false;
    setSaleReturnsLoading(true);
    const timer = setTimeout(() => {
      if (!cancelled) setSaleReturnsLoading(false);
    }, SALE_RETURN_LINES_WAIT_MS);
    fetchBillSaleReturns(supabase, { organizationId: orgIdForReturns, billNo })
      .catch(() => [] as BillSaleReturn[])
      .then((rows) => {
        if (cancelled) return;
        setFetchedSaleReturns(rows);
        setSaleReturnsLoading(false);
      });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [wantSaleReturns, orgIdForReturns, billNo]);
  const saleReturns = (props.saleReturns ?? fetchedSaleReturns).filter(
    (r) => r.items.length > 0 || r.netAmount > 0.005,
  );
  const saleReturnsTotal = billSaleReturnsTotal(saleReturns);

  useEffect(() => {
    const el = invoiceBarcodeRef.current;
    const code = (billNo || "").trim();
    if (!el || !code) return;
    try {
      JsBarcode(el, code, {
        format: "CODE128",
        height: 28,
        width: 1.1,
        displayValue: false,
        margin: 0,
        background: "transparent",
        lineColor: "#000000",
      });
    } catch {
      el.replaceChildren();
    }
  }, [billNo, settings]);

  const billSettings = (settings?.bill_barcode_settings ?? {}) as {
    logo_url?: string;
    login_display_name?: string;
    upi_id?: string;
  };
  const saleSettings = (settings?.sale_settings ?? {}) as {
    invoice_document_title?: string;
    terms_list?: string[];
    declaration_text?: string;
  };

  // Settings → Product "Enable MRP field": an MRP column before Rate.
  const showMrp =
    props.showMrp ?? (settings?.purchase_settings as { show_mrp?: boolean } | undefined)?.show_mrp === true;

  const businessName = String(settings?.business_name || "STORE NAME").toUpperCase();
  const address = String(settings?.address || "").trim();
  const mobile = String(settings?.mobile_number || settings?.owner_phone || "").trim();
  const gstNumber = String(settings?.gst_number || "").trim();
  const logoUrl = billSettings.logo_url?.trim() || "";

  const docTitle = trendzoDocumentTitle({
    documentType,
    grandTotal,
    invoiceDocumentTitle: props.documentTitle ?? saleSettings.invoice_document_title,
  });

  const terms = (saleSettings.terms_list || [])
    .map((t) => (t || "").trim())
    .filter(Boolean);
  const termsToPrint = terms.length > 0 ? terms : TRENDZO_DEFAULT_TERMS;
  const declaration = saleSettings.declaration_text?.trim() || "";

  const totalQty = items.reduce((s, i) => s + i.qty, 0);
  const itemCount = items.length;
  const breakdownPaid = cashPaid + upiPaid + cardPaid + creditPaid;
  // Tender columns leave out the advance / gift voucher; paidAmount already holds it.
  const totalPaid =
    breakdownPaid > 0 ? breakdownPaid + Math.max(0, Number(advanceAdjusted) || 0) : paidAmount;
  const shownSettlement = trendzoDisplayedSettlement({
    grandTotal,
    saleReturnAdjust,
    collected: totalPaid,
    refundCash,
  });
  const displayGrandTotal = shownSettlement.grandTotal;
  const displayPaid = shownSettlement.paid;
  const balanceDue = shownSettlement.balanceDue;
  const staffLabel = (salesman || cashier || billSettings.login_display_name || "").trim();
  const partyName = (customerName || "").trim();

  const upiId = resolveCompanyUpiId(billSettings);

  useEffect(() => {
    if (!upiId || displayGrandTotal <= 0) {
      setQrCodeUrl("");
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const url = await QRCode.toDataURL(
          buildUpiPayLink({
            upiId,
            payeeName: businessName,
            amount: displayGrandTotal,
            note: billNo,
          }),
          {
            width: 140,
            margin: 1,
            errorCorrectionLevel: "M",
            color: { dark: "#000000", light: "#FFFFFF" },
          },
        );
        if (!cancelled) setQrCodeUrl(url);
      } catch {
        if (!cancelled) setQrCodeUrl("");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [upiId, displayGrandTotal, businessName, billNo]);

  const savedFromMrp = useMemo(() => {
    if (!showYouSaved) return 0;
    const mrpTotal = items.reduce((s, i) => s + (Number(i.mrp) || Number(i.rate) || 0) * i.qty, 0);
    const saleAmount = items.reduce((s, i) => s + i.total, 0);
    return Math.max(0, mrpTotal - saleAmount);
  }, [items, showYouSaved]);

  const youSaved = savedFromMrp > 0 ? savedFromMrp : discount > 0 ? discount : 0;

  const paymentLines = buildTrendzoPaymentLines({
    cashPaid,
    upiPaid,
    cardPaid,
    creditPaid,
    paidAmount: totalPaid,
    paymentMethod,
    advanceAdjusted,
  });
  const paymentModeLabel = formatTrendzoPaymentModeLabel(paymentLines, paymentMethod);
  const mixAmountPair = trendzoMixAmountPair(paymentLines);
  // VELVET asked to drop "Prev Bal" from this bill; advance still prints.
  const partyAccountPair = trendzoPartyAccountPair({
    previousBalance: 0,
    unusedAdvance,
  });
  const gstSummary = trendzoGstSummary({ gstBreakdown, gstRateBreakdown, taxableAmount });

  if (!settings) {
    return (
      <div
        ref={ref}
        data-invoice-loading="true"
        className="trendzo-pos-thermal-receipt-80mm thermal-receipt thermal-print-80mm thermal-receipt-container"
        style={{ textAlign: "center", padding: "12px" }}
      >
        Loading...
      </div>
    );
  }

  return (
    <div
      ref={ref}
      className="trendzo-pos-thermal-receipt-80mm thermal-receipt thermal-print-80mm thermal-receipt-container"
      data-thermal-paper={thermalPaper}
    >
      {saleReturnsLoading ? <span data-invoice-loading="true" hidden /> : null}
      <div className="tz-header">
        {logoUrl ? <img src={logoUrl} alt="" className="tz-logo" /> : null}
        <div className="tz-company-name">{businessName}</div>
        {address ? <div className="tz-company-meta">{address}</div> : null}
        {mobile || gstNumber ? (
          <div className="tz-header-ids">
            {mobile ? <span>Mobile: {mobile}</span> : null}
            {gstNumber ? <span>GSTIN: {gstNumber}</span> : null}
          </div>
        ) : null}
      </div>

      <div className="tz-sep-dashed" />

      <div className="tz-doc-title">{docTitle}</div>

      <div className="tz-sep-solid" />

      <div className="tz-meta">
        {/* Invoice No + Customer on one row overlapped on 80mm; pair the short Date/Time instead. */}
        <PairRow
          left={<>Invoice No: {billNo}</>}
          right={<>Date: {format(date, "dd/MM/yyyy")}</>}
        />
        <PairRow
          left={partyName ? <>Customer: {partyName}</> : null}
          right={<>Time: {format(date, "hh:mm a")}</>}
        />
        <PairRow
          left={customerPhone?.trim() ? <>Mobile: {customerPhone.trim()}</> : null}
          right={staffLabel ? <>Salesman: {staffLabel}</> : null}
        />
      </div>

      <div className="tz-sep-solid" />

      {showMrp ? (
        // MRP on: no room for five columns beside the name on 80mm, so the name takes its own
        // line and QTY · MRP · RATE · AMT go under it.
        <div className="tz-items tz-items-mrp" data-testid="tz-items-mrp">
          <div className="tz-items-head">
            <span className="tz-items-item-col">ITEM</span>
            <span className="tz-items-qty-col">QTY</span>
            <span className="tz-items-num-col">MRP</span>
            <span className="tz-items-num-col">RATE</span>
            <span className="tz-items-num-col">AMT</span>
          </div>
          {items.map((item) => (
            <div className="tz-items-row tz-items-row-mrp" key={`${item.sr}-${item.particulars}`}>
              <div className="tz-item-name">{formatTrendzoThermalItemLine(item.particulars, item.barcode)}</div>
              <div className="tz-items-figures">
                <span className="tz-items-item-col" />
                <span className="tz-items-qty-col tz-items-num">{item.qty}</span>
                <span className="tz-items-num-col tz-items-num">
                  {Number(item.listMrp) > 0 ? fmtDec(Number(item.listMrp)) : ""}
                </span>
                <span className="tz-items-num-col tz-items-num">{fmtDec(item.rate)}</span>
                <span className="tz-items-num-col tz-items-num">{fmtDec(item.total)}</span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="tz-items">
          <div className="tz-items-head">
            <span className="tz-items-item-col">ITEM</span>
            <span className="tz-items-qty-col">QTY</span>
            <span className="tz-items-num-col">RATE</span>
            <span className="tz-items-num-col">AMT</span>
          </div>
          {items.map((item) => (
            <div className="tz-items-row" key={`${item.sr}-${item.particulars}`}>
              <div className="tz-items-item-col">
                <div className="tz-item-name">
                  {formatTrendzoThermalItemLine(item.particulars, item.barcode)}
                </div>
              </div>
              <span className="tz-items-qty-col tz-items-num">{item.qty}</span>
              <span className="tz-items-num-col tz-items-num">{fmtDec(item.rate)}</span>
              <span className="tz-items-num-col tz-items-num">{fmtDec(item.total)}</span>
            </div>
          ))}
        </div>
      )}

      <div className="tz-sep-dashed" />

      <div className="tz-summary">
        <div className="tz-summary-count">
          Items: {itemCount} &nbsp; Qty: {fmtDec(totalQty)}
        </div>
        <AmountRow label="Subtotal" amount={subTotal} show={subTotal > 0} className="tz-summary-strong" />
        <AmountRow label="Discount" amount={discount} minus />
        <AmountRow label="S/R Adjust" amount={saleReturnAdjust} minus className="tz-summary-strong" />
        <AmountRow label={`Points Redeemed (${fmtPoints(pointsRedeemed)} pts)`} amount={pointsRedemptionValue} show={pointsUsed} />
        <AmountRow label="Round Off" amount={roundOff} show={roundOff !== 0} />
      </div>

      <div className="tz-grand-total">
        <span>GRAND TOTAL</span>
        <span>{fmtMoney(displayGrandTotal)}</span>
      </div>

      {/* One-row GST summary; a blank line when the bill has no GST. */}
      {gstSummary ? (
        <div className="tz-gst-row">
          <span>Taxable {fmtDec(gstSummary.taxable)}</span>
          {gstSummary.igst >= 0.005 ? (
            <span>IGST {fmtDec(gstSummary.igst)}</span>
          ) : (
            <>
              <span>CGST {fmtDec(gstSummary.cgst)}</span>
              <span>SGST {fmtDec(gstSummary.sgst)}</span>
            </>
          )}
          <span>GST {fmtDec(gstSummary.total)}</span>
        </div>
      ) : (
        <div className="tz-gst-row tz-gst-row-blank" aria-hidden="true">
          &nbsp;
        </div>
      )}

      <div className="tz-payment">
        <PairRow
          left={<>Payment: {paymentModeLabel}</>}
          right={<>Paid {fmtMoney(displayPaid)}</>}
        />
        {mixAmountPair ? (
          <PairRow left={mixAmountPair.left} right={mixAmountPair.right} />
        ) : null}
        {partyAccountPair ? (
          <PairRow left={partyAccountPair.left} right={partyAccountPair.right} />
        ) : null}
        <AmountRow label="Balance / Due" amount={balanceDue} show={balanceDue > 0.5} />
        <AmountRow label="Return Amount" amount={shownSettlement.refundCash} />
        <AmountRow label="You Saved" amount={youSaved} show={youSaved > 0} />
        {showPointsBalance ? (
          <div className="tz-points" data-testid="trendzo-points-balance">
            <PairRow left={<>Loyalty Points Balance</>} right={<>{fmtPoints(pointsBalance)} pts</>} />
          </div>
        ) : null}
      </div>

      {saleReturns.length > 0 ? (
        <div className="tz-sr-section" data-testid="tz-sale-return-details">
          <div className="tz-sep-dashed" />
          <div className="tz-sr-title">SALE RETURN DETAILS</div>
          {saleReturns.map((ret, idx) => (
            <div className="tz-sr-return" key={`${ret.returnNumber}-${idx}`}>
              {ret.returnNumber || ret.returnDate ? (
                <PairRow
                  left={ret.returnNumber ? <>S/R No: {ret.returnNumber}</> : null}
                  right={ret.returnDate ? <>{formatReturnDate(ret.returnDate)}</> : null}
                />
              ) : null}
              {ret.items.length > 0 ? (
                <div className="tz-items tz-sr-items">
                  <div className="tz-items-head">
                    <span className="tz-items-item-col">ITEM</span>
                    <span className="tz-items-qty-col">QTY</span>
                    <span className="tz-items-num-col">RATE</span>
                    <span className="tz-items-num-col">AMT</span>
                  </div>
                  {ret.items.map((it, i) => (
                    <div className="tz-items-row" key={`${i}-${it.name}`}>
                      <div className="tz-items-item-col">
                        <div className="tz-item-name">{formatTrendzoThermalItemLine(it.name, it.barcode)}</div>
                      </div>
                      <span className="tz-items-qty-col tz-items-num">{it.qty}</span>
                      <span className="tz-items-num-col tz-items-num">{fmtDec(it.rate)}</span>
                      <span className="tz-items-num-col tz-items-num">{fmtDec(it.total)}</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
          <div className="tz-row-between tz-sr-total">
            <span>Return Amount</span>
            <span>{fmtMoney(saleReturnsTotal)}</span>
          </div>
          {Math.abs(saleReturnsTotal - Number(saleReturnAdjust)) > 0.5 && Number(saleReturnAdjust) > 0.005 ? (
            <div className="tz-row-between tz-sr-adjusted">
              <span>Adjusted in this bill</span>
              <span>{fmtMoney(Number(saleReturnAdjust))}</span>
            </div>
          ) : null}
        </div>
      ) : null}

      {qrCodeUrl && upiId ? (
        <div className="tz-upi-qr">
          <div className="tz-upi-qr-title">SCAN TO PAY</div>
          <img src={qrCodeUrl} alt="UPI QR" className="tz-upi-qr-img" />
          <div className="tz-upi-id">{upiId}</div>
        </div>
      ) : null}

      <div className="tz-invoice-barcode">
        <svg
          ref={invoiceBarcodeRef}
          className="tz-barcode-svg"
          width={180}
          height={28}
          aria-hidden="true"
        />
        <div className="tz-invoice-barcode-no">{billNo}</div>
      </div>

      <div className="tz-sep-dashed" />

      <div className="tz-terms-title">TERMS &amp; CONDITIONS</div>
      <div className="tz-terms-list">
        {termsToPrint.map((term) => (
          <div key={term} className="tz-term">
            • {term}
          </div>
        ))}
      </div>
      {declaration ? (
        <div className="tz-terms-list" style={{ marginTop: 4, whiteSpace: "pre-wrap" }}>
          {declaration}
        </div>
      ) : null}

      <div className="tz-sep-dashed" />

      <div className="tz-footer">
        THANK YOU FOR SHOPPING WITH US
        <div className="tz-footer-sub">Visit Again!</div>
      </div>

      <div className="tz-branding">
        Powered by Ezzy ERP
        <br />
        Smart ERP. Simple Business.
      </div>
    </div>
  );
});

TrendzoPosThermalReceipt80mm.displayName = "TrendzoPosThermalReceipt80mm";
