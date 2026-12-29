import { posSaveMark } from "@/lib/posSaveTiming";
import type { Tables } from "@/integrations/supabase/types";
import { ATOMIC_SALE_ID_PLACEHOLDER, isAtomicBillSaveEnabled, saveSaleWithItemsAtomic, saveSaleWithItemsNumbered } from "@/lib/saveSaleAtomic";
import { notifyOwnersOfNewBill } from "@/lib/ownerPush";
import { salesFinanceFields, salesHasFinanceColumn } from "@/utils/salesFinanceColumn";
import { posExchangeVoucherRequestId } from "@/utils/exchangeRefundAfterDelete";
import { billReceiptsOutsideTender } from "@/utils/customerBalanceUtils";
import { useState, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { logError } from "@/lib/errorLogger";
import { isSendRequestNotDelivered, recordBillWhatsAppNotSent, retryStep } from "@/lib/billWhatsAppAutoSend";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useToast } from "@/hooks/use-toast";
import { useCustomerPoints } from "@/hooks/useCustomerPoints";
import { invalidateCustomerPointsRelatedQueries } from "@/utils/customerPointsQueryInvalidation";
import {
  checkBillPointsAvailable,
  notEnoughPointsMessage,
  syncSalePoints,
  type BillPointsDb,
  type PointsDb,
} from "@/lib/data/customerPoints";
import { resolveSaleCrmPointsPrint } from "@/utils/retailErpInvoicePrint";
import type { SaveSaleRuntimeOptions, PosWhatsAppPdfCaptureMeta } from "@/utils/saveSaleRuntimeOptions";
import { isNetworkFailure, offlineSaleBlockReason } from "@/lib/offlinePos/offlinePosCore";
import {
  allocateOfflineSaleNumber,
  enqueueOfflineBill,
  noteNetworkFailure,
  offlineCatalogUsable,
  shouldUseOfflineCatalog,
  type OfflinePosBill,
} from "@/lib/offlinePos/offlinePosStore";
import { posWhatsAppReceiptFigures } from "@/utils/trendzoThermalPayment";
import { useShopName } from "@/hooks/useShopName";
import { useSettings } from "@/hooks/useSettings";
import { filedPeriodForDate, filedPeriodLockMessage, resolveGstFilings } from "@/utils/gstFiling";
import { resolveGstFilingPrefs } from "@/utils/gstReadiness";
import { generateAndUploadInvoicePDF, InvoicePdfData, generateInvoicePdfBase64 } from "@/utils/invoicePdfUploader";
import { uploadWappConnectInvoicePdfFromBase64 } from "@/utils/wappConnectPdfUrl";
import {
  deleteJournalEntryByReference,
  postCustomerRefundVoucherJournal,
  postSaleJournalInBackground,
} from "@/utils/accounting/journalService";
import { isAccountingEngineEnabled } from "@/utils/accounting/isAccountingEngineEnabled";
import {
  applyCreditNoteFifoToSale,
  computeExchangeRefundDue,
  derivePosPaidAndStatus,
  fetchLiveCreditNoteAdjustTotal,
  getAvailableCN,
  normalizeDiscountsAgainstGross,
  normalizeSaleReturnAdjustAgainstBill,
  preSaveInvariants,
  warnSettlementPathMismatch,
} from "@/utils/saleSettlement";
import { planPosUpdateCredit } from "@/utils/posUpdateCreditPlan";
import { applyPosCreditFifo, newPosCreditIdempotencyKey } from "@/utils/applyPosCredit";
import { applyRecomputedSalePaymentState } from "@/utils/recomputeSalePaymentState";
import { posTenderDueAfterAdvance } from "@/utils/posApplyAdvance";
import { ensureCreditNoteForSaleReturn } from "@/utils/ensureCreditNoteForSaleReturn";
import { formatCnApplyError, isSaleReturnConsumedAtBilling } from "@/utils/saleReturnCnBalance";
import { allocateMixPaymentToBill, mixPaymentUnpaidOnBill } from "@/utils/mixPaymentAllocation";
import { splitOverLines } from "@/utils/billDiscountShares";
import {
  assertMixPaymentHasBreakdown,
  MIX_PAYMENT_BREAKDOWN_REQUIRED_MESSAGE,
} from "@/utils/mixPaymentSaveGuard";
import { buildSaleNumberRequest, generateOrgSaleNumber } from "@/utils/saleNumber";
import {
  posBillHasExchangeRefundDue,
  shouldPromoteHoldNumberToPos,
} from "@/utils/posHoldBill";
import {
  insertSaleItemsResilient,
  isStatementTimeoutError,
  saleSaveTimeoutMessage,
} from "@/utils/insertSaleItemsInChunks";
import { isAllDcCart, isMissingDcNumberFunction, type DcCartLine } from "@/utils/dcBill";
import { invalidateAfterSaleSave } from "@/utils/invalidateDashboardQueries";
import type { PosDashboardSaleSeed } from "@/utils/posDashboardSales";
import { istCalendarYmd, saleDateIsoIst, saleRowCalendarYmd } from "@/lib/localDayBounds";
import { billDiscountForPoints, buildSalesInvoiceWhatsAppCaption, mergeShopSocialLinks } from "@/utils/whatsappInvoiceCaption";
import { createCustomerPageLinkForWhatsApp, customerPageBaseDomain } from "@/utils/customerPageLink";
import { ensureFreshSupabaseSession, isJwtExpiredError } from "@/lib/jwtRetry";
import {
  resolvePosCustomerName,
  resolveWhatsAppCustomerName,
} from "@/lib/posBilling/buildSaleData";
import {
  EMPTY_HEADER_ROLLBACK_TOAST,
  evaluateEmptyHeaderRollback,
  softCancelEmptySaleHeader,
} from "@/utils/saleEmptyHeaderRollback";
import { saleItemSalesmanInsertField } from "@/utils/posLineSalesman";
import {
  isWalkInCustomerName,
  linkOrCreateCustomerFromSaleParty,
  linkWalkInCustomerByPhone,
} from "@/utils/salePartyCustomerMaster";
import { salePrintFirmPatch, type PrintFirm } from "@/utils/secondFirm";
import { getInvoiceWhatsAppSettings } from "@/lib/data/invoiceWhatsAppSettings";
import { isWappConnectSendProvider } from "@/constants/whatsappSendProvider";
import { HELD_BILL_GONE_MESSAGE, isRowStillHeld, saveSaleEditWithLines } from "@/lib/data/saveSaleEdit";
import { SALE_REQUEST_ID_KEY, confirmSameSavedBill, createSaleRequestTracker, saleRequestFingerprint } from "@/lib/saleRequestId";
import { isDuplicateReceiptSubmission } from "@/utils/receiptIdempotency";
import { insertVoucherRetryingNumber } from "@/utils/voucherNumberRetry";

type SalesRow = Tables<"sales">;

interface CartItem {
  id: string;
  barcode: string;
  productName: string;
  size: string;
  color?: string;
  quantity: number;
  mrp: number;
  originalMrp?: number | null;
  gstPer: number;
  discountPercent: number;
  discountAmount: number;
  unitCost: number;
  netAmount: number;
  productId: string;
  variantId: string;
  hsnCode?: string;
  itemNotes?: string | null;
  salesman?: string | null;
  /** Bought on a DC (No GST) purchase bill. */
  isDcProduct?: boolean;
}

interface SaleData {
  customerId?: string | null;
  customerName: string;
  customerPhone?: string | null;
  items: CartItem[];
  grossAmount: number;
  discountAmount: number;
  flatDiscountPercent: number;
  flatDiscountAmount: number;
  saleReturnAdjust: number;
  roundOff: number;
  netAmount: number;
  creditApplied?: number;
  /**
   * Set when the cashier billed a walk-in / typed party and the customer was only linked at save
   * (attachSaleCustomerMasterId). The S/R typed on such a bill is the counter's own figure, not
   * that customer's saved credit, so it is stored on the bill as for any walk-in.
   */
  srStoredOnBill?: boolean;
  /**
   * Hold only: exchange returns saved from this bill's S/R window, and their full value. Kept
   * in the held cart so a resumed bill still ties the return to itself (or moves it to the
   * picked customer). Without them the return stayed "Exchange Credit Pending" and, with a
   * customer picked, the S/R was asked of that customer's credit notes and lost.
   */
  sameBillExchangeReturnIds?: string[];
  sameBillReturnGross?: number;
  /**
   * Existing advance booking to consume after save via consumeAdvanceFIFO.
   * Reduces cashier tender only — do not subtract from persisted net_amount
   * and do not add it to paid_amount. Credit is applied after insert via apply_pos_credit.
   */
  advanceApplied?: number;
  refundAmount?: number;
  salesman?: string | null;
  notes?: string | null;
  pointsRedeemedAmount?: number;
  /** Printed CRM balance after this bill. Not written to sales. */
  pointsBalance?: number;
  /** Points redeemed on this bill (count). Not written to sales. */
  pointsRedeemed?: number;
  taxType?: "inclusive" | "exclusive" | "no_gst";
  /** POS "2nd firm" header. Omit when the 2nd firm is off so `print_firm` is never written. */
  printFirm?: PrintFirm;
  /**
   * Optional caller-supplied sale_date (timestamptz ISO, +05:30 shape).
   * When provided (e.g. POS "allow date change" is ON and the cashier picked a
   * date), it overrides the default today-in-IST stamp. Omit to keep the
   * standard behavior. Format must match `saleDateIsoIst()`.
   */
  saleDate?: string;
  /** Cash on Delivery bill (Settings → Sale switch): saved as credit with sales.is_cod. */
  isCod?: boolean;
  /**
   * Print-only financer / EMI block. Not written to `sales`.
   * Frozen onto the WhatsApp PDF snapshot because that capture runs before
   * `sale_financer_details` is inserted and before POS clears the form.
   */
  financerDetails?: {
    financer_name: string;
    loan_number?: string;
    emi_amount?: number;
    tenure?: number;
    down_payment?: number;
    down_payment_mode?: string;
    bank_transfer_amount?: number;
    finance_discount?: number;
  } | null;
  /**
   * Counter shift open when the bill was made (Settings → POS → Counter shifts, SQL 82). Only
   * set while a shift is open, so the column is never sent before the SQL is run. The database
   * copies the counter name from the shift.
   */
  posShiftId?: string | null;
}

/** sales.pos_shift_id for a bill made on an open counter shift; nothing otherwise. */
const posShiftPatch = (saleData: Pick<SaleData, "posShiftId">) =>
  saleData.posShiftId ? { pos_shift_id: saleData.posShiftId } : {};

function isPerLineSalesmanEnabled(orgSettings: unknown): boolean {
  const saleSettings = (orgSettings as { sale_settings?: Record<string, unknown> } | null)
    ?.sale_settings;
  return saleSettings?.pos_per_line_salesman === true;
}

function buildSaleItemInsertRows(
  saleId: string,
  saleData: SaleData,
  perLineSalesman: boolean,
): Record<string, unknown>[] {
  // The bill discount and round off split over the lines' value after line discount, the
  // amounts the bill's GST uses (computePosBillGst). Dividing by the saved gross (MRP before
  // line discounts, plus GST on an Exclusive bill) left the parts short of the bill discount.
  const lineValues = saleData.items.map((item) => item.netAmount);
  const flatParts = splitOverLines(saleData.flatDiscountAmount || 0, lineValues);
  const roundOffParts = splitOverLines(saleData.roundOff || 0, lineValues);
  return saleData.items.map((item, index) => {
    const itemGross = item.netAmount;
    const discountShare = flatParts[index];
    const roundOffShare = roundOffParts[index];
    const netAfterDiscount = itemGross - discountShare + roundOffShare;
    const perQtyNetAmount = item.quantity > 0 ? netAfterDiscount / item.quantity : 0;
    return {
      sale_id: saleId,
      product_id: item.productId,
      variant_id: item.variantId,
      product_name: item.productName,
      size: item.size,
      barcode: item.barcode,
      color: item.color || null,
      quantity: item.quantity,
      unit_price: item.unitCost,
      mrp: item.mrp,
      gst_percent: saleData.taxType === "no_gst" ? 0 : item.gstPer,
      discount_percent: item.discountPercent,
      line_total: item.netAmount,
      hsn_code: item.hsnCode || null,
      discount_share: Math.round(discountShare * 100) / 100,
      round_off_share: Math.round(roundOffShare * 100) / 100,
      net_after_discount: Math.round(netAfterDiscount * 100) / 100,
      per_qty_net_amount: Math.round(perQtyNetAmount * 100) / 100,
      is_dc_item: (item as { isDcProduct?: boolean }).isDcProduct === true,
      item_notes: item.itemNotes || null,
      ...saleItemSalesmanInsertField(item.salesman, perLineSalesman),
    };
  });
}

function buildPosWhatsAppCaptureMeta(
  saleNumber: string,
  saleId: string,
  saleDate: Date,
  saleData: SaleData,
  finalPaymentMethod: string,
  paidAmt: number,
  refundAmt = 0,
  tender?: {
    cashAmount?: number;
    cardAmount?: number;
    upiAmount?: number;
    financeAmount?: number;
  },
): PosWhatsAppPdfCaptureMeta {
  const figures = posWhatsAppReceiptFigures({
    netAmount: saleData.netAmount,
    // Cr-box credit notes are saved into sale_return_adjust too; print them on that line.
    saleReturnAdjust: (saleData.saleReturnAdjust || 0) + (saleData.creditApplied || 0),
    paidAmount: paidAmt,
    refundAmount: refundAmt,
  });
  return {
    saleNumber,
    saleId,
    saleDate,
    snapshot: {
      customerName: saleData.customerName,
      customerPhone: saleData.customerPhone || "",
      customerId: saleData.customerId,
      items: saleData.items.map((item) => ({
        ...item,
        color: item.color ?? "",
        originalMrp: item.originalMrp ?? null,
      })),
      subTotal: saleData.grossAmount,
      discount: saleData.discountAmount + saleData.flatDiscountAmount,
      saleReturnAdjust: figures.saleReturnAdjust,
      grandTotal: figures.grandTotal,
      billNetAmount: saleData.netAmount,
      paymentMethod: finalPaymentMethod,
      paidAmount: figures.paidAmount,
      cashAmount: Math.max(0, Number(tender?.cashAmount) || 0),
      cardAmount: Math.max(0, Number(tender?.cardAmount) || 0),
      upiAmount: Math.max(0, Number(tender?.upiAmount) || 0),
      financeAmount: Math.max(0, Number(tender?.financeAmount) || 0),
      refundCash: figures.refundCash,
      previousBalance: 0,
      roundOff: saleData.roundOff,
      salesman: saleData.salesman || "",
      taxType: saleData.taxType || "inclusive",
      notes: saleData.notes,
      enableMrp: true,
      pointsBalance: saleData.pointsBalance,
      pointsRedeemed: saleData.pointsRedeemed,
      financerDetails: saleData.financerDetails ?? undefined,
    },
  };
}

export const useSaveSale = () => {
  // Warm the memoized column check so the first save does not wait for it.
  void salesHasFinanceColumn(supabase);
  const { user } = useAuth();
  const { currentOrganization } = useOrganization();
  const { toast } = useToast();
  const [isSaving, setIsSaving] = useState(false);
  const savingLockRef = useRef(false); // Synchronous lock to prevent duplicate saves
  // Request id of the bill being saved; kept across a failed attempt so a retry is not a second bill.
  const saleRequestsRef = useRef(createSaleRequestTracker());
  // Save code reads points on/off with isPointsEnabledNow(): the bill may be saved before this
  // screen has the settings row (attachSaleCustomerMasterId waits for it first).
  const { awardPoints, redeemPoints, calculatePoints, ensurePointsSettings, isPointsEnabledNow } = useCustomerPoints();
  const queryClient = useQueryClient();

  const applyPostSaleInvalidation = (
    organizationId: string | undefined,
    runtimeOptions?: SaveSaleRuntimeOptions,
    saleMeta?: {
      saleDate?: string;
      saleNumber?: string;
      saleSnapshot?: PosDashboardSaleSeed | null;
      /** False for a bill that already existed (edit, completed held bill): no new-bill counts. */
      isNewBill?: boolean;
    },
  ) => {
    invalidateAfterSaleSave(queryClient, organizationId, {
      deferDashboardInvalidation: runtimeOptions?.deferDashboardInvalidation,
      saleDate: saleMeta?.saleDate,
      saleNumber: saleMeta?.saleNumber,
      saleSnapshot: saleMeta?.saleSnapshot ?? null,
      isNewBill: saleMeta?.isNewBill,
    });
    // POS held-bills badge and panel (both cached lists): a completed held bill left the red
    // count showing it for up to 5 minutes, since nothing refreshed that list after a sale.
    void queryClient.invalidateQueries({
      queryKey: organizationId ? ["held-bills", organizationId] : ["held-bills"],
    });
  };

  const toPosDashboardSaleSeed = (
    sale: Record<string, unknown>,
    totalQty?: number,
  ): PosDashboardSaleSeed => ({
    id: String(sale.id),
    sale_number: (sale.sale_number as string) || null,
    sale_date: (sale.sale_date as string) || null,
    sale_type: (sale.sale_type as string) || null,
    customer_id: (sale.customer_id as string) || null,
    customer_name: (sale.customer_name as string) || null,
    customer_phone: (sale.customer_phone as string) || null,
    gross_amount: Number(sale.gross_amount || 0),
    discount_amount: Number(sale.discount_amount || 0),
    flat_discount_amount: Number(sale.flat_discount_amount || 0),
    flat_discount_percent: Number(sale.flat_discount_percent || 0),
    sale_return_adjust: Number(sale.sale_return_adjust || 0),
    round_off: Number(sale.round_off || 0),
    net_amount: Number(sale.net_amount || 0),
    payment_method: (sale.payment_method as string) || null,
    payment_status: (sale.payment_status as string) || null,
    paid_amount: Number(sale.paid_amount || 0),
    cash_amount: Number(sale.cash_amount || 0),
    card_amount: Number(sale.card_amount || 0),
    upi_amount: Number(sale.upi_amount || 0),
    refund_amount: Number(sale.refund_amount || 0),
    points_redeemed_amount: Number(sale.points_redeemed_amount || 0),
    salesman: (sale.salesman as string) || null,
    notes: (sale.notes as string) || null,
    tax_type: (sale.tax_type as string) || null,
    created_at: (sale.created_at as string) || null,
    created_by: (sale.created_by as string) || null,
    organization_id: (sale.organization_id as string) || null,
    total_qty: totalQty ?? Number(sale.total_qty || 0),
    is_cancelled: Boolean(sale.is_cancelled),
    status: (sale.status as string) || null,
  });
  const shopName = useShopName();
  // Centralized cached org settings (5 min) — used by save handlers below
  const { data: orgSettings } = useSettings();
  const accountingEngineOn = isAccountingEngineEnabled(orgSettings as { accounting_engine_enabled?: boolean } | null);

  /**
   * Auto-correct FY year in literal formats like "INV/25-26/1" → "INV/26-27/1"
   * so stale settings don't produce wrong-year invoices after April 1.
   */
  const generateInvoiceNumber = async (
    format: string,
    seriesStart?: string,
    kind: 'sale' | 'pos' = 'sale'
  ) => {
    const saleSettings =
      kind === 'pos'
        ? { pos_numbering_format: format, pos_series_start: seriesStart }
        : { invoice_numbering_format: format, invoice_series_start: seriesStart };
    return generateOrgSaleNumber(currentOrganization!.id, saleSettings, kind);
  };

  /**
   * POS bill of only DC items: next DC/YY-YY/N number. Null for a mixed bill, or while the
   * DC numbering SQL is not run yet (the bill then stays in the POS series).
   */
  const allocateDcBillNumber = async (items: readonly DcCartLine[]): Promise<string | null> => {
    if (!isAllDcCart(items)) return null;
    const { data, error } = await supabase.rpc("generate_dc_number_atomic" as never, {
      p_organization_id: currentOrganization!.id,
    } as never);
    if (error) {
      if (isMissingDcNumberFunction(error)) return null;
      throw error;
    }
    return (data as unknown as string) || null;
  };

  const allocatePosSaleNumber = async () => {
    const saleSettings = (orgSettings as any)?.sale_settings as Record<string, any> | null;
    if (saleSettings?.pos_numbering_format) {
      return generateInvoiceNumber(
        saleSettings.pos_numbering_format,
        saleSettings?.pos_series_start,
        "pos",
      );
    }
    if (saleSettings?.pos_series_start) {
      return generateInvoiceNumber(
        saleSettings.pos_series_start,
        saleSettings.pos_series_start,
        "pos",
      );
    }
    const { data: defaultNumber, error: numberError } = await supabase.rpc(
      "generate_pos_number_atomic",
      { p_organization_id: currentOrganization!.id },
    );
    if (numberError) throw numberError;
    return defaultNumber as string;
  };

  const roundMoney = (value: number) => Math.round((Number(value) || 0) * 100) / 100;

  /** Cap line+flat discount to gross (before S/R); toast excess instead of silent drop. */
  const applyDiscountGrossCap = (saleData: SaleData): SaleData => {
    const normalized = normalizeDiscountsAgainstGross({
      grossAmount: saleData.grossAmount,
      discountAmount: saleData.discountAmount || 0,
      flatDiscountAmount: saleData.flatDiscountAmount || 0,
      netAmount: saleData.netAmount,
    });
    if (!normalized.wasCapped) return saleData;
    toast({
      title: "Discount capped to bill",
      description: `Only ₹${normalized.maxApply.toLocaleString("en-IN")} discount can be applied to this bill. ₹${normalized.excess.toLocaleString("en-IN")} was not applied.`,
    });
    return {
      ...saleData,
      discountAmount: normalized.discountAmount,
      flatDiscountAmount: normalized.flatDiscountAmount,
      netAmount: normalized.netAmount,
    };
  };

  /**
   * Cap S/R so persisted net_amount cannot go negative.
   * When Mix settles the excess (cash refund / CN), skip the "future bill" toast —
   * that leftover is intentional same-bill exchange overflow, not silent absorb.
   */
  const applySaleReturnBillCap = (
    saleData: SaleData,
    opts?: { settleExcess?: boolean },
  ): SaleData => {
    const normalized = normalizeSaleReturnAdjustAgainstBill({
      netAmount: saleData.netAmount,
      saleReturnAdjust: saleData.saleReturnAdjust || 0,
    });
    if (!normalized.wasCapped) return saleData;
    if (!opts?.settleExcess) {
      toast({
        title: "S/R adjust capped to bill",
        description: `Only ₹${normalized.maxApply.toLocaleString("en-IN")} of credit can be applied to this bill. ₹${normalized.excess.toLocaleString("en-IN")} remains for a future bill.`,
      });
    }
    return {
      ...saleData,
      netAmount: normalized.netAmount,
      saleReturnAdjust: normalized.saleReturnAdjust,
    };
  };

  const applyBillCaps = (saleData: SaleData, opts?: { settleExcess?: boolean }): SaleData =>
    applySaleReturnBillCap(applyDiscountGrossCap(saleData), opts);

  const getExchangeAmounts = (
    saleData: SaleData,
    refundAmt: number,
    opts?: { issueCreditNote?: boolean },
  ) => {
    const computed = computeExchangeRefundDue({
      netAmount: saleData.netAmount,
      saleReturnAdjust: saleData.saleReturnAdjust || 0,
      explicitRefundAmount: refundAmt,
    });
    const sra = roundMoney(saleData.saleReturnAdjust || 0);
    // CN path: settle excess as credit note (no cash payment voucher).
    if (opts?.issueCreditNote) {
      return {
        isExchangeRefund: false,
        billAmount: computed.billAmount,
        cashRefund: 0,
        roundOffRemainder: 0,
        refundDue: computed.refundDue,
        // Consume applied S/R + excess so leftover pending SR does not double the new CN.
        consumeSrAmount: roundMoney(computed.appliedSr + computed.refundDue),
      };
    }
    const requestedRefund = Math.abs(roundMoney(refundAmt || 0));
    const cashRefund = Math.min(requestedRefund, computed.refundDue);
    const roundOffRemainder = Math.max(0, roundMoney(computed.refundDue - cashRefund));
    return {
      isExchangeRefund: computed.isExchangeRefund && cashRefund > 0.005,
      billAmount: computed.billAmount,
      cashRefund,
      roundOffRemainder,
      refundDue: computed.refundDue,
      // Cash refund of excess must also clear that SR credit (not leave it pending).
      consumeSrAmount: computed.isExchangeRefund
        ? roundMoney(computed.appliedSr + computed.refundDue)
        : sra,
    };
  };

  const writeExchangePaymentVouchers = async (params: {
    saleNumber: string;
    /** Links each voucher to its bill by id (client_request_id); see posExchangeVoucherRequestId. */
    saleId?: string | null;
    customerId: string;
    txnDate: string;
    cashRefund: number;
    roundOffRemainder: number;
    /** Mix Payment Refund Mode selector — default cash. */
    refundMode?: "cash" | "upi" | "bank_transfer";
  }) => {
    const refundMethod =
      params.refundMode === "upi"
        ? "upi"
        : params.refundMode === "bank_transfer"
          ? "bank_transfer"
          : "cash";

    const writePaymentVoucher = async (
      amount: number,
      method: string,
      description: string,
      requestId: string | null,
    ) => {
      if (amount <= 0 || !currentOrganization?.id) return;
      const organizationId = currentOrganization.id;
      // A number another cashier took in the meantime is replaced by a fresh one.
      const { data: inserted, error } = await insertVoucherRetryingNumber(supabase, {
        type: 'payment',
        date: params.txnDate,
        write: (voucherNumber) => supabase
        .from('voucher_entries')
        .insert({
          organization_id: organizationId,
          voucher_number: voucherNumber,
          voucher_type: 'payment',
          voucher_date: params.txnDate,
          reference_type: 'customer',
          reference_id: params.customerId,
          description,
          total_amount: amount,
          payment_method: method,
          ...(requestId ? { client_request_id: requestId } : {}),
        } as any)
        .select('id')
        .single(),
      });
      // An active voucher with this key already exists for the bill (a retry of the same
      // save): the refund is already on the books, so do not write it twice. Only that index
      // means "already saved": any other duplicate error used to be taken for it as well, so a
      // voucher-number clash left the refund unwritten with no message.
      if (error && requestId && isDuplicateReceiptSubmission(error)) return;
      if (error) throw error;
      // Ledger: the return credited the customer; the cash paid back (or the credit written off
      // as round off) uses that credit up: Dr Debtors, Cr Cash/Bank (or Round Off).
      await postCustomerRefundVoucherJournal({
        organizationId: currentOrganization.id,
        voucherId: (inserted as { id?: string } | null)?.id ?? "",
        amount,
        paymentMethod: method,
        date: params.txnDate,
        description,
        client: supabase,
      });
    };

    await writePaymentVoucher(
      params.cashRefund,
      refundMethod,
      `Refund paid for POS exchange ${params.saleNumber}`,
      params.saleId ? posExchangeVoucherRequestId("refund", params.saleId) : null,
    );
    await writePaymentVoucher(
      params.roundOffRemainder,
      "round_off",
      `Round off adjustment for POS exchange ${params.saleNumber}`,
      params.saleId ? posExchangeVoucherRequestId("roundoff", params.saleId) : null,
    );
  };

  const deletePosExchangeVouchersForSaleNumber = async (
    saleNumber: string,
    customerId: string,
    saleId?: string | null,
  ) => {
    if (!currentOrganization?.id || !saleNumber || !customerId) return;
    if (saleId) {
      {
        // Checked: a failed delete would leave the old exchange vouchers next to the new ones.
        const { error } = await (supabase as any)
        .from("voucher_entries")
        .delete()
        .eq("organization_id", currentOrganization.id)
        .eq("voucher_type", "payment")
        .in("client_request_id", [
          posExchangeVoucherRequestId("refund", saleId),
          posExchangeVoucherRequestId("roundoff", saleId),
        ]);
        if (error) throw error;
      }
    }
    {
      // Checked: a failed delete would leave the old exchange vouchers next to the new ones.
      const { error } = await (supabase as any)
      .from("voucher_entries")
      .delete()
      .eq("organization_id", currentOrganization.id)
      .eq("voucher_type", "payment")
      .eq("reference_type", "customer")
      .eq("reference_id", customerId)
      // The text ends with the bill number ("Refund paid for POS exchange INV/12"). A "%" after
      // it also removed the refund vouchers of INV/120 ... INV/129 of the same customer.
      .ilike("description", `%POS exchange ${saleNumber}`);
      if (error) throw error;
    }
    {
      // Checked: a failed delete would leave the old exchange vouchers next to the new ones.
      const { error } = await (supabase as any)
      .from("customer_ledger_entries")
      .delete()
      .eq("organization_id", currentOrganization.id)
      .eq("customer_id", customerId)
      .eq("voucher_type", "PAYMENT")
      .ilike("particulars", `%POS exchange ${saleNumber}%`);
      if (error) throw error;
    }
  };

  const markCreditNoteFullyUsedForSrAdjust = async (cnId: string) => {
    if (!currentOrganization?.id) return;
    const { data: note, error: noteErr } = await supabase
      .from("credit_notes")
      .select("credit_amount, used_amount")
      .eq("id", cnId)
      .eq("organization_id", currentOrganization.id)
      .maybeSingle();
    if (noteErr) throw noteErr;
    if (!note) return;
    const ca = Number((note as { credit_amount?: number }).credit_amount) || 0;
    const { error: usedErr } = await supabase
      .from("credit_notes")
      .update({
        used_amount: ca,
        status: "fully_used",
      } as never)
      .eq("id", cnId)
      .eq("organization_id", currentOrganization.id);
    if (usedErr) throw usedErr;
  };

  /** After POS S/R adjust, shrink CN face value to remaining credit (return − absorbed on bill). */
  const setLinkedCreditNoteAmount = async (cnId: string, newCreditAmount: number) => {
    if (!currentOrganization?.id || newCreditAmount < 0) return;
    const rounded = roundMoney(newCreditAmount);
    const { data: note, error: noteErr } = await supabase
      .from("credit_notes")
      .select("used_amount")
      .eq("id", cnId)
      .eq("organization_id", currentOrganization.id)
      .maybeSingle();
    if (noteErr) throw noteErr;
    const ua = Number((note as { used_amount?: number } | null)?.used_amount) || 0;
    const creditAmount = Math.max(rounded, ua);
    if (creditAmount <= 0.01) {
      await markCreditNoteFullyUsedForSrAdjust(cnId);
      return;
    }
    const { error: amountErr } = await supabase
      .from("credit_notes")
      .update({
        credit_amount: creditAmount,
        status: "active",
      } as never)
      .eq("id", cnId)
      .eq("organization_id", currentOrganization.id);
    if (amountErr) throw amountErr;
  };

  const consumeSaleReturnAdjustments = async (params: {
    customerId: string;
    saleId: string;
    adjustmentAmount: number;
  }) => {
    if (!currentOrganization?.id || !params.customerId || params.adjustmentAmount <= 0) return;

    const { returns: cnPool } = await getAvailableCN(
      supabase,
      params.customerId,
      currentOrganization.id,
      { includeUnlinkedAdjusted: true },
    );
    if (!cnPool.length) {
      throw new Error(
        `Cannot apply sale-return adjust of ₹${roundMoney(params.adjustmentAmount).toLocaleString("en-IN")}: no available credit notes for this customer. Remove the S/R adjust or create/apply a pending return first.`,
      );
    }

    const availableById = new Map(cnPool.map((r) => [r.id, r.available]));

    const { data: pendingSRs } = await supabase
      .from('sale_returns')
      .select(
        'id, net_amount, gross_amount, gst_amount, credit_status, linked_sale_id, credit_available_balance, customer_id, customer_name, organization_id, refund_type, return_date, return_number, original_sale_number, notes, credit_note_id'
      )
      .in(
        'id',
        cnPool.map((r) => r.id),
      )
      .order('return_date', { ascending: true });

    const targetAmount = roundMoney(params.adjustmentAmount);
    const availableSrAmt = (sr: { id: string; credit_status?: string | null; credit_available_balance?: number | null; net_amount?: number | null; linked_sale_id?: string | null }) => {
      if (isSaleReturnConsumedAtBilling(sr)) return 0;
      const fromPool = availableById.get(sr.id);
      if (fromPool != null) return roundMoney(fromPool);
      return roundMoney(
        sr.credit_status === 'partially_adjusted' && sr.credit_available_balance != null
          ? Number(sr.credit_available_balance)
          : Number(sr.net_amount) || 0
      );
    };

    const sortedSRs = [...(pendingSRs || [])].sort((a: any, b: any) => {
      const aAmt = availableSrAmt(a);
      const bAmt = availableSrAmt(b);
      const aExact = Math.abs(aAmt - targetAmount) < 0.01 ? 1 : 0;
      const bExact = Math.abs(bAmt - targetAmount) < 0.01 ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      return 0;
    });

    let remaining = targetAmount;
    for (const sr of sortedSRs) {
      if (remaining <= 0) break;
      const srAmt = availableSrAmt(sr);
      if (srAmt <= 0) continue;

      // Ensure a credit_notes row exists so later Sales/Sale-Return Adjust cannot
      // re-spend this return (used_amount must move with billing absorption).
      const ensuredCnId = await ensureCreditNoteForSaleReturn(supabase, {
        organizationId: currentOrganization.id,
        saleReturnId: sr.id,
        creditNoteIdHint: String((sr as { credit_note_id?: string | null }).credit_note_id || "").trim() || null,
        customerNameFallback: (sr as { customer_name?: string | null }).customer_name || undefined,
        returnNumberFallback: (sr as { return_number?: string | null }).return_number || undefined,
        creditAmountFallback: Number(sr.net_amount) || srAmt,
      });

      // Full consume
      if (remaining >= srAmt - 0.01) {
        const updateRow: Record<string, unknown> = {
          credit_status: 'adjusted',
          linked_sale_id: params.saleId,
          credit_available_balance: 0,
        };
        if (ensuredCnId) updateRow.credit_note_id = ensuredCnId;
        // Checked: an ignored failure left the return with its full credit while this bill had
        // already used it, so the same credit could be spent twice. The caller shows the error.
        const { error: consumeErr } = await supabase.from('sale_returns').update(updateRow as never).eq('id', sr.id);
        if (consumeErr) throw consumeErr;
        if (ensuredCnId) {
          await markCreditNoteFullyUsedForSrAdjust(ensuredCnId);
        }
        remaining = roundMoney(remaining - srAmt);
        continue;
      }

      // Mamta/Vasim reconciliation: allow partial consume by splitting row.
      // Skip physical split for partially_adjusted rows (Adjust CN dialog already
      // tracks remainder in credit_available_balance); reduce available only.
      if (sr.credit_status === 'partially_adjusted') {
        const consumeAmt = roundMoney(remaining);
        const newAvail = roundMoney(srAmt - consumeAmt);
        const { error: partialErr } = await supabase
          .from('sale_returns')
          .update({
            credit_available_balance: newAvail,
            credit_status: newAvail <= 0.01 ? 'adjusted' : 'partially_adjusted',
            linked_sale_id: newAvail <= 0.01 ? params.saleId : (sr as { linked_sale_id?: string | null }).linked_sale_id,
            ...(ensuredCnId ? { credit_note_id: ensuredCnId } : {}),
          })
          .eq('id', sr.id);
        if (partialErr) throw partialErr;
        if (ensuredCnId) {
          if (newAvail <= 0.01) {
            await markCreditNoteFullyUsedForSrAdjust(ensuredCnId);
          } else {
            await setLinkedCreditNoteAmount(ensuredCnId, newAvail);
          }
        }
        remaining = 0;
        break;
      }

      // One return row stays partly used. Do not split a leftover sale_return.
      const consumeAmt = roundMoney(remaining);
      const newAvail = roundMoney(srAmt - consumeAmt);
      const { error: leftoverErr } = await supabase
        .from('sale_returns')
        .update({
          credit_available_balance: newAvail,
          credit_status: newAvail <= 0.01 ? 'adjusted' : 'partially_adjusted',
          linked_sale_id: params.saleId,
          ...(ensuredCnId ? { credit_note_id: ensuredCnId } : {}),
        })
        .eq('id', sr.id);
      if (leftoverErr) throw leftoverErr;
      if (ensuredCnId && newAvail <= 0.01) {
        await markCreditNoteFullyUsedForSrAdjust(ensuredCnId);
      }
      remaining = 0;
      break;
    }

    if (remaining > 0.01) {
      throw new Error(
        `Could only absorb ₹${roundMoney(targetAmount - remaining).toLocaleString("en-IN")} of ₹${targetAmount.toLocaleString("en-IN")} sale-return adjust. Reduce S/R adjust or free credit-note balance first.`,
      );
    }
  };

  /**
   * After the sale row exists with the full net and tender-only paid, apply
   * credit through apply_pos_credit. Awaited. A failure leaves the bill pending.
   */
  const applyPosBillCredit = async (args: {
    customerId: string | null | undefined;
    saleId: string;
    netAmount: number;
    paidAmount: number;
    saleReturnAdjust: number;
    creditApplied: number;
    consumeSrAmount: number;
    idempotencyKey?: string | null;
  }): Promise<{
    creditApplyError: string | null;
    creditIdempotencyKey: string | null;
    creditApplyAmount: number;
  }> => {
    const empty = {
      creditApplyError: null as string | null,
      creditIdempotencyKey: null as string | null,
      creditApplyAmount: 0,
    };
    const requested = roundMoney((args.saleReturnAdjust || 0) + (args.creditApplied || 0));
    const outstanding = roundMoney(Math.max(0, (args.netAmount || 0) - (args.paidAmount || 0)));
    const amount = roundMoney(Math.min(requested, outstanding));
    const excess = roundMoney(Math.max(0, (args.consumeSrAmount || 0) - (args.saleReturnAdjust || 0)));
    if ((amount <= 0.01 && excess <= 0.01) || !args.customerId || !currentOrganization?.id) {
      return empty;
    }
    const key = args.idempotencyKey || newPosCreditIdempotencyKey();
    let creditApplyError: string | null = null;
    if (amount > 0.01) {
      try {
        // Plan Phase 2 step 4: the whole FIFO in one database transaction (all or nothing).
        const fifo = await applyPosCreditFifo(supabase, {
          organizationId: currentOrganization.id,
          saleId: args.saleId,
          customerId: args.customerId,
          amount,
          idempotencyKey: key,
          adjustedBy: user?.id ?? null,
          notes: "POS credit apply",
        });
        if (fifo) {
          posSaveMark("cn_fifo_rpc");
          // SRA can over-settle an advance-paid invoice; restore unused advance bookings.
          try {
            const { releaseExcessAdvanceOnSale } = await import("@/utils/releaseExcessAdvanceSettlement");
            await releaseExcessAdvanceOnSale(currentOrganization.id, args.saleId, supabase);
          } catch (releaseErr) {
            console.warn("POS credit: excess advance release failed", args.saleId, releaseErr);
          }
        } else {
          const { returns: cnPool } = await getAvailableCN(
            supabase,
            args.customerId,
            currentOrganization.id,
            { includeUnlinkedAdjusted: true },
          );
          posSaveMark("cn_pool");
          if (!cnPool.length) {
            throw new Error("No credit note balance available for this customer");
          }
          await applyCreditNoteFifoToSale(supabase, {
            organizationId: currentOrganization.id,
            saleId: args.saleId,
            amount,
            cnPool,
            adjustedBy: user?.id ?? null,
            notes: "POS credit apply",
            idempotencyKey: key,
          });
        }
      } catch (err) {
        creditApplyError = err instanceof Error ? formatCnApplyError(err) : "Could not apply credit to this bill.";
        console.error("POS credit apply failed:", err);
        // The bill is saved Partial while the printed bill shows the S/R; only a toast said so
        // (PRCAME POS/26-27/73, 29 Dec 2026). Keep a record for the error alerts.
        void logError(
          {
            operation: "pos_credit_apply_failed",
            organizationId: currentOrganization.id,
            additionalContext: { sale_id: args.saleId, amount },
          },
          err,
        );
      }
    }
    if (!creditApplyError && excess > 0.01) {
      try {
        await consumeSaleReturnAdjustments({
          customerId: args.customerId,
          saleId: args.saleId,
          adjustmentAmount: excess,
        });
      } catch (err) {
        creditApplyError = err instanceof Error ? err.message : "Could not settle exchange credit.";
        console.error("POS exchange credit consume failed:", err);
      }
    }
    return {
      creditApplyError,
      creditIdempotencyKey: amount > 0.01 ? key : null,
      creditApplyAmount: amount,
    };
  };

  type SavePaymentMethod = 'cash' | 'card' | 'upi' | 'multiple' | 'pay_later';

  const rejectMixWithoutBreakdown = (
    paymentMethod: SavePaymentMethod,
    paymentBreakdown?: {
      cashAmount: number;
      cardAmount: number;
      upiAmount: number;
      bankAmount?: number;
      financeAmount?: number;
      totalPaid: number;
      refundAmount: number;
      issueCreditNote?: boolean;
      refundMode?: "cash" | "upi" | "bank_transfer";
    },
  ): boolean => {
    if (paymentMethod !== "multiple" || paymentBreakdown) {
      return false;
    }
    savingLockRef.current = false;
    toast({
      title: "Mix Payment Required",
      description: MIX_PAYMENT_BREAKDOWN_REQUIRED_MESSAGE,
      variant: "destructive",
    });
    return true;
  };

  const resolveSalePaymentFields = (
    saleData: SaleData,
    paymentMethod: SavePaymentMethod,
    paymentBreakdown?: {
      cashAmount: number;
      cardAmount: number;
      upiAmount: number;
      bankAmount?: number;
      financeAmount?: number;
      totalPaid: number;
      refundAmount: number;
      issueCreditNote?: boolean;
      refundMode?: "cash" | "upi" | "bank_transfer";
    },
    options?: {
      existingPaidAmount?: number;
      existingPaymentStatus?: string;
      isUpdate?: boolean;
      /** Edit only: receipts on the bill that are not counter tender (see billReceiptsOutsideTender). */
      receiptsOutsideTender?: { laterDay: number; advance: number };
    },
  ) => {
    assertMixPaymentHasBreakdown(paymentMethod, paymentBreakdown);

    let cashAmt = 0;
    let cardAmt = 0;
    let upiAmt = 0;
    let paidAmt = 0;
    let refundAmt = Math.abs(roundMoney(saleData.refundAmount || 0));
    let financeAmt = 0;
    let finalPaymentMethod: string = paymentMethod;
    const payableBeforeAdvance = Math.max(
      0,
      roundMoney(
        (saleData.netAmount || 0) -
          (saleData.saleReturnAdjust || 0) -
          (saleData.creditApplied || 0),
      ),
    );
    const tenderDue = posTenderDueAfterAdvance(
      payableBeforeAdvance,
      saleData.advanceApplied || 0,
    );

    if (paymentBreakdown) {
      // Mix Payment may include cash tender above the bill (change). Persist only
      // amounts applied to the bill — storing tender (e.g. ₹8000 on a ₹4500 bill)
      // inflated POS Dashboard Cash / cash tally while Paid stayed capped at net.
      // Tender due excludes advance (consumed after save); Mix UI uses the same figure.
      const applied = allocateMixPaymentToBill({
        billAmount: tenderDue,
        cashAmount: paymentBreakdown.cashAmount,
        cardAmount: paymentBreakdown.cardAmount,
        upiAmount: paymentBreakdown.upiAmount,
        bankAmount: paymentBreakdown.bankAmount,
        financeAmount: paymentBreakdown.financeAmount,
      });
      cashAmt = applied.cash;
      cardAmt = applied.card;
      upiAmt = applied.upi;
      paidAmt = applied.totalApplied;
      // Finance sits inside card_amount; keep it apart for the bill (display only).
      financeAmt = Math.min(applied.card, Math.max(0, Number(paymentBreakdown.financeAmount) || 0));
      refundAmt = Math.abs(roundMoney(paymentBreakdown.refundAmount || 0));
      finalPaymentMethod = 'multiple';
    } else if (options?.isUpdate) {
      if (paymentMethod === 'pay_later') {
        paidAmt = options.existingPaidAmount || 0;
      } else if (
        (options.existingPaidAmount || 0) === 0 ||
        options.existingPaymentStatus === 'completed'
      ) {
        paidAmt = tenderDue;
        // Money already taken on a later receipt is not counter cash on the bill's day.
        const tender = Math.max(0, roundMoney(paidAmt - (options.receiptsOutsideTender?.laterDay || 0)));
        if (paymentMethod === 'cash') cashAmt = tender;
        else if (paymentMethod === 'card') cardAmt = tender;
        else if (paymentMethod === 'upi') upiAmt = tender;
      } else {
        paidAmt = options.existingPaidAmount || 0;
        // paid_amount already holds later receipts and advance; only the rest was counter tender.
        const outside = (options.receiptsOutsideTender?.laterDay || 0) + (options.receiptsOutsideTender?.advance || 0);
        const tender = Math.max(0, roundMoney(paidAmt - outside));
        if (paymentMethod === 'cash') cashAmt = tender;
        else if (paymentMethod === 'card') cardAmt = tender;
        else if (paymentMethod === 'upi') upiAmt = tender;
      }
    } else {
      paidAmt = paymentMethod === 'pay_later' ? 0 : tenderDue;
      if (paymentMethod === 'cash') cashAmt = tenderDue;
      else if (paymentMethod === 'card') cardAmt = tenderDue;
      else if (paymentMethod === 'upi') upiAmt = tenderDue;
    }

    const exchange = getExchangeAmounts(saleData, refundAmt, {
      issueCreditNote: !!paymentBreakdown?.issueCreditNote,
    });
    if (exchange.isExchangeRefund) {
      // Refund is money out. Tender paid stays 0; the bill net stays the full bill.
      paidAmt = 0;
      cashAmt = 0;
      cardAmt = 0;
      upiAmt = 0;
      refundAmt = exchange.cashRefund;
    } else if (paymentBreakdown?.issueCreditNote) {
      refundAmt = 0;
    }

    const cashReceived = paidAmt;
    const legacyStatus =
      paidAmt >= saleData.netAmount
        ? 'completed'
        : paidAmt > 0
          ? 'partial'
          : paymentMethod === 'pay_later'
            ? 'pending'
            : 'pending';

    const { paidAmount, paymentStatus } = derivePosPaidAndStatus({
      netAmount: saleData.netAmount,
      // Credit is not on the row until apply_pos_credit succeeds. Status stays
      // pending so a failed apply leaves a visible balance.
      saleReturnAdjust: 0,
      cashReceived,
      advanceApplied: 0,
      cnApplied: 0,
      pointsRedeemedAmount: saleData.pointsRedeemedAmount || 0,
      paymentMethod,
    });

    warnSettlementPathMismatch(
      options?.isUpdate ? 'useSaveSale.updateSale' : 'useSaveSale.saveSale',
      legacyStatus,
      paymentStatus,
    );

    return {
      cashAmt,
      cardAmt,
      upiAmt,
      financeAmt,
      paidAmt: paidAmount,
      refundAmt,
      payStatus: paymentStatus,
      finalPaymentMethod,
      isExchangeRefund: exchange.isExchangeRefund,
      exchange,
      consumeSrAmount: exchange.consumeSrAmount,
    };
  };

  /**
   * Typed POS name/mobile becomes a Customer Master row before the bill is stored. With customer
   * points on, a walk-in bill with a full mobile goes on that mobile's customer, so it earns points.
   */
  async function attachSaleCustomerMasterId(
    saleData: SaleData,
    organizationId: string,
  ): Promise<SaleData> {
    // POS opened and billed at once on a slow line: wait for the shop's points setting, or a
    // walk-in mobile stays walk-in and the bill earns nothing.
    await ensurePointsSettings();
    if (saleData.customerId) return saleData;
    try {
      if (isPointsEnabledNow() && isWalkInCustomerName(saleData.customerName)) {
        const linked = await linkWalkInCustomerByPhone(supabase, {
          organizationId,
          customerPhone: saleData.customerPhone,
        });
        if (!linked) return saleData;
        return {
          ...saleData,
          customerId: linked.id,
          customerName: linked.name ?? saleData.customerName,
          srStoredOnBill: true,
        };
      }
      const customerId = await linkOrCreateCustomerFromSaleParty(supabase, {
        organizationId,
        customerName: saleData.customerName,
        customerPhone: saleData.customerPhone,
      });
      if (!customerId) return saleData;
      return { ...saleData, customerId, srStoredOnBill: true };
    } catch (err) {
      console.error("Could not add the POS customer to Customer Master:", err);
      return saleData;
    }
  }

  /**
   * WhatsApp Retail ERP reads pointsBalance off this object. A typed name/phone
   * has no balance until the customer row is linked, so fill it here — before
   * points are awarded — or the PDF Note stays empty.
   */
  async function attachMissingCrmPointsPrint(
    saleData: SaleData,
    paymentMethod: string,
  ): Promise<SaleData> {
    if (!currentOrganization?.id) return saleData;
    if (typeof saleData.pointsBalance === "number" && Number.isFinite(saleData.pointsBalance)) {
      return saleData;
    }
    if (!isPointsEnabledNow() || !saleData.customerId) return saleData;
    try {
      const { data, error } = await supabase
        .from("customers")
        .select("points_balance")
        .eq("id", saleData.customerId)
        .eq("organization_id", currentOrganization.id)
        .maybeSingle();
      if (error) {
        console.error("CRM points balance read failed:", error);
      }
      const balanceBefore = error ? 0 : Number(data?.points_balance) || 0;
      const redeemedOnBill =
        (saleData.pointsRedeemedAmount || 0) > 0.005 || (saleData.pointsRedeemed || 0) > 0;
      const snap = resolveSaleCrmPointsPrint({
        crmEnabled: true,
        customerId: saleData.customerId,
        balanceBefore,
        pointsToRedeem: saleData.pointsRedeemed,
        pointsEarned: calculatePoints(saleData.netAmount, billDiscountForPoints(saleData.items, saleData.flatDiscountAmount)),
        suppressEarn: paymentMethod === "pay_later" || redeemedOnBill,
      });
      if (typeof snap.pointsBalance !== "number") return saleData;
      return {
        ...saleData,
        pointsBalance: snap.pointsBalance,
        pointsRedeemed: snap.pointsRedeemed,
      };
    } catch (err) {
      console.error("CRM points print snapshot failed:", err);
      return saleData;
    }
  }

  /**
   * Offline billing: save a paid POS bill on this computer with the counter's
   * OFL number. It is sent through saveSale (presetSaleNumber) once online.
   */
  const saveSaleOffline = (
    saleData: SaleData,
    paymentMethod: SavePaymentMethod,
    paymentBreakdown?: Parameters<typeof resolveSalePaymentFields>[2],
  ) => {
    savingLockRef.current = false;
    const orgId = currentOrganization!.id;
    const blockReason = offlineSaleBlockReason({
      saleType: "pos",
      paymentMethod,
      netAmount: saleData.netAmount,
      saleReturnAdjust: saleData.saleReturnAdjust,
      creditApplied: saleData.creditApplied,
      advanceApplied: saleData.advanceApplied,
      refundAmount: saleData.refundAmount,
      pointsRedeemed: saleData.pointsRedeemed,
      pointsRedeemedAmount: saleData.pointsRedeemedAmount,
      hasFinancer: !!saleData.financerDetails?.financer_name,
      breakdown: paymentBreakdown,
    });
    if (blockReason) {
      toast({
        title: "No internet — bill not saved",
        description: `${blockReason} Save it as a cash, UPI or card bill, or wait for the internet.`,
        variant: "destructive",
      });
      return null;
    }

    let fields: ReturnType<typeof resolveSalePaymentFields>;
    try {
      fields = resolveSalePaymentFields(saleData, paymentMethod, paymentBreakdown);
    } catch (err) {
      toast({
        title: "Cannot save sale",
        description: err instanceof Error ? err.message : "Validation failed",
        variant: "destructive",
      });
      return null;
    }

    const saleDate = saleData.saleDate || saleDateIsoIst();
    const saleNumber = allocateOfflineSaleNumber(orgId);
    const localId = crypto.randomUUID();
    const stored = JSON.parse(JSON.stringify({ ...saleData, saleDate })) as OfflinePosBill["saleData"];
    const queued = enqueueOfflineBill({
      localId,
      organizationId: orgId,
      saleNumber,
      createdAt: Date.now(),
      saleDate,
      netAmount: Number(saleData.netAmount) || 0,
      customerName: resolvePosCustomerName(saleData.customerName),
      paymentMethod: paymentMethod as OfflinePosBill["paymentMethod"],
      paymentBreakdown: paymentBreakdown ? JSON.parse(JSON.stringify(paymentBreakdown)) : undefined,
      saleData: stored,
      attempts: 0,
      lastError: null,
    });
    if (!queued) {
      toast({
        title: "Bill not saved",
        description: "This computer's storage is full, so the offline bill could not be kept.",
        variant: "destructive",
      });
      return null;
    }

    toast({
      title: `Saved offline as ${saleNumber}`,
      description: "It will be sent automatically when the internet is back.",
    });

    return {
      id: `offline-${localId}`,
      offline: true as const,
      sale_number: saleNumber,
      sale_type: "pos",
      sale_date: saleDate,
      customer_id: saleData.customerId || null,
      customer_name: resolvePosCustomerName(saleData.customerName),
      customer_phone: saleData.customerPhone || null,
      gross_amount: saleData.grossAmount,
      discount_amount: saleData.discountAmount,
      net_amount: saleData.netAmount,
      round_off: saleData.roundOff,
      payment_method: fields.finalPaymentMethod,
      payment_status: fields.payStatus,
      paid_amount: fields.paidAmt,
      cash_amount: fields.cashAmt,
      card_amount: fields.cardAmt,
      upi_amount: fields.upiAmt,
      finance_amount: 0,
      refund_amount: 0,
      salesman: saleData.salesman || null,
      notes: saleData.notes || null,
      tax_type: saleData.taxType || "inclusive",
      organization_id: orgId,
      pointsAwarded: 0,
      pointsBalance: saleData.pointsBalance,
      pointsRedeemed: saleData.pointsRedeemed,
    } as any;
  };

  /**
   * Loyalty points of a bill that has just been saved as a real bill: earn on its amount, and
   * take off the points the customer used on it. Returns the points earned (0 when none).
   *
   * One place for a new bill and for a held bill completed later: completing a held bill used to
   * skip both, so a ₹5,000 held bill earned nothing, and points used on it gave the discount
   * without leaving the balance (Patel R Choice review, Nov 2026). Each is saved once per bill
   * by the database, so a repeat call changes nothing.
   */
  const applyBillPoints = (
    saleData: SaleData,
    saleId: string,
    saleNumber: string,
    paymentMethod: string,
  ): number => {
    if (!isPointsEnabledNow() || !saleData.customerId) return 0;
    const customerId = saleData.customerId;
    const refreshPoints = (result: { success: boolean }) => {
      if (!result.success) return;
      invalidateCustomerPointsRelatedQueries(queryClient, {
        organizationId: currentOrganization?.id,
        customerId,
      });
    };
    let pointsAwarded = 0;
    // No points earn on bills that redeem points, or on credit (pay later) bills.
    const redeemedOnBill = (saleData.pointsRedeemedAmount || 0) > 0;
    if (paymentMethod !== "pay_later" && !redeemedOnBill) {
      // The shop's "no points on a discounted bill" option reads the bill's discounts.
      const discount = billDiscountForPoints(saleData.items, saleData.flatDiscountAmount);
      pointsAwarded = calculatePoints(saleData.netAmount, discount);
      void awardPoints(customerId, saleId, saleData.netAmount, saleNumber, discount)
        .then(refreshPoints)
        .catch((err) => console.error("Award points failed (non-blocking):", err));
    }
    // Points used on the bill leave the balance whatever the payment mode: the discount is on
    // the bill. (A credit bill used to keep the discount and the points.)
    const pointsRedeemCount = Math.max(0, Math.round(Number(saleData.pointsRedeemed) || 0));
    if (pointsRedeemCount > 0) {
      void redeemPoints(customerId, saleId, pointsRedeemCount, saleNumber)
        .then(refreshPoints)
        .catch((err) => console.error("Redeem points failed (non-blocking):", err));
    }
    return pointsAwarded;
  };

  /**
   * A saved bill was edited: bring its points to what the bill is now (database step
   * sync_customer_points_for_sale; nothing happens until that SQL is run).
   */
  /**
   * Points on the bill must not be more than the customer has (balance now plus what this same
   * bill already used, when it is an edit). Checked before anything is written; shows why.
   * Returns true when the save must stop.
   */
  const pointsOverBalance = async (saleData: SaleData, saleId: string | null): Promise<boolean> => {
    const points = Math.max(0, Math.round(Number(saleData.pointsRedeemed) || 0));
    if (points <= 0 || !saleData.customerId) return false;
    const res = await checkBillPointsAvailable(supabase as unknown as BillPointsDb, {
      customerId: saleData.customerId,
      points,
      saleId,
    });
    if (res.ok) return false;
    invalidateCustomerPointsRelatedQueries(queryClient, {
      organizationId: currentOrganization?.id,
      customerId: saleData.customerId,
    });
    toast({ title: "Not enough points", description: notEnoughPointsMessage(res), variant: "destructive" });
    return true;
  };

  const syncEditedBillPoints = async (
    saleData: SaleData,
    saleId: string,
    saleNumber: string,
    paymentMethod: string,
    previousCustomerId: string | null,
  ): Promise<void> => {
    if (!isPointsEnabledNow() || !currentOrganization?.id) return;
    const organizationId = currentOrganization.id;
    const customerId = saleData.customerId || null;
    const pointsSyncDb = supabase as unknown as Pick<PointsDb, "rpc">;
    try {
      // The bill moved to another customer (or to walk-in): the first customer's points on it end.
      if (previousCustomerId && previousCustomerId !== customerId) {
        await syncSalePoints(pointsSyncDb, {
          organizationId, saleId, customerId: previousCustomerId, earned: 0, redeemed: 0,
          reason: `bill ${saleNumber} moved to another customer`,
        });
      }
      if (customerId) {
        const redeemed = Math.max(0, Math.round(Number(saleData.pointsRedeemed) || 0));
        const redeemedOnBill = (saleData.pointsRedeemedAmount || 0) > 0;
        const earned =
          paymentMethod !== "pay_later" && !redeemedOnBill
            ? calculatePoints(saleData.netAmount, billDiscountForPoints(saleData.items, saleData.flatDiscountAmount))
            : 0;
        await syncSalePoints(pointsSyncDb, {
          organizationId, saleId, customerId, earned, redeemed, reason: `bill ${saleNumber} edited`,
        });
      }
      const touched = [previousCustomerId, customerId].filter((id): id is string => !!id);
      for (const id of new Set(touched)) {
        invalidateCustomerPointsRelatedQueries(queryClient, { organizationId, customerId: id });
      }
    } catch (err) {
      console.error("Points correction after bill edit failed (non-blocking):", err);
    }
  };

  const saveSale = async (
    saleData: SaleData,
    paymentMethod: 'cash' | 'card' | 'upi' | 'multiple' | 'pay_later',
    paymentBreakdown?: {
      cashAmount: number;
      cardAmount: number;
      upiAmount: number;
      bankAmount?: number;
      financeAmount?: number;
      totalPaid: number;
      refundAmount: number;
      issueCreditNote?: boolean;
      refundMode?: "cash" | "upi" | "bank_transfer";
    },
    saleType: 'pos' | 'sale_invoice' = 'pos',
    runtimeOptions?: SaveSaleRuntimeOptions,
  ) => {
    // Synchronous lock check - prevents duplicate saves from rapid clicks/keyboard
    if (savingLockRef.current) {
      return null;
    }
    savingLockRef.current = true;

    if (!user) {
      savingLockRef.current = false;
      toast({
        title: "Error",
        description: "You must be logged in to save sales",
        variant: "destructive",
      });
      return null;
    }

    if (!currentOrganization?.id) {
      savingLockRef.current = false;
      toast({
        title: "Error",
        description: "No organization selected",
        variant: "destructive",
      });
      return null;
    }

    // Safety net: reject items with 0 or negative quantity
    const invalidItems = saleData.items.filter(item => !item.quantity || item.quantity <= 0);
    if (invalidItems.length > 0) {
      savingLockRef.current = false;
      toast({
        title: "Invalid Quantity",
        description: `Cannot save: ${invalidItems.length} item(s) have zero or invalid quantity`,
        variant: "destructive",
      });
      return null;
    }

    if (saleData.items.length === 0) {
      savingLockRef.current = false;
      toast({
        title: "Error",
        description: "Cannot save sale with no items",
        variant: "destructive",
      });
      return null;
    }

    if (await pointsOverBalance(saleData, null)) {
      savingLockRef.current = false;
      return null;
    }

    const hasNamedCustomer = () =>
      !!saleData.customerName?.trim() &&
      saleData.customerName.trim().toLowerCase() !== "walk-in customer";

    // Server-side safety net: Pay Later (credit) bills MUST have a named customer.
    if (paymentMethod === "pay_later") {
      const phoneOk = !!saleData.customerPhone?.trim();
      if (!hasNamedCustomer() && !phoneOk) {
        savingLockRef.current = false;
        toast({
          title: "Customer Required for Credit Bill",
          description: "Please add customer name or mobile number before saving a Pay Later invoice.",
          variant: "destructive",
        });
        return null;
      }
    }

    if (rejectMixWithoutBreakdown(paymentMethod, paymentBreakdown)) {
      return null;
    }

    // Mix payment with unpaid credit balance must have a named customer.
    // Remainder covered by advance (consumed after save) is not Mix credit.
    if (paymentMethod === "multiple" && paymentBreakdown) {
      const mixCreditAmount = mixPaymentUnpaidOnBill({
        netAmount: saleData.netAmount,
        saleReturnAdjust: saleData.saleReturnAdjust,
        creditApplied: saleData.creditApplied,
        advanceApplied: saleData.advanceApplied,
        totalPaid: paymentBreakdown.totalPaid,
      });
      if (mixCreditAmount > 0.01 && !hasNamedCustomer()) {
        savingLockRef.current = false;
        toast({
          title: "Customer Name Required",
          description: "Please add customer name when mix payment includes a credit balance.",
          variant: "destructive",
        });
        return null;
      }
    }

    const settleExcess =
      Math.abs(paymentBreakdown?.refundAmount || 0) > 0.005 ||
      !!paymentBreakdown?.issueCreditNote ||
      Math.abs(saleData.refundAmount || 0) > 0.005;
    saleData = applyBillCaps(saleData, { settleExcess });
    // Offline billing: internet is down and this counter has the item list saved.
    const canSaveOffline = saleType === "pos" && !runtimeOptions?.presetSaleNumber;
    const goOffline = canSaveOffline && shouldUseOfflineCatalog(currentOrganization.id);
    if (!goOffline) {
      saleData = await attachSaleCustomerMasterId(saleData, currentOrganization.id);
    }

    try {
      preSaveInvariants({
        netAmount: saleData.netAmount,
        items: saleData.items,
        customerId: saleData.customerId,
        paymentMethod,
        saleReturnAdjust: saleData.saleReturnAdjust,
        grossAmount: saleData.grossAmount,
        discountAmount: saleData.discountAmount,
        flatDiscountAmount: saleData.flatDiscountAmount,
        // Single-tender (Cash/UPI/Card) pays what's left after S/R, credit and advance,
        // not the full bill; defaulting to netAmount double-counted S/R here.
        paidAmount:
          paymentBreakdown?.totalPaid ??
          resolveSalePaymentFields(saleData, paymentMethod, paymentBreakdown).paidAmt,
      });
    } catch (invErr) {
      savingLockRef.current = false;
      toast({
        title: 'Cannot save sale',
        description: invErr instanceof Error ? invErr.message : 'Validation failed',
        variant: 'destructive',
      });
      return null;
    }

    if (goOffline) {
      return saveSaleOffline(saleData, paymentMethod, paymentBreakdown);
    }

    setIsSaving(true);

    let insertedSaleIdForRollback: string | null = null;
    let saleInsertStarted = false;
    try {
      // Refresh access token proactively if it's near expiry — POS terminals
      // often stay visible for hours and can miss auto-refresh, causing "JWT
      // expired" mid-save.
      await ensureFreshSupabaseSession();
      // Read cached settings (no extra round-trip)
      let saleNumber = "";
      const saleSettings = (orgSettings as any)?.sale_settings as Record<string, any> | null;
      const numberKind: "pos" | "sale" = saleType === 'pos' ? 'pos' : 'sale';
      const atomicSave = isAtomicBillSaveEnabled(saleSettings);

      // Use POS format for POS sales, Invoice format for regular sales
      const dcBillNumber =
        saleType === 'pos' && !runtimeOptions?.presetSaleNumber
          ? await allocateDcBillNumber(saleData.items)
          : null;
      // Same series and format rules for both ways of taking the number:
      // custom format / "Series Start From" from Settings, else POS/YY-YY/N or INV/YY-YY/N.
      const allocateSaleNumber = () =>
        generateOrgSaleNumber(currentOrganization.id, saleSettings, numberKind);
      // Plan Phase 2 step 2: with one-step save the database takes the number inside the
      // save itself (so two counters never get the same number). Offline slips and DC bills
      // already have their number.
      const numberInSave = atomicSave && !runtimeOptions?.presetSaleNumber && !dcBillNumber;
      if (runtimeOptions?.presetSaleNumber) {
        // Offline bill being sent: keep the number already printed on the slip.
        saleNumber = runtimeOptions.presetSaleNumber;
      } else if (dcBillNumber) {
        // Every line is a DC item: DC series instead of POS.
        saleNumber = dcBillNumber;
      } else if (!numberInSave) {
        saleNumber = await allocateSaleNumber();
      }

      posSaveMark("invoice_number");
      const {
        cashAmt,
        cardAmt,
        upiAmt,
        financeAmt,
        paidAmt,
        refundAmt,
        payStatus,
        finalPaymentMethod,
        isExchangeRefund,
        exchange,
        consumeSrAmount,
      } = resolveSalePaymentFields(saleData, paymentMethod, paymentBreakdown);

      // Insert sale record — IST business date (not UTC day after midnight IST).
      // Honor a caller-supplied backdated sale_date (POS date-change) when present.
      const saleDateIso = saleData.saleDate || saleDateIsoIst();

      const saleInsertRow = {
          sale_number: saleNumber,
          sale_type: saleType,
          sale_date: saleDateIso,
          customer_id: saleData.customerId || null,
          customer_name: resolvePosCustomerName(saleData.customerName),
          customer_phone: saleData.customerPhone || null,
          gross_amount: saleData.grossAmount,
          discount_amount: saleData.discountAmount,
          flat_discount_percent: saleData.flatDiscountPercent,
          flat_discount_amount: saleData.flatDiscountAmount,
          // POS credit is added by apply_pos_credit after insert. Writing it here
          // would double sale_return_adjust. Walk-in bills have no customer credit
          // to apply later, so their same-bill return is stored directly.
          // A walk-in mobile linked to its customer only at save (customer points) is still a
          // walk-in bill for S/R: POS/26-27/136 (PRCM) typed ₹799 S/R, the bill went on the
          // mobile's customer, the S/R was sent to that customer's credit notes, there were none,
          // and the bill was left "partial" with ₹799 due.
          sale_return_adjust:
            saleType === "pos" && saleData.customerId && !saleData.srStoredOnBill
              ? 0
              : saleData.saleReturnAdjust,
          round_off: saleData.roundOff,
          net_amount: saleData.netAmount,
          payment_method: finalPaymentMethod,
          ...(saleData.isCod ? { is_cod: true } : {}),
          payment_status: payStatus,
          paid_amount: paidAmt,
          cash_amount: cashAmt,
          card_amount: cardAmt,
          upi_amount: upiAmt,
          ...(await salesFinanceFields(supabase, financeAmt)),
          refund_amount: refundAmt,
          points_redeemed_amount: saleData.pointsRedeemedAmount || 0,
          salesman: saleData.salesman || null,
          notes: saleData.notes || null,
          tax_type: saleData.taxType || "inclusive",
          ...salePrintFirmPatch(saleData.printFirm),
          ...(dcBillNumber ? { is_dc_bill: true } : {}),
          ...posShiftPatch(saleData),
          created_by: user.id,
          organization_id: currentOrganization.id,
          shop_name: shopName || null,
      };
      const perLineSalesman = isPerLineSalesmanEnabled(orgSettings);

      saleInsertStarted = true;
      let sale: Tables<"sales"> | null = null;
      let lineInsert: { salesmanColumnMissing: boolean } | null = null;
      let settledInSave = false;

      // Plan Phase 2 step 1 (Settings → POS "One-step bill save", on by default): header and lines in one
      // database transaction, so a dropped connection can never leave a bill without lines.
      if (atomicSave) {
        const atomicItems = buildSaleItemInsertRows(ATOMIC_SALE_ID_PLACEHOLDER, saleData, perLineSalesman);
        let atomic: Awaited<ReturnType<typeof saveSaleWithItemsAtomic>> = null;
        if (numberInSave) {
          // The same bill saved again (the first reply was lost) must not become a second bill:
          // it carries the request id of the first attempt (see saleRequestId.ts).
          const fingerprint = saleRequestFingerprint(saleInsertRow, atomicItems);
          const numbered = await saveSaleWithItemsNumbered(
            supabase,
            currentOrganization.id,
            { ...saleInsertRow, [SALE_REQUEST_ID_KEY]: saleRequestsRef.current.idFor(fingerprint) },
            atomicItems,
            buildSaleNumberRequest(saleSettings, numberKind),
            { isSameBill: confirmSameSavedBill, freshRequestId: () => saleRequestsRef.current.fresh(fingerprint) },
          );
          if (numbered) {
            atomic = numbered;
            saleNumber = numbered.saleNumber;
          } else {
            // Numbering-in-save SQL not applied yet: take the number first, as before.
            saleNumber = await allocateSaleNumber();
            saleInsertRow.sale_number = saleNumber;
          }
        }
        if (!atomic) {
          atomic = await saveSaleWithItemsAtomic(
            supabase,
            currentOrganization.id,
            saleInsertRow,
            atomicItems,
          );
        }
        if (atomic) {
          sale = atomic.sale as unknown as Tables<"sales">;
          lineInsert = { salesmanColumnMissing: atomic.droppedItemKeys.includes("salesman") };
          settledInSave = atomic.settledInSave;
          posSaveMark("save_bill_rpc");
        }
      }

      if (!sale) {
        const { data: insertedSale, error: saleError } = await supabase
          .from('sales')
          .insert(saleInsertRow)
          .select()
          .single();

        if (saleError) throw saleError;
        sale = insertedSale;
        posSaveMark("sale_insert");
        insertedSaleIdForRollback = sale.id;

        // Insert sale items with proportional bill discount + round-off distribution
        const saleItems = buildSaleItemInsertRows(sale.id, saleData, perLineSalesman);

        lineInsert = await insertSaleItemsResilient(supabase, saleItems);
        posSaveMark("items_insert");
      }
      if (!sale) throw new Error("Bill was not saved. Please try again.");

      // Post after sale_items exist: the journal reads them for GST, revenue and COGS.
      if (accountingEngineOn) {
        postSaleJournalInBackground(
          sale.id,
          currentOrganization.id,
          Number(saleData.netAmount || 0),
          Number(paidAmt || 0),
          String(finalPaymentMethod || ""),
          sale.sale_date,
          supabase,
        );
      }
      if (lineInsert?.salesmanColumnMissing) {
        toast({
          title: "Bill saved — per-line salesman not stored yet",
          description:
            "The database migration for sale_items.salesman is pending. Header salesman was saved; apply migration 20260916180000 to enable per-line assignment.",
          variant: "destructive",
        });
      }
      insertedSaleIdForRollback = null;

      if (isExchangeRefund && saleData.customerId) {
        try {
          // The refund belongs to the bill's day: after "Close the day" the bill is dated the next
          // open day, and a voucher dated today landed on the day that was already closed.
          const txnDate = saleRowCalendarYmd({ sale_date: sale.sale_date }) || istCalendarYmd();
          await writeExchangePaymentVouchers({
            saleNumber,
            saleId: sale.id,
            customerId: saleData.customerId,
            txnDate,
            cashRefund: exchange.cashRefund,
            roundOffRemainder: exchange.roundOffRemainder,
            refundMode: paymentBreakdown?.refundMode,
          });
        } catch (exErr) {
          console.error('Exchange refund voucher write failed:', exErr);
        }
      }

      // Credit is awaited. A failure is returned to the cashier with the same
      // idempotency key — never fire-and-forget a money write.
      const creditResult = await applyPosBillCredit({
        customerId: saleData.srStoredOnBill ? null : saleData.customerId,
        saleId: sale.id,
        netAmount: saleData.netAmount,
        paidAmount: paidAmt,
        saleReturnAdjust: saleData.saleReturnAdjust || 0,
        creditApplied: saleData.creditApplied || 0,
        consumeSrAmount: consumeSrAmount || 0,
        idempotencyKey: runtimeOptions?.creditIdempotencyKey,
      });

      posSaveMark("credit_apply");
      // Plan Phase 2 step 3: the one-step save already settled paid / status in the same
      // transaction. Recompute here only when credit or an exchange changed it afterwards.
      const settlementChangedAfterSave =
        (saleData.saleReturnAdjust || 0) + (saleData.creditApplied || 0) > 0.01 ||
        (consumeSrAmount || 0) > 0.01 ||
        isExchangeRefund;
      if (!settledInSave || settlementChangedAfterSave) {
        try {
          const recomputed = await applyRecomputedSalePaymentState(
            sale.id,
            currentOrganization.id,
            supabase,
          );
          if (!recomputed.skipped) {
            sale.paid_amount = recomputed.paidAmount;
            sale.payment_status = recomputed.paymentStatus;
          }
        } catch (recomputeErr) {
          console.error("applyRecomputedSalePaymentState failed after save:", recomputeErr);
        }
      }

      posSaveMark("recompute_state");
      saleData = await attachMissingCrmPointsPrint(saleData, paymentMethod);
      const pointsAwarded = applyBillPoints(saleData, sale.id, saleNumber, paymentMethod);

      // Auto-send WhatsApp invoice notification - FIRE AND FORGET (non-blocking)
      // This runs in the background so it doesn't delay the print dialog
      if (saleData.customerPhone && currentOrganization?.id && !runtimeOptions?.skipWhatsAppAutoSend) {
        const whatsAppPromise = (async () => { try {
          // Check WhatsApp settings
          // Cached for 60 s (was read again for every bill with a customer phone).
          const whatsappSettings = await getInvoiceWhatsAppSettings(queryClient, currentOrganization.id);

          if (whatsappSettings?.is_active && whatsappSettings?.auto_send_invoice) {
            // Read cached org settings (centralized)
            const companySettings = orgSettings as any;
            const companyName = companySettings?.business_name || currentOrganization.name || 'Our Company';
            
            // Build invoice message for template parameters
            const formattedDate = new Date(sale.sale_date || Date.now()).toLocaleDateString('en-IN', {
              day: '2-digit',
              month: 'short',
              year: 'numeric'
            });
            const formattedAmount = `${Math.round(Number(saleData.netAmount) || 0).toLocaleString('en-IN')}`;

            // Build message text (used as fallback if no template)
            const messageText = `Hello ${resolveWhatsAppCustomerName(saleData.customerName)},\n\nYour invoice ${saleNumber} has been created.\nAmount: ₹${formattedAmount}\nDate: ${formattedDate}\n\nThank you for your business!\n${companyName}`;

            const shopSocialLinks = mergeShopSocialLinks(
              whatsappSettings.social_links,
              companySettings?.bill_barcode_settings,
            );

            // Build saleData object for dynamic parameter building in edge function
            const saleDataForWhatsApp = {
              sale_id: sale.id,
              org_slug: currentOrganization.slug,
              customer_name: resolveWhatsAppCustomerName(saleData.customerName),
              sale_number: saleNumber,
              sale_date: sale.sale_date,
              net_amount: saleData.netAmount,
              gross_amount: saleData.grossAmount,
              discount_amount: saleData.discountAmount,
              paid_amount: paidAmt,
              sale_return_adjust: (saleData.saleReturnAdjust || 0) + (saleData.creditApplied || 0),
              payment_status: sale.payment_status,
              items_count: saleData.items.reduce((sum, item) => sum + item.quantity, 0),
              salesman: saleData.salesman,
              organization_name: companyName,
              bill_context: 'pos',
              invoice_paper_format: (saleSettings as any)?.invoice_paper_format || '',
              sales_bill_format: (saleSettings as any)?.sales_bill_format || '',
              pos_bill_format: (saleSettings as any)?.pos_bill_format || '',
              invoice_template:
                (saleSettings as any)?.pos_invoice_template ||
                (saleSettings as any)?.invoice_template ||
                '',
              sale_source: 'pos',
              website: shopSocialLinks.website,
              instagram: shopSocialLinks.instagram,
              facebook: shopSocialLinks.facebook,
              google_review_link: shopSocialLinks.google_review,
              whatsapp_group_link: shopSocialLinks.whatsapp_group,
              // "" unless Customer page + "Add bill link to WhatsApp" are on.
              customer_page_link: await createCustomerPageLinkForWhatsApp(currentOrganization.id, sale.id),
            };

            // Trimmed like send-whatsapp does: a stray space must not send a builtin shop down the
            // Meta branch (the server would still route it to the WhatsApp gateway).
            const isWappConnect = isWappConnectSendProvider(
              String(whatsappSettings.send_provider ?? '').trim(),
            );

            if (isWappConnect) {
              try {
                if (whatsappSettings.send_invoice_pdf === false) return;

                const documentFilename = `Invoice_${saleNumber.replace(/\//g, '-')}.pdf`;
                let pdfBase64: string | null = null;
                const shouldAttachPdf =
                  (saleData.netAmount ?? 0) >= (whatsappSettings.pdf_min_amount ?? 0);

                if (shouldAttachPdf) {
                  const taxAmount = saleData.items.reduce((sum, item) => {
                    const taxableAmount = item.netAmount / (1 + item.gstPer / 100);
                    return sum + (item.netAmount - taxableAmount);
                  }, 0);

                  const pdfData: InvoicePdfData = {
                    billNo: saleNumber,
                    billDate: new Date(sale.sale_date || sale.created_at || Date.now()),
                    customerName: resolvePosCustomerName(saleData.customerName),
                    customerPhone: saleData.customerPhone || undefined,
                    items: saleData.items.map(item => ({
                      particulars: item.productName,
                      size: item.size,
                      quantity: item.quantity,
                      rate: item.unitCost,
                      mrp: item.mrp,
                      discount: item.discountPercent,
                      gstPercent: item.gstPer,
                      total: item.netAmount,
                      hsnCode: item.hsnCode,
                      color: item.color,
                    })),
                    grossAmount: saleData.grossAmount,
                    discountAmount: saleData.discountAmount,
                    taxAmount: taxAmount,
                    netAmount: saleData.netAmount,
                    saleReturnAdjust: (saleData.saleReturnAdjust || 0) + (saleData.creditApplied || 0),
                    paymentMethod: finalPaymentMethod,
                    paidAmount: paidAmt,
                    companyName: companyName,
                    companyAddress: companySettings?.address || undefined,
                    companyPhone: companySettings?.mobile_number || undefined,
                    companyGst: companySettings?.gst_number || undefined,
                  };
                  try {
                    pdfBase64 = runtimeOptions?.capturePdfBase64
                      ? await runtimeOptions.capturePdfBase64(
                          buildPosWhatsAppCaptureMeta(
                            saleNumber,
                            sale.id,
                            new Date(sale.sale_date || sale.created_at || Date.now()),
                            saleData,
                            finalPaymentMethod,
                            paidAmt,
                            refundAmt,
                            {
                              cashAmount: cashAmt,
                              cardAmount: cardAmt,
                              upiAmount: upiAmt,
                              financeAmount: financeAmt,
                            },
                          ),
                        )
                      : await generateInvoicePdfBase64(pdfData);
                  } catch (captureErr) {
                    console.error('WhatsApp invoice PDF capture failed, falling back to basic PDF:', captureErr);
                    pdfBase64 = await generateInvoicePdfBase64(pdfData);
                  }
                }

                if (shouldAttachPdf && !pdfBase64) {
                  console.error('WhatsApp WappConnect invoice PDF was enabled but PDF generation failed; skipping text-only send.');
                  recordBillWhatsAppNotSent(currentOrganization.id, sale.id, 'pdf_not_made');
                  return;
                }

                const invoiceCaption = await buildSalesInvoiceWhatsAppCaption(
                  currentOrganization.id,
                  saleDataForWhatsApp,
                  companyName,
                );

                let wappConnectDocumentUrl: string | undefined;
                if (pdfBase64) {
                  const pdfForUpload = pdfBase64;
                  try {
                    // A shaky shop connection: one more try before giving up on the bill message.
                    wappConnectDocumentUrl = await retryStep(() =>
                      uploadWappConnectInvoicePdfFromBase64(pdfForUpload, currentOrganization.id, documentFilename),
                    );
                  } catch (uploadErr) {
                    recordBillWhatsAppNotSent(currentOrganization.id, sale.id, 'pdf_upload_failed', uploadErr);
                    return;
                  }
                }

                const sendBody = {
                    organizationId: currentOrganization.id,
                    phone: saleData.customerPhone,
                    message: invoiceCaption,
                    templateType: 'sales_invoice',
                    saleData: saleDataForWhatsApp,
                    referenceId: sale.id,
                    referenceType: 'sale',
                    documentUrl: wappConnectDocumentUrl,
                    documentFilename,
                    useWappConnect: true,
                };
                let sendResult = await supabase.functions.invoke('send-whatsapp', { body: sendBody });
                if (isSendRequestNotDelivered(sendResult.error)) {
                  // Never reached the server (no log row there): try once more.
                  await new Promise((r) => setTimeout(r, 2000));
                  sendResult = await supabase.functions.invoke('send-whatsapp', { body: sendBody });
                  if (isSendRequestNotDelivered(sendResult.error)) {
                    recordBillWhatsAppNotSent(currentOrganization.id, sale.id, 'send_request_failed', sendResult.error);
                  }
                }
              } catch (wappConnectError) {
                console.error('WhatsApp WappConnect invoice send failed:', wappConnectError);
                recordBillWhatsAppNotSent(currentOrganization.id, sale.id, 'auto_send_error', wappConnectError);
              }
            } else {
            // ============================================
            // FLOW A: Utility/Text Template (TEXT or NONE header)
            // Always send when a utility template is configured
            // This template MUST have TEXT or NONE header type
            // ============================================
            const hasUtilityTemplate = !!whatsappSettings.invoice_template_name;

            if (hasUtilityTemplate) {
              try {
                // The shop's Sales Invoice message (Settings > WhatsApp > Templates, or the default),
                // not the old plain "has been created" text: if the server ends up sending this as
                // plain text (Ezzy ERP WhatsApp / WappConnect), the customer gets the current message.
                let flowAText = messageText;
                try {
                  flowAText =
                    (await buildSalesInvoiceWhatsAppCaption(
                      currentOrganization.id,
                      saleDataForWhatsApp,
                      companyName,
                    )) || messageText;
                } catch (captionErr) {
                  console.error('WhatsApp invoice caption failed, using plain text:', captionErr);
                }
                await supabase.functions.invoke('send-whatsapp', {
                  body: {
                    organizationId: currentOrganization.id,
                    phone: saleData.customerPhone,
                    message: flowAText,
                    templateType: 'sales_invoice',
                    templateName: whatsappSettings.invoice_template_name,
                    saleData: saleDataForWhatsApp,
                    referenceId: sale.id,
                    referenceType: 'sale',
                    documentUrl: undefined,
                    documentFilename: undefined,
                    documentCaption: undefined,
                    useDocumentHeaderTemplate: false,
                    documentHeaderTemplateName: null,
                    pdfBlob: null,
                  }
                });
              } catch (flowAError) {
                console.error('WhatsApp Flow A (utility template) failed:', flowAError);
              }
            }

            // ============================================
            // FLOW B: Document Header Template with PDF
            // Only if "Direct PDF Delivery" is enabled AND document template is set
            // ============================================
            const shouldSendPdfFlow = whatsappSettings.use_document_header_template && 
              !!whatsappSettings.invoice_document_template_name &&
              (saleData.netAmount ?? 0) >= (whatsappSettings.pdf_min_amount ?? 0);

            if (shouldSendPdfFlow) {
              try {
                const taxAmount = saleData.items.reduce((sum, item) => {
                  const taxableAmount = item.netAmount / (1 + item.gstPer / 100);
                  return sum + (item.netAmount - taxableAmount);
                }, 0);

                const pdfData: InvoicePdfData = {
                  billNo: saleNumber,
                  billDate: new Date(sale.sale_date || sale.created_at || Date.now()),
                  customerName: resolvePosCustomerName(saleData.customerName),
                  customerPhone: saleData.customerPhone || undefined,
                  items: saleData.items.map(item => ({
                    particulars: item.productName,
                    size: item.size,
                    quantity: item.quantity,
                    rate: item.unitCost,
                    mrp: item.mrp,
                    discount: item.discountPercent,
                    gstPercent: item.gstPer,
                    total: item.netAmount,
                    hsnCode: item.hsnCode,
                    color: item.color,
                  })),
                  grossAmount: saleData.grossAmount,
                  discountAmount: saleData.discountAmount,
                  taxAmount: taxAmount,
                  netAmount: saleData.netAmount,
                  saleReturnAdjust: (saleData.saleReturnAdjust || 0) + (saleData.creditApplied || 0),
                  paymentMethod: finalPaymentMethod,
                  paidAmount: paidAmt,
                  companyName: companyName,
                  companyAddress: companySettings?.address || undefined,
                  companyPhone: companySettings?.mobile_number || undefined,
                  companyGst: companySettings?.gst_number || undefined,
                };

                const documentFilename = `Invoice_${saleNumber.replace(/\//g, '-')}.pdf`;
                let pdfBase64: string | null = null;
                try {
                  pdfBase64 = runtimeOptions?.capturePdfBase64
                    ? await runtimeOptions.capturePdfBase64(
                        buildPosWhatsAppCaptureMeta(
                          saleNumber,
                          sale.id,
                          new Date(sale.sale_date || sale.created_at || Date.now()),
                          saleData,
                          finalPaymentMethod,
                          paidAmt,
                          refundAmt,
                          {
                            cashAmount: cashAmt,
                            cardAmount: cardAmt,
                            upiAmount: upiAmt,
                            financeAmount: financeAmt,
                          },
                        ),
                      )
                    : await generateInvoicePdfBase64(pdfData);
                } catch (captureErr) {
                  console.error('WhatsApp invoice PDF capture failed, falling back to basic PDF:', captureErr);
                  pdfBase64 = await generateInvoicePdfBase64(pdfData);
                }

                if (pdfBase64) {
                  await supabase.functions.invoke('send-whatsapp', {
                    body: {
                      organizationId: currentOrganization.id,
                      phone: saleData.customerPhone,
                      message: `Invoice ${saleNumber} PDF attached`,
                      templateType: 'sales_invoice_pdf',
                      templateName: null,
                      saleData: saleDataForWhatsApp,
                      referenceId: sale.id,
                      referenceType: 'sale',
                      useDocumentHeaderTemplate: true,
                      documentHeaderTemplateName: whatsappSettings.invoice_document_template_name,
                      pdfBlob: pdfBase64,
                      documentFilename: documentFilename,
                    }
                  });
                }
              } catch (flowBError) {
                console.error('WhatsApp Flow B (PDF delivery) failed:', flowBError);
              }
            }
            }
          }
        } catch (whatsappError) {
          // Don't fail the sale if WhatsApp notification fails
          console.error('WhatsApp auto-send failed:', whatsappError);
          recordBillWhatsAppNotSent(currentOrganization.id, sale.id, 'auto_send_error', whatsappError);
        }
        })();
        // Fire and forget - don't await
      }

      // Customer push: invoice notification via push-send. Fire-and-forget like
      // WhatsApp above; never blocks the save. This is saveSale (create path)
      // so edits/updates can't re-trigger it; push-send dedupes per sale+device.
      if (saleData.customerPhone && currentOrganization?.id) {
        void (async () => { try {
          await supabase.functions.invoke('push-send', {
            body: {
              organizationId: currentOrganization.id,
              saleId: sale.id,
              // Lets push-send add the bill page link, so tapping the alert opens the bill.
              customerPageDomain: customerPageBaseDomain() || undefined,
            },
          });
        } catch (pushError) {
          console.error('Customer push send failed:', pushError);
        } })();
      }

      // Owner phone alert for the new bill (fire-and-forget; off unless the shop turned it on).
      notifyOwnersOfNewBill(currentOrganization.id, sale.id);

      const totalQty = saleData.items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
      applyPostSaleInvalidation(currentOrganization.id, runtimeOptions, {
        saleDate: sale.sale_date,
        saleNumber: sale.sale_number,
        saleSnapshot: toPosDashboardSaleSeed(sale as Record<string, unknown>, totalQty),
      });

      // Auto-generate E-Invoice for B2B sales (fire and forget)
      if (currentOrganization?.id && saleData.customerId) {
        (async () => {
          try {
            const einvoiceSettings = (saleSettings as any)?.einvoice_settings;
            if (!einvoiceSettings?.enabled || !einvoiceSettings?.auto_generate) return;

            // Check if customer has GSTIN
            const { data: customer } = await supabase
              .from('customers')
              .select('gst_number')
              .eq('id', saleData.customerId!)
              .maybeSingle();

            if (!customer?.gst_number) return;

            const testMode = einvoiceSettings?.test_mode ?? true;
            await supabase.functions.invoke('generate-einvoice', {
              body: {
                saleId: sale.id,
                organizationId: currentOrganization.id,
                testMode,
              },
            });
            console.log('Auto e-Invoice generation triggered for', saleNumber);
          } catch (err) {
            console.error('Auto e-Invoice generation failed (non-blocking):', err);
          }
        })();
      }

      // Saved, with every follow-up step done: the next bill gets a new request id.
      saleRequestsRef.current.saved();
      return {
        ...sale,
        pointsAwarded,
        ...creditResult,
        pointsBalance: saleData.pointsBalance,
        pointsRedeemed: saleData.pointsRedeemed,
      };
    } catch (error: any) {
      // Internet dropped before the bill reached the server: keep it on this computer.
      if (
        canSaveOffline &&
        !saleInsertStarted &&
        isNetworkFailure(error) &&
        offlineCatalogUsable(currentOrganization.id)
      ) {
        noteNetworkFailure();
        return saveSaleOffline(saleData, paymentMethod, paymentBreakdown);
      }
      if (insertedSaleIdForRollback) {
        const saleId = insertedSaleIdForRollback;
        try {
          const { decision } = await evaluateEmptyHeaderRollback(supabase, saleId);
          if (decision.action === "keep_sale") {
            console.error("[useSaveSale] skipped auto-rollback", decision.reason, saleId);
            toast({
              title: "Sale was saved",
              description:
                "A follow-up step failed, but the bill was kept and was not auto-deleted. Check POS Dashboard / Last Bill.",
            });
          } else {
            await softCancelEmptySaleHeader(supabase, saleId, user?.id);
            toast({
              title: EMPTY_HEADER_ROLLBACK_TOAST.title,
              description: EMPTY_HEADER_ROLLBACK_TOAST.description,
              variant: "destructive",
            });
          }
        } catch (rollbackErr) {
          console.error("[useSaveSale] auto-rollback guard failed — sale left in place", rollbackErr);
        }
      }
      console.error('Error saving sale:', error);
      // Platform Admin sees failing shops (SQL 227 card). A lapsed sign-in refreshes itself below.
      if (!isJwtExpiredError(error)) {
        void logError(
          {
            operation: "bill_save_failed",
            organizationId: currentOrganization.id,
            additionalContext: {
              sale_type: saleType,
              items: saleData.items.length,
              header_saved: Boolean(insertedSaleIdForRollback),
              network: isNetworkFailure(error),
            },
          },
          error,
        );
      }
      const isDuplicate = error?.code === '23505' || 
                          error?.message?.includes('duplicate key');
      const isTaxTypeCheck =
        error?.code === "23514" &&
        (error?.message?.includes("sales_tax_type_check") ||
          error?.message?.includes("tax_type"));
      toast({
        title: isDuplicate ? "Bill number conflict" : "Error saving sale",
        description: isDuplicate
          ? "Another user saved a bill at the same time. Please try again."
          : isTaxTypeCheck
            ? "Without GST is not enabled on the database yet. Apply migration sales_tax_type_allow_no_gst, then retry."
          : isJwtExpiredError(error)
            ? "Session expired — refreshing. Please click Save again."
            : isStatementTimeoutError(error)
              ? saleSaveTimeoutMessage()
              : error.message || "An error occurred while saving the sale",
        variant: "destructive",
      });
      if (isJwtExpiredError(error)) {
        void supabase.auth.refreshSession();
      }
      return null;
    } finally {
      savingLockRef.current = false;
      setIsSaving(false);
    }
  };

  // Update an existing sale (for edit mode)
  // Stock is automatically handled by database triggers when sale_items are deleted/inserted
  /** Receipts already on a bill that are not its counter tender (edit save). Never blocks. */
  const fetchReceiptsOutsideTender = async (
    saleId: string,
    saleDate: string | null | undefined,
  ): Promise<{ laterDay: number; advance: number }> => {
    try {
      const { data, error } = await supabase
        .from('voucher_entries')
        .select('total_amount, discount_amount, payment_method, description, voucher_date')
        .eq('organization_id', currentOrganization!.id)
        .eq('reference_id', saleId)
        .eq('voucher_type', 'receipt')
        .in('reference_type', ['sale', 'customer'])
        .is('deleted_at', null);
      if (error) throw error;
      return billReceiptsOutsideTender(data || [], saleDate);
    } catch (err) {
      console.warn('Could not read receipts for edited bill (tender kept as before):', err);
      return { laterDay: 0, advance: 0 };
    }
  };

  const updateSale = async (
    saleId: string,
    saleData: SaleData,
    paymentMethod: 'cash' | 'card' | 'upi' | 'multiple' | 'pay_later',
    paymentBreakdown?: {
      cashAmount: number;
      cardAmount: number;
      upiAmount: number;
      bankAmount?: number;
      financeAmount?: number;
      totalPaid: number;
      refundAmount: number;
      issueCreditNote?: boolean;
      refundMode?: "cash" | "upi" | "bank_transfer";
    },
    runtimeOptions?: SaveSaleRuntimeOptions,
  ) => {
    // Synchronous lock check - prevents duplicate saves from rapid clicks/keyboard
    if (savingLockRef.current) {
      return null;
    }
    savingLockRef.current = true;

    if (!user) {
      savingLockRef.current = false;
      toast({
        title: "Error",
        description: "You must be logged in to update sales",
        variant: "destructive",
      });
      return null;
    }

    if (!currentOrganization?.id) {
      savingLockRef.current = false;
      toast({
        title: "Error",
        description: "No organization selected",
        variant: "destructive",
      });
      return null;
    }

    if (saleData.items.length === 0) {
      savingLockRef.current = false;
      toast({
        title: "Error",
        description: "Cannot save sale with no items",
        variant: "destructive",
      });
      return null;
    }

    if (await pointsOverBalance(saleData, saleId)) {
      savingLockRef.current = false;
      return null;
    }

    const hasNamedCustomer = () =>
      !!saleData.customerName?.trim() &&
      saleData.customerName.trim().toLowerCase() !== "walk-in customer";

    // Server-side safety net: Pay Later (credit) bills MUST have a named customer.
    if (paymentMethod === "pay_later") {
      const phoneOk = !!saleData.customerPhone?.trim();
      if (!hasNamedCustomer() && !phoneOk) {
        savingLockRef.current = false;
        toast({
          title: "Customer Required for Credit Bill",
          description: "Please add customer name or mobile number before saving a Pay Later invoice.",
          variant: "destructive",
        });
        return null;
      }
    }

    if (rejectMixWithoutBreakdown(paymentMethod, paymentBreakdown)) {
      return null;
    }

    if (paymentMethod === "multiple" && paymentBreakdown) {
      const mixCreditAmount = mixPaymentUnpaidOnBill({
        netAmount: saleData.netAmount,
        saleReturnAdjust: saleData.saleReturnAdjust,
        creditApplied: saleData.creditApplied,
        advanceApplied: saleData.advanceApplied,
        totalPaid: paymentBreakdown.totalPaid,
      });
      if (mixCreditAmount > 0.01 && !hasNamedCustomer()) {
        savingLockRef.current = false;
        toast({
          title: "Customer Name Required",
          description: "Please add customer name when mix payment includes a credit balance.",
          variant: "destructive",
        });
        return null;
      }
    }

    const settleExcessUpdate =
      Math.abs(paymentBreakdown?.refundAmount || 0) > 0.005 ||
      !!paymentBreakdown?.issueCreditNote ||
      Math.abs(saleData.refundAmount || 0) > 0.005;
    saleData = applyBillCaps(saleData, { settleExcess: settleExcessUpdate });
    saleData = await attachSaleCustomerMasterId(saleData, currentOrganization.id);

    try {
      preSaveInvariants({
        netAmount: saleData.netAmount,
        items: saleData.items,
        customerId: saleData.customerId,
        paymentMethod,
        saleReturnAdjust: saleData.saleReturnAdjust,
        grossAmount: saleData.grossAmount,
        discountAmount: saleData.discountAmount,
        flatDiscountAmount: saleData.flatDiscountAmount,
      });
    } catch (invErr) {
      savingLockRef.current = false;
      toast({
        title: 'Cannot update sale',
        description: invErr instanceof Error ? invErr.message : 'Validation failed',
        variant: 'destructive',
      });
      return null;
    }

    setIsSaving(true);

    try {
      await ensureFreshSupabaseSession();
      // Fetch current paid_amount to preserve partial payments during edit
      const { data: existingSale } = await supabase
        .from('sales')
        .select('paid_amount, payment_status, sale_return_adjust, sale_number, sale_date, customer_id, customer_name, net_amount')
        .eq('id', saleId)
        .single();
      const existingPaidAmount = existingSale?.paid_amount || 0;
      const priorStatus = existingSale?.payment_status;

      // A bill dated in a GST period already marked filed (GST Filing page) stays as filed.
      // Held carts were never part of a return, so completing one is fine.
      if (String(priorStatus || '').toLowerCase() !== 'hold') {
        const gstSettings = orgSettings as { report_settings?: unknown } | null | undefined;
        const filedLock = filedPeriodForDate(
          resolveGstFilings(gstSettings),
          resolveGstFilingPrefs(gstSettings).scheme,
          (existingSale as { sale_date?: string | null } | null)?.sale_date,
        );
        if (filedLock) {
          toast({
            title: 'Bill is in a filed GST period',
            description: filedPeriodLockMessage((existingSale as { sale_number?: string | null } | null)?.sale_number, filedLock),
            variant: 'destructive',
          });
          setIsSaving(false);
          savingLockRef.current = false;
          return null;
        }
      }

      // Safety guard: surface destructive edits to an existing bill.
      // Catches the "accidentally Modified the wrong invoice" case where one user
      // opens another user's recent bill from the dashboard and unknowingly
      // replaces its customer / amount.
      try {
        const prevCustId = (existingSale as { customer_id?: string | null } | null)?.customer_id ?? null;
        const prevCustName = ((existingSale as { customer_name?: string | null } | null)?.customer_name ?? '').trim().toUpperCase();
        const newCustId = saleData.customerId ?? null;
        const newCustName = (saleData.customerName ?? '').trim().toUpperCase();
        const prevAmt = Number((existingSale as { net_amount?: number | null } | null)?.net_amount ?? 0);
        const newAmt = Number(saleData.netAmount ?? 0);

        const customerChanged =
          (prevCustId && newCustId && prevCustId !== newCustId) ||
          (prevCustName && newCustName && prevCustName !== newCustName);
        const amountChangedBig =
          prevAmt > 0 && Math.abs(newAmt - prevAmt) / prevAmt > 0.5;

        if ((customerChanged || amountChangedBig) && typeof window !== 'undefined') {
          const billNo = (existingSale as { sale_number?: string | null } | null)?.sale_number || saleId.slice(0, 8);
          const lines = [
            `You are editing bill ${billNo}.`,
            '',
          ];
          if (customerChanged) {
            lines.push(`Customer will change from "${prevCustName || '—'}" to "${newCustName || '—'}".`);
          }
          if (amountChangedBig) {
            lines.push(`Amount will change from ₹${prevAmt.toLocaleString('en-IN')} to ₹${newAmt.toLocaleString('en-IN')}.`);
          }
          lines.push('', 'This will overwrite the original bill. Continue?');

          const ok = window.confirm(lines.join('\n'));
          if (!ok) {
            setIsSaving(false);
            savingLockRef.current = false;
            return null;
          }
        }
      } catch {
        // never block save on guard errors
      }

      // Reducing, removing or moving S/R to another customer releases this sale's credit
      // voucher first. The note keeps whatever other bills still hold. A new amount is
      // applied again below. Unchanged credit stays on the bill and is not consumed again.
      // Compare against the credit notes actually used on this bill too: if the row's
      // sale_return_adjust drifted to 0 while a CN voucher is still live, clearing S/R
      // must still release it (POS/26-27/396 kept a used CN with S/R 0 and full UPI).
      const previousCustomerId = (existingSale as { customer_id?: string | null } | null)?.customer_id ?? null;
      const liveCnCredit = saleData.customerId || previousCustomerId
        ? await fetchLiveCreditNoteAdjustTotal(supabase, saleId)
        : 0;
      const creditPlan = planPosUpdateCredit({
        // Customer linked only at save: S/R is stored on the bill, like a walk-in.
        customerId: saleData.srStoredOnBill ? null : saleData.customerId,
        previousCustomerId,
        storedSaleReturnAdjust: Number(existingSale?.sale_return_adjust || 0),
        liveCreditNoteAdjust: liveCnCredit,
        saleReturnAdjust: saleData.saleReturnAdjust || 0,
        creditApplied: saleData.creditApplied || 0,
      });
      if (creditPlan.release) {
        const { error: releaseError } = await (supabase as unknown as {
          rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: { message?: string } | null }>;
        }).rpc("release_sale_credit", { p_sale_id: saleId });
        if (releaseError) throw releaseError;
      }

      const {
        cashAmt,
        cardAmt,
        upiAmt,
        financeAmt,
        paidAmt,
        refundAmt,
        payStatus,
        finalPaymentMethod,
        isExchangeRefund,
        exchange,
        consumeSrAmount,
      } = resolveSalePaymentFields(saleData, paymentMethod, paymentBreakdown, {
        existingPaidAmount,
        existingPaymentStatus: existingSale?.payment_status,
        isUpdate: true,
        receiptsOutsideTender: await fetchReceiptsOutsideTender(saleId, existingSale?.sale_date),
      });

      const previousSaleNumber = String(existingSale?.sale_number || "");
      const promoteHoldNumber = shouldPromoteHoldNumberToPos(
        previousSaleNumber,
        payStatus,
      );
      const promotedDcNumber = promoteHoldNumber
        ? await allocateDcBillNumber(saleData.items)
        : null;
      const promotedSaleNumber = promoteHoldNumber
        ? promotedDcNumber ?? await allocatePosSaleNumber()
        : null;

      // First-time completion of hold/pending: stamp sale_date only if the bill never had one.
      // Do not re-date invoices that already have sale_date (e.g. old pending bills edited later).
      const hadPriorSaleDate = !!existingSale?.sale_date;
      const completingOpenBill =
        (priorStatus === "hold" || priorStatus === "pending") &&
        payStatus !== "pending";
      // A caller-supplied backdate (POS date-change ON) always wins; otherwise
      // keep the existing rule: only stamp when first-completing an open bill.
      const saleDatePatch =
        saleData.saleDate
          ? { sale_date: saleData.saleDate }
          : completingOpenBill && !hadPriorSaleDate
          ? { sale_date: saleDateIsoIst() }
          : {};

      // Lines and header are saved together, all or nothing (save_document_with_lines 'sale').
      // Separate requests (delete lines, insert 5 at a time, update header) could stop half
      // way on a dropped connection and leave the bill with missing lines under the old totals.
      const perLineSalesman = isPerLineSalesmanEnabled(orgSettings);
      const saleItems = buildSaleItemInsertRows(saleId, saleData, perLineSalesman);
      const editSave = await saveSaleEditWithLines({
        kind: "sale",
        organizationId: currentOrganization.id,
        documentId: saleId,
        header: {
          ...(promotedSaleNumber
            ? {
                sale_number: promotedSaleNumber,
                held_cart_data: null,
                ...(promotedDcNumber ? { is_dc_bill: true } : {}),
              }
            : {}),
          customer_id: saleData.customerId || null,
          customer_name: resolvePosCustomerName(saleData.customerName),
          customer_phone: saleData.customerPhone || null,
          gross_amount: saleData.grossAmount,
          discount_amount: saleData.discountAmount,
          flat_discount_percent: saleData.flatDiscountPercent,
          flat_discount_amount: saleData.flatDiscountAmount,
          // Unchanged credit stays on the bill, whether it came in as S/R or as CN credit.
          sale_return_adjust: creditPlan.headerSaleReturnAdjust,
          round_off: saleData.roundOff,
          net_amount: saleData.netAmount,
          payment_method: finalPaymentMethod,
          ...(saleData.isCod ? { is_cod: true } : {}),
          payment_status: payStatus,
          paid_amount: paidAmt,
          cash_amount: cashAmt,
          card_amount: cardAmt,
          upi_amount: upiAmt,
          ...(await salesFinanceFields(supabase, financeAmt)),
          refund_amount: refundAmt,
          points_redeemed_amount: saleData.pointsRedeemedAmount || 0,
          salesman: saleData.salesman || null,
          notes: saleData.notes || null,
          tax_type: saleData.taxType || "inclusive",
          ...salePrintFirmPatch(saleData.printFirm),
          updated_at: new Date().toISOString(),
          ...saleDatePatch,
        },
        rows: saleItems,
      });
      if (editSave.salesmanColumnMissing) {
        toast({
          title: "Bill updated — per-line salesman not stored yet",
          description:
            "The database migration for sale_items.salesman is pending. Header salesman was saved; apply migration 20260916180000 to enable per-line assignment.",
          variant: "destructive",
        });
      }
      const sale = editSave.header as SalesRow | null;
      if (!sale) throw new Error("The bill was saved but could not be read back. Please reopen it.");

      if (accountingEngineOn) {
        void (async () => {
          try {
            await deleteJournalEntryByReference(currentOrganization.id, "Sale", saleId, supabase);
            postSaleJournalInBackground(
              sale.id,
              currentOrganization.id,
              Number(saleData.netAmount || 0),
              Number(paidAmt || 0),
              String(finalPaymentMethod || ""),
              sale.sale_date,
              supabase,
            );
          } catch (journalErr) {
            console.error("Auto-journal (sale update) failed:", journalErr);
          }
        })();
      }

      if (isExchangeRefund && saleData.customerId && sale?.sale_number) {
        try {
          // The refund belongs to the bill's day: after "Close the day" the bill is dated the next
          // open day, and a voucher dated today landed on the day that was already closed.
          const txnDate = saleRowCalendarYmd({ sale_date: sale.sale_date }) || istCalendarYmd();
          if (previousSaleNumber && previousSaleNumber !== sale.sale_number) {
            await deletePosExchangeVouchersForSaleNumber(
              previousSaleNumber,
              saleData.customerId,
            );
          }
          await deletePosExchangeVouchersForSaleNumber(
            sale.sale_number,
            saleData.customerId,
            sale.id,
          );
          await writeExchangePaymentVouchers({
            saleNumber: sale.sale_number,
            saleId: sale.id,
            customerId: saleData.customerId,
            txnDate,
            cashRefund: exchange.cashRefund,
            roundOffRemainder: exchange.roundOffRemainder,
            refundMode: paymentBreakdown?.refundMode,
          });
        } catch (exErr) {
          console.error('Exchange refund voucher refresh failed:', exErr);
          void logError({ operation: 'pos-exchange:voucher-refresh', organizationId: currentOrganization.id, additionalContext: { sale_id: sale.id } }, exErr);
        }
      }

      // Same as a new bill: credit is awaited, and a failure comes back to the
      // cashier (bill saved, still pending) with a retry instead of a lost save.
      const creditResult = creditPlan.applyCredit
        ? await applyPosBillCredit({
            customerId: saleData.srStoredOnBill ? null : saleData.customerId,
            saleId: sale.id,
            netAmount: saleData.netAmount,
            paidAmount: paidAmt,
            // S/R kept on the row is not asked of the customer's credit notes again.
            saleReturnAdjust: Math.max(0, (saleData.saleReturnAdjust || 0) - creditPlan.keptOnRow),
            creditApplied: saleData.creditApplied || 0,
            consumeSrAmount: creditPlan.passExchangeExcess ? consumeSrAmount || 0 : 0,
            idempotencyKey: runtimeOptions?.creditIdempotencyKey,
          })
        : { creditApplyError: null, creditIdempotencyKey: null, creditApplyAmount: 0 };

      try {
        const recomputed = await applyRecomputedSalePaymentState(
          sale.id,
          currentOrganization.id,
          supabase,
        );
        if (!recomputed.skipped) {
          sale.paid_amount = recomputed.paidAmount;
          sale.payment_status = recomputed.paymentStatus;
        }
      } catch (recomputeErr) {
        console.error("applyRecomputedSalePaymentState failed after update:", recomputeErr);
      }

      // Points follow the edited bill: a smaller bill earns less, points taken off the bill go
      // back, and a changed customer loses / gets them. Never blocks the save.
      void syncEditedBillPoints(saleData, saleId, String(sale.sale_number || ""), finalPaymentMethod, previousCustomerId);

      toast({
        title: "Sale updated successfully",
        description: `Sale ${sale.sale_number} has been updated`,
      });

      const totalQty = saleData.items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
      applyPostSaleInvalidation(currentOrganization.id, runtimeOptions, {
        saleDate: sale.sale_date,
        saleNumber: sale.sale_number,
        saleSnapshot: toPosDashboardSaleSeed(sale as Record<string, unknown>, totalQty),
        isNewBill: false,
      });

      return { ...sale, ...creditResult };
    } catch (error: any) {
      console.error('Error updating sale:', error);
      if (!isJwtExpiredError(error)) {
        void logError(
          { operation: "bill_update_failed", organizationId: currentOrganization.id, additionalContext: { sale_id: saleId } },
          error,
        );
      }
      toast({
        title: "Error updating sale",
        description: isJwtExpiredError(error)
          ? "Session expired — refreshing. Please click Save again."
          : isStatementTimeoutError(error)
            ? saleSaveTimeoutMessage()
            : error.message || "An error occurred while updating the sale",
        variant: "destructive",
      });
      if (isJwtExpiredError(error)) void supabase.auth.refreshSession();
      return null;
    } finally {
      savingLockRef.current = false;
      setIsSaving(false);
    }
  };

  // Hold a sale (save without affecting stock - items stored in notes as JSON)
  /**
   * Put the cart on hold. With `existingHeldSaleId` (a held bill that was resumed and changed),
   * that same held bill is updated — same Hold number, new cart and totals — instead of a second
   * held bill being created and the changes lost. Falls back to a new held bill when that one is
   * no longer on hold (completed or deleted meanwhile).
   */
  const holdSale = async (saleData: SaleData, existingHeldSaleId?: string | null) => {
    // Synchronous lock check - prevents duplicate saves from rapid clicks/keyboard
    if (savingLockRef.current) {
      return null;
    }
    savingLockRef.current = true;

    if (!user) {
      savingLockRef.current = false;
      toast({
        title: "Error",
        description: "You must be logged in to hold sales",
        variant: "destructive",
      });
      return null;
    }

    if (!currentOrganization?.id) {
      savingLockRef.current = false;
      toast({
        title: "Error",
        description: "No organization selected",
        variant: "destructive",
      });
      return null;
    }

    if (saleData.items.length === 0) {
      savingLockRef.current = false;
      toast({
        title: "Error",
        description: "Cannot hold sale with no items",
        variant: "destructive",
      });
      return null;
    }

    if (posBillHasExchangeRefundDue(saleData.netAmount)) {
      savingLockRef.current = false;
      toast({
        title: "Refund due — use Mix Payment",
        description:
          "S/R is more than the new bill. Use Mix Payment (F6) to refund cash or issue a C/Note. Hold is not allowed on a refund.",
        variant: "destructive",
      });
      return null;
    }

    setIsSaving(true);

    try {
      await ensureFreshSupabaseSession();
      // Store items as JSON in dedicated held_cart_data column (notes preserved for real customer notes)
      const holdData = {
        items: saleData.items,
        flatDiscountPercent: saleData.flatDiscountPercent,
        saleReturnAdjust: saleData.saleReturnAdjust,
        roundOff: saleData.roundOff,
        taxType: saleData.taxType || "inclusive",
        ...(saleData.sameBillExchangeReturnIds?.length
          ? {
              sameBillExchangeReturnIds: saleData.sameBillExchangeReturnIds,
              sameBillReturnGross: saleData.sameBillReturnGross || saleData.saleReturnAdjust,
            }
          : {}),
      };

      const isMissingRpcError = (err: any) =>
        (err?.message || '').toLowerCase().includes('could not find the function') ||
        (err?.message || '').toLowerCase().includes('schema cache');

      const getFallbackHoldNumber = async () => {
        const now = new Date();
        const fy = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
        const fyStr = `${String(fy).slice(-2)}-${String(fy + 1).slice(-2)}`;
        const holdPrefix = `Hold/${fyStr}/`;

        // Read in pages to avoid 1000-row API caps and compute true max sequence.
        let maxSeq = 0;
        const pageSize = 1000;
        let from = 0;

        while (true) {
          const to = from + pageSize - 1;
          const { data: chunk, error } = await supabase
            .from('sales')
            .select('sale_number')
            .eq('organization_id', currentOrganization.id)
            .eq('payment_status', 'hold')
            .like('sale_number', `${holdPrefix}%`)
            .order('created_at', { ascending: false })
            .range(from, to);

          if (error) throw error;
          if (!chunk || chunk.length === 0) break;

          for (const row of chunk) {
            const seqMatch = row.sale_number?.match(/(\d+)$/);
            if (!seqMatch) continue;
            maxSeq = Math.max(maxSeq, parseInt(seqMatch[1], 10));
          }

          if (chunk.length < pageSize) break;
          from += pageSize;
        }

        return `${holdPrefix}${maxSeq + 1}`;
      };

      const buildSaleInsertPayload = (saleNumber: string) => ({
        sale_number: saleNumber,
        sale_type: 'pos',
        customer_id: saleData.customerId || null,
        customer_name: resolvePosCustomerName(saleData.customerName),
        customer_phone: saleData.customerPhone || null,
        gross_amount: saleData.grossAmount,
        discount_amount: saleData.discountAmount,
        flat_discount_percent: saleData.flatDiscountPercent,
        flat_discount_amount: saleData.flatDiscountAmount,
        sale_return_adjust: saleData.saleReturnAdjust,
        round_off: saleData.roundOff,
        net_amount: saleData.netAmount,
        payment_method: 'pay_later',
        payment_status: 'hold',
        paid_amount: 0,
        cash_amount: 0,
        card_amount: 0,
        upi_amount: 0,
        refund_amount: 0,
        salesman: saleData.salesman || null,
        held_cart_data: holdData as any,
        notes: saleData.notes || null,
        tax_type: saleData.taxType || "inclusive",
        ...salePrintFirmPatch(saleData.printFirm),
        created_by: user.id,
        organization_id: currentOrganization.id,
        shop_name: shopName || null,
      });

      let sale: any = null;
      let lastError: any = null;

      if (existingHeldSaleId) {
        const { sale_number: _keepNumber, created_by: _keepCreator, organization_id: _org, ...patch } =
          buildSaleInsertPayload("");
        const { data: updated, error: updateError } = await supabase
          .from('sales')
          .update(patch as any)
          .eq('id', existingHeldSaleId)
          .eq('organization_id', currentOrganization.id)
          .is('deleted_at', null)
          // Still parked: status hold, or a Hold/ number not yet paid (same rule as the held list).
          .or('payment_status.eq.hold,and(sale_number.like.Hold/%,payment_method.eq.pay_later)')
          .select()
          .maybeSingle();
        if (updateError) throw updateError;
        if (updated) {
          toast({
            title: "Bill on Hold",
            description: `Bill ${updated.sale_number} has been updated and kept on hold`,
          });
          return updated;
        }
        // No longer a held bill (completed / deleted meanwhile): hold the cart as a new bill.
      }

      const { data: holdNumber, error: holdNoError } = await supabase
        .rpc('generate_hold_number_atomic' as any, {
          p_organization_id: currentOrganization.id,
        } as any);

      if (!holdNoError && holdNumber) {
        const { data: inserted, error: insertError } = await supabase
          .from('sales')
          .insert(buildSaleInsertPayload(holdNumber))
          .select()
          .single();
        if (insertError) throw insertError;
        sale = inserted;
      } else {
        // Fallback path for envs where migration is not yet applied.
        if (holdNoError && !isMissingRpcError(holdNoError)) throw holdNoError;

        const fallbackBaseNumber = await getFallbackHoldNumber();
        const baseMatch = fallbackBaseNumber.match(/^(.*\/)(\d+)$/);
        const basePrefix = baseMatch?.[1] || '';
        const baseSeq = baseMatch ? parseInt(baseMatch[2], 10) : 1;

        for (let attempt = 0; attempt < 8; attempt++) {
          const fallbackNumber = basePrefix ? `${basePrefix}${baseSeq + attempt}` : fallbackBaseNumber;
          const { data: inserted, error: insertError } = await supabase
            .from('sales')
            .insert(buildSaleInsertPayload(fallbackNumber))
            .select()
            .single();

          if (!insertError) {
            sale = inserted;
            break;
          }

          lastError = insertError;
          const isDuplicate = insertError?.code === '23505' || insertError?.message?.includes('duplicate key');
          if (!isDuplicate) throw insertError;
        }
      }

      if (!sale) throw lastError || new Error('Failed to hold bill');

      toast({
        title: "Bill on Hold",
        description: `Bill ${sale.sale_number} has been put on hold`,
      });

      return sale;
    } catch (error: any) {
      console.error('Error holding sale:', error);
      const isDuplicate = error?.code === '23505' || 
                          error?.message?.includes('duplicate key');
      toast({
        title: isDuplicate ? "Bill number conflict" : "Error holding sale",
        description: isDuplicate 
          ? "Another user saved a bill at the same time. Please try again."
          : isJwtExpiredError(error)
            ? "Session expired — refreshing. Please click Hold again."
            : error.message || "An error occurred while holding the sale",
        variant: "destructive",
      });
      if (isJwtExpiredError(error)) void supabase.auth.refreshSession();
      return null;
    } finally {
      savingLockRef.current = false;
      setIsSaving(false);
    }
  };

  // Resume a held sale - convert to actual sale with stock deduction
  const resumeHeldSale = async (
    heldSaleId: string,
    saleData: SaleData,
    paymentMethod: 'cash' | 'card' | 'upi' | 'multiple' | 'pay_later',
    paymentBreakdown?: {
      cashAmount: number;
      cardAmount: number;
      upiAmount: number;
      bankAmount?: number;
      financeAmount?: number;
      totalPaid: number;
      refundAmount: number;
      issueCreditNote?: boolean;
      refundMode?: "cash" | "upi" | "bank_transfer";
    },
    runtimeOptions?: SaveSaleRuntimeOptions,
  ) => {
    // Synchronous lock check - prevents duplicate saves from rapid clicks/keyboard
    if (savingLockRef.current) {
      return null;
    }
    savingLockRef.current = true;

    if (!user || !currentOrganization?.id) {
      savingLockRef.current = false;
      toast({
        title: "Error",
        description: "You must be logged in to complete sales",
        variant: "destructive",
      });
      return null;
    }

    if (await pointsOverBalance(saleData, heldSaleId)) {
      savingLockRef.current = false;
      return null;
    }

    if (rejectMixWithoutBreakdown(paymentMethod, paymentBreakdown)) {
      return null;
    }

    const settleExcessResume =
      Math.abs(paymentBreakdown?.refundAmount || 0) > 0.005 ||
      !!paymentBreakdown?.issueCreditNote ||
      Math.abs(saleData.refundAmount || 0) > 0.005;
    saleData = applyBillCaps(saleData, { settleExcess: settleExcessResume });
    saleData = await attachSaleCustomerMasterId(saleData, currentOrganization.id);

    try {
      preSaveInvariants({
        netAmount: saleData.netAmount,
        items: saleData.items,
        customerId: saleData.customerId,
        paymentMethod,
        saleReturnAdjust: saleData.saleReturnAdjust,
        grossAmount: saleData.grossAmount,
        discountAmount: saleData.discountAmount,
        flatDiscountAmount: saleData.flatDiscountAmount,
        // Single-tender (Cash/UPI/Card) pays what's left after S/R, credit and advance,
        // not the full bill; defaulting to netAmount double-counted S/R here.
        paidAmount:
          paymentBreakdown?.totalPaid ??
          resolveSalePaymentFields(saleData, paymentMethod, paymentBreakdown).paidAmt,
      });
    } catch (invErr) {
      savingLockRef.current = false;
      toast({
        title: 'Cannot complete sale',
        description: invErr instanceof Error ? invErr.message : 'Validation failed',
        variant: 'destructive',
      });
      return null;
    }

    setIsSaving(true);

    try {
      await ensureFreshSupabaseSession();
      const { data: heldRow, error: heldReadError } = await supabase
        .from("sales")
        .select("sale_number, payment_status, payment_method, deleted_at")
        .eq("id", heldSaleId)
        .maybeSingle();
      if (heldReadError) throw heldReadError;
      // Completed or deleted on another counter since it was opened here: stop before a new bill
      // number is taken (review B11; the database checks again under the row lock, SQL 160).
      if (!isRowStillHeld(heldRow)) throw new Error(HELD_BILL_GONE_MESSAGE);
      const previousHoldNumber = String(heldRow?.sale_number || "");
      const heldDcNumber = await allocateDcBillNumber(saleData.items);
      const newSaleNumber = heldDcNumber ?? await allocatePosSaleNumber();

      const {
        cashAmt,
        cardAmt,
        upiAmt,
        financeAmt,
        paidAmt,
        refundAmt,
        payStatus,
        finalPaymentMethod,
        isExchangeRefund,
        exchange,
        consumeSrAmount,
      } = resolveSalePaymentFields(saleData, paymentMethod, paymentBreakdown);

      // Lines (these now take stock, through the triggers) and the header (new POS number, date,
      // completed status) are saved together, all or nothing: a stop half way used to leave the
      // bill on Hold with only some of its lines taking stock.
      const perLineSalesman = isPerLineSalesmanEnabled(orgSettings);
      const saleItems = buildSaleItemInsertRows(heldSaleId, saleData, perLineSalesman);
      const heldSave = await saveSaleEditWithLines({
        kind: "sale",
        organizationId: currentOrganization.id,
        documentId: heldSaleId,
        expectHeld: true,
        header: {
          sale_number: newSaleNumber,
          ...(heldDcNumber ? { is_dc_bill: true } : {}),
          sale_date: saleData.saleDate || saleDateIsoIst(),
          customer_id: saleData.customerId || null,
          customer_name: resolvePosCustomerName(saleData.customerName),
          customer_phone: saleData.customerPhone || null,
          gross_amount: saleData.grossAmount,
          discount_amount: saleData.discountAmount,
          flat_discount_percent: saleData.flatDiscountPercent,
          flat_discount_amount: saleData.flatDiscountAmount,
          // Walk-in: no customer credit to apply later, store the same-bill return directly.
          // Customer linked only at save: S/R stays on the bill (see saveSale).
          sale_return_adjust:
            saleData.customerId && !saleData.srStoredOnBill ? 0 : saleData.saleReturnAdjust,
          round_off: saleData.roundOff,
          net_amount: saleData.netAmount,
          payment_method: finalPaymentMethod,
          ...(saleData.isCod ? { is_cod: true } : {}),
          payment_status: payStatus,
          paid_amount: paidAmt,
          cash_amount: cashAmt,
          card_amount: cardAmt,
          upi_amount: upiAmt,
          ...(await salesFinanceFields(supabase, financeAmt)),
          refund_amount: refundAmt,
          points_redeemed_amount: saleData.pointsRedeemedAmount || 0,
          salesman: saleData.salesman || null,
          notes: saleData.notes || null,
          tax_type: saleData.taxType || "inclusive",
          ...salePrintFirmPatch(saleData.printFirm),
          ...posShiftPatch(saleData),
          held_cart_data: null,
          updated_at: new Date().toISOString(),
        },
        rows: saleItems,
      });
      if (heldSave.salesmanColumnMissing) {
        toast({
          title: "Bill saved — per-line salesman not stored yet",
          description:
            "The database migration for sale_items.salesman is pending. Header salesman was saved; apply migration 20260916180000 to enable per-line assignment.",
          variant: "destructive",
        });
      }
      const sale = heldSave.header as SalesRow | null;
      if (!sale) throw new Error("The bill was saved but could not be read back. Please reopen it.");

      if (accountingEngineOn) {
        // Wait for the delete: the post skips a sale that still has a journal, and a delete that
        // lands after it removed the new journal and left the bill out of the books.
        try {
          await deleteJournalEntryByReference(currentOrganization.id, "Sale", sale.id, supabase);
        } catch (err) {
          console.error("Delete journal before resume failed:", err);
        }
        postSaleJournalInBackground(
          sale.id,
          currentOrganization.id,
          Number(saleData.netAmount || 0),
          Number(paidAmt || 0),
          String(finalPaymentMethod || ""),
          sale.sale_date,
          supabase,
        );
      }

      if (isExchangeRefund && saleData.customerId && sale?.sale_number) {
        try {
          // The refund belongs to the bill's day: after "Close the day" the bill is dated the next
          // open day, and a voucher dated today landed on the day that was already closed.
          const txnDate = saleRowCalendarYmd({ sale_date: sale.sale_date }) || istCalendarYmd();
          if (previousHoldNumber && previousHoldNumber !== sale.sale_number) {
            await deletePosExchangeVouchersForSaleNumber(
              previousHoldNumber,
              saleData.customerId,
            );
          }
          await writeExchangePaymentVouchers({
            saleNumber: sale.sale_number,
            saleId: sale.id,
            customerId: saleData.customerId,
            txnDate,
            cashRefund: exchange.cashRefund,
            roundOffRemainder: exchange.roundOffRemainder,
            refundMode: paymentBreakdown?.refundMode,
          });
        } catch (exErr) {
          console.error('Exchange refund voucher write failed (resume):', exErr);
        }
      }

      const creditResult = await applyPosBillCredit({
        customerId: saleData.srStoredOnBill ? null : saleData.customerId,
        saleId: sale.id,
        netAmount: saleData.netAmount,
        paidAmount: paidAmt,
        saleReturnAdjust: saleData.saleReturnAdjust || 0,
        creditApplied: saleData.creditApplied || 0,
        consumeSrAmount: consumeSrAmount || 0,
        idempotencyKey: runtimeOptions?.creditIdempotencyKey,
      });

      try {
        const recomputed = await applyRecomputedSalePaymentState(
          sale.id,
          currentOrganization.id,
          supabase,
        );
        if (!recomputed.skipped) {
          sale.paid_amount = recomputed.paidAmount;
          sale.payment_status = recomputed.paymentStatus;
        }
      } catch (recomputeErr) {
        console.error("applyRecomputedSalePaymentState failed after resume:", recomputeErr);
      }

      // A held bill is a real bill from now: its points are earned / taken off like a new bill's.
      applyBillPoints(saleData, sale.id, String(sale.sale_number || newSaleNumber), finalPaymentMethod);

      toast({
        title: "Sale completed",
        description: `Sale ${sale.sale_number} has been completed`,
      });

      const totalQty = saleData.items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
      applyPostSaleInvalidation(currentOrganization.id, runtimeOptions, {
        saleDate: sale.sale_date,
        saleNumber: sale.sale_number,
        saleSnapshot: toPosDashboardSaleSeed(sale as Record<string, unknown>, totalQty),
        isNewBill: false,
      });

      return { ...sale, ...creditResult };
    } catch (error: any) {
      console.error('Error resuming held sale:', error);
      toast({
        title: "Error completing sale",
        description: isJwtExpiredError(error)
          ? "Session expired — refreshing. Please click Save again."
          : isStatementTimeoutError(error)
            ? saleSaveTimeoutMessage()
            : error.message || "An error occurred while completing the sale",
        variant: "destructive",
      });
      if (isJwtExpiredError(error)) void supabase.auth.refreshSession();
      return null;
    } finally {
      savingLockRef.current = false;
      setIsSaving(false);
    }
  };

  return { saveSale, updateSale, holdSale, resumeHeldSale, isSaving };
};
