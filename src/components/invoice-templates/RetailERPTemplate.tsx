import React from "react";
import { resolveInvoiceLineTaxMode } from "@/utils/invoiceGstRateSlabs";
import { numberToWords } from "@/lib/utils";
import { printBillNetAmount } from "@/utils/saleBillFigures";
import { retailErpWhatsAppProductLabel, formatRetailErpInvoiceSize } from "@/utils/retailErpWhatsAppProductLabel";
import { normalizeGstTaxType, type GstTaxType } from "@/utils/gstRegisterUtils";
import {
  gurukrupaInvoiceAccountLines,
  invoiceReceivedToday,
  invoiceThisBillBalance,
  invoiceTotalDue,
} from "@/utils/invoiceAccountDue";
import {
  retailErpDisplayDiscount,
  retailErpLetterpadNoteText,
  retailErpNoteWithCrmPoints,
  retailErpLineDisplayRate,
  retailErpLinePrintPlan,
  roundRetailErpMoney,
} from "@/utils/retailErpInvoicePrint";
import {
  PREPRINTED_LETTERHEAD_LOGO_TOP_GAP,
  preprintedLetterheadLogoBox,
  shouldPrintPreprintedLetterheadLogo,
} from "@/utils/invoicePrintFormat";

interface InvoiceItem {
  sr: number;
  particulars: string;
  /** Short product name only — used by WhatsApp PDF clone (Retail ERP). */
  productNameOnly?: string;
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
  gstPercent?: number;
  discountPercent?: number;
  itemNotes?: string;
}

interface RetailERPTemplateProps {
  businessName: string;
  address: string;
  mobile: string;
  email?: string;
  gstNumber?: string;
  logoUrl?: string;

  invoiceNumber: string;
  invoiceDate: Date;
  invoiceTime?: string;

  customerName: string;
  customerAddress?: string;
  customerMobile?: string;
  customerGSTIN?: string;

  items: InvoiceItem[];

  subtotal: number;
  discount: number;
  saleReturnAdjust?: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
  roundOff: number;
  grandTotal: number;
  /** Sale Return printed in this invoice format: title shown instead of the invoice title. */
  creditNoteTitle?: string;
  /** Full bill. When set, grandTotal is the payable and sale-return is not added back. */
  billNetAmount?: number | null;

  paymentMethod?: string;
  amountPaid?: number;
  balanceDue?: number;
  cashAmount?: number;
  cardAmount?: number;
  upiAmount?: number;
  creditAmount?: number;
  paidAmount?: number;
  previousBalance?: number;
  /** Unused customer advance (Gurukrupa A5 prints this separately from Outstanding). */
  unusedAdvance?: number;
  pointsRedeemedAmount?: number;

  qrCodeUrl?: string;
  upiId?: string;
  bankDetails?: {
    bank_name?: string;
    account_number?: string;
    ifsc_code?: string;
    account_holder?: string;
  };
  declarationText?: string;
  termsConditions?: string[];
  notes?: string;
  /** Sale settings → Customer Points System. */
  crmPointsEnabled?: boolean;
  /** Customer balance after this bill. Omit for walk-in. */
  crmPointsBalance?: number | null;
  /** Points redeemed on this bill. */
  pointsRedeemed?: number;
  otherCharges?: number;

  showHSN?: boolean;
  showBarcode?: boolean;
  showGSTBreakdown?: boolean;
  showBankDetails?: boolean;
  showMRP?: boolean;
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
  format?: "a5-vertical" | "a5-horizontal" | "a4";
  colorScheme?: string;

  customHeaderText?: string;
  customFooterText?: string;
  logoPlacement?: string;
  fontFamily?: string;
  /** Sale settings — e.g. BILL OF SUPPLY, CATERING SERVICE (Real Tast A4). */
  documentTitle?: string;
  /** Inclusive / exclusive / Without GST (Bill of Supply). */
  taxType?: GstTaxType | string;

  salesman?: string;

  enableWholesaleGrouping?: boolean;
  sizeDisplayFormat?: "size/qty" | "size×qty";
  showProductColor?: boolean;
  showProductBrand?: boolean;
  /** Print only the product-name field in Description (strip category/style/brand suffix). */
  hideBrandOnInvoice?: boolean;
  showProductStyle?: boolean;

  stampImageBase64?: string;
  stampPosition?: string;
  stampSize?: string;
  financerDetails?: any;
  instagramLink?: string;
  /**
   * Preprinted only. When true, print `logoUrl` inside the invoice frame,
   * flush with the column table. Default false — physical letterpad stays blank.
   */
  printLogoOnPreprintedLetterhead?: boolean;
  /** Real Tast — Bill of Supply A4 (no size, payment, balance, state code).
   *  Preprinted — same tax layout as standard, but 2in top gap for letterhead (no shop name/logo).
   *  DC — Retail ERP layout without HSN, org/customer GSTIN, or GST tax lines (Delivery Challan).
   *  Zaika — Retail ERP tax invoice without size/barcode/qty/rate columns, balance row, or terms.
   *  Gurukrupa — A5 Retail ERP tax invoice: Sub Total, Discount, S/R Adjust, Bill Total (no Round Off). */
  variant?: "standard" | "real-tast" | "preprinted" | "dc" | "zaika" | "gurukrupa";
}

const B = "1px solid #000";
const B2 = "2px solid #000";

export const RetailERPTemplate: React.FC<RetailERPTemplateProps> = ({
  businessName,
  address,
  mobile,
  email,
  gstNumber,
  logoUrl,
  invoiceNumber,
  invoiceDate,
  invoiceTime,
  customerName,
  customerAddress,
  customerMobile,
  customerGSTIN,
  items,
  subtotal,
  discount,
  saleReturnAdjust = 0,
  taxableAmount,
  cgstAmount,
  sgstAmount,
  igstAmount,
  totalTax,
  roundOff,
  grandTotal,
  creditNoteTitle,
  billNetAmount,
  paymentMethod,
  cashAmount,
  cardAmount,
  upiAmount,
  creditAmount,
  paidAmount = 0,
  previousBalance = 0,
  unusedAdvance = 0,
  pointsRedeemedAmount = 0,
  qrCodeUrl,
  termsConditions = [],
  declarationText,
  notes,
  crmPointsEnabled = false,
  crmPointsBalance,
  pointsRedeemed = 0,
  otherCharges = 0,
  showHSN = true,
  showDiscountOnRate = true,
  showGSTBreakdown = true,
  amountWithDecimal = true,
  amountWithGrouping = true,
  format = "a5-vertical",
  minItemRows = 12,
  salesman,
  customHeaderText,
  documentTitle,
  taxType: taxTypeProp,
  stampImageBase64,
  stampPosition = "bottom-right",
  stampSize = "medium",
  instagramLink,
  variant = "standard",
  hideBrandOnInvoice = false,
  printLogoOnPreprintedLetterhead = false,
}) => {
  const taxType = normalizeGstTaxType(taxTypeProp);
  const isNoGst = taxType === "no_gst";
  const isRealTast = variant === "real-tast";
  const isPreprinted = variant === "preprinted";
  const showPreprintedLetterheadLogo = shouldPrintPreprintedLetterheadLogo({
    isPreprinted,
    enabled: printLogoOnPreprintedLetterhead,
    logoUrl,
  });
  const isDc = variant === "dc";
  const isZaika = variant === "zaika";
  const isGurukrupa = variant === "gurukrupa";
  /** Plain retail-erp Tax Invoice — Prev Bal / Total Due row removed per shop
      request. DC, Zaika, Gurukrupa, preprinted and Real Tast keep their own
      account blocks (Real Tast / Zaika already hide these rows). */
  const isPlainRetailErp = !isDc && !isZaika && !isGurukrupa && !isPreprinted && !isRealTast;
  const isA4 = format === "a4" || isRealTast;
  const isA5Retail = !isA4 && !isRealTast;
  /** A5 letterhead leaf: 2in top gap — keep footer at bottom, 6 default item rows. */
  const isPreprintedA5 = isPreprinted && isA5Retail;
  const isPreprintedAny = isPreprinted;
  const invoiceNoteText = retailErpNoteWithCrmPoints(
    retailErpLetterpadNoteText({
      isPreprinted,
      saleNote: notes,
      declarationText,
    }),
    {
      crmEnabled: crmPointsEnabled,
      pointsBalance: crmPointsBalance,
      pointsRedeemed,
    },
  );
  /** Default SN rows on preprinted — stretch to fill space above totals (no blank gap). */
  const PREPRINTED_DEFAULT_ROWS = isA4 ? 12 : 8;
  /** A5 Retail ERP tax invoice: 8 SN lines — full page with footer (Terms + QR + balances). */
  const A5_RETAIL_SN_ROWS = 8;
  /** Real Tast A4: enough empty SN lines so the bordered sheet fills 297mm (old print). */
  const REAL_TAST_SN_ROWS = 16;
  /** Gurukrupa A5: 9 SN lines. Account amounts stay on two footer rows so the extra strips do not eat the page. */
  const GURUKRUPA_SN_ROWS = 9;
  const a5SnRows = isGurukrupa ? GURUKRUPA_SN_ROWS : A5_RETAIL_SN_ROWS;
  const MAX_ITEMS_PER_PAGE = isA4 ? 20 : isPreprintedA5 ? 10 : isA5Retail ? a5SnRows : 12;
  const TARGET_ROWS = isRealTast
    ? Math.max(items.length, REAL_TAST_SN_ROWS)
    : isPreprintedAny
      ? Math.max(items.length, PREPRINTED_DEFAULT_ROWS)
      : isA4
        ? Math.max(14, minItemRows)
        : a5SnRows;
  const MIN_BLANK_ROWS = isRealTast
    ? REAL_TAST_SN_ROWS
    : isPreprintedAny
      ? PREPRINTED_DEFAULT_ROWS
      : isA5Retail
        ? a5SnRows
        : 2;

  const fmt = (amount: number) => {
    const value = amountWithDecimal ? amount.toFixed(2) : Math.round(amount).toString();
    if (amountWithGrouping) {
      const parts = value.split(".");
      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
      return parts.join(".");
    }
    return value;
  };

  // Split items into pages
  const itemPages: (InvoiceItem | null)[][] = [];
  for (let i = 0; i < items.length; i += MAX_ITEMS_PER_PAGE) {
    const chunk: (InvoiceItem | null)[] = items.slice(i, i + MAX_ITEMS_PER_PAGE);
    itemPages.push(chunk);
  }
  if (itemPages.length > 0) {
    const lastPage = itemPages[itemPages.length - 1];
    const minRows = Math.max(TARGET_ROWS, lastPage.length, MIN_BLANK_ROWS);
    while (lastPage.length < minRows) {
      lastPage.push(null);
      if (lastPage.length >= MAX_ITEMS_PER_PAGE) break;
    }
  }
  if (itemPages.length === 0) {
    const blank: (InvoiceItem | null)[] = Array(TARGET_ROWS).fill(null);
    itemPages.push(blank);
  }

  const totalQty = items.reduce((s, i) => s + i.qty, 0);

  // Retail ERP: list/MRP in Rate, net in Amount.
  // Gurukrupa: cashier unit price in Rate (POS edit unit price must not reprint old sale_price).
  // Real Tast (Bill of Supply): Rate is the billed unit price, so an edited POS
  // price prints as typed instead of the old MRP above it.
  const billedUnitRate = isGurukrupa || isRealTast;
  /** Gurukrupa: list/MRP in Rate + SP (net unit after discount); line total in Amount. */
  const getDisplayBaseRate = (item: InvoiceItem) =>
    isGurukrupa
      ? retailErpLineDisplayRate(item, false)
      : retailErpLineDisplayRate(item, billedUnitRate);
  const displaySubTotal = items.reduce((sum, item) => sum + getDisplayBaseRate(item) * (Number(item.qty) || 0), 0);
  const propRoundOff = Number(roundOff ?? 0);
  const propDiscount = Math.max(0, Number(discount || 0));
  const billNet = printBillNetAmount({ grandTotal, saleReturnAdjust, billNetAmount });
  // Prefer bill discount prop so manual ROUND (M) is not swallowed into Discount.
  const merchandiseNetExcludingRound = billNet - propRoundOff;
  const computedDiscountFromLines = Math.max(0, displaySubTotal - merchandiseNetExcludingRound);
  const displayDiscount = retailErpDisplayDiscount({
    billedUnitRate,
    propDiscount,
    computedFromLines: computedDiscountFromLines,
  });

  // GST breakup first — needed so tax is never mislabeled as Other Charges.
  // Independent of cgst/sgst/igst props: extracts from item.gstPercent on line totals.
  // Must stay empty under Without GST so product tax rates never invent a summary.
  const gstBreakup: Record<number, { hsn: string; taxableValue: number; cgst: number; sgst: number; igst: number }> = {};
  const isInterState = igstAmount > 0;

  // Sale exclusive often stores tax-inclusive line_total (net ≈ Σ lines).
  // POS exclusive stores taxable line_total (net ≈ Σ lines + GST). Pick the match.
  const lineTotalsEmbedGst =
    taxType === "exclusive" &&
    resolveInvoiceLineTaxMode({
      taxType,
      items: items.map((i) => ({ total: Number(i.total || 0), gstPercent: i.gstPercent })),
      grandTotal: billNet,
      discount: propDiscount,
    }) === "inclusive";
  const effectiveLineTaxMode: "inclusive" | "exclusive" =
    taxType === "exclusive" && !lineTotalsEmbedGst ? "exclusive" : "inclusive";

  if (!isNoGst && !isDc) {
    items.forEach((item) => {
      const gstPct = item.gstPercent || 0;
      if (gstPct > 0) {
        const lineTotal = Number(item.total || 0);
        const taxOnItem =
          effectiveLineTaxMode === "exclusive"
            ? (lineTotal * gstPct) / 100
            : (lineTotal * gstPct) / (100 + gstPct);
        const taxableVal =
          effectiveLineTaxMode === "exclusive" ? lineTotal : lineTotal - taxOnItem;
        if (!gstBreakup[gstPct]) {
          gstBreakup[gstPct] = { hsn: item.hsn || "", taxableValue: 0, cgst: 0, sgst: 0, igst: 0 };
        }
        gstBreakup[gstPct].taxableValue += taxableVal;
        if (isInterState) {
          gstBreakup[gstPct].igst += taxOnItem;
        } else {
          gstBreakup[gstPct].cgst += taxOnItem / 2;
          gstBreakup[gstPct].sgst += taxOnItem / 2;
        }
        if (!gstBreakup[gstPct].hsn && item.hsn) gstBreakup[gstPct].hsn = item.hsn;
      }
    });
  }

  const hasGSTData = Object.keys(gstBreakup).length > 0;
  const totalBeforeTax = Object.values(gstBreakup).reduce((s, v) => s + v.taxableValue, 0);
  const breakupCgst = Object.values(gstBreakup).reduce((s, v) => s + v.cgst, 0);
  const breakupSgst = Object.values(gstBreakup).reduce((s, v) => s + v.sgst, 0);
  const breakupIgst = Object.values(gstBreakup).reduce((s, v) => s + v.igst, 0);
  const breakupTaxTotal = breakupCgst + breakupSgst + breakupIgst;

  const propTaxTotal = Math.max(
    0,
    Number(totalTax || 0) ||
      Number(cgstAmount || 0) + Number(sgstAmount || 0) + Number(igstAmount || 0),
  );
  // Rate-column subtotal → bill gap is exclusive GST when lines omit tax (or taxType exclusive).
  const gapBeforeOtherCharges = Math.max(
    0,
    billNet -
      displaySubTotal -
      displayDiscount -
      propRoundOff,
  );
  const residualTaxGap = Math.max(
    0,
    gapBeforeOtherCharges - Math.max(0, Number(otherCharges || 0)),
  );
  // Sale sometimes persists exclusive GST in other_charges when line gst_percent is 0.
  const otherChargesAsGst =
    !isNoGst &&
    !isDc &&
    taxType === "exclusive" &&
    Math.max(0, Number(otherCharges || 0)) > 0.005 &&
    propTaxTotal < 0.005 &&
    breakupTaxTotal < 0.005 &&
    Math.abs(gapBeforeOtherCharges - Number(otherCharges || 0)) <= 0.51
      ? Math.max(0, Number(otherCharges || 0))
      : 0;
  const billLevelTax = Math.max(
    propTaxTotal,
    breakupTaxTotal,
    otherChargesAsGst,
    !isNoGst &&
      !isDc &&
      residualTaxGap > 0.005 &&
      residualTaxGap < displaySubTotal &&
      (taxType === "exclusive" || hasGSTData || propTaxTotal > 0.005)
      ? residualTaxGap
      : 0,
  );

  const explicitOtherCharges = Math.max(0, Number(otherCharges || 0));
  // GST is added on top only when the bill exceeds the Rate-column subtotal by it
  // (or it was stored as other charges). When there is no such gap the tax is
  // already inside the rates (inclusive bill): adding it here forced an equal
  // negative Round Off (Sub Total + GST − GST = Bill Total).
  const gstAddedOnTop = residualTaxGap > 0.5 || otherChargesAsGst > 0.005;
  // GST (inclusive extract or exclusive add-on) must never print as "Other Charges".
  const taxInGrandTotal = gstAddedOnTop ? billLevelTax : 0;
  const derivedOtherCharges = Math.max(
    0,
    billNet -
      displaySubTotal -
      displayDiscount -
      propRoundOff -
      taxInGrandTotal,
  );
  const rawOtherCharges =
    explicitOtherCharges > 0.005
      ? explicitOtherCharges
      : derivedOtherCharges > 0.005
        ? derivedOtherCharges
        : 0;
  // If freight field equals GST (mis-stored or residual), keep it as GST only.
  const otherChargesIsGst =
    billLevelTax > 0.005 && Math.abs(rawOtherCharges - billLevelTax) <= 0.51;
  const displayOtherCharges =
    rawOtherCharges > 0.005 && !otherChargesIsGst ? rawOtherCharges : 0;
  // If round_off was omitted/zeroed in props but net already includes it, recover for print.
  const impliedRoundOff =
    Math.round(
      (billNet -
        displaySubTotal +
        displayDiscount -
        displayOtherCharges -
        taxInGrandTotal) *
        100,
    ) / 100;
  const printRoundOff =
    Math.abs(propRoundOff) >= 0.005
      ? propRoundOff
      : Math.abs(impliedRoundOff) >= 0.005
        ? impliedRoundOff
        : 0;
  const totalsLabel = "Sub Total";
  const totalsValue = displaySubTotal;

  // Printed line amount = display rate × qty − per-line discount − a material
  // bill discount (≥ ₹1). A sub-rupee residual is not smeared across lines:
  // reconciliation dust goes to Round Off; a stored paise discount stays on
  // the Discount row. Page totals sum `lineNetAmounts` — the same figures
  // the amount column prints.
  const getLineGross = (item: InvoiceItem) =>
    getDisplayBaseRate(item) * (Number(item.qty) || 0);
  const linePrint = retailErpLinePrintPlan({
    grosses: items.map(getLineGross),
    lineTotals: items.map((item) => Number(item.total || 0)),
    displayDiscount,
    propDiscount,
    roundOffRowHidden: isGurukrupa || isDc,
  });
  const { lineBillDiscounts, lineNetAmounts, flatDiscountPool, disposition } = linePrint;
  const foldDustIntoRoundOff = disposition === "round-off";
  const discountRowAmount = foldDustIntoRoundOff
    ? Math.max(0, roundRetailErpMoney(displayDiscount - flatDiscountPool))
    : displayDiscount;
  const roundOffRowAmount = foldDustIntoRoundOff
    ? roundRetailErpMoney(printRoundOff - flatDiscountPool)
    : printRoundOff;
  const showDiscountRow = isRealTast
    ? disposition === "discount-row" && discountRowAmount > 0.005
    : isGurukrupa || discountRowAmount > 0.005;
  const showRoundOffRow =
    !isDc &&
    !isGurukrupa &&
    (!isRealTast || (foldDustIntoRoundOff && Math.abs(roundOffRowAmount) >= 0.005));
  const pageLineNetTotal = (pageItems: (InvoiceItem | null)[], pageIndex: number) => {
    const start = pageIndex * MAX_ITEMS_PER_PAGE;
    let sum = 0;
    let seen = 0;
    for (const item of pageItems) {
      if (!item) continue;
      sum += lineNetAmounts[start + seen] ?? Number(item.total || 0);
      seen += 1;
    }
    return sum;
  };
  const invoiceLineNetTotal = lineNetAmounts.reduce((sum, amount) => sum + amount, 0);

  // Payment breakdown (mix / multiple — show amounts applied to the bill).
  // Over-tender (customer change) must not print as Received > Bill / negative Balance.
  const tenderCash = Number(cashAmount) || 0;
  const tenderUpi = Number(upiAmount) || 0;
  const tenderCard = Number(cardAmount) || 0;
  const creditPaidAmt = Number(creditAmount) || 0;
  const billTotal = grandTotal;
  const rawModeTender = tenderCash + tenderUpi + tenderCard;
  let cashPaidAmt = tenderCash;
  let upiPaidAmt = tenderUpi;
  let cardPaidAmt = tenderCard;
  let changeDue = 0;
  if (rawModeTender > billTotal + 0.001) {
    // Peel excess from cash first (same rule as allocateMixPaymentToBill)
    let excess = Math.round((rawModeTender - billTotal) * 100) / 100;
    const peel = (amt: number) => {
      const take = Math.min(amt, excess);
      excess = Math.round((excess - take) * 100) / 100;
      return Math.round((amt - take) * 100) / 100;
    };
    cashPaidAmt = peel(cashPaidAmt);
    cardPaidAmt = peel(cardPaidAmt);
    upiPaidAmt = peel(upiPaidAmt);
    changeDue = Math.round((rawModeTender - billTotal) * 100) / 100;
  }
  const paymentParts: string[] = [];
  if (cashPaidAmt > 0) paymentParts.push(`Cash: ₹${fmt(cashPaidAmt)}`);
  if (upiPaidAmt > 0) paymentParts.push(`UPI: ₹${fmt(upiPaidAmt)}`);
  if (cardPaidAmt > 0) paymentParts.push(`Card: ₹${fmt(cardPaidAmt)}`);
  if (creditPaidAmt > 0) paymentParts.push(`Credit: ₹${fmt(creditPaidAmt)}`);
  const mixAppliedTotal = cashPaidAmt + upiPaidAmt + cardPaidAmt + creditPaidAmt;
  const isMixPayment = String(paymentMethod || "").toLowerCase() === "multiple";
  const mixPaymentDetail =
    isMixPayment && paymentParts.length > 0
      ? `Total ₹${fmt(mixAppliedTotal > 0 ? mixAppliedTotal : grandTotal)} (${paymentParts.join(" | ")})`
      : paymentParts.length > 1
        ? paymentParts.join(" | ")
        : "";
  const gurukrupaTenderLine =
    (paymentParts.length > 0 ? paymentParts.join(" | ") : `Cash: ₹${fmt(0)}`) +
    (changeDue > 0.001 ? ` | Change: ₹${fmt(changeDue)}` : "");

  const settledPaid = Number(paidAmount) || 0;
  // Credit (on-account) is unpaid — Received is cash + UPI + card only.
  const receivedToday = invoiceReceivedToday({
    billTotal,
    tenderApplied: cashPaidAmt + upiPaidAmt + cardPaidAmt,
    paidAmount: settledPaid,
  });
  const currentBalance = invoiceThisBillBalance(billTotal, receivedToday);
  const gurukrupaAccount = isGurukrupa
    ? gurukrupaInvoiceAccountLines({
        previousBalance,
        thisBillBalance: currentBalance,
        unusedAdvance,
      })
    : null;
  const totalDue = gurukrupaAccount
    ? gurukrupaAccount.totalDue
    : invoiceTotalDue(previousBalance, currentBalance);
  const printDueColor = isGurukrupa ? "#000" : undefined;
  const billBalanceColor = printDueColor ?? (currentBalance > 0 ? "#dc2626" : "#16a34a");
  const accountDueColor = printDueColor ?? (totalDue > 0 ? "#dc2626" : "#16a34a");

  const pageW = isA4 ? "210mm" : "148mm";
  const pageH = isA4 ? "297mm" : "210mm";
  const pad = isA4 ? "10mm" : "5mm";
  const letterheadGap = isPreprinted ? "2in" : pad;
  // Preprinted: extra right/bottom inset so border lines stay inside printer safe area
  const preprintedPadX = isPreprintedA5 ? "5.5mm" : isPreprinted ? "8mm" : pad;
  const preprintedPadRight = isPreprintedA5 ? "7mm" : isPreprinted ? "10mm" : pad;
  const preprintedPadBottom = isPreprintedA5 ? "7mm" : isPreprinted ? "8mm" : pad;
  const letterheadLogoBox = preprintedLetterheadLogoBox(letterheadGap);
  /** Logo-on: only a printer-safe top inset — banner lives inside the table frame. */
  const preprintedPadTop = showPreprintedLetterheadLogo
    ? PREPRINTED_LETTERHEAD_LOGO_TOP_GAP
    : letterheadGap;
  // Same typography as standard Retail ERP — only top letterhead gap differs.
  const fsBody = isA4 ? "13px" : "12px";
  const fsHeader = isA4 ? "14px" : "12px";
  const fsHeading = isA4 ? "13px" : "12px";
  const fsTotals = isA4 ? "14px" : "13px";
  const fsGrand = isA4 ? "16px" : "15px";
  const fsFooterMeta = isA4 ? "14px" : "11px";
  const fsFooterBalance = isA4 ? "15px" : "12px";
  const fsNoteLabel = isA4 ? "13px" : "12px";
  const fsNoteBody = isA4 ? "14px" : "13px";
  const fsSrAdjust = isA4 ? "15px" : "14px";
  const titleFs = isA4 ? "16px" : "14px";
  const fsCustName = isA4 ? "15px" : "14px";
  const fsCustDetail = isA4 ? "14px" : "12px";
  const fsInvoiceNo = isA4 ? "15px" : "13px";
  const fsDiscMedium = isA4 ? "11px" : "10px";

  // A5: 8 SN rows (Gurukrupa 10) + QR/balance band — row height uses remaining flex space.
  const ROW_H = isA4 ? "26px" : isA5Retail ? "22px" : "22px";
  const ROW_H_WITH_DISC = isA4 ? "36px" : isA5Retail ? "30px" : "30px";

  // Real Tast: no size or barcode; HSN optional via show_hsn_code setting.
  // Zaika: no size, barcode, qty, or rate (restaurant-style).
  // DC: never show HSN (Delivery Challan style).
  const showHSNCol = showHSN && !isDc;
  const showBarcodeCol = !isRealTast && !isZaika;
  const showSizeCol = !isRealTast && !isZaika && !isGurukrupa;
  const showQtyCol = !isZaika;
  const showRateCol = !isZaika;

  // Column % must sum to ~100% with table-layout:fixed (under-sum caused PDF column drift).
  const cols: { key: string; label: string; width: string; align: "center" | "left" | "right" }[] = [
    {
      key: "sr",
      label: "SN",
      width: isZaika ? "6%" : isRealTast ? "4%" : isA5Retail ? "5%" : "7%",
      align: "center",
    },
    {
      key: "description",
      label: "DESCRIPTION",
      width: isZaika
        ? showHSNCol
          ? "64%"
          : "74%"
        : isRealTast
          ? showHSNCol
            ? "47%"
            : "54%"
          : isA5Retail
            ? showHSNCol
              ? "28%"
              : isGurukrupa
                ? "42%"
                : "35%"
            : showHSNCol
              ? "26%"
              : "33%",
      align: "left",
    },
    ...(showSizeCol ? [{ key: "size", label: "SIZE", width: "6%", align: "center" as const }] : []),
    ...(showBarcodeCol
      ? [{ key: "barcode", label: "BARCODE", width: "13%", align: "center" as const }]
      : []),
  ];
  if (showHSNCol) {
    cols.push({
      key: "hsn",
      label: "HSN",
      width: isZaika ? "10%" : isRealTast ? "10%" : "7%",
      align: "center",
    });
  }
  if (showQtyCol) {
    cols.push({ key: "qty", label: "QTY", width: isRealTast ? "6%" : "6%", align: "center" });
  }
  if (showRateCol) {
    cols.push({
      key: "rate",
      label: "RATE",
      width: isGurukrupa ? "12%" : isRealTast ? (showHSNCol ? "11%" : "12%") : "12%",
      align: "right",
    });
  }
  if (isGurukrupa) {
    cols.push({ key: "salePrice", label: "SP", width: "10%", align: "right" });
  }
  cols.push({
    key: "amount",
    label: "AMOUNT",
    // Absorb remaining width so col % ≈ 100 (was ~88% → PDF column drift).
    width: isZaika
      ? showHSNCol
        ? "20%"
        : "20%"
      : isRealTast
        ? showHSNCol
          ? "12%"
          : "13%"
        : isGurukrupa
          ? "13%"
          : "23%",
    align: "right",
  });

  const cellBase: React.CSSProperties = {
    borderRight: B,
    borderBottom: B,
    padding: isA4 ? "2px 5px" : "2px 3px",
    fontSize: fsBody,
    fontWeight: "bold",
    verticalAlign: "middle",
    lineHeight: "1.25",
    // minHeight only — fixed maxHeight + table height:100% clipped text onto borders in PDF.
    height: ROW_H,
    minHeight: ROW_H,
    overflow: "hidden",
  };

  const stampSizeMap: Record<string, string> = { small: "60px", medium: "90px", large: "120px" };
  const stampDim = stampSizeMap[stampSize] || "90px";
  // A5: larger payment QR; sign column width tracks QR box.
  const qrBoxMm = isA4 ? 28 : 26;
  const qrPadMm = isA4 ? 2 : 1;
  const showPaymentQr = Boolean(qrCodeUrl && !isRealTast);
  const signColWidth = isA5Retail ? (showPaymentQr ? "42%" : "34%") : "40%";
  // taxType gate is independent of hasGSTData — product rates must not resurrect a summary under no_gst.
  // Retail ERP Tax Invoice: GST Amount in totals column; CGST/SGST (or IGST) summary in Note.
  const showGstBreakdown =
    !isRealTast && !isDc && showGSTBreakdown && !isNoGst && (hasGSTData || billLevelTax > 0.005);
  const showGstInTotals = showGstBreakdown;
  const showGstInNote = showGstBreakdown;
  const gstTotalsAmount = billLevelTax;
  const printCgst =
    Number(cgstAmount || 0) > 0.005
      ? Number(cgstAmount)
      : breakupCgst > 0.005
        ? breakupCgst
        : !isInterState && gstTotalsAmount > 0.005
          ? gstTotalsAmount / 2
          : 0;
  const printSgst =
    Number(sgstAmount || 0) > 0.005
      ? Number(sgstAmount)
      : breakupSgst > 0.005
        ? breakupSgst
        : !isInterState && gstTotalsAmount > 0.005
          ? gstTotalsAmount / 2
          : 0;
  const printIgst =
    Number(igstAmount || 0) > 0.005
      ? Number(igstAmount)
      : breakupIgst > 0.005
        ? breakupIgst
        : isInterState && gstTotalsAmount > 0.005
          ? gstTotalsAmount
          : 0;
  const fsGstSummaryLabel = isA4 ? "11px" : "9px";
  const fsGstSummaryBody = isA4 ? "11px" : "9px";
  const fsTermsTitle = isA4 ? (isRealTast ? "14px" : "13px") : "11px";
  const fsTermsBody = isA4 ? (isRealTast ? "13px" : "12px") : "10px";
  // A5 SN: readable row numbers with 8-line grid (Gurukrupa 10).
  const fsSrNo = isRealTast ? fsBody : isA5Retail ? "11px" : "16px";
  const fsSrHeader = isRealTast ? fsHeading : isA5Retail ? "9px" : "14px";
  /** Header type scaled to column width so labels fit fixed % cols (esp. WhatsApp PDF). */
  const headerFontForCol = (key: string): string => {
    if (key === "sr") return fsSrHeader;
    if (key === "size" || key === "qty" || key === "hsn") {
      return isA4 ? "10px" : isA5Retail ? "7.5px" : "9px";
    }
    if (key === "barcode") {
      return isA4 ? "11px" : isA5Retail ? "8px" : "10px";
    }
    if (key === "rate" || key === "amount" || key === "salePrice") {
      return isA4 ? "12px" : isA5Retail ? "9px" : "11px";
    }
    // description
    return isA4 ? "12px" : isA5Retail ? "8.5px" : fsHeading;
  };
  const totalsColWidth = isA4 ? "46%" : "46%";
  const totalsPad = isA4 ? "3px 8px" : "2px 5px";
  const totalsAmountStyle: React.CSSProperties = {
    flexShrink: 0,
    whiteSpace: "nowrap",
    fontVariantNumeric: "tabular-nums",
    textAlign: "right",
    minWidth: "fit-content",
  };
  const totalsLabelStyle: React.CSSProperties = {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    paddingRight: "6px",
  };
  const totalsRowBase: React.CSSProperties = {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "6px",
    borderBottom: B,
    padding: totalsPad,
    boxSizing: "border-box",
    width: "100%",
    color: "#000",
  };

  return (
    <div className="retail-erp-all-pages">
      {itemPages.map((pageItems, pageIndex) => {
        const isLastPage = pageIndex === itemPages.length - 1;
        const pageStartSr = pageIndex * MAX_ITEMS_PER_PAGE;
        let srCounter = 0;

        return (
          <div
            key={pageIndex}
            className="retail-erp-invoice-template bg-white text-black"
            data-invoice-variant={
              isRealTast ? "real-tast" : isPreprinted ? "preprinted" : isDc ? "dc" : undefined
            }
            style={{
              width: pageW,
              ...(isPreprintedAny || isA5Retail || isRealTast
                ? { minHeight: pageH, height: pageH, maxHeight: pageH, overflow: "hidden" }
                : {}),
              // Preprinted + logo: printer-safe top inset; banner sits inside the table frame.
              // Preprinted without logo: 2in blank for physical letterpad paper.
              // A5: tight pad so the page border prints fully inside the sheet.
              paddingTop: isPreprinted ? preprintedPadTop : isA5Retail ? "3mm" : pad,
              paddingRight: isPreprinted ? preprintedPadRight : isA5Retail ? "3mm" : pad,
              paddingBottom: isPreprinted ? preprintedPadBottom : isA5Retail ? "5mm" : pad,
              paddingLeft: isPreprinted ? preprintedPadX : isA5Retail ? "3mm" : pad,
              fontFamily: "Arial, Helvetica, sans-serif",
              fontSize: fsBody,
              boxSizing: "border-box",
              display: "flex",
              flexDirection: "column",
              position: "relative",
              overflow: isPreprintedAny || isA5Retail || isRealTast ? "hidden" : "visible",
            }}
          >
            <div
              className="retail-erp-page-border"
              style={{
                border: isPreprinted ? B : B2,
                outline: isA5Retail && !isPreprinted ? B2 : undefined,
                outlineOffset: isA5Retail ? "-2px" : undefined,
                flex: 1,
                minHeight: 0,
                display: "flex",
                flexDirection: "column",
                overflow: isPreprintedAny || isA5Retail || isRealTast ? "hidden" : "visible",
                justifyContent: "flex-start",
                boxSizing: "border-box",
              }}
            >
            {showPreprintedLetterheadLogo && (
              <img
                data-preprinted-letterhead-logo=""
                className="retail-erp-preprinted-letterhead-logo"
                src={logoUrl}
                alt=""
                style={{
                  display: "block",
                  width: letterheadLogoBox.width,
                  height: letterheadLogoBox.height,
                  objectFit: letterheadLogoBox.objectFit,
                  objectPosition: "center center",
                  flexShrink: 0,
                  printColorAdjust: "exact",
                  WebkitPrintColorAdjust: "exact",
                }}
              />
            )}

              {/* ===== HEADER — Center Aligned (skipped for preprinted letterhead) ===== */}
              {!isPreprinted && (
              <div style={{ borderBottom: B2, padding: isA4 ? "6px 10px 4px" : "3px 6px 2px", textAlign: "center", position: "relative" }}>
                {logoUrl && (
                  <img
                    src={logoUrl}
                    alt="Logo"
                    style={{
                      height: isA4 ? "80px" : "48px",
                      maxWidth: isA4 ? "160px" : "96px",
                      objectFit: "contain",
                      position: "absolute",
                      left: "10px",
                      top: "50%",
                      transform: "translateY(-50%)",
                    }}
                  />
                )}
                <div style={{ fontSize: isA4 ? "26px" : "17px", fontWeight: "900", letterSpacing: "2px", color: "#000" }}>
                  {businessName}
                </div>
                <div style={{ fontSize: isA4 ? "12px" : "9px", marginTop: "2px", lineHeight: 1.5, fontWeight: "600", color: "#111" }}>
                  {address}
                </div>
                <div style={{ fontSize: isA4 ? "12px" : "9px", lineHeight: 1.4, fontWeight: "600", color: "#111" }}>
                  {mobile && `Mob: ${mobile}`}
                  {email && ` | ${email}`}
                </div>
                {gstNumber && !isDc && (
                  <div style={{ fontSize: isA4 ? "12px" : "9px", fontWeight: "bold", color: "#000", marginTop: "1px" }}>GSTIN: {gstNumber}</div>
                )}
                {instagramLink && (
                  <div style={{ fontSize: isA4 ? "13px" : "10px", color: "#000", fontWeight: "bold", marginTop: "2px", display: "flex", alignItems: "center", justifyContent: "center", gap: "4px" }}>
                    <svg width={isA4 ? "14" : "11"} height={isA4 ? "14" : "11"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="2" y="2" width="20" height="20" rx="5" ry="5"/>
                      <circle cx="12" cy="12" r="5"/>
                      <circle cx="17.5" cy="6.5" r="1.5"/>
                    </svg>
                    <span>{instagramLink.replace(/^https?:\/\/(www\.)?instagram\.com\//i, '@').replace(/\/$/, '')}</span>
                  </div>
                )}
                {customHeaderText && (
                  <div style={{ fontSize: isA4 ? "10px" : "8px", color: "#333", marginTop: "1px" }}>{customHeaderText}</div>
                )}
              </div>
              )}

              {/* ===== Document title — letter-pad uses Sale → Invoice document title (blank = hidden) ===== */}
              {(() => {
                const customTitle = documentTitle?.trim() || "";
                const dcTitle =
                  !customTitle || /^TAX\s*INVOICE$/i.test(customTitle)
                    ? "BILL OF SUPPLY"
                    : customTitle;
                const docTitle = creditNoteTitle
                  ? creditNoteTitle
                  : grandTotal < 0
                    ? "CREDIT NOTE"
                    : isPreprinted
                      ? customTitle || null
                      : isDc
                        ? dcTitle
                        : isNoGst
                          ? customTitle || "BILL OF SUPPLY"
                          : isRealTast
                            ? customTitle || "BILL OF SUPPLY"
                            : "TAX INVOICE";
                if (!docTitle) return null;
                const docTitleDisplay =
                  itemPages.length > 1
                    ? `${docTitle}${pageIndex > 0 ? ` (Page ${pageIndex + 1} of ${itemPages.length})` : ""}`
                    : docTitle;
                return (
                  <div
                    style={{
                      textAlign: "center",
                      fontWeight: "bold",
                      fontSize: titleFs,
                      borderBottom: isPreprinted ? B : B2,
                      padding: "1px 0",
                      lineHeight: "1.2",
                      margin: 0,
                      textTransform: "uppercase",
                      letterSpacing: "1px",
                    }}
                  >
                    {docTitleDisplay}
                  </div>
                );
              })()}

              {/* ===== BILL TO + INVOICE INFO — boxed sub-grid ===== */}
              <div style={{ display: "flex", borderBottom: B2, fontSize: fsHeader, lineHeight: 1.3 }}>
                <div style={{ flex: 1, padding: isA4 ? "2px 8px" : "2px 6px", borderRight: B }}>
                  <div style={{ fontWeight: "bold", fontSize: isA4 ? "10px" : "8px" }}>BILL TO:</div>
                  <div style={{ fontWeight: "bold", fontSize: fsCustName }}>{customerName || "Walk-in Customer"}</div>
                  {customerAddress && <div style={{ fontSize: fsCustDetail }}>{customerAddress}</div>}
                  {customerMobile && <div style={{ fontSize: fsCustDetail }}>Ph: {customerMobile}</div>}
                  {!isRealTast && !isDc && customerGSTIN && (
                    <div style={{ fontSize: fsCustDetail }}>GSTIN: {customerGSTIN}</div>
                  )}
                </div>
                <div style={{ width: "40%", padding: "0" }}>
                  <div style={{ display: "flex", borderBottom: B }}>
                    <div style={{ flex: 1, padding: isA4 ? "2px 8px" : "2px 6px", fontWeight: "bold", fontSize: fsInvoiceNo }}>
                      {isRealTast ? "Supply No" : isDc ? "DC No" : "Invoice No"}: {invoiceNumber}
                    </div>
                  </div>
                  <div style={{ display: "flex", borderBottom: B }}>
                    <div style={{ flex: 1, padding: isA4 ? "2px 8px" : "2px 6px", fontSize: fsInvoiceNo, fontWeight: "bold" }}>
                      Date:{" "}
                      {invoiceDate.toLocaleDateString("en-IN", {
                        day: "2-digit",
                        month: "2-digit",
                        year: "numeric",
                      })}
                      {!isRealTast && invoiceTime ? ` ${invoiceTime}` : ""}
                    </div>
                  </div>
                  {gstNumber && !isRealTast && !isDc && (
                    <div style={{ display: "flex", borderBottom: B }}>
                      <div
                        style={{
                          flex: 1,
                          padding: isA4 ? "2px 8px" : "2px 6px",
                          fontSize: fsCustDetail,
                          fontWeight: isPreprinted ? 700 : undefined,
                        }}
                      >
                        {isPreprinted ? (
                          <>
                            <strong>GSTIN: {gstNumber}</strong>
                          </>
                        ) : (
                          <>
                            <strong>State Code:</strong> {gstNumber.substring(0, 2)}
                          </>
                        )}
                      </div>
                    </div>
                  )}
                  {salesman && (
                    <div style={{ display: "flex" }}>
                      <div style={{ flex: 1, padding: isA4 ? "2px 8px" : "2px 6px", fontSize: fsCustDetail }}>
                        <strong>Salesman:</strong> {salesman}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* ===== ITEMS TABLE — grow on A4 Real Tast / A5 / preprinted so footer stays at page bottom ===== */}
              <div
                className={isPreprintedAny || isA5Retail || isRealTast ? "retail-erp-items-grow" : undefined}
                style={
                  isPreprintedAny || isA5Retail || isRealTast
                    ? {
                        flex: 1,
                        minHeight: 0,
                        display: "flex",
                        flexDirection: "column",
                        overflow: "hidden",
                      }
                    : undefined
                }
              >
              <table
                style={{
                  width: "100%",
                  height: isPreprintedAny || isA5Retail ? "100%" : undefined,
                  borderCollapse: "collapse",
                  tableLayout: "fixed",
                  flex: isPreprintedAny || isA5Retail
                    ? "1 1 auto"
                    : isLastPage
                      ? "0 0 auto"
                      : "1 1 auto",
                }}
              >
                <colgroup>
                  {cols.map((c) => (
                    <col key={c.key} style={{ width: c.width }} />
                  ))}
                </colgroup>
                <thead>
                  <tr style={{ height: isA4 ? "22px" : "16px" }}>
                    {cols.map((c, ci) => (
                      <th
                        key={c.key}
                        data-col={c.key}
                        style={{
                          ...cellBase,
                          textAlign: c.align,
                          borderTop: "none",
                          borderBottom: B2,
                          fontWeight: "bold",
                          fontSize: headerFontForCol(c.key),
                          letterSpacing: c.key === "description" || c.key === "barcode" ? "0" : "0.02em",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "clip",
                          padding: isA4 ? "2px 3px" : "1px 2px",
                          backgroundColor: "#333",
                          color: "#fff",
                          borderRight: ci === cols.length - 1 ? "none" : B,
                        }}
                      >
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((item, idx) => {
                    if (item) srCounter++;
                    const srNo = pageStartSr + idx + 1;
                    const itemGlobalIdx = item ? pageStartSr + srCounter - 1 : -1;
                    const lineDisc =
                      itemGlobalIdx >= 0 ? lineBillDiscounts[itemGlobalIdx] ?? 0 : 0;
                    const rowHasDisc = !isGurukrupa && lineDisc > 0.005;
                    const isBlankRow = !item;
                    return (
                      <tr
                        key={idx}
                        style={
                          // Blank rows flex with table height:100% (fixed px heights overflowed onto footer).
                          ((isPreprintedAny || isA5Retail) && isBlankRow)
                            ? { height: "auto" }
                            : { height: rowHasDisc ? ROW_H_WITH_DISC : ROW_H }
                        }
                      >
                        {cols.map((c, ci) => {
                          const isLast = ci === cols.length - 1;
                          const style: React.CSSProperties = {
                            ...cellBase,
                            textAlign: c.align,
                            borderRight: isLast ? "none" : B,
                            ...((isPreprintedAny || isA5Retail) && isBlankRow
                              ? {
                                  height: "auto",
                                  minHeight: ROW_H,
                                  maxHeight: "none",
                                }
                              : {}),
                            ...(isRealTast &&
                            (c.key === "rate" ||
                              c.key === "amount" ||
                              c.key === "salePrice" ||
                              c.key === "qty" ||
                              c.key === "hsn")
                              ? {
                                  padding: isA4 ? "2px 3px" : cellBase.padding,
                                  fontFamily: "ui-monospace, Consolas, Monaco, monospace",
                                  fontVariantNumeric: "tabular-nums",
                                  whiteSpace: "nowrap",
                                }
                              : {}),
                            ...(isRealTast && c.key === "description"
                              ? { padding: isA4 ? "2px 6px" : cellBase.padding }
                              : {}),
                            ...(rowHasDisc && c.key === "amount"
                              ? {
                                  maxHeight: "none",
                                  height: "auto",
                                  minHeight: ROW_H_WITH_DISC,
                                  overflow: "visible",
                                }
                              : {}),
                            ...(c.key === "sr" && !isRealTast
                              ? {
                                  fontSize: fsSrNo,
                                  fontWeight: isA5Retail ? 700 : 900,
                                  overflow: isA5Retail ? "hidden" : "visible",
                                  lineHeight: isA5Retail ? 1.1 : 1.05,
                                  padding: isA4 ? "2px 2px" : isA5Retail ? "0 1px" : "1px 2px",
                                }
                              : {}),
                          };
                          let content: React.ReactNode = "\u00A0";
                          if (c.key === "sr") {
                            content = (
                              <span
                                style={{
                                  fontSize: fsSrNo,
                                  fontWeight: isA5Retail ? 700 : 900,
                                  lineHeight: isA5Retail ? 1.1 : 1.05,
                                  display: "block",
                                  fontVariantNumeric: "tabular-nums",
                                  color: item ? "#000" : "#666",
                                }}
                              >
                                {srNo}
                              </span>
                            );
                          } else if (item) {
                            switch (c.key) {
                              case "description":
                                content = (
                                  <span
                                    className="retail-erp-desc-cell"
                                    style={{
                                      overflow: isRealTast ? "visible" : "hidden",
                                      textOverflow: isRealTast ? "clip" : "ellipsis",
                                      whiteSpace: isRealTast ? "normal" : "nowrap",
                                      display: "block",
                                      lineHeight: 1.2,
                                    }}
                                  >
                                    {/* Screen + browser print: full particulars */}
                                    <span className="retail-erp-desc-full">
                                      {hideBrandOnInvoice
                                        ? retailErpWhatsAppProductLabel(
                                            item.particulars,
                                            item.productNameOnly,
                                          )
                                        : item.particulars}
                                      {item.color && (
                                        <span style={{ fontSize: "9px", marginLeft: "3px" }}>
                                          ({item.color})
                                        </span>
                                      )}
                                      {item.itemNotes ? (
                                        <span
                                          style={{
                                            display: "block",
                                            fontSize: "8px",
                                            color: "#666",
                                            fontStyle: "italic",
                                            whiteSpace: "normal",
                                          }}
                                        >
                                          {item.itemNotes}
                                        </span>
                                      ) : null}
                                    </span>
                                    {/* WhatsApp PDF clone only (shown via wappConnectInvoicePdfCapture) */}
                                    <span
                                      className="retail-erp-desc-wapp-only"
                                      style={{ display: "none" }}
                                      aria-hidden
                                    >
                                      {retailErpWhatsAppProductLabel(
                                        item.particulars,
                                        item.productNameOnly,
                                      )}
                                    </span>
                                  </span>
                                );
                                break;
                              case "size": {
                                const sizeText = formatRetailErpInvoiceSize(item.size);
                                content = sizeText ? (
                                  <span
                                    className="retail-erp-size-cell"
                                    style={{
                                      display: "block",
                                      fontSize: isA4 ? "11px" : isA5Retail ? "9px" : "10px",
                                      fontWeight: 700,
                                      whiteSpace: "nowrap",
                                      overflow: "hidden",
                                      textOverflow: "clip",
                                      lineHeight: 1.15,
                                    }}
                                  >
                                    {sizeText}
                                  </span>
                                ) : (
                                  "\u00A0"
                                );
                                break;
                              }
                              case "barcode":
                                content = (
                                  <span
                                    style={{
                                      display: "block",
                                      fontFamily: "Consolas, Monaco, monospace",
                                      fontSize: isA4 ? "12px" : "10px",
                                      whiteSpace: "nowrap",
                                      letterSpacing: "0.03em",
                                    }}
                                  >
                                    {item.barcode || ""}
                                  </span>
                                );
                                break;
                              case "hsn":
                                content = (
                                  <span
                                    style={
                                      isRealTast
                                        ? {
                                            fontFamily: "ui-monospace, Consolas, Monaco, monospace",
                                            fontSize: isA4 ? "11px" : fsBody,
                                            letterSpacing: "0.02em",
                                            whiteSpace: "nowrap",
                                          }
                                        : undefined
                                    }
                                  >
                                    {item.hsn || ""}
                                  </span>
                                );
                                break;
                              case "qty": content = item.qty; break;
                              case "rate":
                                content = (
                                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", lineHeight: "1.15" }}>
                                    <span>{fmt(getDisplayBaseRate(item))}</span>
                                    {showDiscountOnRate && !isRealTast && !isGurukrupa && (Number(item.discountPercent || 0) > 0) && (
                                      <span style={{ fontSize: isA4 ? "10px" : "8px", color: "#b45309" }}>
                                        -{Number(item.discountPercent).toFixed(0)}%
                                      </span>
                                    )}
                                  </div>
                                );
                                break;
                              case "salePrice": {
                                const netLine =
                                  itemGlobalIdx >= 0
                                    ? lineNetAmounts[itemGlobalIdx] ?? item.total
                                    : item.total;
                                const qtySp = Number(item.qty) || 1;
                                const netUnit =
                                  qtySp > 0
                                    ? netLine / qtySp
                                    : Number(item.rate) || getDisplayBaseRate(item);
                                content = <span>{fmt(netUnit)}</span>;
                                break;
                              }
                              case "gst": content = ""; break;
                              case "amount": {
                                const netAmt =
                                  itemGlobalIdx >= 0
                                    ? lineNetAmounts[itemGlobalIdx] ?? item.total
                                    : item.total;
                                const qty = Number(item.qty) || 1;
                                const perQtyDisc = qty > 0 ? lineDisc / qty : lineDisc;
                                content = (
                                  <div
                                    style={{
                                      display: "flex",
                                      flexDirection: "column",
                                      alignItems: "flex-end",
                                      lineHeight: 1.15,
                                      justifyContent: "center",
                                    }}
                                  >
                                    {!isRealTast && !isGurukrupa && lineDisc > 0.005 && (
                                      <span
                                        style={{
                                          fontSize: fsDiscMedium,
                                          fontWeight: "600",
                                          color: "#9a3412",
                                        }}
                                      >
                                        {qty > 1
                                          ? `Disc -${fmt(perQtyDisc)}×${qty}`
                                          : `Disc -${fmt(lineDisc)}`}
                                      </span>
                                    )}
                                    <span>{fmt(netAmt)}</span>
                                  </div>
                                );
                                break;
                              }
                            }
                          }
                          return <td key={c.key} style={style}>{content}</td>;
                        })}
                      </tr>
                    );
                  })}

                  {/* Totals row */}
                  <tr style={{ borderTop: B2 }}>
                    {isGurukrupa && showQtyCol ? (
                      (() => {
                        const pageLines = pageItems.filter(Boolean) as InvoiceItem[];
                        const pageQty = pageLines.reduce((s, i) => s + (i.qty || 0), 0);
                        const pageRateTot = pageLines.reduce(
                          (s, i) => s + getDisplayBaseRate(i) * (Number(i.qty) || 0),
                          0,
                        );
                        const pageAmtTot = pageLineNetTotal(pageItems, pageIndex);
                        const qtyIdx = Math.max(1, cols.findIndex((c) => c.key === "qty"));
                        const tailCols = cols.slice(qtyIdx);
                        const baseTd = (align: "left" | "center" | "right", last: boolean): React.CSSProperties => ({
                          ...cellBase,
                          fontWeight: "bold",
                          borderTop: B2,
                          fontSize: fsTotals,
                          height: isA4 ? "26px" : "20px",
                          textAlign: align,
                          borderRight: last ? "none" : B,
                          fontVariantNumeric: "tabular-nums",
                        });
                        return (
                          <>
                            <td colSpan={qtyIdx} style={baseTd("left", false)}>
                              {isLastPage
                                ? `Total Qty: ${totalQty}`
                                : `Page ${pageIndex + 1} — Continued...`}
                            </td>
                            {tailCols.map((c, ti) => {
                              const last = ti === tailCols.length - 1;
                              if (c.key === "qty") {
                                return (
                                  <td key={c.key} style={baseTd("center", last)}>
                                    {isLastPage ? totalQty : pageQty}
                                  </td>
                                );
                              }
                              if (c.key === "rate") {
                                return (
                                  <td key={c.key} style={baseTd("right", last)}>
                                    {fmt(isLastPage ? displaySubTotal : pageRateTot)}
                                  </td>
                                );
                              }
                              if (c.key === "salePrice") {
                                return (
                                  <td key={c.key} style={baseTd("right", last)}>
                                    {"\u00A0"}
                                  </td>
                                );
                              }
                              if (c.key === "amount") {
                                return (
                                  <td key={c.key} style={baseTd("right", last)}>
                                    {fmt(isLastPage ? invoiceLineNetTotal : pageAmtTot)}
                                  </td>
                                );
                              }
                              return (
                                <td key={c.key} style={baseTd(c.align, last)}>
                                  {"\u00A0"}
                                </td>
                              );
                            })}
                          </>
                        );
                      })()
                    ) : showQtyCol ? (
                      <>
                    <td
                      colSpan={cols.findIndex(c => c.key === "qty")}
                      style={{ ...cellBase, fontWeight: "bold", borderTop: B2, fontSize: fsTotals, height: isA4 ? "26px" : "20px", textAlign: "left" }}
                    >
                      {isLastPage ? `Total Qty: ${totalQty}` : `Page ${pageIndex + 1} — Continued...`}
                    </td>
                    <td style={{ ...cellBase, fontWeight: "bold", borderTop: B2, fontSize: fsTotals, textAlign: "center" }}>
                      {isLastPage ? totalQty : pageItems.filter(Boolean).reduce((s, i) => s + (i?.qty || 0), 0)}
                    </td>
                    <td
                      colSpan={Math.max(0, cols.length - cols.findIndex(c => c.key === "qty") - 2)}
                      style={{ ...cellBase, fontWeight: "bold", borderTop: B2, fontSize: fsTotals, textAlign: "right" }}
                    >
                      {isLastPage ? "" : "Page Sub"}
                    </td>
                    <td style={{ ...cellBase, fontWeight: "bold", borderRight: "none", borderTop: B2, fontSize: fsTotals, textAlign: "right" }}>
                      {isLastPage ? "" : `₹${fmt(pageLineNetTotal(pageItems, pageIndex))}`}
                    </td>
                      </>
                    ) : (
                      <>
                    <td
                      colSpan={Math.max(1, cols.length - 1)}
                      style={{ ...cellBase, fontWeight: "bold", borderTop: B2, fontSize: fsTotals, height: isA4 ? "26px" : "20px", textAlign: "left" }}
                    >
                      {isLastPage ? "" : `Page ${pageIndex + 1} — Continued...`}
                    </td>
                    <td style={{ ...cellBase, fontWeight: "bold", borderRight: "none", borderTop: B2, fontSize: fsTotals, textAlign: "right" }}>
                      {isLastPage ? "" : `₹${fmt(pageLineNetTotal(pageItems, pageIndex))}`}
                    </td>
                      </>
                    )}
                  </tr>
                </tbody>
              </table>
              </div>

              {/* ===== FOOTER ===== */}
              {isLastPage && (
              <div
                className="retail-erp-footer"
                style={{
                  borderTop: B2,
                  fontSize: fsBody,
                  flexShrink: 0,
                  marginTop: "auto",
                  display: "flex",
                  flexDirection: "column",
                  minHeight: 0,
                }}
              >

                  {/* Note + GST summary (left) + Totals (right) — no Add: CGST/SGST on the right */}
                  <div style={{ display: "flex", borderBottom: B, width: "100%", alignItems: "stretch", boxSizing: "border-box" }}>
                    <div
                      style={{
                        flex: "1 1 auto",
                        minWidth: 0,
                        borderRight: B,
                        minHeight: isA4 ? "78px" : "40px",
                        padding: isA4 ? "6px 10px" : "3px 5px",
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "flex-start",
                        alignItems: "stretch",
                        gap: isA4 ? "4px" : "3px",
                        boxSizing: "border-box",
                      }}
                    >
                      <div>
                        <span
                          style={{
                            fontSize: fsNoteLabel,
                            fontWeight: 800,
                            color: invoiceNoteText ? "#000" : "#6b7280",
                            marginBottom: invoiceNoteText ? (isA4 ? "4px" : "2px") : 0,
                            display: "block",
                          }}
                        >
                          Note:
                        </span>
                        {invoiceNoteText ? (
                          <span
                            style={{
                              fontSize: isPreprinted && !isA4 ? "11px" : fsNoteBody,
                              fontWeight: 700,
                              lineHeight: isPreprinted ? 1.25 : 1.3,
                              color: "#000",
                              whiteSpace: "pre-wrap",
                              wordBreak: "break-word",
                            }}
                          >
                            {invoiceNoteText}
                          </span>
                        ) : null}
                      </div>
                      {showGstInNote && (
                        <div
                          style={{
                            marginTop: "auto",
                            borderTop: B,
                            paddingTop: isA4 ? "4px" : "2px",
                          }}
                        >
                          <div
                            style={{
                              fontSize: fsGstSummaryLabel,
                              fontWeight: 800,
                              textDecoration: "underline",
                              color: "#000",
                              marginBottom: "2px",
                            }}
                          >
                            GST Summary:
                          </div>
                          <div
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: "1px",
                              fontSize: fsGstSummaryBody,
                              fontWeight: 700,
                              color: "#000",
                              lineHeight: 1.25,
                            }}
                          >
                            {totalBeforeTax > 0 && (
                              <div style={{ display: "flex", justifyContent: "space-between", gap: "6px" }}>
                                <span>Before Tax</span>
                                <span style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                                  ₹{fmt(totalBeforeTax)}
                                </span>
                              </div>
                            )}
                            {!isInterState && printCgst > 0 && (
                              <div style={{ display: "flex", justifyContent: "space-between", gap: "6px" }}>
                                <span>CGST</span>
                                <span style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                                  ₹{fmt(printCgst)}
                                </span>
                              </div>
                            )}
                            {!isInterState && printSgst > 0 && (
                              <div style={{ display: "flex", justifyContent: "space-between", gap: "6px" }}>
                                <span>SGST</span>
                                <span style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                                  ₹{fmt(printSgst)}
                                </span>
                              </div>
                            )}
                            {isInterState && printIgst > 0 && (
                              <div style={{ display: "flex", justifyContent: "space-between", gap: "6px" }}>
                                <span>IGST</span>
                                <span style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                                  ₹{fmt(printIgst)}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                    <div
                      style={{
                        width: totalsColWidth,
                        maxWidth: totalsColWidth,
                        minWidth: 0,
                        fontSize: fsTotals,
                        color: "#111",
                        flex: "0 0 auto",
                        boxSizing: "border-box",
                        overflow: "hidden",
                      }}
                    >
                      {!isRealTast && (
                        <div style={{ ...totalsRowBase, fontSize: isA4 ? "14px" : "11px", fontWeight: 900 }}>
                          <span style={totalsLabelStyle}>Sub Total</span>
                          <span style={totalsAmountStyle}>₹{fmt(displaySubTotal)}</span>
                        </div>
                      )}
                      {showDiscountRow && (
                        <div style={{ ...totalsRowBase, fontSize: isA4 ? "14px" : "11px", fontWeight: 900 }}>
                          <span style={totalsLabelStyle}>Discount</span>
                          <span style={totalsAmountStyle}>- ₹{fmt(discountRowAmount)}</span>
                        </div>
                      )}
                      {(isGurukrupa || saleReturnAdjust > 0) && (
                        <div style={{ ...totalsRowBase, fontSize: fsSrAdjust, fontWeight: 900 }}>
                          <span style={{ ...totalsLabelStyle, fontWeight: 900 }}>S/R Adjust</span>
                          <span style={{ ...totalsAmountStyle, fontWeight: 900 }}>- ₹{fmt(saleReturnAdjust)}</span>
                        </div>
                      )}
                      {!isGurukrupa && showGstInTotals && gstTotalsAmount > 0 && (
                        <div style={{ ...totalsRowBase, fontSize: isA4 ? "14px" : "11px", fontWeight: 900 }}>
                          <span style={totalsLabelStyle}>
                            {isInterState ? "IGST Amount" : "GST Amount"}
                            {gstAddedOnTop ? "" : " (Incl.)"}
                          </span>
                          <span style={totalsAmountStyle}>
                            {gstAddedOnTop ? "+ " : ""}₹{fmt(gstTotalsAmount)}
                          </span>
                        </div>
                      )}
                      {!isGurukrupa && displayOtherCharges > 0 && (
                        <div style={{ ...totalsRowBase, fontSize: isA4 ? "14px" : "11px", fontWeight: 900 }}>
                          <span style={totalsLabelStyle}>Other Charges</span>
                          <span style={totalsAmountStyle}>+ ₹{fmt(displayOtherCharges)}</span>
                        </div>
                      )}
                      {/* Round Off hidden on Retail ERP DC and Gurukrupa.
                          Real Tast shows it only when a sub-rupee reconciliation
                          residual was moved off the lines. */}
                      {showRoundOffRow && (
                        <div style={{ ...totalsRowBase, fontSize: isA4 ? "14px" : "11px", fontWeight: 800 }}>
                          <span style={totalsLabelStyle}>Round Off</span>
                          <span style={totalsAmountStyle}>
                            {roundOffRowAmount > 0 ? "+" : ""}
                            {fmt(roundOffRowAmount)}
                          </span>
                        </div>
                      )}
                      <div
                        style={{
                          ...totalsRowBase,
                          borderBottom: "none",
                          padding: isA4 ? (isRealTast ? "4px 8px" : "5px 8px") : "3px 5px",
                          fontWeight: isRealTast ? 600 : 900,
                          fontSize: isA4 ? (isRealTast ? "14px" : "20px") : (isRealTast ? "13px" : "13px"),
                          backgroundColor: "#d1d5db",
                          borderTop: "2px solid #000",
                        }}
                      >
                        <span style={totalsLabelStyle}>{isRealTast ? "Total" : "Bill Total"}</span>
                        <span style={totalsAmountStyle}>₹{fmt(grandTotal)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Amount in Words — hidden on Gurukrupa (space used for 10 SN lines). */}
                  {!isGurukrupa && (
                  <div style={{ borderBottom: B, padding: isA4 ? "4px 8px" : "2px 5px", fontSize: fsFooterMeta, fontWeight: 800, color: "#000", lineHeight: 1.25 }}>
                    <strong>Amount in Words:</strong> {numberToWords(grandTotal)}
                  </div>
                  )}

                  {/* Payment + mix breakdown — hidden on Gurukrupa. */}
                  {paymentMethod && !isRealTast && !isGurukrupa && (
                    <div style={{ borderBottom: B, padding: isA4 ? "4px 8px" : "2px 5px", fontSize: fsFooterMeta, fontWeight: 800, color: "#000", lineHeight: 1.25 }}>
                      <strong>Payment:</strong>{" "}
                      {isMixPayment ? "Mix Payment" : paymentMethod}
                      {mixPaymentDetail ? ` — ${mixPaymentDetail}` : ""}
                      {changeDue > 0.001 ? ` | Change: ₹${fmt(changeDue)}` : ""}
                    </div>
                  )}

                  {/* Balance rows — hidden on Real Tast and Zaika */}
                  {!isRealTast && !isZaika && (
                  isGurukrupa ? (
                    <div style={{ borderBottom: B, fontSize: fsFooterBalance, fontWeight: 900, color: "#000" }}>
                      <div data-gurukrupa-pay-row="received" style={{ display: "flex", borderBottom: B }}>
                        <div style={{ flex: 1, borderRight: B, padding: "2px 4px", textAlign: "center", lineHeight: 1.15 }}>
                          <strong>Received:</strong> ₹{fmt(receivedToday)}
                        </div>
                        <div style={{ flex: 1, borderRight: B, padding: "2px 4px", textAlign: "center", lineHeight: 1.15 }}>
                          {gurukrupaTenderLine}
                        </div>
                        <div style={{ flex: 1, padding: "2px 4px", textAlign: "center", lineHeight: 1.15 }}>
                          <strong>Balance:</strong>{" "}
                          <span style={{ color: billBalanceColor, fontWeight: 900 }}>
                            ₹{fmt(currentBalance)}
                          </span>
                        </div>
                      </div>
                      <div data-gurukrupa-pay-row="account" style={{ display: "flex" }}>
                        <div style={{ flex: 1, borderRight: B, padding: "2px 4px", textAlign: "center", lineHeight: 1.15 }}>
                          <strong>Outstanding:</strong> ₹{fmt(gurukrupaAccount?.outstanding ?? 0)}
                        </div>
                        <div style={{ flex: 1, borderRight: B, padding: "2px 4px", textAlign: "center", lineHeight: 1.15 }}>
                          <strong>Advance:</strong> ₹{fmt(gurukrupaAccount?.advance ?? 0)}
                        </div>
                        <div style={{ flex: 1, padding: "2px 4px", textAlign: "center", lineHeight: 1.15 }}>
                          <strong>Total Due:</strong>{" "}
                          <span style={{ color: accountDueColor, fontWeight: 900 }}>
                            ₹{fmt(totalDue)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : isA5Retail ? (
                    <div style={{ borderBottom: B, fontSize: fsFooterBalance, fontWeight: 900, color: "#000" }}>
                      <div style={{ display: "flex", borderBottom: isPlainRetailErp ? undefined : B }}>
                        <div
                          style={{
                            flex: 1,
                            borderRight: B,
                            padding: "4px 6px",
                            textAlign: "center",
                            lineHeight: 1.25,
                          }}
                        >
                          <strong>Received:</strong> ₹{fmt(receivedToday)}
                        </div>
                        <div style={{ flex: 1, padding: "4px 6px", textAlign: "center", lineHeight: 1.25 }}>
                          <strong>Balance:</strong>{" "}
                          <span style={{ color: billBalanceColor, fontWeight: 900 }}>
                            ₹{fmt(currentBalance)}
                          </span>
                        </div>
                      </div>
                      {!isPlainRetailErp && (
                      <div style={{ display: "flex" }}>
                        <div
                          style={{
                            flex: 1,
                            borderRight: B,
                            padding: "4px 6px",
                            textAlign: "center",
                            lineHeight: 1.25,
                          }}
                        >
                          <strong>Prev Bal:</strong> ₹{fmt(previousBalance)}
                        </div>
                        <div style={{ flex: 1, padding: "4px 6px", textAlign: "center", lineHeight: 1.25 }}>
                          <strong>Total Due:</strong>{" "}
                          <span style={{ color: accountDueColor, fontWeight: 900 }}>
                            ₹{fmt(totalDue)}
                          </span>
                        </div>
                      </div>
                      )}
                    </div>
                  ) : (
                  <div style={{ display: "flex", borderBottom: B }}>
                    <div style={{ flex: 1, borderRight: B, padding: isA4 ? "4px 8px" : "2px 4px", fontSize: fsFooterBalance, fontWeight: 900, color: "#000", lineHeight: 1.2 }}>
                      <strong>Received:</strong> ₹{fmt(receivedToday)}
                    </div>
                    <div style={{ flex: 1, borderRight: isPlainRetailErp ? undefined : B, padding: isA4 ? "4px 8px" : "2px 4px", fontSize: fsFooterBalance, fontWeight: 900, color: "#000", lineHeight: 1.2 }}>
                      <strong>Balance:</strong>{" "}
                      <span style={{ color: billBalanceColor, fontWeight: 900 }}>₹{fmt(currentBalance)}</span>
                    </div>
                    {!isPlainRetailErp && (
                    <div style={{ flex: 1, padding: isA4 ? "4px 8px" : "2px 4px", fontSize: fsFooterBalance, fontWeight: 900, color: "#000", lineHeight: 1.2 }}>
                      <strong>Prev Bal:</strong> ₹{fmt(previousBalance)}
                      {" | "}
                      <strong>Total Due:</strong>{" "}
                      <span style={{ color: accountDueColor, fontWeight: 900 }}>₹{fmt(totalDue)}</span>
                    </div>
                    )}
                  </div>
                  )
                  )}

                  {/* Terms + QR — always pinned in A5 footer (last page); QR must not shift columns */}
                  <div
                    className="retail-erp-terms-qr"
                    style={{
                      display: "flex",
                      alignItems: "stretch",
                      minHeight: isA4
                        ? (showPaymentQr ? "40mm" : isRealTast ? "110px" : "80px")
                        : (showPaymentQr ? `${qrBoxMm + 6}mm` : "44px"),
                      maxHeight: isA5Retail
                        ? (showPaymentQr ? `${qrBoxMm + 8}mm` : "48px")
                        : undefined,
                      overflow: "hidden",
                      position: "relative",
                      flexShrink: 0,
                      boxSizing: "border-box",
                      borderTop: isA5Retail ? B : undefined,
                      // Close the footer box on A5 — outer page border can clip at printer edge.
                      borderBottom: isA5Retail ? B : undefined,
                      marginTop: isA5Retail ? "auto" : undefined,
                    }}
                  >
                    {/* Left — Terms (always reserved on A5) */}
                    <div
                      style={{
                        flex: "1 1 auto",
                        borderRight: B,
                        padding: isA4 ? "4px 8px" : "2px 4px",
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "flex-start",
                        minWidth: 0,
                        overflow: "hidden",
                        boxSizing: "border-box",
                      }}
                    >
                      <div style={{ minWidth: 0, overflow: "hidden" }}>
                        {!isZaika && (
                          <>
                        <strong
                          style={{
                            textDecoration: "underline",
                            fontSize: fsTermsTitle,
                            fontWeight: isRealTast ? 900 : 800,
                            color: "#000",
                          }}
                        >
                          Terms & Conditions:
                        </strong>
                        {termsConditions.length > 0 ? (
                          <ul
                            style={{
                              margin: isA5Retail ? "1px 0 0 12px" : "2px 0 0 14px",
                              padding: 0,
                              listStyleType: "disc",
                              fontSize: fsTermsBody,
                              lineHeight: isA5Retail ? 1.25 : 1.55,
                              fontWeight: isRealTast ? 800 : 600,
                              color: isRealTast ? "#000" : "#111",
                            }}
                          >
                            {(isA5Retail ? termsConditions.slice(0, showPaymentQr ? 3 : 4) : termsConditions).map(
                              (t, i) => (
                                <li key={i}>{t}</li>
                              ),
                            )}
                          </ul>
                        ) : (
                          <div
                            style={{
                              fontSize: fsTermsBody,
                              marginTop: "2px",
                              color: "#444",
                              lineHeight: 1.25,
                            }}
                          >
                            —
                          </div>
                        )}
                          </>
                        )}
                        <div
                          style={{
                            fontSize: isA4 ? (isRealTast ? "11px" : "9px") : "8px",
                            marginTop: "2px",
                            fontWeight: isRealTast ? 800 : 500,
                            color: isRealTast ? "#000" : undefined,
                          }}
                        >
                          E. & O.E.
                        </div>
                      </div>
                    </div>

                    {/* Right — sign / seal (+ optional QR); fixed width so QR never skews Terms */}
                    <div
                      style={{
                        width: signColWidth,
                        maxWidth: signColWidth,
                        flex: `0 0 ${signColWidth}`,
                        padding: isA4 ? "4px 8px" : "2px 3px 2px",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: showPaymentQr ? "flex-start" : "space-between",
                        position: "relative",
                        boxSizing: "border-box",
                        flexShrink: 0,
                        overflow: "hidden",
                        minHeight: 0,
                      }}
                    >
                      {stampImageBase64 && (
                        <img
                          src={stampImageBase64}
                          alt="Stamp"
                          style={{
                            width: stampDim,
                            height: stampDim,
                            objectFit: "contain",
                            position: "absolute",
                            ...(isRealTast
                              ? { top: "8px", right: "8px" }
                              : {
                                  top: "2px",
                                  ...(stampPosition === "bottom-left" ? { left: "4px" } : { right: "4px" }),
                                }),
                            opacity: 0.9,
                            pointerEvents: "none",
                          }}
                        />
                      )}
                      <div
                        style={{
                          textAlign: "center",
                          fontSize: isA4 ? (isRealTast ? "12px" : "10px") : "8px",
                          fontWeight: "bold",
                          marginBottom: isA5Retail ? "1px" : isRealTast ? "2px" : "4px",
                          width: "100%",
                          flexShrink: 0,
                          lineHeight: 1.15,
                        }}
                      >
                        For {businessName}
                      </div>
                      {isRealTast && <div style={{ minHeight: "8px" }} aria-hidden="true" />}
                      {showPaymentQr && (
                        <div
                          className="retail-erp-qr-box"
                          style={{
                            width: `${qrBoxMm}mm`,
                            height: `${qrBoxMm}mm`,
                            maxWidth: "100%",
                            padding: `${qrPadMm}mm`,
                            boxSizing: "border-box",
                            border: B,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            backgroundColor: "#fff",
                            flexShrink: 0,
                            marginTop: "auto",
                            marginLeft: "auto",
                            marginRight: "auto",
                            marginBottom: isA5Retail ? "1px" : 0,
                          }}
                        >
                          <img
                            src={qrCodeUrl}
                            alt="Payment QR"
                            style={{
                              width: "100%",
                              height: "100%",
                              objectFit: "contain",
                              display: "block",
                            }}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Non-last page footer */}
              {!isLastPage && (
                <div className="retail-erp-footer" style={{ borderTop: B2, fontSize: fsBody }}>
                  <div style={{ display: "flex" }}>
                    <div style={{ flex: 1, borderRight: B, padding: "4px 8px" }}>&nbsp;</div>
                    <div style={{ width: "40%", display: "flex", justifyContent: "space-between", alignItems: "center", padding: "4px 8px", fontWeight: "900", fontSize: isA4 ? "14px" : "12px", backgroundColor: "#e5e5e5" }}>
                      <span>Page Total</span>
                      <span>₹{fmt(pageLineNetTotal(pageItems, pageIndex))}</span>
                    </div>
                  </div>
                </div>
              )}

            </div>
          </div>
        );
      })}

      <style>{`
        @media print {
          body { margin: 0; padding: 0; background: #fff; }
          @page { size: ${isA4 ? "210mm 297mm" : "148mm 210mm"}; margin: 0; }
          html, body {
            width: ${pageW} !important;
            ${isPreprintedAny || isA5Retail ? `height: ${pageH} !important; max-height: ${pageH} !important;` : ""}
            margin: 0 !important;
            padding: 0 !important;
            background: #fff !important;
          }
          .retail-erp-all-pages {
            width: ${pageW} !important;
            max-width: ${pageW} !important;
            margin: 0 !important;
          }
          .retail-erp-invoice-template {
            width: ${pageW} !important;
            max-width: ${pageW} !important;
            min-height: ${isPreprintedAny || isA5Retail ? pageH : "auto"} !important;
            height: ${isPreprintedAny || isA5Retail ? pageH : "auto"} !important;
            max-height: ${isPreprintedAny || isA5Retail ? pageH : "none"} !important;
            padding-top: ${isPreprinted ? preprintedPadTop : pad} !important;
            padding-right: ${isPreprinted ? preprintedPadRight : pad} !important;
            padding-bottom: ${isPreprinted ? preprintedPadBottom : isA5Retail ? "5mm" : pad} !important;
            padding-left: ${isPreprinted ? preprintedPadX : pad} !important;
            overflow: ${isPreprintedAny || isA5Retail ? "hidden" : "visible"} !important;
            margin: 0 auto !important;
            box-sizing: border-box !important;
            display: flex !important;
            flex-direction: column !important;
            ${isPreprintedAny || isA5Retail ? "page-break-inside: avoid !important; break-inside: avoid !important;" : ""}
          }
          .retail-erp-page-border {
            border: ${isPreprinted ? "1px solid #000" : "2px solid #000"} !important;
            box-sizing: border-box !important;
            /* Keep bottom edge inside printable area (A5 content is dense). */
            margin-bottom: ${isA5Retail && !isPreprinted ? "0.5mm" : "0"} !important;
          }
          .retail-erp-qr-box {
            max-width: ${isA5Retail ? "26mm" : "28mm"} !important;
            max-height: ${isA5Retail ? "26mm" : "28mm"} !important;
          }
          .retail-erp-terms-qr {
            flex-shrink: 0 !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            border-bottom: ${isA5Retail ? "1px solid #000" : "none"} !important;
          }
          .retail-erp-invoice-template[data-invoice-variant="preprinted"] {
            height: ${pageH} !important;
            max-height: ${pageH} !important;
            overflow: hidden !important;
          }
          .retail-erp-preprinted-letterhead-logo {
            position: static !important;
            display: block !important;
            width: 100% !important;
            height: ${letterheadLogoBox.height} !important;
            object-fit: ${letterheadLogoBox.objectFit} !important;
            object-position: center center !important;
            flex-shrink: 0 !important;
            print-color-adjust: exact !important;
            -webkit-print-color-adjust: exact !important;
          }
          .retail-erp-invoice-template[data-invoice-variant="preprinted"] > div {
            flex: 1 1 auto !important;
            min-height: 0 !important;
            display: flex !important;
            flex-direction: column !important;
          }
          .retail-erp-invoice-template[data-invoice-variant="preprinted"] .retail-erp-items-grow,
          .retail-erp-items-grow {
            flex: 1 1 auto !important;
            min-height: 0 !important;
            display: flex !important;
            flex-direction: column !important;
            overflow: hidden !important;
          }
          .retail-erp-invoice-template[data-invoice-variant="preprinted"] .retail-erp-items-grow > table {
            flex: 1 1 auto !important;
            height: 100% !important;
            width: 100% !important;
          }
          .retail-erp-invoice-template[data-invoice-variant="real-tast"] {
            height: ${pageH} !important;
            min-height: ${pageH} !important;
            max-height: ${pageH} !important;
            overflow: hidden !important;
          }
          .retail-erp-invoice-template[data-invoice-variant="real-tast"] > .retail-erp-page-border {
            flex: 1 1 auto !important;
            min-height: 0 !important;
          }
          .retail-erp-invoice-template[data-invoice-variant="real-tast"] .retail-erp-items-grow {
            flex: 1 1 auto !important;
            overflow: hidden !important;
            min-height: 0 !important;
          }
          .retail-erp-invoice-template[data-invoice-variant="real-tast"] .retail-erp-footer {
            margin-top: auto !important;
          }
          .retail-erp-invoice-template[data-invoice-variant="real-tast"] table {
            table-layout: fixed !important;
            width: 100% !important;
            height: 100% !important;
          }
          .retail-erp-invoice-template td,
          .retail-erp-invoice-template th,
          .retail-erp-invoice-template div {
            border-color: #000 !important;
          }
          .retail-erp-footer {
            page-break-inside: avoid;
            break-inside: avoid;
            flex-shrink: 0 !important;
            margin-top: auto !important;
            overflow: ${isA5Retail && !isPreprinted ? "hidden" : "visible"} !important;
          }
          .retail-erp-qr-box {
            page-break-inside: avoid;
            break-inside: avoid;
          }
          .retail-erp-qr-box img {
            max-width: 100% !important;
            max-height: 100% !important;
            object-fit: contain !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .retail-erp-all-pages .retail-erp-invoice-template:not(:last-child) {
            page-break-after: always;
            break-after: page;
          }
          * {
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
        }
      `}</style>
    </div>
  );
};
